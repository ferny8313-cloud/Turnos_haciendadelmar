import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { ShiftType, TeamMember } from '../types';
import {
  DAYS,
  isAbsenceShift,
  resolveMemberVacationAllowance,
  sanitizeId,
  sortTeamMembers,
} from './dateAndShift';

export interface ParsedRosterRow {
  rowIndex: number;
  id?: string;
  sortOrder?: number;
  name: string;
  role: string;
  employeeNumber?: string;
  vacationAllowance?: number;
  maxWeeklyShifts?: number;
  allowedShiftIds?: string[];
  unavailableDays?: string[];
  active?: boolean;
  notes?: string;
  rawShiftText?: string;
  rawUnavailText?: string;
  warnings: string[];
}

export interface RosterDiffUpdate {
  existing: TeamMember;
  next: TeamMember;
  changedFields: string[];
}

export interface RosterDiffResult {
  toCreate: Array<Omit<TeamMember, 'ownerId'>>;
  toUpdate: RosterDiffUpdate[];
  unchanged: TeamMember[];
  missingActive: TeamMember[];
  warnings: string[];
}

function norm(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function compact(s: unknown): string {
  return norm(s).replace(/[^a-z0-9]/g, '');
}

const DAY_TOKEN_MAP: Record<string, string> = {
  l: 'lun',
  lu: 'lun',
  lun: 'lun',
  lunes: 'lun',
  mon: 'lun',
  m: 'mar',
  ma: 'mar',
  mar: 'mar',
  martes: 'mar',
  tue: 'mar',
  x: 'mie',
  mi: 'mie',
  mie: 'mie',
  miercoles: 'mie',
  wed: 'mie',
  j: 'jue',
  ju: 'jue',
  jue: 'jue',
  jueves: 'jue',
  thu: 'jue',
  v: 'vie',
  vi: 'vie',
  vie: 'vie',
  viernes: 'vie',
  fri: 'vie',
  s: 'sab',
  sa: 'sab',
  sab: 'sab',
  sabado: 'sab',
  sat: 'sab',
  d: 'dom',
  do: 'dom',
  dom: 'dom',
  domingo: 'dom',
  sun: 'dom',
};

function parseActiveValue(raw: unknown): boolean | undefined {
  const n = norm(raw);
  if (!n) return undefined;
  if (['activo', 'activa', 'active', 'si', 's', 'yes', 'y', '1', 'true', 'alta', 'en plantilla'].includes(n)) {
    return true;
  }
  if (['inactivo', 'inactiva', 'inactive', 'no', 'n', '0', 'false', 'baja', 'fuera', 'exempleado'].includes(n)) {
    return false;
  }
  return undefined;
}

function parseShiftCodes(
  raw: string,
  workShifts: ShiftType[]
): { ids: string[]; unknown: string[] } {
  const trimmed = raw.trim();
  if (!trimmed) return { ids: [], unknown: [] };
  const n = norm(trimmed);
  if (n === 'todos' || n === 'all' || n === '*') {
    return { ids: [], unknown: [] };
  }
  const tokens = trimmed
    .split(/[,;/|+]+/)
    .map(t => t.trim())
    .filter(Boolean);
  const ids: string[] = [];
  const unknown: string[] = [];
  tokens.forEach(tok => {
    const tCompact = compact(tok);
    const tNorm = norm(tok);
    const match = workShifts.find(
      s =>
        compact(s.code) === tCompact ||
        compact(s.id) === tCompact ||
        norm(s.name) === tNorm
    );
    if (match) {
      if (!ids.includes(match.id)) ids.push(match.id);
    } else {
      unknown.push(tok);
    }
  });
  return { ids, unknown };
}

function parseUnavailableDays(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || norm(trimmed) === 'ninguno' || norm(trimmed) === '-') return [];
  const tokens = trimmed
    .split(/[,;/|\s]+/)
    .map(t => norm(t).replace(/[^a-z]/g, ''))
    .filter(Boolean);
  const out: string[] = [];
  tokens.forEach(tok => {
    const mapped = DAY_TOKEN_MAP[tok];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  });
  return out;
}

function arraysEqualSorted(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, idx) => v === sb[idx]);
}

