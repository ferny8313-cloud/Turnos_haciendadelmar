import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { ShiftType, Team, TeamMember } from '../types';
import {
  DAYS,
  FULL_MONTHS,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscinaShift,
  normalizeCodeKey,
  parseIsoDate,
  sortTeamMembers,
} from './dateAndShift';

export const MAX_SCHEDULE_EXCEL_BYTES = 15 * 1024 * 1024;
export const MAX_SCHEDULE_EXCEL_SHEETS = 24;
export const MAX_SCHEDULE_EXCEL_ROWS = 2000;

export interface ParsedScheduleRow {
  rowKey: string;
  rawName: string;
  matchedMemberId: string | null;
  confidence: 'exact' | 'fuzzy' | 'none';
  cellsByIso: Record<string, string>; // YYYY-MM-DD -> normalized uppercase raw code
  nonEmptyCount: number;
}

export interface ParsedScheduleSheetResult {
  sheetName: string;
  detectedYear: number;
  detectedMonth0: number; // 0..11
  detectedFromHeader: boolean;
  headerRowIndex: number;
  nameColIndex: number;
  dayColumns: Array<{ colIndex: number; iso: string; dayNum: number }>;
  rows: ParsedScheduleRow[];
  uniqueCodes: string[];
  codeToShiftId: Record<string, string | null>;
  warnings: string[];
}

export interface LoadedScheduleWorkbook {
  fileName: string;
  sheetNames: string[];
  workbook: XLSX.WorkBook;
}

