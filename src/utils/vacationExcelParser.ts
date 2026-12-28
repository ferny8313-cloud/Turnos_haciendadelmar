import * as XLSX from 'xlsx';
import { AnnualVacationPlan, ShiftType, TeamMember } from '../types';
import { FULL_MONTHS, isAbsenceShift, MONTHS, normalizeCodeKey, sortTeamMembers } from './dateAndShift';

export interface ParsedExcelMemberDraft {
  rawKey: string;
  rawName: string;
  rawEmpNo?: string;
  matchedMemberId: string | null;
  confidence: 'exact' | 'fuzzy' | 'none';
  days: Record<string, string>; // YYYY-MM-DD -> shiftTypeId
}

export interface ParsedExcelWorkbookResult {
  fileName: string;
  detectedYear: number;
  yearsFound: Array<{ year: number; days: number }>;
  detectedFormat: 'calendar' | 'ranges' | 'mixed';
  sheetsRead: string[];
  rows: ParsedExcelMemberDraft[];
  totalDaysParsed: number;
  warnings: string[];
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

function toIsoDateYmd(year: number, month1: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return null;
  if (!Number.isInteger(month1) || month1 < 1 || month1 > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const dt = new Date(year, month1 - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month1 - 1 || dt.getDate() !== day) {
    return null;
  }
  return `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

const MONTH_ALIASES: Array<{ month1: number; keys: string[] }> = [
  { month1: 1, keys: ['enero', 'ene', 'january', 'jan'] },
  { month1: 2, keys: ['febrero', 'feb', 'february'] },
  { month1: 3, keys: ['marzo', 'mar', 'march'] },
  { month1: 4, keys: ['abril', 'abr', 'april', 'apr'] },
  { month1: 5, keys: ['mayo', 'may'] },
  { month1: 6, keys: ['junio', 'jun', 'june'] },
  { month1: 7, keys: ['julio', 'jul', 'july'] },
  { month1: 8, keys: ['agosto', 'ago', 'august', 'aug'] },
  { month1: 9, keys: ['septiembre', 'setiembre', 'sep', 'sept', 'september'] },
  { month1: 10, keys: ['octubre', 'oct', 'october'] },
  { month1: 11, keys: ['noviembre', 'nov', 'november'] },
  { month1: 12, keys: ['diciembre', 'dic', 'december', 'dec'] },
];

function detectMonthFromText(text: unknown): number | null {
  const n = normText(text);
  if (!n) return null;
  const tokens = n.split(' ').filter(Boolean);
  for (const item of MONTH_ALIASES) {
    for (const k of item.keys) {
      if (tokens.includes(k) || (k.length >= 4 && n.includes(k))) {
        return item.month1;
      }
    }
  }
  return null;
}

/**
 * Recognizes month-year labels such as:
 * - "ene-27", "feb-27", "may-26", "abr/27", "enero 2027"
 * - Excel Date objects (e.g. 2027-01-01 formatted as mmm-yy)
 * - Excel numeric serials (>30000)
 */
function parseMonthYearHeaderCell(cell: unknown): { month1: number; year?: number; isDateObj?: boolean } | null {
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    const y = cell.getFullYear();
    const m = cell.getMonth() + 1;
    if (y >= 2020 && y <= 2040) {
      return { month1: m, year: y, isDateObj: true };
    }
  }
  if (typeof cell === 'number' && Number.isFinite(cell) && cell > 30000 && cell < 80000) {
    const parsed = XLSX.SSF.parse_date_code(cell);
    if (parsed && parsed.y >= 2020 && parsed.y <= 2040 && parsed.m >= 1 && parsed.m <= 12) {
      return { month1: parsed.m, year: parsed.y, isDateObj: true };
    }
  }
  const s = String(cell ?? '').trim();
  if (!s) return null;

  const month1 = detectMonthFromText(s);
  if (month1) {
    const y4 = s.match(/\b(202[0-9]|203[0-9])\b/);
    if (y4) {
      return { month1, year: Number(y4[1]) };
    }
    // Match "ene-27", "may-26", "jul 26", "ene/27"
    const y2 = s.match(/^[a-záéíóúñ]{3,12}[\s\-\/.]+([23][0-9])$/i);
    if (y2) {
      return { month1, year: 2000 + Number(y2[1]) };
    }
    // Pure month name without year ("ENERO", "Febrero")
    const onlyMonthTokens = normText(s).split(' ').filter(Boolean);
    if (onlyMonthTokens.length === 1) {
      return { month1 };
    }
  }
  // Numeric "01/2027" or "2027-01"
  const numMY = s.match(/^(\d{1,2})[-\/.](202[0-9]|203[0-9])$/);
  if (numMY && Number(numMY[1]) >= 1 && Number(numMY[1]) <= 12) {
    return { month1: Number(numMY[1]), year: Number(numMY[2]) };
  }
  return null;
}

function parseExcelDateCell(val: unknown, fallbackYear: number): string | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = val.getMonth() + 1;
    const d = val.getDate();
    return toIsoDateYmd(y, m, d);
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 30000 && val < 80000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return toIsoDateYmd(parsed.y, parsed.m, parsed.d);
    }
  }
  const s = String(val ?? '').trim();
  if (!s) return null;

  // Guard: "ene-27", "may-26" is Month+Year, NOT Day 27/26!
  if (/^[a-záéíóúñ]{3,12}[\s\-\/.]+([23][0-9])$/i.test(s)) {
    return null;
  }

  // YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:\s.*)?$/);
  if (m) {
    return toIsoDateYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY or YY
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})(?:\s.*)?$/);
  if (m) {
    let yr = Number(m[3]);
    if (yr < 100) yr += 2000;
    return toIsoDateYmd(yr, Number(m[2]), Number(m[1]));
  }
  // DD/MM or DD-MM or DD.MM using fallbackYear
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})$/);
  if (m) {
    return toIsoDateYmd(fallbackYear, Number(m[2]), Number(m[1]));
  }
  // "12 de julio", "12-jul", "12 jul 2027"
  const monthNum = detectMonthFromText(s);
  if (monthNum) {
    const dayMatches = s.match(/\b(\d{1,2})\b/g);
    const yearM = s.match(/\b(20\d{2})\b/);
    if (dayMatches && dayMatches.length > 0) {
      const candidateDay = Number(dayMatches[0]);
      return toIsoDateYmd(yearM ? Number(yearM[1]) : fallbackYear, monthNum, candidateDay);
    }
  }
  return null;
}

function parseDateRangeFromSingleCell(val: unknown, fallbackYear: number): { startIso: string; endIso: string } | null {
  const s = String(val ?? '').trim();
  if (!s) return null;
  const single = parseExcelDateCell(s, fallbackYear);
  if (single) return { startIso: single, endIso: single };

  const tokens = s.match(/\d{1,4}[-\/.]\d{1,2}(?:[-\/.]\d{2,4})?/g);
  if (tokens && tokens.length >= 2) {
    const a = parseExcelDateCell(tokens[0], fallbackYear);
    const b = parseExcelDateCell(tokens[1], fallbackYear);
    if (a && b) {
      return a <= b ? { startIso: a, endIso: b } : { startIso: b, endIso: a };
    }
  }
  return null;
}

function parseSimpleDayNumberCell(cell: unknown): number | null {
  if (typeof cell === 'number' && Number.isInteger(cell) && cell >= 1 && cell <= 31) {
    return cell;
  }
  const s = String(cell ?? '').trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    if (n >= 1 && n <= 31) return n;
  }
  const mPrefix = s.match(/^(?:[dlmjvsDLMMJVS]{1,3}|lun|mar|mie|jue|vie|sab|dom)[\s.\-]*(\d{1,2})$/i);
  if (mPrefix) {
    const n = Number(mPrefix[1]);
    if (n >= 1 && n <= 31) return n;
  }
  const mSuffix = s.match(/^(\d{1,2})[\s.\-]*(?:[dlmjvsDLMMJVS]{1,3}|lun|mar|mie|jue|vie|sab|dom)$/i);
  if (mSuffix) {
    const n = Number(mSuffix[1]);
    if (n >= 1 && n <= 31) return n;
  }
  return null;
}

function parseDayNumberHeaderCell(cell: unknown, fallbackYear: number): {
  iso?: string;
  dayNum?: number;
  explicitMonth?: number;
} {
  const simple = parseSimpleDayNumberCell(cell);
  if (simple !== null) {
    return { dayNum: simple };
  }
  const fullIso = parseExcelDateCell(cell, fallbackYear);
  if (fullIso) {
    return {
      iso: fullIso,
      dayNum: Number(fullIso.slice(8, 10)),
      explicitMonth: Number(fullIso.slice(5, 7)),
    };
  }
  return {};
}

function parseDurationDaysCell(rawCell: unknown): number | null {
  const s = normText(rawCell);
  if (!s) return null;
  // Matches "7 dias", "7 dia", "7d", "15 dias"
  const m = s.match(/^(\d{1,2})\s*(?:dias?|d)$/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 45) return n;
  }
  return null;
}

function buildAbsenceShiftResolver(shiftTypes: ShiftType[], defaultAbsenceShiftId: string) {
  const absenceShifts = shiftTypes.filter(s => s.active && isAbsenceShift(s));
  const workShifts = shiftTypes.filter(s => s.active && !isAbsenceShift(s));

  const workCodes = new Set(workShifts.map(s => normalizeCodeKey(s.code)));
  ['M', 'M81', 'M82', 'M83', 'T', 'T81', 'T82', 'MT', 'M6', 'G', 'N', 'D', 'L'].forEach(c =>
    workCodes.add(c)
  );

  const byCode = new Map<string, ShiftType>();
  absenceShifts.forEach(s => {
    const k = normalizeCodeKey(s.code);
    if (k && k !== 'D' && k !== 'L') byCode.set(k, s);
  });

  const vacShift =
    absenceShifts.find(s => s.id === defaultAbsenceShiftId) ||
    absenceShifts.find(s => s.id === 'estado_vacaciones' || normalizeCodeKey(s.code) === 'V') ||
    absenceShifts[0] ||
    null;

  const findByKeys = (keys: string[]) =>
    keys.map(k => byCode.get(k)).find(Boolean) ||
    absenceShifts.find(s => keys.some(k => normText(s.name).includes(k.toLowerCase())));

  const itShift = findByKeys(['IT', 'ENF', 'BAJA MEDICA', 'MEDICA']);
  const beShift = findByKeys(['BE', 'BAJA EMPRESA']);
  const pShift = findByKeys(['P', 'PERMISO']);
  const apShift = findByKeys(['AP', 'ASUNTOS']);
  const sfdShift = findByKeys(['SDF', 'SFD', 'DISCONTINUO']);
  const ertShift = findByKeys(['ERT', 'ERTE']);
  const lsShift = findByKeys(['LS', 'LIBERADO']);
  const cShift = findByKeys(['C', 'CURSO', 'FORMACION']);
  const fShift = findByKeys(['F', 'FESTIVO']);

  const isWorkCode = (rawCell: unknown): boolean => {
    const upper = normalizeCodeKey(String(rawCell ?? '').trim());
    return Boolean(upper && workCodes.has(upper));
  };

  const resolve = (rawCell: unknown, sheetLooksPureVacation: boolean): ShiftType | null => {
    const rawStr = String(rawCell ?? '').trim();
    if (!rawStr) return null;
    const upper = normalizeCodeKey(rawStr);
    const low = normText(rawStr);

    if (workCodes.has(upper)) return null;
    if (upper === 'D' || upper === 'L' || low === 'descanso' || low === 'libre') return null;

    if (byCode.has(upper)) return byCode.get(upper)!;

    // "7 DIAS" / "15 DIAS" -> Vacation block
    if (parseDurationDaysCell(rawStr) !== null) {
      return vacShift;
    }

    // Vacation variations: V, V1, V2, V3, VA, VAC, VAC., VACACIONES, V-1
    if (
      upper === 'V' ||
      upper === 'VA' ||
      upper === 'VAC' ||
      upper === 'VACACIONES' ||
      /^V[1-9]$/.test(upper) ||
      /^V[._\-\/*][A-Z0-9]*$/.test(rawStr.trim().toUpperCase()) ||
      low.includes('vacacion')
    ) {
      return vacShift;
    }

    if (upper === 'BAJA' || upper === 'BM' || low.includes('baja medica') || upper === 'IT') {
      return itShift || vacShift;
    }
    if (upper === 'BE' || low.includes('baja empresa')) return beShift || itShift || vacShift;
    if (upper === 'AP' || low.includes('asuntos propios') || low.includes('asuntos')) {
      return apShift || null;
    }
    if (upper === 'PERMISO' || upper === 'PR' || upper === 'P' || low.includes('permiso')) {
      return pShift || null;
    }
    if (upper === 'SDF' || upper === 'SFD' || upper === 'FD' || low.includes('fijo discontinuo')) {
      return sfdShift || null;
    }
    if (upper === 'ERTE' || upper === 'ERT' || low.includes('erte')) return ertShift || null;
    if (upper === 'LS' || low.includes('liberado')) return lsShift || null;
    if (upper === 'CURSO' || low.includes('formacion')) return cShift || null;
    if (upper === 'FESTIVO') return fShift || null;

    if (
      upper === 'X' ||
      upper === 'SI' ||
      upper === 'OK' ||
      upper === '*' ||
      (sheetLooksPureVacation && (upper === '1' || upper === 'V1' || upper === 'VD' || upper === '8'))
    ) {
      return vacShift;
    }

    return null;
  };

  return { resolve, isWorkCode };
}

function matchTeamMember(
  rawName: string,
  rawEmpNo: string | undefined,
  members: TeamMember[]
): { memberId: string | null; confidence: 'exact' | 'fuzzy' | 'none' } {
  const empClean = String(rawEmpNo || '').replace(/\D+/g, '');
  if (empClean.length >= 3) {
    const byEmp = members.find(m => String(m.employeeNumber || '').replace(/\D+/g, '') === empClean);
    if (byEmp) return { memberId: byEmp.id, confidence: 'exact' };
  }

  // Flip "Apellidos, Nombre" -> "Nombre Apellidos"
  const commaParts = rawName.split(',').map(p => normText(p)).filter(Boolean);
  const candidateStrings = [normText(rawName)];
  if (commaParts.length === 2) {
    candidateStrings.push(`${commaParts[1]} ${commaParts[0]}`);
  }

  const ignoreTokens = new Set(['fd', 'de', 'la', 'del', 'el', 'sstt', 'piscina']);
  const tokenize = (s: string) =>
    normText(s)
      .split(' ')
      .filter(t => t.length >= 2 && !ignoreTokens.has(t));

  for (const cand of candidateStrings) {
    if (!cand) continue;
    const exact = members.find(m => normText(m.name) === cand);
    if (exact) return { memberId: exact.id, confidence: 'exact' };
  }

  const rawTokens = new Set(candidateStrings.flatMap(tokenize));
  if (rawTokens.size === 0) return { memberId: null, confidence: 'none' };

  let bestMember: TeamMember | null = null;
  let bestScore = 0;

  members.forEach(m => {
    const mTokens = tokenize(m.name);
    if (mTokens.length === 0) return;
    let hits = 0;
    mTokens.forEach(mt => {
      if (rawTokens.has(mt)) hits += 1;
      else if (mt.length >= 4 && Array.from(rawTokens).some(rt => rt.startsWith(mt) || mt.startsWith(rt))) {
        hits += 0.8;
      }
    });
    const ratio = hits / Math.max(mTokens.length, 1);
    const reverseRatio = hits / Math.max(rawTokens.size, 1);
    const score = ratio * 0.6 + reverseRatio * 0.4;
    if (hits >= 1 && score > bestScore) {
      bestScore = score;
      bestMember = m;
    }
  });

  if (bestMember && bestScore >= 0.45) {
    return { memberId: (bestMember as TeamMember).id, confidence: 'fuzzy' };
  }
  return { memberId: null, confidence: 'none' };
}

function isLikelyPersonLabel(val: unknown): boolean {
  const s = String(val ?? '').trim();
  if (!s || s.length < 3 || s.length > 75) return false;
  if (/^\d+$/.test(s)) return false;
  const n = normText(s);
  const skip = [
    'nombre',
    'apellidos',
    'trabajador',
    'empleado',
    'operario',
    'persona',
    'personal',
    'categoria',
    'puesto',
    'cargo',
    'seccion',
    'total',
    'suma',
    'promedio',
    'media',
    'plantilla',
    'vacaciones',
    'descanso',
    'liberados',
    'baja',
    'turno',
    'observaciones',
    'departamento',
    'hotel',
    'fecha',
    'codigo',
    'responsables',
    'piscina',
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ];
  if (skip.some(k => n === k || n.startsWith(`${k} `))) return false;
  return /[a-zA-Z]/.test(s);
}

function extractNameAndEmpFromLeftCols(row: unknown[], maxCol: number): { rawName: string; rawEmp: string } {
  const nameParts: string[] = [];
  let rawEmp = '';
  const limit = Math.max(1, maxCol);
  for (let c = 0; c < limit; c++) {
    const val = String(row[c] ?? '').trim();
    if (!val) continue;
    if (/^\d{3,10}$/.test(val) && !rawEmp) {
      rawEmp = val;
    } else if (isLikelyPersonLabel(val)) {
      nameParts.push(val);
    }
  }
  const combined = nameParts.length >= 2 ? nameParts.slice(0, 2).join(' ') : nameParts[0] || '';
  return { rawName: combined, rawEmp };
}

export function parseVacationExcelFile(
  buffer: ArrayBuffer,
  fileName: string,
  teamMembers: TeamMember[],
  shiftTypes: ShiftType[],
  fallbackYear: number,
  defaultAbsenceShiftId = 'estado_vacaciones'
): ParsedExcelWorkbookResult {
  if (buffer.byteLength > 15 * 1024 * 1024) {
    throw new Error('El archivo Excel supera el límite de seguridad de 15 MB.');
  }
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, bookSheets: false, sheetRows: 2000 });
  if (wb.SheetNames.length > 24) {
    throw new Error('El archivo Excel contiene demasiadas hojas (máximo 24).');
  }
  const sortedMembers = sortTeamMembers(teamMembers);
  const { resolve: resolveAbsence, isWorkCode } = buildAbsenceShiftResolver(shiftTypes, defaultAbsenceShiftId);
  const warnings: string[] = [];

  // Infer dominant year from filename, sheet names, and month-year headers (including "ene-27", "may-26")
  const fnYearMatch = fileName.match(/\b(202[0-9]|203[0-9])\b/);
  let detectedYear = fnYearMatch ? Number(fnYearMatch[1]) : fallbackYear;

  const yearVotes = new Map<number, number>();
  wb.SheetNames.forEach(sName => {
    const sm = sName.match(/\b(202[0-9]|203[0-9])\b/);
    if (sm) yearVotes.set(Number(sm[1]), (yearVotes.get(Number(sm[1])) || 0) + 10);
    const sheet = wb.Sheets[sName];
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' }) as unknown[][];
    for (let r = 0; r < Math.min(120, grid.length); r++) {
      for (let c = 0; c < Math.min(40, (grid[r] || []).length); c++) {
        const cell = grid[r][c];
        const my = parseMonthYearHeaderCell(cell);
        if (my?.year) {
          yearVotes.set(my.year, (yearVotes.get(my.year) || 0) + 3);
          continue;
        }
        if (c < 10) {
          const m4 = String(cell ?? '').match(/\b(202[0-9]|203[0-9])\b/);
          if (m4) yearVotes.set(Number(m4[1]), (yearVotes.get(Number(m4[1])) || 0) + 1);
        }
      }
    }
  });
  if (yearVotes.size > 0) {
    detectedYear = Array.from(yearVotes.entries()).sort((a, b) => b[1] - a[1])[0][0];
  }

  const draftsByKey = new Map<string, ParsedExcelMemberDraft>();
  const upsertDraft = (rawName: string, rawEmpNo: string | undefined, iso: string, shiftId: string) => {
    const cleanName = rawName.trim();
    const match = matchTeamMember(cleanName, rawEmpNo, sortedMembers);
    const key = match.memberId ? `mem::${match.memberId}` : `raw::${normText(cleanName)}`;
    if (!draftsByKey.has(key)) {
      draftsByKey.set(key, {
        rawKey: key,
        rawName: cleanName,
        rawEmpNo,
        matchedMemberId: match.memberId,
        confidence: match.confidence,
        days: {},
      });
    }
    const d = draftsByKey.get(key)!;
    d.days[iso] = shiftId;
  };

  let usedRanges = false;
  let usedCalendar = false;
  const sheetsRead: string[] = [];

  wb.SheetNames.forEach(sheetName => {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) return;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' }) as unknown[][];
    if (grid.length < 2) return;

    // Expand horizontal merged cells so merged vacation spans ("V" or "7 DIAS") cover all merged columns
    const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> =
      (sheet['!merges'] as Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>) || [];
    merges.forEach(mg => {
      if (mg.s.r === mg.e.r && mg.e.c > mg.s.c && mg.s.r < grid.length) {
        const row = grid[mg.s.r];
        if (!row) return;
        const val = row[mg.s.c];
        if (val !== undefined && val !== '') {
          for (let c = mg.s.c + 1; c <= mg.e.c; c++) {
            if (row[c] === undefined || row[c] === '') {
              row[c] = val;
            }
          }
        }
      }
    });

    // Detect if the sheet contains work shifts (M, T, N, M81, M82...)
    let workCodesInSheet = 0;
    for (let r = 0; r < Math.min(grid.length, 250); r++) {
      const row = grid[r] || [];
      for (let c = 0; c < Math.min(row.length, 400); c++) {
        if (isWorkCode(row[c])) workCodesInSheet += 1;
        if (workCodesInSheet >= 5) break;
      }
      if (workCodesInSheet >= 5) break;
    }

    const sheetNorm = normText(sheetName);
    const sheetLooksPureVacation =
      sheetNorm.includes('vac') ||
      sheetNorm.includes('ausenc') ||
      normText(fileName).includes('vac') ||
      workCodesInSheet < 3;
    const sheetMonth = detectMonthFromText(sheetName);

    // ------------------------------------------------------------------
    // TRY 1: Range table ("Nombre / Apellidos | Inicio / Desde | Fin / Hasta | Tipo")
    // ------------------------------------------------------------------
    let rangeHeaderIdx = -1;
    let colName = -1;
    let colLastName = -1;
    let colEmp = -1;
    let colStart = -1;
    let colEnd = -1;
    let colType = -1;

    for (let r = 0; r < Math.min(30, grid.length); r++) {
      const row = grid[r] || [];
      let cN = -1;
      let cLN = -1;
      let cE = -1;
      let cS = -1;
      let cF = -1;
      let cT = -1;
      row.forEach((cell, cIdx) => {
        const h = normText(cell);
        if (!h) return;
        if (cE === -1 && (h.includes('num empleado') || h.includes('n empleado') || h === 'codigo empleado' || h === 'matricula')) {
          cE = cIdx;
        } else if (cLN === -1 && h === 'apellidos') {
          cLN = cIdx;
        } else if (
          cN === -1 &&
          (h.includes('nombre') ||
            h.includes('trabajador') ||
            h.includes('empleado') ||
            h.includes('operario') ||
            h.includes('personal') ||
            h.includes('persona') ||
            h.includes('tecnico') ||
            h.includes('titular'))
        ) {
          cN = cIdx;
        } else if (
          cS === -1 &&
          (h.includes('inicio') ||
            h.includes('desde') ||
            h === 'del' ||
            h.startsWith('del ') ||
            h === 'fecha' ||
            h === 'fechas' ||
            h.includes('primer dia') ||
            h === 'salida' ||
            h.includes('f inicio'))
        ) {
          cS = cIdx;
        } else if (
          cF === -1 &&
          (h.includes('fin') ||
            h.includes('hasta') ||
            h === 'al' ||
            h.startsWith('al ') ||
            h.includes('termino') ||
            h.includes('ultimo dia') ||
            h === 'regreso' ||
            h.includes('f fin'))
        ) {
          cF = cIdx;
        } else if (
          cT === -1 &&
          (h.includes('tipo') ||
            h.includes('motivo') ||
            h.includes('ausencia') ||
            h.includes('concepto') ||
            h.includes('permiso') ||
            h === 'cod' ||
            h === 'codigo')
        ) {
          cT = cIdx;
        }
      });
      if ((cN !== -1 || cLN !== -1 || cE !== -1) && cS !== -1) {
        rangeHeaderIdx = r;
        colName = cN;
        colLastName = cLN;
        colEmp = cE;
        colStart = cS;
        colEnd = cF;
        colType = cT;
        break;
      }
    }

    if (rangeHeaderIdx !== -1) {
      usedRanges = true;
      sheetsRead.push(sheetName);
      for (let r = rangeHeaderIdx + 1; r < grid.length; r++) {
        const row = grid[r] || [];
        const nPart = colName !== -1 ? String(row[colName] ?? '').trim() : '';
        const lnPart = colLastName !== -1 ? String(row[colLastName] ?? '').trim() : '';
        const rawName = [nPart, lnPart].filter(Boolean).join(' ').trim();
        const rawEmp = colEmp !== -1 ? String(row[colEmp] ?? '').trim() : '';
        if (!rawName && !rawEmp) continue;

        let startIso = parseExcelDateCell(row[colStart], detectedYear);
        let endIso = colEnd !== -1 ? parseExcelDateCell(row[colEnd], detectedYear) : null;
        if (!startIso) {
          const rangeCell = parseDateRangeFromSingleCell(row[colStart], detectedYear);
          if (rangeCell) {
            startIso = rangeCell.startIso;
            if (!endIso) endIso = rangeCell.endIso;
          }
        }
        if (!startIso) continue;
        const effectiveEnd = endIso && endIso >= startIso ? endIso : startIso;

        const typeCell = colType !== -1 ? row[colType] : 'V';
        const resolvedShift = resolveAbsence(typeCell, true) || resolveAbsence('V', true);
        if (!resolvedShift) continue;

        let cur = startIso;
        let guard = 0;
        while (cur <= effectiveEnd && guard < 366) {
          upsertDraft(rawName || `Emp ${rawEmp}`, rawEmp || undefined, cur, resolvedShift.id);
          cur = addDaysIso(cur, 1);
          guard += 1;
        }
      }
      return;
    }

    // ------------------------------------------------------------------
    // TRY 2: Horizontal Calendar / Matrix sheet
    // Supports stacked monthly blocks (e.g. "ene-27 | 1..31", "feb-27 | 1..31", "may-26 | 1..31")
    // AND continuous multi-month annual horizontal sheets
    // ------------------------------------------------------------------
    const headerBlocks: Array<{ headerRow: number; dateCols: Array<{ col: number; iso: string }> }> = [];

    for (let r = 0; r < grid.length; r++) {
      const row = grid[r] || [];
      if (row.length < 7) continue;

      // Count plain day numbers 1..31 in this row (helps disambiguate col 0 Date formatted as "ene-27")
      let plainDayNumCount = 0;
      let firstPlainDayCol = -1;
      for (let c = 0; c < row.length; c++) {
        if (parseSimpleDayNumberCell(row[c]) !== null) {
          plainDayNumCount += 1;
          if (firstPlainDayCol === -1) firstPlainDayCol = c;
        }
      }

      // Check left-hand Month+Year label (e.g. col 0 says "ene-27", "may-26", or Excel Date 2027-01-01 formatted mmm-yy)
      let rowBlockMonth: number | null = null;
      let rowBlockYear: number | null = null;
      const leftBound = firstPlainDayCol > 0 ? firstPlainDayCol : 1;
      if (plainDayNumCount >= 7 && firstPlainDayCol >= 1) {
        for (let c = 0; c < leftBound; c++) {
          const my = parseMonthYearHeaderCell(row[c]);
          if (my) {
            rowBlockMonth = my.month1;
            if (my.year) rowBlockYear = my.year;
          }
        }
      }

      // Build column month/year map from up to 4 rows above r AND row left label
      const colMonthMap = new Map<number, number>();
      let runningMonth: number | null = rowBlockMonth || sheetMonth;
      const maxCols = Math.max(row.length, ...(grid.slice(Math.max(0, r - 4), r + 1).map(x => (x || []).length)));

      for (let c = 0; c < maxCols; c++) {
        let explicitM: number | null = null;
        if (c < leftBound) {
          const mySelf = parseMonthYearHeaderCell(row[c]);
          if (mySelf) explicitM = mySelf.month1;
        }
        if (!explicitM) {
          for (let rr = Math.max(0, r - 4); rr < r; rr++) {
            const myAbove = parseMonthYearHeaderCell(grid[rr]?.[c]);
            if (myAbove) {
              explicitM = myAbove.month1;
              if (!rowBlockYear && myAbove.year) rowBlockYear = myAbove.year;
              break;
            }
          }
        }
        if (explicitM) runningMonth = explicitM;
        if (runningMonth) colMonthMap.set(c, runningMonth);
      }

      const effectiveBlockYear = rowBlockYear || detectedYear;
      const dateCols: Array<{ col: number; iso: string }> = [];
      let inferredMonth = rowBlockMonth || sheetMonth || colMonthMap.get(0) || 1;
      let prevDayNum = 0;

      const startScanCol = rowBlockMonth !== null && firstPlainDayCol >= 1 ? firstPlainDayCol : 0;
      for (let c = startScanCol; c < row.length; c++) {
        const parsed = parseDayNumberHeaderCell(row[c], effectiveBlockYear);
        if (parsed.iso) {
          dateCols.push({ col: c, iso: parsed.iso });
          inferredMonth = parsed.explicitMonth || inferredMonth;
          prevDayNum = parsed.dayNum || prevDayNum;
          continue;
        }
        if (parsed.dayNum) {
          let mForCol = colMonthMap.get(c);
          if (!mForCol) {
            if (prevDayNum >= 25 && parsed.dayNum === 1 && inferredMonth < 12) {
              inferredMonth += 1;
            }
            mForCol = inferredMonth;
          }
          const iso = toIsoDateYmd(effectiveBlockYear, mForCol, parsed.dayNum);
          if (iso) {
            dateCols.push({ col: c, iso });
            prevDayNum = parsed.dayNum;
          }
        }
      }

      if (dateCols.length >= 7) {
        headerBlocks.push({ headerRow: r, dateCols });
      }
    }

    if (headerBlocks.length > 0) {
      usedCalendar = true;
      sheetsRead.push(sheetName);
      for (let b = 0; b < headerBlocks.length; b++) {
        const { headerRow, dateCols } = headerBlocks[b];
        const nextHeaderRow = b + 1 < headerBlocks.length ? headerBlocks[b + 1].headerRow : grid.length;
        const firstDateCol = dateCols[0].col;

        for (let r = headerRow + 1; r < nextHeaderRow; r++) {
          const row = grid[r] || [];
          const { rawName, rawEmp } = extractNameAndEmpFromLeftCols(row, firstDateCol);
          if (!rawName && !rawEmp) continue;

          for (let idx = 0; idx < dateCols.length; idx++) {
            const { col, iso } = dateCols[idx];
            const cellVal = row[col];
            const sh = resolveAbsence(cellVal, sheetLooksPureVacation);
            if (!sh) continue;

            const memberLabel = rawName || `Emp ${rawEmp}`;
            const durationDays = parseDurationDaysCell(cellVal);
            if (durationDays && durationDays > 1) {
              // e.g. "7 DIAS" -> mark this day + next (durationDays - 1) consecutive empty days
              upsertDraft(memberLabel, rawEmp || undefined, iso, sh.id);
              for (let k = 1; k < durationDays; k++) {
                const nextDateCol = dateCols[idx + k];
                if (nextDateCol) {
                  const nextVal = String(row[nextDateCol.col] ?? '').trim();
                  if (!nextVal) {
                    upsertDraft(memberLabel, rawEmp || undefined, nextDateCol.iso, sh.id);
                  } else {
                    break;
                  }
                } else {
                  upsertDraft(memberLabel, rawEmp || undefined, addDaysIso(iso, k), sh.id);
                }
              }
            } else {
              upsertDraft(memberLabel, rawEmp || undefined, iso, sh.id);
            }
          }
        }
      }
      return;
    }

    // ------------------------------------------------------------------
    // TRY 3: Vertical Calendar (Dates down rows in col 0..2, Employees across columns)
    // ------------------------------------------------------------------
    let vHeaderRow = -1;
    let vDateCol = -1;
    let vEmpCols: Array<{ col: number; name: string }> = [];

    for (let r = 0; r < Math.min(20, grid.length); r++) {
      const row = grid[r] || [];
      const empCols: Array<{ col: number; name: string }> = [];
      row.forEach((cell, cIdx) => {
        if (isLikelyPersonLabel(cell)) {
          empCols.push({ col: cIdx, name: String(cell).trim() });
        }
      });
      if (empCols.length >= 2) {
        const maxDateSearchCol = Math.max(2, empCols[0].col);
        for (let dc = 0; dc < maxDateSearchCol; dc++) {
          let dateHits = 0;
          for (let rr = r + 1; rr < Math.min(grid.length, r + 25); rr++) {
            if (parseExcelDateCell(grid[rr]?.[dc], detectedYear)) dateHits += 1;
          }
          if (dateHits >= 5) {
            vHeaderRow = r;
            vDateCol = dc;
            vEmpCols = empCols;
            break;
          }
        }
        if (vHeaderRow !== -1) break;
      }
    }

    if (vHeaderRow !== -1 && vDateCol !== -1 && vEmpCols.length > 0) {
      usedCalendar = true;
      sheetsRead.push(sheetName);
      for (let r = vHeaderRow + 1; r < grid.length; r++) {
        const row = grid[r] || [];
        const iso = parseExcelDateCell(row[vDateCol], detectedYear);
        if (!iso) continue;
        vEmpCols.forEach(({ col, name }) => {
          const sh = resolveAbsence(row[col], sheetLooksPureVacation);
          if (sh) {
            upsertDraft(name, undefined, iso, sh.id);
          }
        });
      }
      return;
    }

    // ------------------------------------------------------------------
    // TRY 4: Compact 12-Month Matrix ("Nombre | Ene | Feb | Mar ... Dic")
    // ------------------------------------------------------------------
    for (let r = 0; r < Math.min(20, grid.length); r++) {
      const row = grid[r] || [];
      const monthCols: Array<{ col: number; month1: number }> = [];
      row.forEach((cell, cIdx) => {
        const m = detectMonthFromText(cell);
        if (m) monthCols.push({ col: cIdx, month1: m });
      });
      if (monthCols.length >= 3) {
        const firstMonthCol = monthCols[0].col;
        usedRanges = true;
        sheetsRead.push(sheetName);
        const defaultVac = resolveAbsence('V', true);
        if (!defaultVac) break;

        for (let rr = r + 1; rr < grid.length; rr++) {
          const dRow = grid[rr] || [];
          const { rawName, rawEmp } = extractNameAndEmpFromLeftCols(dRow, firstMonthCol);
          if (!rawName && !rawEmp) continue;

          monthCols.forEach(({ col, month1 }) => {
            const rawCell = String(dRow[col] ?? '').trim();
            if (!rawCell) return;
            const sh = resolveAbsence(rawCell, false) || defaultVac;
            const parts = rawCell.split(/[;,]+/).map(p => p.trim()).filter(Boolean);
            parts.forEach(part => {
              const rangeM = part.match(/\b(\d{1,2})\s*(?:-|al|a|hasta|–|—)\s*(\d{1,2})\b/i);
              if (rangeM) {
                const d1 = Number(rangeM[1]);
                const d2 = Number(rangeM[2]);
                const lo = Math.min(d1, d2);
                const hi = Math.max(d1, d2);
                for (let d = lo; d <= hi; d++) {
                  const iso = toIsoDateYmd(detectedYear, month1, d);
                  if (iso) upsertDraft(rawName || `Emp ${rawEmp}`, rawEmp || undefined, iso, sh.id);
                }
              } else {
                const singleDates = part.match(/\d{1,2}[-\/.]\d{1,2}(?:[-\/.]\d{2,4})?/g);
                if (singleDates) {
                  singleDates.forEach(tok => {
                    const iso = parseExcelDateCell(tok, detectedYear);
                    if (iso) upsertDraft(rawName || `Emp ${rawEmp}`, rawEmp || undefined, iso, sh.id);
                  });
                } else {
                  const nums = part.match(/\b(\d{1,2})\b/g);
                  if (nums && nums.length <= 10) {
                    nums.forEach(n => {
                      const iso = toIsoDateYmd(detectedYear, month1, Number(n));
                      if (iso) upsertDraft(rawName || `Emp ${rawEmp}`, rawEmp || undefined, iso, sh.id);
                    });
                  }
                }
              }
            });
          });
        }
        return;
      }
    }
  });

  if (sheetsRead.length === 0) {
    warnings.push(
      `No se pudo reconocer la estructura de fechas en las hojas (${wb.SheetNames.join(', ')}). Revisa los 3 formatos compatibles o descarga la plantilla oficial arriba.`
    );
  }

  const rows = Array.from(draftsByKey.values()).filter(r => Object.keys(r.days).length > 0);
  const totalDaysParsed = rows.reduce((acc, r) => acc + Object.keys(r.days).length, 0);

  const yearCountMap = new Map<number, number>();
  rows.forEach(r => {
    Object.keys(r.days).forEach(iso => {
      const y = Number(iso.slice(0, 4));
      if (Number.isFinite(y)) {
        yearCountMap.set(y, (yearCountMap.get(y) || 0) + 1);
      }
    });
  });
  const yearsFound = Array.from(yearCountMap.entries())
    .map(([year, days]) => ({ year, days }))
    .sort((a, b) => b.days - a.days);

  if (yearsFound.length > 0) {
    detectedYear = yearsFound[0].year;
  }

  if (sheetsRead.length > 0 && totalDaysParsed === 0) {
    warnings.push(
      'Se reconocieron las fechas, pero no se detectaron códigos de ausencia (V, VAC, X, IT, P, SDF, "7 DIAS"...) en las celdas. Si alguna celda solo tiene color sin texto, escribe "V" dentro.'
    );
  }

  const unmatchedCount = rows.filter(r => !r.matchedMemberId).length;
  if (unmatchedCount > 0) {
    warnings.push(
      `${unmatchedCount} fila(s) del Excel no coincidieron automáticamente con un nombre del equipo. Puedes asignarlas manualmente en el desplegable antes de guardar.`
    );
  }

  return {
    fileName,
    detectedYear,
    yearsFound,
    detectedFormat: usedRanges && usedCalendar ? 'mixed' : usedRanges ? 'ranges' : 'calendar',
    sheetsRead,
    rows,
    totalDaysParsed,
    warnings,
  };
}

export function downloadVacationExcelTemplate(year: number, teamMembers: TeamMember[]) {
  const wb = XLSX.utils.book_new();
  const sorted = sortTeamMembers(teamMembers.filter(m => m.active));

  const tramosData: unknown[][] = [
    ['PLANIFICACIÓN ANUAL DE VACACIONES Y AUSENCIAS', '', '', '', `AÑO ${year}`],
    ['Nº Empleado', 'Nombre y Apellidos', 'Fecha Inicio (DD/MM/AAAA)', 'Fecha Fin (DD/MM/AAAA)', 'Código (V, IT, P, SDF...)'],
  ];

  sorted.forEach((m, idx) => {
    tramosData.push([
      m.employeeNumber || '',
      m.name,
      idx === 0 ? `01/07/${year}` : '',
      idx === 0 ? `15/07/${year}` : '',
      idx === 0 ? 'V' : '',
    ]);
  });

  const wsTramos = XLSX.utils.aoa_to_sheet(tramosData);
  wsTramos['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 24 }, { wch: 24 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsTramos, `Tramos_${year}`);

  const calHeader: unknown[] = ['Nº Empleado', 'Nombre y Apellidos'];
  for (let d = 1; d <= 31; d++) {
    calHeader.push(`${String(d).padStart(2, '0')}/01/${year}`);
  }
  const calRows: unknown[][] = [
    [`${FULL_MONTHS[0].toUpperCase()} ${year} (Ejemplo matriz diaria: usa V, IT, P, SDF o X)`, ...Array(32).fill('')],
    calHeader,
  ];
  sorted.forEach(m => {
    calRows.push([m.employeeNumber || '', m.name, ...Array(31).fill('')]);
  });
  const wsCal = XLSX.utils.aoa_to_sheet(calRows);
  XLSX.utils.book_append_sheet(wb, wsCal, `Enero_${year}_Ejemplo`);

  XLSX.writeFile(wb, `Plan_Vacaciones_${year}_Plantilla.xlsx`);
}

function buildDepartmentMatrixSheet(
  title: string,
  year: number,
  members: TeamMember[],
  plansByMember: Map<string, AnnualVacationPlan>,
  shiftMap: Map<string, ShiftType>
): XLSX.WorkSheet {
  const yy = String(year).slice(-2);
  const aoa: unknown[][] = [[title, ...Array(31).fill('')]];

  for (let m0 = 0; m0 < 12; m0++) {
    const monthLabel = `${MONTHS[m0]}-${yy}`;
    const headerRow: unknown[] = [monthLabel];
    for (let d = 1; d <= 31; d++) headerRow.push(d);
    aoa.push(headerRow);

    members.forEach(member => {
      const planDays = plansByMember.get(member.id)?.days || {};
      const row: unknown[] = [member.name.toUpperCase()];
      for (let d = 1; d <= 31; d++) {
        const iso = toIsoDateYmd(year, m0 + 1, d);
        if (!iso) {
          row.push('');
          continue;
        }
        const sId = planDays[iso];
        if (!sId) {
          row.push('');
          continue;
        }
        const sh = shiftMap.get(sId);
        row.push(sh?.code || 'V');
      }
      aoa.push(row);
    });
    aoa.push([]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 26 }, ...Array(31).fill({ wch: 4.5 })];
  return ws;
}

export function downloadCombinedVacationExcel(
  year: number,
  teamMembers: TeamMember[],
  shiftTypes: ShiftType[],
  plansForYear: Map<string, AnnualVacationPlan>
) {
  const wb = XLSX.utils.book_new();
  const sorted = sortTeamMembers(teamMembers.filter(m => m.active));
  const shiftMap = new Map(shiftTypes.map(s => [s.id, s]));

  // Sheet 1: Tramos unificados (todas las hojas combinadas)
  const tramosAoa: unknown[][] = [
    [`VACACIONES COMBINADAS ${year} · TODA LA PLANTILLA`, '', '', '', ''],
    ['Nº Empleado', 'Nombre y Apellidos', 'Departamento / Puesto', 'Fecha Inicio', 'Fecha Fin', 'Código'],
  ];

  sorted.forEach(member => {
    const daysMap = plansForYear.get(member.id)?.days || {};
    const dates = Object.keys(daysMap)
      .filter(iso => Number(iso.slice(0, 4)) === year)
      .sort();

    if (dates.length === 0) {
      tramosAoa.push([member.employeeNumber || '', member.name, member.role || '', '', '', '']);
      return;
    }

    let grpStart = dates[0];
    let grpEnd = dates[0];
    let grpShiftId = daysMap[dates[0]];

    const pushGrp = () => {
      const sh = shiftMap.get(grpShiftId);
      const [sy, sm, sd] = grpStart.split('-');
      const [ey, em, ed] = grpEnd.split('-');
      tramosAoa.push([
        member.employeeNumber || '',
        member.name,
        member.role || '',
        `${sd}/${sm}/${sy}`,
        `${ed}/${em}/${ey}`,
        sh?.code || 'V',
      ]);
    };

    for (let i = 1; i < dates.length; i++) {
      const iso = dates[i];
      const sId = daysMap[iso];
      if (sId === grpShiftId && addDaysIso(grpEnd, 1) === iso) {
        grpEnd = iso;
      } else {
        pushGrp();
        grpStart = iso;
        grpEnd = iso;
        grpShiftId = sId;
      }
    }
    pushGrp();
  });

  const wsTramos = XLSX.utils.aoa_to_sheet(tramosAoa);
  wsTramos['!cols'] = [{ wch: 13 }, { wch: 26 }, { wch: 26 }, { wch: 15 }, { wch: 15 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, wsTramos, `Resumen_${year}`);

  // Group into SSTT, Jefes SSTT, PISCINEROS (same sheets as user's workbook)
  const jefes = sorted.filter(m => normText(m.role).includes('responsable') || normText(m.role).includes('jefe'));
  const piscineros = sorted.filter(m => normText(m.role).includes('piscin'));
  const sstt = sorted.filter(m => !jefes.includes(m) && !piscineros.includes(m));

  if (sstt.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      buildDepartmentMatrixSheet(`VACACIONES SSTT ${year}`, year, sstt, plansForYear, shiftMap),
      'SSTT'
    );
  }
  if (jefes.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      buildDepartmentMatrixSheet(`VACACIONES JEFES SSTT ${year}`, year, jefes, plansForYear, shiftMap),
      'Jefes SSTT'
    );
  }
  if (piscineros.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      buildDepartmentMatrixSheet(`VACACIONES PISCINEROS ${year}`, year, piscineros, plansForYear, shiftMap),
      'PISCINEROS'
    );
  }

  XLSX.writeFile(wb, `Vacaciones_Combinado_${year}.xlsx`);
}