function formatShiftCodesForExport(ids: string[], shiftTypes: ShiftType[]): string {
  if (!ids || ids.length === 0) return '';
  const map = new Map(shiftTypes.map(s => [s.id, s]));
  return ids
    .map(id => map.get(id))
    .filter((s): s is ShiftType => Boolean(s) && !isAbsenceShift(s))
    .map(s => {
      // Distinguish piscina shifts with same short code if needed by using code or id for ambiguity
      const dupCode = shiftTypes.some(
        other => other.id !== s.id && !isAbsenceShift(other) && other.code === s.code
      );
      return dupCode ? s.id : s.code;
    })
    .join(', ');
}

export async function exportRosterToExcel(
  teamName: string,
  members: TeamMember[],
  shiftTypes: ShiftType[],
  includeEmployeeNumbers = true
): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TurnosPro';
  wb.created = new Date();

  const ws = wb.addWorksheet('Plantilla', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const columns: Array<Partial<ExcelJS.Column>> = [
    { header: 'ID', key: 'id', width: 14 },
    { header: 'Orden', key: 'sortOrder', width: 8 },
    { header: 'Nombre', key: 'name', width: 28 },
    { header: 'Cargo', key: 'role', width: 28 },
  ];
  if (includeEmployeeNumbers) {
    columns.push({ header: 'Nº Empleado', key: 'employeeNumber', width: 14 });
  }
  columns.push(
    { header: 'Días Vacaciones', key: 'vacationAllowance', width: 16 },
    { header: 'Máx. Turnos/Sem', key: 'maxWeeklyShifts', width: 16 },
    { header: 'Turnos Permitidos', key: 'allowedShifts', width: 34 },
    { header: 'Días No Disponibles', key: 'unavailableDays', width: 20 },
    { header: 'Estado', key: 'status', width: 12 },
    { header: 'Notas', key: 'notes', width: 36 }
  );

  ws.columns = columns;

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 24;
  headerRow.eachCell(cell => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF006356' },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF004D43' } },
      bottom: { style: 'thin', color: { argb: 'FF004D43' } },
      left: { style: 'thin', color: { argb: 'FF004D43' } },
      right: { style: 'thin', color: { argb: 'FF004D43' } },
    };
  });

  const sorted = sortTeamMembers(members);
  sorted.forEach((m, idx) => {
    const rowData: Record<string, string | number> = {
      id: m.id,
      sortOrder: Number.isFinite(Number(m.sortOrder)) ? Number(m.sortOrder) : idx,
      name: m.name,
      role: m.role || '',
      vacationAllowance: resolveMemberVacationAllowance(m),
      maxWeeklyShifts: Math.max(1, Math.min(7, Number(m.maxWeeklyShifts || 5))),
      allowedShifts: formatShiftCodesForExport(m.allowedShiftIds || [], shiftTypes),
      unavailableDays: (m.unavailableDays || []).join(', '),
      status: m.active ? 'Activo' : 'Inactivo',
      notes: m.notes || '',
    };
    if (includeEmployeeNumbers) {
      rowData.employeeNumber = m.employeeNumber || '';
    }
    const row = ws.addRow(rowData);
    row.font = { size: 10, color: { argb: m.active ? 'FF1E293B' : 'FF94A3B8' } };
    row.alignment = { vertical: 'middle' };
    row.eachCell(cell => {
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
      };
      if (!m.active) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
    });
  });

  // Sheet 2: Reference of active work shift codes
  const refWs = wb.addWorksheet('Turnos Referencia');
  refWs.columns = [
    { header: 'Código', key: 'code', width: 12 },
    { header: 'ID exacto', key: 'id', width: 22 },
    { header: 'Nombre', key: 'name', width: 32 },
    { header: 'Horario', key: 'hours', width: 16 },
  ];
  const refHeader = refWs.getRow(1);
  refHeader.font = { bold: true, color: { argb: 'FF004D43' }, size: 10 };
  refHeader.eachCell(c => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF3F1' } };
  });
  shiftTypes
    .filter(s => s.active && !isAbsenceShift(s))
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
    .forEach(s => {
      refWs.addRow({
        code: s.code,
        id: s.id,
        name: s.name,
        hours: `${s.startTime} - ${s.endTime}`,
      });
    });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  const safeTeam = teamName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'equipo';
  const fileName = `plantilla_${safeTeam}_${dateTag}.xlsx`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}