function normText(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toIsoDate(year: number, month1: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return null;
  if (!Number.isInteger(month1) || month1 < 1 || month1 > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const dt = new Date(year, month1 - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month1 - 1 || dt.getDate() !== day) {
    return null;
  }
  return `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const MONTH_ALIASES: Array<{ month0: number; keys: string[] }> = [
  { month0: 0, keys: ['enero', 'ene', 'january', 'jan'] },
  { month0: 1, keys: ['febrero', 'feb', 'february'] },
  { month0: 2, keys: ['marzo', 'mar', 'march'] },
  { month0: 3, keys: ['abril', 'abr', 'april', 'apr'] },
  { month0: 4, keys: ['mayo', 'may'] },
  { month0: 5, keys: ['junio', 'jun', 'june'] },
  { month0: 6, keys: ['julio', 'jul', 'july'] },
  { month0: 7, keys: ['agosto', 'ago', 'august', 'aug'] },
  { month0: 8, keys: ['septiembre', 'setiembre', 'sep', 'sept', 'september'] },
  { month0: 9, keys: ['octubre', 'oct', 'october'] },
  { month0: 10, keys: ['noviembre', 'nov', 'november'] },
  { month0: 11, keys: ['diciembre', 'dic', 'december', 'dec'] },
];

function detectMonthYearFromText(raw: unknown): { month0?: number; year?: number } {
  const txt = String(raw ?? '').trim();
  if (!txt) return {};
  const n = normText(txt);
  const tokens = n.split(' ').filter(Boolean);

  let month0: number | undefined;
  for (const item of MONTH_ALIASES) {
    if (item.keys.some(k => tokens.includes(k) || (k.length >= 4 && n.includes(k)))) {
      month0 = item.month0;
      break;
    }
  }

  let year: number | undefined;
  const y4 = txt.match(/\b(20[2-9][0-9])\b/);
  if (y4) {
    year = Number(y4[1]);
  } else if (month0 !== undefined) {
    const y2 = txt.match(/^[a-záéíóúñ]{3,12}[\s\-\/.]+([2-4][0-9])$/i);
    if (y2) year = 2000 + Number(y2[1]);
  }

  if (month0 === undefined && !year) {
    const numMY = txt.match(/\b(0?[1-9]|1[0-2])[-\/.](20[2-9][0-9])\b/);
    if (numMY) {
      month0 = Number(numMY[1]) - 1;
      year = Number(numMY[2]);
    }
  }

  return { month0, year };
}

function parseDateCell(val: unknown, fallbackYear: number, fallbackMonth1?: number): string | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return toIsoDate(val.getFullYear(), val.getMonth() + 1, val.getDate());
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 30000 && val < 80000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return toIsoDate(parsed.y, parsed.m, parsed.d);
    }
  }
  const s = String(val ?? '').trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:\s.*)?$/);
  if (m) return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})(?:\s.*)?$/);
  if (m) {
    let yr = Number(m[3]);
    if (yr < 100) yr += 2000;
    return toIsoDate(yr, Number(m[2]), Number(m[1]));
  }

  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})$/);
  if (m && fallbackYear) {
    return toIsoDate(fallbackYear, Number(m[2]), Number(m[1]));
  }

  if (fallbackMonth1) {
    const plain = s.match(/^(?:[a-záéíóúñ]{1,3}\s+)?(\d{1,2})$/i);
    if (plain) {
      const dNum = Number(plain[1]);
      if (dNum >= 1 && dNum <= 31) return toIsoDate(fallbackYear, fallbackMonth1, dNum);
    }
  }

  return null;
}

const SKIP_ROW_PREFIXES = [
  'total',
  'subtotal',
  'resumen',
  'plantilla',
  'baja medica',
  'descanso',
  'liberados',
  'vacaciones',
  'responsables',
  'turno manana',
  'turno tarde',
  'turno noche',
  'piscina manana',
  'piscina tarde',
  'media mes',
  'cobertura',
  'leyenda',
  'servicio piscina',
  'nota',
  'notas',
  'observaciones',
  'hotel hacienda',
  'cuadrante',
  'departamento',
  'persona',
  'empleado',
  'nombre',
  'tecnico',
  'operario',
  'trabajador',
  'personal',
  'fecha',
  'dia',
  'dias',
];

function shouldSkipNameRow(rawName: string): boolean {
  const n = normText(rawName);
  if (!n || n.length < 2) return true;
  if (/^\d+$/.test(n)) return true;
  if (n.startsWith('http')) return true;
  if (SKIP_ROW_PREFIXES.some(p => n === p || n.startsWith(`${p} `) || n.startsWith(`${p}:`) || n.startsWith(`${p}(`))) {
    return true;
  }
  return false;
}

const CODE_ALIAS_CANDIDATES: Record<string, string[]> = {
  D: ['D', 'L', 'DL'],
  L: ['L', 'D', 'DL'],
  DL: ['D', 'L', 'DL'],
  LIB: ['D', 'L'],
  LIBRE: ['D', 'L'],
  DES: ['D', 'L'],
  DESC: ['D', 'L'],
  DESCANSO: ['D', 'L'],
  V: ['V', 'VAC'],
  VAC: ['VAC', 'V'],
  VACACIONES: ['V', 'VAC'],
  IT: ['IT', 'ENF', 'BE'],
  ENF: ['ENF', 'IT'],
  BAJA: ['IT', 'ENF', 'BE'],
  BM: ['IT', 'ENF', 'BE'],
  BE: ['BE', 'IT'],
  P: ['P'],
  AP: ['AP'],
  MAT: ['MAT', 'PMAT'],
  PMAT: ['MAT', 'PMAT'],
  MATRIMONIO: ['MAT', 'PMAT'],
  BODA: ['MAT', 'PMAT'],
  PERM: ['P'],
  PER: ['P'],
  F: ['F'],
  FEST: ['F'],
  FESTIVO: ['F'],
  SFD: ['SFD', 'SDF'],
  SDF: ['SFD', 'SDF'],
  ERT: ['ERT', 'ERTE'],
  ERTE: ['ERT', 'ERTE'],
  LS: ['LS'],
  C: ['C'],
  AI: ['AI'],
  T: ['T', 'TAR'],
  TAR: ['T', 'TAR'],
  M: ['M', 'MAN'],
  MAN: ['M', 'MAN'],
  N: ['N', 'NOC'],
  NOC: ['N', 'NOC'],
  PM: ['PM', 'M6', 'M'],
  PMT: ['PMT', 'MT'],
  PT: ['PT', 'T'],
};

const CODE_TO_DEFAULT_ID: Record<string, string> = {
  M: 'turno_manana',
  T: 'turno_tarde',
  G: 'turno_guardia',
  M81: 'turno_m81',
  M82: 'turno_m82',
  T81: 'turno_t81',
  T82: 'turno_t82',
  MT: 'turno_mt',
  N: 'turno_noche',
  PM: 'turno_piscina_m',
  PMT: 'turno_piscina_mt',
  PT: 'turno_piscina_t',
  M6: 'turno_m6',
  D: 'estado_libre',
  L: 'estado_libre',
  DL: 'estado_libre',
  V: 'estado_vacaciones',
  VAC: 'estado_vacaciones',
  IT: 'estado_enfermo',
  ENF: 'estado_enfermo',
  F: 'estado_festivo',
  P: 'estado_asuntos',
  AP: 'estado_ap',
  MAT: 'estado_matrimonio',
  PMAT: 'estado_matrimonio',
  MATRIMONIO: 'estado_matrimonio',
  BODA: 'estado_matrimonio',
  LS: 'estado_ls',
  BE: 'estado_be',
  C: 'estado_curso',
  SFD: 'estado_sfd',
  SDF: 'estado_sfd',
  ERT: 'estado_ert',
  AI: 'estado_ai',
};

export function autoMatchShiftCode(rawCode: string, shiftTypes: ShiftType[]): string | null {
  const clean = normalizeCodeKey(rawCode);
  if (!clean) return null;

  const active = shiftTypes
    .filter(s => s.active)
    .sort((a, b) => {
      const poolDiff = Number(isPiscinaShift(a)) - Number(isPiscinaShift(b));
      if (poolDiff !== 0) return poolDiff;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });
  const byCode = new Map<string, ShiftType>();
  const byId = new Map<string, ShiftType>();
  shiftTypes.forEach(s => {
    byId.set(s.id, s);
  });
  active.forEach(s => {
    const ck = normalizeCodeKey(s.code);
    if (!byCode.has(ck)) byCode.set(ck, s);
  });

  if (byCode.has(clean)) return byCode.get(clean)!.id;

  const aliasCandidates = CODE_ALIAS_CANDIDATES[clean] || [];
  for (const cand of aliasCandidates) {
    if (byCode.has(cand)) return byCode.get(cand)!.id;
  }

  const defaultId = CODE_TO_DEFAULT_ID[clean];
  if (defaultId && byId.has(defaultId)) return defaultId;
  for (const cand of aliasCandidates) {
    const cDefId = CODE_TO_DEFAULT_ID[cand];
    if (cDefId && byId.has(cDefId)) return cDefId;
  }

  // Fallback: match by shift name
  const rawNorm = normText(rawCode);
  const byName = active.find(s => normText(s.name) === rawNorm);
  if (byName) return byName.id;

  return null;
}

export function matchMemberName(
  rawName: string,
  members: TeamMember[]
): { matchedMemberId: string | null; confidence: 'exact' | 'fuzzy' | 'none' } {
  const target = normText(rawName);
  if (!target) return { matchedMemberId: null, confidence: 'none' };

  const activeAndInactive = [...members].sort((a, b) => Number(b.active) - Number(a.active));

  for (const m of activeAndInactive) {
    if (normText(m.name) === target) {
      return { matchedMemberId: m.id, confidence: 'exact' };
    }
  }

  // Reorder "Apellido, Nombre" -> "Nombre Apellido"
  if (rawName.includes(',')) {
    const parts = rawName.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length === 2) {
      const flipped = normText(`${parts[1]} ${parts[0]}`);
      for (const m of activeAndInactive) {
        if (normText(m.name) === flipped) {
          return { matchedMemberId: m.id, confidence: 'exact' };
        }
      }
    }
  }

  const targetTokens = target.split(' ').filter(t => t.length >= 2);
  if (targetTokens.length === 0) return { matchedMemberId: null, confidence: 'none' };

  let bestId: string | null = null;
  let bestScore = 0;

  for (const m of activeAndInactive) {
    const mNorm = normText(m.name);
    const mTokens = mNorm.split(' ').filter(t => t.length >= 2);
    if (mTokens.length === 0) continue;

    if (mNorm.includes(target) || target.includes(mNorm)) {
      const score = 0.85;
      if (score > bestScore) {
        bestScore = score;
        bestId = m.id;
      }
      continue;
    }

    const common = targetTokens.filter(t => mTokens.includes(t)).length;
    const ratio = common / Math.max(Math.min(targetTokens.length, mTokens.length), 1);
    if (common >= 2 || (common === 1 && ratio >= 0.75)) {
      const score = ratio * 0.8 + common * 0.05;
      if (score > bestScore) {
        bestScore = score;
        bestId = m.id;
      }
    }
  }

  if (bestId && bestScore >= 0.65) {
    return { matchedMemberId: bestId, confidence: 'fuzzy' };
  }

  return { matchedMemberId: null, confidence: 'none' };
}

export async function loadScheduleWorkbook(file: File): Promise<LoadedScheduleWorkbook> {
  if (!file) throw new Error('No se seleccionó ningún archivo.');
  if (file.size > MAX_SCHEDULE_EXCEL_BYTES) {
    throw new Error('El archivo es demasiado grande (máximo 15 MB).');
  }
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
    throw new Error('Formato no compatible. Sube un archivo .xlsx, .xls o .csv.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: true,
    sheetRows: MAX_SCHEDULE_EXCEL_ROWS,
  });

  const sheetNames = (workbook.SheetNames || []).slice(0, MAX_SCHEDULE_EXCEL_SHEETS);
  if (sheetNames.length === 0) {
    throw new Error('El archivo no contiene ninguna hoja legible.');
  }

  return {
    fileName: file.name,
    sheetNames,
    workbook,
  };
}

export function parseScheduleSheet(params: {
  workbook: XLSX.WorkBook;
  sheetName: string;
  fallbackYear: number;
  fallbackMonth0: number;
  members: TeamMember[];
  shiftTypes: ShiftType[];
  overrideYear?: number;
  overrideMonth0?: number;
}): ParsedScheduleSheetResult {
  const {
    workbook,
    sheetName,
    fallbackYear,
    fallbackMonth0,
    members,
    shiftTypes,
    overrideYear,
    overrideMonth0,
  } = params;

  const warnings: string[] = [];
  const ws = workbook.Sheets[sheetName];
  if (!ws) {
    throw new Error(`No se encontró la hoja "${sheetName}".`);
  }

  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
  });

  // 1. Detect month & year from sheet name + first 10 rows
  let detectedYear = overrideYear ?? fallbackYear;
  let detectedMonth0 = overrideMonth0 ?? fallbackMonth0;
  let detectedFromHeader = false;

  if (overrideYear === undefined || overrideMonth0 === undefined) {
    const fromSheet = detectMonthYearFromText(sheetName);
    if (fromSheet.month0 !== undefined && overrideMonth0 === undefined) {
      detectedMonth0 = fromSheet.month0;
      detectedFromHeader = true;
    }
    if (fromSheet.year !== undefined && overrideYear === undefined) {
      detectedYear = fromSheet.year;
      detectedFromHeader = true;
    }

    for (let r = 0; r < Math.min(10, grid.length); r++) {
      const row = grid[r] || [];
      for (let c = 0; c < Math.min(15, row.length); c++) {
        const res = detectMonthYearFromText(row[c]);
        if (res.month0 !== undefined && res.year !== undefined) {
          if (overrideMonth0 === undefined) detectedMonth0 = res.month0;
          if (overrideYear === undefined) detectedYear = res.year;
          detectedFromHeader = true;
          break;
        }
        if (res.month0 !== undefined && !detectedFromHeader && overrideMonth0 === undefined) {
          detectedMonth0 = res.month0;
          detectedFromHeader = true;
        }
        if (res.year !== undefined && overrideYear === undefined && !fromSheet.year) {
          detectedYear = res.year;
        }
      }
      if (detectedFromHeader && overrideYear === undefined && overrideMonth0 === undefined) {
        const bothFound =
          detectMonthYearFromText(row.join(' ')).month0 !== undefined &&
          detectMonthYearFromText(row.join(' ')).year !== undefined;
        if (bothFound) break;
      }
    }
  }

  // 2. Find header row containing day columns (either real dates or sequential numbers 1..31)
  let bestRowIdx = -1;
  let bestDayCols: Array<{ colIndex: number; iso: string; dayNum: number }> = [];
  let bestScore = 0;

  for (let r = 0; r < Math.min(25, grid.length); r++) {
    const row = grid[r] || [];
    const dateCols: Array<{ colIndex: number; iso: string; dayNum: number }> = [];
    const numCols: Array<{ colIndex: number; iso: string; dayNum: number }> = [];

    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell === '' || cell === null || cell === undefined) continue;

      const isoFull = parseDateCell(cell, detectedYear);
      if (isoFull) {
        dateCols.push({ colIndex: c, iso: isoFull, dayNum: Number(isoFull.slice(8, 10)) });
        continue;
      }

      const rawNum = typeof cell === 'number' ? cell : /^\d{1,2}$/.test(String(cell).trim()) ? Number(String(cell).trim()) : NaN;
      if (Number.isInteger(rawNum) && rawNum >= 1 && rawNum <= 31) {
        const isoNum = toIsoDate(detectedYear, detectedMonth0 + 1, rawNum);
        if (isoNum) {
          numCols.push({ colIndex: c, iso: isoNum, dayNum: rawNum });
        }
      }
    }

    // Check longest candidate (prefer real dates if >= 5)
    let chosen = dateCols.length >= 5 ? dateCols : numCols;
    // Keep sequential-looking columns only if at least 5 days exist
    if (chosen.length >= 5) {
      // Score based on count and sequentiality
      let seqBonus = 0;
      for (let i = 1; i < chosen.length; i++) {
        if (chosen[i].dayNum === chosen[i - 1].dayNum + 1) seqBonus += 2;
      }
      const dateBonus = chosen === dateCols ? 20 : 0;
      const score = chosen.length + seqBonus + dateBonus;
      if (score > bestScore) {
        bestScore = score;
        bestRowIdx = r;
        bestDayCols = chosen;
      }
    }
  }

  if (bestRowIdx === -1 || bestDayCols.length === 0) {
    warnings.push(
      'No se detectó una fila de días (1–31 o fechas) en las primeras 25 filas de esta hoja.'
    );
    return {
      sheetName,
      detectedYear,
      detectedMonth0,
      detectedFromHeader,
      headerRowIndex: -1,
      nameColIndex: 0,
      dayColumns: [],
      rows: [],
      uniqueCodes: [],
      codeToShiftId: {},
      warnings,
    };
  }

  // If real dates were used, sync detectedMonth0/detectedYear to the majority month (when not overridden)
  if (overrideYear === undefined && overrideMonth0 === undefined) {
    const monthCounts = new Map<string, number>();
    bestDayCols.forEach(dc => {
      const ym = dc.iso.slice(0, 7);
      monthCounts.set(ym, (monthCounts.get(ym) || 0) + 1);
    });
    const topYm = Array.from(monthCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (topYm) {
      const [yStr, mStr] = topYm.split('-');
      detectedYear = Number(yStr);
      detectedMonth0 = Number(mStr) - 1;
    }
  }

  // If header had plain numbers 1..31 and user overrode year/month, recompute dayColumns ISOs
  const headerRow = grid[bestRowIdx] || [];
  if (overrideYear !== undefined || overrideMonth0 !== undefined) {
    const isPlainNumeric = bestDayCols.every(dc => {
      const val = headerRow[dc.colIndex];
      return typeof val === 'number' && val >= 1 && val <= 31 || /^\d{1,2}$/.test(String(val ?? '').trim());
    });
    if (isPlainNumeric) {
      bestDayCols = bestDayCols
        .map(dc => {
          const iso = toIsoDate(detectedYear, detectedMonth0 + 1, dc.dayNum);
          return iso ? { ...dc, iso } : null;
        })
        .filter((x): x is { colIndex: number; iso: string; dayNum: number } => Boolean(x));
    }
  }

  const firstDayCol = Math.min(...bestDayCols.map(d => d.colIndex));

  // 3. Detect name column strictly to the left of firstDayCol
  let nameColIndex = 0;
  if (firstDayCol > 0) {
    const nameHeaderHints = ['persona', 'nombre', 'empleado', 'tecnico', 'operario', 'trabajador', 'personal'];
    let foundHeader = -1;
    for (let c = 0; c < firstDayCol; c++) {
      const hNorm = normText(headerRow[c]);
      if (nameHeaderHints.some(hint => hNorm.includes(hint))) {
        foundHeader = c;
        break;
      }
    }
    if (foundHeader >= 0) {
      nameColIndex = foundHeader;
    } else {
      // Pick left column with most non-empty alphabetic strings below header
      let bestTextCount = -1;
      for (let c = 0; c < firstDayCol; c++) {
        let count = 0;
        for (let r = bestRowIdx + 1; r < Math.min(grid.length, bestRowIdx + 60); r++) {
          const v = String((grid[r] || [])[c] ?? '').trim();
          if (/[a-záéíóúñ]{3,}/i.test(v) && !shouldSkipNameRow(v)) count += 1;
        }
        if (count > bestTextCount) {
          bestTextCount = count;
          nameColIndex = c;
        }
      }
    }
  }

  // 4. Parse member rows below header
  const rows: ParsedScheduleRow[] = [];
  const codeSet = new Set<string>();
  const dayColSet = bestDayCols;

  for (let r = bestRowIdx + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const rawName = String(row[nameColIndex] ?? '').trim();
    if (!rawName) continue;

    const normN = normText(rawName);
    // Stop cleanly when hitting bottom summary block
    if (
      normN.startsWith('resumen') ||
      normN === 'baja medica' ||
      normN.startsWith('baja medica (') ||
      normN.startsWith('plantilla bruta') ||
      normN.startsWith('cobertura')
    ) {
      break;
    }
    if (shouldSkipNameRow(rawName)) continue;

    const cellsByIso: Record<string, string> = {};
    let nonEmptyCount = 0;

    for (const dc of dayColSet) {
      const rawCell = row[dc.colIndex];
      const strCell = String(rawCell ?? '').trim();
      if (!strCell || strCell === '-' || strCell === '—' || strCell === '·') continue;
      // Ignore pure numeric KPI rows accidentally matched
      if (/^\d+([.,]\d+)?$/.test(strCell)) continue;
      const codeKey = strCell.replace(/\s+/g, '').toUpperCase().slice(0, 10);
      if (!codeKey) continue;
      cellsByIso[dc.iso] = codeKey;
      codeSet.add(codeKey);
      nonEmptyCount += 1;
    }

    if (nonEmptyCount === 0) continue;

    const match = matchMemberName(rawName, members);
    rows.push({
      rowKey: `r_${r}_${normN.replace(/\s+/g, '_').slice(0, 24)}`,
      rawName: rawName.slice(0, 80),
      matchedMemberId: match.matchedMemberId,
      confidence: match.confidence,
      cellsByIso,
      nonEmptyCount,
    });
  }

  const uniqueCodes = Array.from(codeSet).sort((a, b) => a.localeCompare(b, 'es'));
  const codeToShiftId: Record<string, string | null> = {};
  uniqueCodes.forEach(code => {
    codeToShiftId[code] = autoMatchShiftCode(code, shiftTypes);
  });

  if (rows.length === 0) {
    warnings.push('No se encontraron filas de técnicos con turnos asignados en esta hoja.');
  }
  const unknownCodes = uniqueCodes.filter(c => !codeToShiftId[c]);
  if (unknownCodes.length > 0) {
    warnings.push(
      `Hay ${unknownCodes.length} código(s) sin reconocer: ${unknownCodes.join(', ')}. Puedes asignarlos abajo antes de importar.`
    );
  }

  return {
    sheetName,
    detectedYear,
    detectedMonth0,
    detectedFromHeader,
    headerRowIndex: bestRowIdx,
    nameColIndex,
    dayColumns: dayColSet,
    rows,
    uniqueCodes,
    codeToShiftId,
    warnings,
  };
}

export function findBestInitialSheet(
  workbook: XLSX.WorkBook,
  sheetNames: string[],
  fallbackYear: number,
  fallbackMonth0: number,
  members: TeamMember[],
  shiftTypes: ShiftType[]
): string {
  for (const name of sheetNames) {
    const parsed = parseScheduleSheet({
      workbook,
      sheetName: name,
      fallbackYear,
      fallbackMonth0,
      members,
      shiftTypes,
    });
    if (parsed.rows.length > 0 && parsed.dayColumns.length >= 5) {
      return name;
    }
  }
  return sheetNames[0] || '';
}

function hexToArgb(hex: string): string {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) {
    return `FF${clean.toUpperCase()}`;
  }
  return 'FF006356';
}

export async function downloadScheduleExcelTemplate(params: {
  team: Team;
  year: number;
  month0: number;
  members: TeamMember[];
  shiftTypes: ShiftType[];
}): Promise<void> {
  const { team, year, month0, members, shiftTypes } = params;
  const wb = new ExcelJS.Workbook();
  const monthName = FULL_MONTHS[month0] || `Mes ${month0 + 1}`;
  const sheetTitle = `${monthName} ${year}`.slice(0, 31);
  const ws = wb.addWorksheet(sheetTitle);

  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const sortedMembers = sortTeamMembers(members.filter(m => m.active));
  const activeShifts = shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder);

  // Title row
  ws.getCell(1, 1).value = `Cuadrante ${monthName} ${year} · ${team.name}`;
  ws.getCell(1, 1).font = { bold: true, size: 13, color: { argb: 'FF004D43' } };
  ws.getCell(2, 1).value = 'Rellena cada celda con el código corto del turno (ver leyenda debajo).';
  ws.getCell(2, 1).font = { italic: true, size: 10, color: { argb: 'FF64748B' } };

  // Header rows (row 3: weekday, row 4: day number)
  ws.getCell(3, 1).value = '';
  ws.getCell(4, 1).value = 'Persona';
  ws.getCell(4, 1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getCell(4, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF006356' } };
  ws.getCell(4, 1).alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getColumn(1).width = 28;

  for (let d = 1; d <= daysInMonth; d++) {
    const col = d + 1;
    const iso = `${year}-${String(month0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dt = parseIsoDate(iso);
    const dIdx = (dt.getDay() + 6) % 7;
    const isWeekend = dIdx >= 5;
    const bgArgb = isWeekend ? 'FF004D43' : 'FF006356';

    const wkCell = ws.getCell(3, col);
    wkCell.value = DAYS[dIdx].short.slice(0, 2);
    wkCell.font = { size: 9, bold: true, color: { argb: isWeekend ? 'FFF4D26A' : 'FFD1FAE5' } };
    wkCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    wkCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const dayCell = ws.getCell(4, col);
    dayCell.value = d;
    dayCell.font = { bold: true, color: { argb: isWeekend ? 'FFF4D26A' : 'FFFFFFFF' } };
    dayCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    dayCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getColumn(col).width = 6;
  }

  // Member rows
  const memberList = sortedMembers.length > 0 ? sortedMembers : [{ id: '', name: 'Ejemplo Técnico', role: '' } as TeamMember];
  memberList.forEach((m, idx) => {
    const r = 5 + idx;
    const nameCell = ws.getCell(r, 1);
    nameCell.value = m.name;
    nameCell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
    nameCell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
    for (let d = 1; d <= daysInMonth; d++) {
      const cell = ws.getCell(r, d + 1);
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = nameCell.border;
    }
  });

  // Legend below
  const legendStart = 5 + memberList.length + 2;
  ws.getCell(legendStart, 1).value = 'Leyenda de códigos';
  ws.getCell(legendStart, 1).font = { bold: true, size: 10, color: { argb: 'FF006356' } };
  activeShifts.forEach((sh, i) => {
    const r = legendStart + 1 + i;
    const vis = getShiftVisualStyle(sh);
    const codeCell = ws.getCell(r, 1);
    codeCell.value = `${sh.code} — ${sh.name}${isAbsenceShift(sh) ? '' : ` (${sh.startTime}–${sh.endTime})`}`;
    codeCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hexToArgb(vis.bg) } };
    codeCell.font = { bold: true, size: 9, color: { argb: hexToArgb(vis.text) } };
    codeCell.border = {
      top: { style: 'thin', color: { argb: hexToArgb(vis.border) } },
      bottom: { style: 'thin', color: { argb: hexToArgb(vis.border) } },
      left: { style: 'thin', color: { argb: hexToArgb(vis.border) } },
      right: { style: 'thin', color: { argb: hexToArgb(vis.border) } },
    };
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `plantilla_turnos_${monthName.toLowerCase()}_${year}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