export async function parseRosterExcel(
  file: File,
  shiftTypes: ShiftType[]
): Promise<ParsedRosterRow[]> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
    throw new Error('Formato no compatible. Sube un archivo .xlsx, .xls o .csv.');
  }

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName =
    wb.SheetNames.find(n => norm(n).includes('plantilla')) || wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('El archivo Excel no contiene hojas.');
  }
  const sheet = wb.Sheets[sheetName];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (!grid || grid.length === 0) {
    throw new Error('La hoja seleccionada está vacía.');
  }

  const workShifts = shiftTypes.filter(s => s.active && !isAbsenceShift(s));

  type ColKey =
    | 'id'
    | 'sortOrder'
    | 'name'
    | 'role'
    | 'employeeNumber'
    | 'vacationAllowance'
    | 'maxWeeklyShifts'
    | 'allowedShifts'
    | 'unavailableDays'
    | 'status'
    | 'notes';

  const detectCol = (headerRaw: unknown): ColKey | null => {
    const h = norm(headerRaw);
    const c = compact(headerRaw);
    if (!h) return null;
    if (c === 'id' || c === 'memberid' || c === 'idinterno') return 'id';
    if (c === 'orden' || c === 'order' || c === 'sortorder' || c === 'pos' || c === 'posicion') return 'sortOrder';
    if (h.includes('num') && h.includes('emp') || h.includes('nº') && h.includes('emp') || c === 'empleado' || c === 'matricula' || c === 'nempleado' || c === 'employeenumber') {
      return 'employeeNumber';
    }
    if (h.includes('nombre') || h.includes('trabajador') || h.includes('operario') || h.includes('persona') || c === 'name' || c === 'tecnico') {
      return 'name';
    }
    if (h.includes('cargo') || h.includes('puesto') || h.includes('rol') || h.includes('categoria') || c === 'role') {
      return 'role';
    }
    if (h.includes('vacacion') || c === 'vacationallowance' || c === 'diasvac') {
      return 'vacationAllowance';
    }
    if (h.includes('max') && (h.includes('turno') || h.includes('sem') || h.includes('dia')) || c === 'maxweeklyshifts') {
      return 'maxWeeklyShifts';
    }
    if (h.includes('permitido') || h.includes('allowedshift') || h === 'turnos') {
      return 'allowedShifts';
    }
    if (h.includes('no disponible') || h.includes('indispon') || c === 'unavailabledays') {
      return 'unavailableDays';
    }
    if (h.includes('estado') || h.includes('activo') || c === 'status' || c === 'active') {
      return 'status';
    }
    if (h.includes('nota') || h.includes('observa') || h.includes('contrato') || h.includes('coment') || c === 'notes') {
      return 'notes';
    }
    return null;
  };

  let headerRowIdx = -1;
  let colMap: Partial<Record<ColKey, number>> = {};

  for (let r = 0; r < Math.min(15, grid.length); r++) {
    const row = grid[r] || [];
    const candidate: Partial<Record<ColKey, number>> = {};
    row.forEach((cell, cIdx) => {
      const key = detectCol(cell);
      if (key && candidate[key] === undefined) {
        candidate[key] = cIdx;
      }
    });
    if (candidate.name !== undefined && Object.keys(candidate).length >= 2) {
      headerRowIdx = r;
      colMap = candidate;
      break;
    }
  }

  if (headerRowIdx === -1) {
    // Single-column fallback if only a Name column header exists
    for (let r = 0; r < Math.min(10, grid.length); r++) {
      const row = grid[r] || [];
      const nIdx = row.findIndex(cell => detectCol(cell) === 'name');
      if (nIdx !== -1) {
        headerRowIdx = r;
        colMap = { name: nIdx };
        break;
      }
    }
  }

  if (headerRowIdx === -1 || colMap.name === undefined) {
    throw new Error(
      'No se detectó la cabecera con la columna "Nombre". Descarga primero la plantilla Excel desde Equipo para usar el formato recomendado.'
    );
  }

  const parsed: ParsedRosterRow[] = [];
  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const getCell = (k: ColKey): string =>
      colMap[k] !== undefined ? String(row[colMap[k]!] ?? '').trim() : '';

    const name = getCell('name');
    if (!name) continue;

    const warnings: string[] = [];
    const idRaw = getCell('id');
    const orderRaw = getCell('sortOrder');
    const vacRaw = getCell('vacationAllowance');
    const maxWRaw = getCell('maxWeeklyShifts');
    const shiftsRaw = getCell('allowedShifts');
    const unavailRaw = getCell('unavailableDays');
    const statusRaw = getCell('status');

    const sortOrder =
      orderRaw !== '' && Number.isFinite(Number(orderRaw))
        ? Math.max(0, Math.min(1000, Math.round(Number(orderRaw))))
        : undefined;

    const vacNum = vacRaw !== '' ? Number(vacRaw.replace(',', '.')) : NaN;
    const vacationAllowance =
      Number.isFinite(vacNum) && vacNum >= 0 && vacNum <= 365 ? Math.round(vacNum) : undefined;
    if (vacRaw !== '' && vacationAllowance === undefined) {
      warnings.push(`Días de vacaciones inválido ("${vacRaw}")`);
    }

    const maxWNum = maxWRaw !== '' ? Number(maxWRaw.replace(',', '.')) : NaN;
    const maxWeeklyShifts =
      Number.isFinite(maxWNum) && maxWNum >= 1 && maxWNum <= 7 ? Math.round(maxWNum) : undefined;

    let allowedShiftIds: string[] | undefined;
    if (colMap.allowedShifts !== undefined) {
      const res = parseShiftCodes(shiftsRaw, workShifts);
      allowedShiftIds = res.ids;
      if (res.unknown.length > 0) {
        warnings.push(`Turnos no reconocidos: ${res.unknown.join(', ')}`);
      }
    }

    const unavailableDays =
      colMap.unavailableDays !== undefined ? parseUnavailableDays(unavailRaw) : undefined;

    const active = colMap.status !== undefined ? parseActiveValue(statusRaw) : undefined;

    parsed.push({
      rowIndex: r + 1,
      id: idRaw || undefined,
      sortOrder,
      name: name.slice(0, 80),
      role: getCell('role').slice(0, 60),
      employeeNumber: colMap.employeeNumber !== undefined ? getCell('employeeNumber').slice(0, 24) : undefined,
      vacationAllowance,
      maxWeeklyShifts,
      allowedShiftIds,
      unavailableDays,
      active,
      notes: colMap.notes !== undefined ? getCell('notes').slice(0, 500) : undefined,
      rawShiftText: shiftsRaw,
      rawUnavailText: unavailRaw,
      warnings,
    });
  }

  if (parsed.length === 0) {
    throw new Error('No se encontró ningún trabajador válido en el Excel.');
  }

  return parsed;
}

export function computeRosterDiff(
  rows: ParsedRosterRow[],
  currentMembers: TeamMember[],
  shiftTypes: ShiftType[],
  hasEmployeeNumberCol: boolean
): RosterDiffResult {
  const byId = new Map(currentMembers.map(m => [m.id, m]));
  const byNormName = new Map(currentMembers.map(m => [norm(m.name), m]));
  const matchedIds = new Set<string>();
  const toCreate: Array<Omit<TeamMember, 'ownerId'>> = [];
  const toUpdate: RosterDiffUpdate[] = [];
  const unchanged: TeamMember[] = [];
  const warnings: string[] = [];

  const maxSortBase = currentMembers.reduce(
    (mx, m) => Math.max(mx, Number.isFinite(Number(m.sortOrder)) ? Number(m.sortOrder) : 0),
    -1
  );
  let nextSort = maxSortBase + 1;
  const usedIds = new Set(currentMembers.map(m => m.id));
  const workShiftIds = new Set(
    shiftTypes.filter(s => s.active && !isAbsenceShift(s)).map(s => s.id)
  );

  rows.forEach((row, idx) => {
    if (row.warnings.length > 0) {
      warnings.push(`Fila ${row.rowIndex} (${row.name}): ${row.warnings.join(' · ')}`);
    }

    const matchById = row.id ? byId.get(row.id) : undefined;
    const matchByName = byNormName.get(norm(row.name));
    const existing =
      matchById && !matchedIds.has(matchById.id)
        ? matchById
        : matchByName && !matchedIds.has(matchByName.id)
        ? matchByName
        : undefined;

    if (!existing) {
      const rawIdBase = sanitizeId(row.id || `emp_${compact(row.name).slice(0, 24) || idx + 1}`);
      let newId = rawIdBase || `emp_${Date.now()}_${idx}`;
      let suffix = 2;
      while (usedIds.has(newId)) {
        newId = `${rawIdBase}_${suffix++}`;
      }
      usedIds.add(newId);

      const cleanAllowed = (row.allowedShiftIds || []).filter(id => workShiftIds.has(id)).slice(0, 30);
      toCreate.push({
        id: newId,
        name: row.name,
        role: row.role || 'Técnico/a SSTT',
        employeeNumber: hasEmployeeNumberCol ? row.employeeNumber || '' : '',
        vacationAllowance: row.vacationAllowance ?? 50,
        allowedShiftIds: cleanAllowed,
        preferredShiftIds: [],
        unavailableDays: (row.unavailableDays || []).filter(d => DAYS.some(x => x.key === d)).slice(0, 7),
        maxWeeklyShifts: row.maxWeeklyShifts ?? 5,
        notes: row.notes || '',
        sortOrder: row.sortOrder ?? nextSort++,
        active: row.active ?? true,
      });
      return;
    }

    matchedIds.add(existing.id);
    const changedFields: string[] = [];
    const next: TeamMember = { ...existing };

    if (row.name && row.name !== existing.name) {
      next.name = row.name;
      changedFields.push('Nombre');
    }
    if (row.role !== '' && row.role !== (existing.role || '')) {
      next.role = row.role;
      changedFields.push('Cargo');
    }
    if (hasEmployeeNumberCol && row.employeeNumber !== undefined) {
      const prevEmp = existing.employeeNumber || '';
      if (row.employeeNumber !== prevEmp) {
        next.employeeNumber = row.employeeNumber;
        changedFields.push('Nº Empleado');
      }
    }
    if (row.vacationAllowance !== undefined) {
      const prevVac = resolveMemberVacationAllowance(existing);
      if (row.vacationAllowance !== prevVac) {
        next.vacationAllowance = row.vacationAllowance;
        changedFields.push('Vacaciones');
      }
    }
    if (row.maxWeeklyShifts !== undefined && row.maxWeeklyShifts !== Number(existing.maxWeeklyShifts || 5)) {
      next.maxWeeklyShifts = row.maxWeeklyShifts;
      changedFields.push('Máx. turnos/sem');
    }
    if (row.allowedShiftIds !== undefined) {
      const prevWorkAllowed = (existing.allowedShiftIds || []).filter(id => workShiftIds.has(id));
      const nextWorkAllowed = row.allowedShiftIds.filter(id => workShiftIds.has(id));
      if (!arraysEqualSorted(prevWorkAllowed, nextWorkAllowed)) {
        next.allowedShiftIds = nextWorkAllowed.slice(0, 30);
        changedFields.push('Turnos permitidos');
      }
    }
    if (row.unavailableDays !== undefined) {
      const prevUn = existing.unavailableDays || [];
      if (!arraysEqualSorted(prevUn, row.unavailableDays)) {
        next.unavailableDays = row.unavailableDays.slice(0, 7);
        changedFields.push('No disp.');
      }
    }
    if (row.active !== undefined && row.active !== existing.active) {
      next.active = row.active;
      changedFields.push(row.active ? 'Reactivado' : 'Inactivo');
    }
    if (row.notes !== undefined && row.notes !== (existing.notes || '')) {
      next.notes = row.notes;
      changedFields.push('Notas');
    }
    if (row.sortOrder !== undefined && row.sortOrder !== Number(existing.sortOrder ?? 0)) {
      next.sortOrder = row.sortOrder;
      changedFields.push('Orden');
    }

    if (changedFields.length > 0) {
      toUpdate.push({ existing, next, changedFields });
    } else {
      unchanged.push(existing);
    }
  });

  const missingActive = sortTeamMembers(
    currentMembers.filter(m => m.active && !matchedIds.has(m.id))
  );

  return { toCreate, toUpdate, unchanged, missingActive, warnings };
}
