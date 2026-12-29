import { AnnualHourLedger, RotationOptions, ShiftOverride, ShiftType, TeamMember } from '../types';

export const DEFAULT_TEAM_ID = 'default';

export const DAYS = [
  { key: 'lun', short: 'Lun', full: 'Lunes' },
  { key: 'mar', short: 'Mar', full: 'Martes' },
  { key: 'mie', short: 'Mié', full: 'Miércoles' },
  { key: 'jue', short: 'Jue', full: 'Jueves' },
  { key: 'vie', short: 'Vie', full: 'Viernes' },
  { key: 'sab', short: 'Sáb', full: 'Sábado' },
  { key: 'dom', short: 'Dom', full: 'Domingo' },
] as const;

export const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const FULL_MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export const MONTH_KEYS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] as const;

export const NON_WORK_SHIFT_IDS = new Set([
  'estado_libre',
  'estado_vacaciones',
  'estado_enfermo',
  'estado_asuntos',
  'estado_ap',
  'estado_festivo',
  'estado_ls',
  'estado_be',
  'estado_curso',
  'estado_sfd',
  'estado_ert',
  'estado_ai',
  'estado_matrimonio',
]);

export const DEFAULT_ABSENCE_SHIFTS: ShiftType[] = [
  { id: 'estado_libre', name: 'Día libre', code: 'L', startTime: '00:00', endTime: '00:00', color: '#FFFFFF', minStaff: 0, maxStaff: 50, sortOrder: 4, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_vacaciones', name: 'Vacaciones', code: 'VAC', startTime: '00:00', endTime: '00:00', color: '#D8B4FE', minStaff: 0, maxStaff: 50, sortOrder: 5, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_enfermo', name: 'Enfermo', code: 'ENF', startTime: '00:00', endTime: '00:00', color: '#D1D5DB', minStaff: 0, maxStaff: 50, sortOrder: 6, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_asuntos', name: 'Permiso retribuido (comp. H.E.)', code: 'P', startTime: '00:00', endTime: '00:00', color: '#DC2626', minStaff: 0, maxStaff: 50, sortOrder: 7, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_ap', name: 'Asuntos propios', code: 'AP', startTime: '00:00', endTime: '00:00', color: '#DB2777', minStaff: 0, maxStaff: 50, sortOrder: 8, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_matrimonio', name: 'Permiso de matrimonio', code: 'MAT', startTime: '00:00', endTime: '00:00', color: '#D97706', minStaff: 0, maxStaff: 50, sortOrder: 9, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_festivo', name: 'Día festivo', code: 'F', startTime: '00:00', endTime: '00:00', color: '#CFFAFE', minStaff: 0, maxStaff: 50, sortOrder: 10, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
];

export const DEFAULT_SHIFTS: ShiftType[] = [
  { id: 'turno_manana', name: 'Mañana', code: 'M', startTime: '08:00', endTime: '16:00', color: '#2563EB', minStaff: 2, maxStaff: 4, sortOrder: 1, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_tarde', name: 'Tarde', code: 'T', startTime: '16:00', endTime: '00:00', color: '#4ADE80', minStaff: 2, maxStaff: 4, sortOrder: 2, active: true, hasNightHours: true, nightStartTime: '22:00', nightEndTime: '06:00', nightHours: 2 },
  { id: 'turno_noche', name: 'Noche', code: 'N', startTime: '00:00', endTime: '08:00', color: '#1E1B4B', minStaff: 1, maxStaff: 2, sortOrder: 3, active: true, hasNightHours: true, nightStartTime: '22:00', nightEndTime: '06:00', nightHours: 6 },
  ...DEFAULT_ABSENCE_SHIFTS,
];

export const PISCINA_SHIFT_IDS = [
  'turno_piscina_m',
  'turno_piscina_mt',
  'turno_piscina_t',
  'turno_m6',
];

export const SSTT_WORK_SHIFTS: ShiftType[] = [
  { id: 'turno_manana', name: 'Mañana SSTT', code: 'M', startTime: '08:00', endTime: '16:00', color: '#2563EB', minStaff: 2, maxStaff: 6, sortOrder: 1, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_tarde', name: 'Tarde SSTT', code: 'T', startTime: '16:00', endTime: '00:00', color: '#4ADE80', minStaff: 1, maxStaff: 4, sortOrder: 2, active: true, hasNightHours: true, nightStartTime: '22:00', nightEndTime: '06:00', nightHours: 2 },
  { id: 'turno_guardia', name: 'Guardia SSTT', code: 'G', startTime: '08:00', endTime: '16:00', color: '#CCFBF1', minStaff: 0, maxStaff: 2, sortOrder: 3, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_m81', name: 'Guardia Habitaciones · Ext. 31533', code: 'M81', startTime: '08:00', endTime: '16:00', color: '#FDE047', minStaff: 0, maxStaff: 3, sortOrder: 4, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_m82', name: 'Guardia ZZCC · Ext. 31532', code: 'M82', startTime: '08:00', endTime: '16:00', color: '#FDE047', minStaff: 0, maxStaff: 3, sortOrder: 5, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_t81', name: 'Tarde Pisos', code: 'T81', startTime: '16:00', endTime: '00:00', color: '#4ADE80', minStaff: 0, maxStaff: 3, sortOrder: 6, active: true, hasNightHours: true, nightStartTime: '22:00', nightEndTime: '06:00', nightHours: 2 },
  { id: 'turno_t82', name: 'Tarde Zonas', code: 'T82', startTime: '16:00', endTime: '00:00', color: '#4ADE80', minStaff: 0, maxStaff: 3, sortOrder: 7, active: true, hasNightHours: true, nightStartTime: '22:00', nightEndTime: '06:00', nightHours: 2 },
  { id: 'turno_mt', name: 'Refuerzo MT', code: 'MT', startTime: '11:00', endTime: '19:00', color: '#FFEDD5', minStaff: 0, maxStaff: 3, sortOrder: 8, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_noche', name: 'Noche', code: 'N', startTime: '00:00', endTime: '08:00', color: '#1E1B4B', minStaff: 0, maxStaff: 2, sortOrder: 9, active: true, hasNightHours: true, nightStartTime: '22:00', nightEndTime: '06:00', nightHours: 6 },
  { id: 'turno_piscina_m', name: 'Piscina Mañana', code: 'M', startTime: '08:00', endTime: '16:00', color: '#22D3EE', minStaff: 0, maxStaff: 2, sortOrder: 10, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_piscina_mt', name: 'Piscina MT', code: 'MT', startTime: '09:00', endTime: '17:00', color: '#CCFBF1', minStaff: 0, maxStaff: 2, sortOrder: 11, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_piscina_t', name: 'Piscina Tarde', code: 'T', startTime: '13:00', endTime: '21:00', color: '#4ADE80', minStaff: 0, maxStaff: 2, sortOrder: 12, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'turno_m6', name: 'Piscina M6', code: 'M6', startTime: '06:00', endTime: '14:00', color: '#E0E7FF', minStaff: 0, maxStaff: 2, sortOrder: 13, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
];

export const SSTT_ABSENCE_SHIFTS: ShiftType[] = [
  { id: 'estado_libre', name: 'Descanso', code: 'D', startTime: '00:00', endTime: '00:00', color: '#FFFFFF', minStaff: 0, maxStaff: 50, sortOrder: 15, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_vacaciones', name: 'Vacaciones', code: 'V', startTime: '00:00', endTime: '00:00', color: '#D8B4FE', minStaff: 0, maxStaff: 50, sortOrder: 16, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_enfermo', name: 'Baja médica', code: 'IT', startTime: '00:00', endTime: '00:00', color: '#D1D5DB', minStaff: 0, maxStaff: 50, sortOrder: 17, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_festivo', name: 'Festivo', code: 'F', startTime: '00:00', endTime: '00:00', color: '#CFFAFE', minStaff: 0, maxStaff: 50, sortOrder: 18, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_asuntos', name: 'Permiso retribuido (comp. H.E.)', code: 'P', startTime: '00:00', endTime: '00:00', color: '#DC2626', minStaff: 0, maxStaff: 50, sortOrder: 19, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_ls', name: 'Liberado Sindical', code: 'LS', startTime: '00:00', endTime: '00:00', color: '#E0F2FE', minStaff: 0, maxStaff: 50, sortOrder: 20, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_be', name: 'Baja empresa', code: 'BE', startTime: '00:00', endTime: '00:00', color: '#D1D5DB', minStaff: 0, maxStaff: 50, sortOrder: 21, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_curso', name: 'Curso de formación', code: 'C', startTime: '00:00', endTime: '00:00', color: '#E0E7FF', minStaff: 0, maxStaff: 50, sortOrder: 22, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_sfd', name: 'Salida F. discontinuo', code: 'SFD', startTime: '00:00', endTime: '00:00', color: '#D1D5DB', minStaff: 0, maxStaff: 50, sortOrder: 23, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_ert', name: 'ERTE', code: 'ERT', startTime: '00:00', endTime: '00:00', color: '#D1D5DB', minStaff: 0, maxStaff: 50, sortOrder: 24, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_ai', name: 'Ausencia injustificada', code: 'AI', startTime: '00:00', endTime: '00:00', color: '#450A0A', minStaff: 0, maxStaff: 50, sortOrder: 25, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_ap', name: 'Asuntos propios', code: 'AP', startTime: '00:00', endTime: '00:00', color: '#DB2777', minStaff: 0, maxStaff: 50, sortOrder: 26, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
  { id: 'estado_matrimonio', name: 'Permiso de matrimonio', code: 'MAT', startTime: '00:00', endTime: '00:00', color: '#D97706', minStaff: 0, maxStaff: 50, sortOrder: 27, active: true, hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 },
];

export const SSTT_SHIFTS: ShiftType[] = [...SSTT_WORK_SHIFTS, ...SSTT_ABSENCE_SHIFTS];

export const SSTT_MEMBERS: Array<Omit<TeamMember, 'ownerId'>> = [
  { id: 'sstt_1', name: 'Fernando Guzman', role: 'Responsable SSTT', employeeNumber: '96519', vacationAllowance: 30, allowedShiftIds: ['turno_manana', 'turno_guardia'], preferredShiftIds: ['turno_manana'], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 0, active: true },
  { id: 'sstt_2', name: 'Miguel Acevedo', role: 'Técnico/a SSTT', employeeNumber: '219864', vacationAllowance: 50, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 1, active: true },
  { id: 'sstt_3', name: 'Juan Miguel Galán', role: 'Técnico/a SSTT', employeeNumber: '219860', vacationAllowance: 50, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 2, active: true },
  { id: 'sstt_4', name: 'Cayetano Alarcón', role: 'Técnico/a SSTT', employeeNumber: '219861', vacationAllowance: 50, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 3, active: true },
  { id: 'sstt_5', name: 'Jose Carlos Gómez Gago', role: 'Técnico/a SSTT', employeeNumber: '219862', vacationAllowance: 50, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 4, active: true },
  { id: 'sstt_6', name: 'Julio Quintana', role: 'Técnico/a SSTT', employeeNumber: '219865', vacationAllowance: 50, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 5, active: true },
  { id: 'sstt_7', name: 'Cristobal Vázquez', role: 'Técnico/a SSTT', employeeNumber: '219866', vacationAllowance: 50, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: '', sortOrder: 6, active: true },
  { id: 'sstt_8', name: 'Norberto Madoi', role: 'Técnico/a SSTT Fijo Discontinuo', employeeNumber: '220962', vacationAllowance: 42, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: 'FD', sortOrder: 7, active: true },
  { id: 'sstt_9', name: 'Iván Aragón', role: 'Técnico/a SSTT Fijo Discontinuo', employeeNumber: '219868', vacationAllowance: 42, allowedShiftIds: ['turno_manana', 'turno_tarde', 'turno_guardia', 'turno_m81', 'turno_m82', 'turno_t81', 'turno_t82', 'turno_mt'], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: 'FD', sortOrder: 8, active: true },
  { id: 'sstt_10', name: 'Angel Lasheras', role: 'Piscinero', employeeNumber: '218161', vacationAllowance: 50, allowedShiftIds: [...PISCINA_SHIFT_IDS], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: 'Rotación independiente Piscina', sortOrder: 9, active: true },
  { id: 'sstt_12', name: 'Alejandro Mingorance', role: 'Piscinero Fijo Discontinuo', employeeNumber: '219869', vacationAllowance: 42, allowedShiftIds: [...PISCINA_SHIFT_IDS], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: 'FD · Rotación independiente Piscina', sortOrder: 10, active: true },
  { id: 'sstt_13', name: 'Frederic Perrín', role: 'Piscinero', employeeNumber: '219867', vacationAllowance: 50, allowedShiftIds: [...PISCINA_SHIFT_IDS], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: 'Rotación independiente Piscina · Cobertura prejubilación', sortOrder: 11, active: true },
  { id: 'sstt_14', name: 'Kevin García', role: 'Piscinero', employeeNumber: '', vacationAllowance: 50, allowedShiftIds: [...PISCINA_SHIFT_IDS], preferredShiftIds: [], unavailableDays: [], maxWeeklyShifts: 5, notes: 'Rotación independiente Piscina · Cobertura fines de semana · Contrato sustitución de vacaciones', sortOrder: 12, active: true },
];

export const DEFAULT_SSTT_RULES: import('../types').GroupRuleProfile = {
  rotationMode: 'sstt_sat_fri_1t',
  balanceTardes: true,
  balanceMorningNight: false,
  balanceWeekends: true,
  respectConstraints: true,
  avoidNightToMorning: true,
  consecutiveRestDays: true,
  markRestWithFreeCode: true,
  instructions: '',
};

export const DEFAULT_PISCINA_RULES: import('../types').GroupRuleProfile = {
  rotationMode: 'weekly_same_shift',
  balanceTardes: true,
  balanceMorningNight: false,
  balanceWeekends: true,
  respectConstraints: true,
  avoidNightToMorning: false,
  consecutiveRestDays: true,
  markRestWithFreeCode: true,
  instructions: '',
  piscinaSeason: 'auto',
  piscinaLowWorkDays: 10,
  piscinaLowRestDays: 4,
  piscinaCoverShiftType: 'manana',
  piscinaMainMemberId: '',
  piscinaFdMemberId: '',
  piscinaCycleAnchorDate: '',
};

/** Low season for Piscineros runs from November through February (months 10, 11, 0, 1). */
export function isPiscinaLowSeasonDate(isoDate: string): boolean {
  const parts = String(isoDate || '').split('-');
  if (parts.length < 2) return false;
  const month1 = Number(parts[1]);
  if (!Number.isFinite(month1) || month1 < 1 || month1 > 12) return false;
  return month1 === 11 || month1 === 12 || month1 === 1 || month1 === 2;
}

/** Determines whether low-season 10+4 Piscina rule applies for the given week (using Thursday to match the majority month). */
export function isPiscinaLowSeasonActive(
  profile: import('../types').GroupRuleProfile | undefined,
  weekStartIso: string
): boolean {
  if (!profile) return false;
  if (profile.piscinaSeason === 'high') return false;
  if (profile.piscinaSeason === 'low' || profile.rotationMode === 'piscina_low_10_4') return true;
  // Auto: Nov–Feb based on mid-week (Thursday = weekStart + 3)
  const midWeekIso = /^\d{4}-\d{2}-\d{2}$/.test(weekStartIso) ? addDays(weekStartIso, 3) : weekStartIso;
  return isPiscinaLowSeasonDate(midWeekIso);
}

/** Detects whether a pool worker is typically the fijo discontinuo / weekend coverage role. */
export function isFdPiscineroMember(member: TeamMember): boolean {
  const txt = `${member.role || ''} ${member.notes || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    txt.includes('fijo discontinuo') ||
    txt.includes('cobertura') ||
    /\bfd\b/.test(txt) ||
    txt.includes('fines de semana')
  );
}

export const DEFAULT_ROTATION_OPTIONS: RotationOptions = {
  rotationMode: 'auto',
  balanceTardes: true,
  balanceMorningNight: true,
  balanceWeekends: false,
  respectConstraints: true,
  avoidNightToMorning: true,
  consecutiveRestDays: false,
  markRestWithFreeCode: true,
  cargoCoverageRule: '',
  excludeFromTardesMemberIds: [],
  ssttRules: { ...DEFAULT_SSTT_RULES },
  piscinaRules: { ...DEFAULT_PISCINA_RULES },
};

export function resolveGroupRules(
  rotOpt: RotationOptions | undefined,
  group: 'sstt' | 'piscina'
): import('../types').GroupRuleProfile {
  const base = rotOpt || DEFAULT_ROTATION_OPTIONS;
  const defaults = group === 'piscina' ? DEFAULT_PISCINA_RULES : DEFAULT_SSTT_RULES;
  const specific = group === 'piscina' ? base.piscinaRules : base.ssttRules;
  if (specific) {
    return {
      ...defaults,
      ...specific,
      instructions: String(specific.instructions || ''),
    };
  }
  return {
    rotationMode: base.rotationMode ?? defaults.rotationMode,
    balanceTardes: base.balanceTardes ?? defaults.balanceTardes,
    balanceMorningNight: base.balanceMorningNight ?? defaults.balanceMorningNight,
    balanceWeekends: group === 'piscina' ? (base.balanceWeekends || defaults.balanceWeekends) : Boolean(base.balanceWeekends),
    respectConstraints: base.respectConstraints ?? defaults.respectConstraints,
    avoidNightToMorning: group === 'piscina' ? false : (base.avoidNightToMorning ?? defaults.avoidNightToMorning),
    consecutiveRestDays: base.consecutiveRestDays ?? defaults.consecutiveRestDays,
    markRestWithFreeCode: base.markRestWithFreeCode ?? defaults.markRestWithFreeCode,
    instructions: '',
  };
}

export const COMMON_ROLE_SUGGESTIONS = [
  'Responsable SSTT',
  'Técnico/a SSTT',
  'Técnico/a SSTT Fijo Discontinuo',
  'Piscinero',
  'Piscinero Fijo Discontinuo',
  'Encargado/a',
  'Oficial',
  'Operario/a',
  'Auxiliar',
];

const ROLE_PALETTES = [
  { bg: '#e6f2ef', text: '#004d43', border: '#a7ccc3' },
  { bg: '#eff8fb', text: '#0e7490', border: '#a5d8e6' },
  { bg: '#f4f7f6', text: '#35544d', border: '#c5d6d2' },
  { bg: '#fef9e7', text: '#946800', border: '#edd58a' },
  { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
  { bg: '#edf5f2', text: '#006356', border: '#b3d4cc' },
];

export function formatIsoDate(dt: Date): string {
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getMondayIso(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return formatIsoDate(d);
}

export function addDays(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + days);
  return formatIsoDate(dt);
}

export function weekIdFromMonday(iso: string): string {
  return 'sem_' + iso.replace(/-/g, '_');
}

export function formatWeekLabel(mondayIso: string): string {
  const s = parseIsoDate(mondayIso);
  const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
  if (s.getMonth() === e.getMonth()) {
    return `${s.getDate()}–${e.getDate()} ${MONTHS[e.getMonth()]} ${e.getFullYear()}`;
  }
  return `${s.getDate()} ${MONTHS[s.getMonth()]} – ${e.getDate()} ${MONTHS[e.getMonth()]} ${e.getFullYear()}`;
}

export interface MonthWeekRow {
  weekStart: string;
  weekId: string;
  label: string;
  shortRange: string;
  dates: Array<{
    dayIndex: number;
    iso: string;
    dayNumber: number;
    inMonth: boolean;
  }>;
}

export function getWeeksInMonth(year: number, month0: number): MonthWeekRow[] {
  const first = new Date(year, month0, 1);
  const next = new Date(year, month0 + 1, 1);
  let cur = parseIsoDate(getMondayIso(first));
  const rows: MonthWeekRow[] = [];
  while (cur < next) {
    const ws = formatIsoDate(cur);
    const end = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 6);
    const shortRange =
      cur.getMonth() === end.getMonth()
        ? `${cur.getDate()}–${end.getDate()} ${MONTHS[end.getMonth()]}`
        : `${cur.getDate()} ${MONTHS[cur.getMonth()]}–${end.getDate()} ${MONTHS[end.getMonth()]}`;
    const dates = DAYS.map((_, idx) => {
      const d = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + idx);
      return {
        dayIndex: idx,
        iso: formatIsoDate(d),
        dayNumber: d.getDate(),
        inMonth: d.getMonth() === month0 && d.getFullYear() === year,
      };
    });
    rows.push({
      weekStart: ws,
      weekId: weekIdFromMonday(ws),
      label: formatWeekLabel(ws),
      shortRange,
      dates,
    });
    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 7);
  }
  return rows;
}

export function sanitizeId(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'item';
}

export function shiftHourString(hhmm: string, deltaHours: number): string {
  const [hStr, mStr] = String(hhmm || '').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const total = (((h * 60 + m + deltaHours * 60) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function parseOverrides(raw?: string): Record<string, ShiftOverride> | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return undefined;
    return parsed as Record<string, ShiftOverride>;
  } catch {
    return undefined;
  }
}

export function applyOverrides(shifts: ShiftType[], overrides?: Record<string, ShiftOverride>): ShiftType[] {
  if (!overrides) return shifts;
  return shifts.map(s => {
    const ov = overrides[s.id];
    if (!ov) return s;
    return { ...s, startTime: ov.startTime || s.startTime, endTime: ov.endTime || s.endTime };
  });
}

export function isAbsenceShift(s?: ShiftType | null): boolean {
  if (!s) return false;
  if (NON_WORK_SHIFT_IDS.has(s.id)) return true;
  if (String(s.id || '').startsWith('estado_')) return true;
  return s.startTime === '00:00' && s.endTime === '00:00' && Number(s.minStaff || 0) === 0;
}

export function parseTimeMinutes(hhmm?: string): number | null {
  const parts = String(hhmm || '').split(':');
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function normalizeTimeInput(raw: string | null | undefined, fallback: string): string {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function parseEndTimeMinutes(hhmm?: string): number | null {
  if (String(hhmm || '').trim() === '24:00') return 1440;
  return parseTimeMinutes(hhmm);
}

export function resolveMemberShiftId(shiftTypeId: string, member?: TeamMember | null): string {
  if (!member) return shiftTypeId;
  if (isPiscineroMember(member)) {
    if (shiftTypeId === 'turno_tarde') return 'turno_piscina_t';
    if (shiftTypeId === 'turno_manana') return 'turno_piscina_m';
    if (shiftTypeId === 'turno_mt') return 'turno_piscina_mt';
    return shiftTypeId;
  }
  // SSTT technician (non-piscinero): never use Piscina shifts for shared codes M / T / MT
  if (shiftTypeId === 'turno_piscina_t') return 'turno_tarde';
  if (shiftTypeId === 'turno_piscina_m') return 'turno_manana';
  if (shiftTypeId === 'turno_piscina_mt') return 'turno_mt';
  return shiftTypeId;
}

export function computeShiftDurationHours(startTime: string, endTime: string): number {
  if (startTime === '00:00' && endTime === '00:00') return 0;
  const s = parseTimeMinutes(startTime);
  const eRaw = parseEndTimeMinutes(endTime);
  if (s === null || eRaw === null) return 0;
  const e = eRaw <= s ? eRaw + 1440 : eRaw;
  return Math.round(((e - s) / 60) * 100) / 100;
}

export function computeNightOverlapHours(
  shiftStart: string,
  shiftEnd: string,
  nightStart = '22:00',
  nightEnd = '06:00'
): number {
  if (shiftStart === '00:00' && shiftEnd === '00:00') return 0;
  const s = parseTimeMinutes(shiftStart);
  const eRaw = parseEndTimeMinutes(shiftEnd);
  const ns = parseTimeMinutes(nightStart);
  const ne = parseTimeMinutes(nightEnd);
  if (s === null || eRaw === null || ns === null || ne === null || ns === ne) return 0;
  const e = eRaw <= s ? eRaw + 1440 : eRaw;
  const nLen = ne > ns ? ne - ns : 1440 - ns + ne;
  let overlap = 0;
  for (let k = -1; k <= 1; k++) {
    const wStart = k * 1440 + ns;
    const wEnd = wStart + nLen;
    const lo = Math.max(s, wStart);
    const hi = Math.min(e, wEnd);
    if (hi > lo) overlap += hi - lo;
  }
  return Math.round((overlap / 60) * 100) / 100;
}

export function computeShiftNightHours(shift?: ShiftType | null, member?: TeamMember | null): number {
  if (!shift || isAbsenceShift(shift)) return 0;
  const isPoolMember = member ? isPiscineroMember(member) : false;

  // SSTT technician (non-piscinero) accidentally assigned turno_piscina_t (code T):
  // SSTT afternoon shift is always 16:00-00:00 -> 2 night hours (22:00-06:00).
  if (member && !isPoolMember && shift.id === 'turno_piscina_t') {
    return 2;
  }

  // Respect explicit night configuration when present and non-zero
  if (shift.hasNightHours) {
    const ns = shift.nightStartTime;
    const ne = shift.nightEndTime;
    if (ns === '00:00' && ne === '00:00' && typeof shift.nightHours === 'number' && shift.nightHours > 0) {
      return Math.max(0, Math.min(24, Math.round(shift.nightHours * 100) / 100));
    }
    if (
      parseTimeMinutes(ns) !== null &&
      parseTimeMinutes(ne) !== null &&
      !(ns === '00:00' && ne === '00:00')
    ) {
      const explicitOverlap = computeNightOverlapHours(shift.startTime, shift.endTime, ns, ne);
      if (explicitOverlap > 0) return explicitOverlap;
    }
    if (typeof shift.nightHours === 'number' && shift.nightHours > 0) {
      return Math.max(0, Math.min(24, Math.round(shift.nightHours * 100) / 100));
    }
  }

  // Always compute real overlap with the standard 22:00-06:00 night window
  // so 16:00-00:00 / 16:00-24:00 afternoon shifts always count 2 h even if hasNightHours was false.
  const realOverlap = computeNightOverlapHours(shift.startTime, shift.endTime, '22:00', '06:00');
  if (realOverlap > 0) return realOverlap;

  // Safety net: official SSTT afternoon shifts on non-piscinero staff are 16:00-00:00 (2 h night)
  if (
    !isPoolMember &&
    (shift.id === 'turno_tarde' || shift.id === 'turno_t81' || shift.id === 'turno_t82')
  ) {
    return 2;
  }

  return 0;
}

export function formatHoursLabel(hours: number): string {
  const rounded = Math.round(Number(hours || 0) * 100) / 100;
  if (rounded <= 0) return '0 h';
  const txt = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
  return `${txt} h`;
}

export function buildNightFields(shift: {
  hasNightHours?: boolean;
  nightStartTime?: string;
  nightEndTime?: string;
  nightHours?: number;
}) {
  if (!shift || !shift.hasNightHours) {
    return { hasNightHours: false, nightStartTime: '00:00', nightEndTime: '00:00', nightHours: 0 };
  }
  const isFixed = shift.nightStartTime === '00:00' && shift.nightEndTime === '00:00';
  const ns = isFixed
    ? '00:00'
    : parseTimeMinutes(shift.nightStartTime) !== null
    ? (shift.nightStartTime as string)
    : '22:00';
  const ne = isFixed
    ? '00:00'
    : parseTimeMinutes(shift.nightEndTime) !== null
    ? (shift.nightEndTime as string)
    : '06:00';
  const nh = Math.max(0, Math.min(24, Math.round(Number(shift.nightHours || 0) * 100) / 100));
  return { hasNightHours: true, nightStartTime: ns, nightEndTime: ne, nightHours: nh };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return `rgba(79, 70, 229, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(n => Number.isNaN(n))) return `rgba(79, 70, 229, ${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function hexToRgbArr(hex: string): [number, number, number] {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return [79, 70, 229];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(n => Number.isNaN(n))) return [79, 70, 229];
  return [r, g, b];
}

export interface ShiftVisualStyle {
  bg: string;
  text: string;
  subText: string;
  border: string;
  bgRgb: [number, number, number];
  textRgb: [number, number, number];
}

function buildShiftStyle(bg: string, text: string, subText: string, border: string): ShiftVisualStyle {
  return {
    bg,
    text,
    subText,
    border,
    bgRgb: hexToRgbArr(bg),
    textRgb: hexToRgbArr(text),
  };
}

export function getShiftVisualStyle(shift?: ShiftType | null): ShiftVisualStyle {
  if (!shift) {
    return buildShiftStyle('#F1F5F9', '#334155', '#64748B', '#CBD5E1');
  }

  const id = String(shift.id || '');
  const code = normalizeCodeKey(shift.code);
  const nameNorm = String(shift.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  // M81 y M82 -> fondo amarillo
  if (id === 'turno_m81' || id === 'turno_m82' || code === 'M81' || code === 'M82') {
    return buildShiftStyle('#FDE047', '#422006', '#713F12', '#CA8A04');
  }

  // Turnos de tarde -> fondo verde
  if (
    id === 'turno_tarde' ||
    id === 'turno_t81' ||
    id === 'turno_t82' ||
    id === 'turno_piscina_t' ||
    code === 'T' ||
    code === 'T81' ||
    code === 'T82' ||
    code === 'TAR' ||
    nameNorm.includes('tarde')
  ) {
    return buildShiftStyle('#4ADE80', '#052E16', '#14532D', '#16A34A');
  }

  // Asuntos propios (AP, 1 día anual independiente) -> rosa/magenta claro
  if (id === 'estado_ap' || code === 'AP' || nameNorm.includes('asuntos propios')) {
    return buildShiftStyle('#FCE7F3', '#9D174D', '#BE185D', '#DB2777');
  }

  // Permiso de matrimonio (MAT, permiso legal retribuido — no descuenta H.E.) -> dorado suave
  if (
    id === 'estado_matrimonio' ||
    code === 'MAT' ||
    code === 'PMAT' ||
    nameNorm.includes('matrimonio') ||
    nameNorm.includes('boda')
  ) {
    return buildShiftStyle('#FEF3C7', '#92400E', '#B45309', '#D97706');
  }

  // Permisos retribuidos (P, por compensación de horas extras) -> fondo rojo
  if (
    id === 'estado_asuntos' ||
    code === 'P' ||
    nameNorm.includes('permiso')
  ) {
    return buildShiftStyle('#DC2626', '#FFFFFF', '#FEE2E2', '#B91C1C');
  }

  // Vacaciones -> fondo morado claro (legible en pantalla e impresión)
  if (id === 'estado_vacaciones' || code === 'V' || code === 'VAC' || nameNorm.includes('vacacion')) {
    return buildShiftStyle('#D8B4FE', '#4C1D95', '#5B21B6', '#A855F7');
  }

  // Descanso -> fondo blanco
  if (
    id === 'estado_libre' ||
    code === 'D' ||
    code === 'L' ||
    nameNorm.includes('descanso') ||
    nameNorm.includes('dia libre')
  ) {
    return buildShiftStyle('#FFFFFF', '#1E293B', '#64748B', '#CBD5E1');
  }

  // Otros turnos SSTT / Piscina y estados diferenciados
  if (id === 'turno_manana' || (code === 'M' && !nameNorm.includes('piscina'))) {
    return buildShiftStyle('#2563EB', '#FFFFFF', '#DBEAFE', '#1D4ED8');
  }
  if (id === 'turno_piscina_m' || (code === 'M' && nameNorm.includes('piscina'))) {
    return buildShiftStyle('#22D3EE', '#083344', '#0E7490', '#06B6D4');
  }
  if (id === 'turno_m6' || code === 'M6') {
    return buildShiftStyle('#E0E7FF', '#3730A3', '#4F46E5', '#A5B4FC');
  }
  if (id === 'turno_guardia' || code === 'G') {
    return buildShiftStyle('#CCFBF1', '#0F766E', '#0D9488', '#5EEAD4');
  }
  if (id === 'turno_mt' || id === 'turno_piscina_mt' || code === 'MT') {
    return buildShiftStyle('#FFEDD5', '#9A3412', '#C2410C', '#FDBA74');
  }
  if (id === 'turno_noche' || code === 'N' || code === 'NOC') {
    return buildShiftStyle('#1E1B4B', '#FFFFFF', '#C7D2FE', '#312E81');
  }
  // SFD, IT, BE, ERT -> fondo gris
  if (
    id === 'estado_enfermo' ||
    id === 'estado_be' ||
    id === 'estado_sfd' ||
    id === 'estado_ert' ||
    code === 'IT' ||
    code === 'ENF' ||
    code === 'BE' ||
    code === 'SFD' ||
    code === 'SDF' ||
    code === 'ERT'
  ) {
    return buildShiftStyle('#D1D5DB', '#1F2937', '#4B5563', '#9CA3AF');
  }
  if (id === 'estado_festivo' || code === 'F') {
    return buildShiftStyle('#FCE7F3', '#9D174D', '#BE185D', '#F9A8D4');
  }
  if (id === 'estado_ls' || code === 'LS') {
    return buildShiftStyle('#E0F2FE', '#075985', '#0284C7', '#7DD3FC');
  }
  if (id === 'estado_curso' || code === 'C') {
    return buildShiftStyle('#E0E7FF', '#3730A3', '#4F46E5', '#A5B4FC');
  }
  if (id === 'estado_ai' || code === 'AI') {
    return buildShiftStyle('#450A0A', '#FEE2E2', '#FECACA', '#7F1D1D');
  }

  // Turnos personalizados creados por el usuario
  const [r, g, b] = hexToRgbArr(shift.color || '#4F46E5');
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const bg = shift.color && /^#[0-9A-Fa-f]{6}$/.test(shift.color) ? shift.color : '#4F46E5';
  if (luminance > 0.65) {
    return buildShiftStyle(bg, '#1E293B', '#475569', '#94A3B8');
  }
  return buildShiftStyle(bg, '#FFFFFF', '#F1F5F9', bg);
}

export function getRoleBadgeStyle(role?: string) {
  const norm = String(role || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!norm) return ROLE_PALETTES[0];
  if (/(piscin)/.test(norm)) return ROLE_PALETTES[1];
  if (/(encarg|jefe|resp|coord|superv|direc)/.test(norm)) return ROLE_PALETTES[3];
  if (/(tecnic|oficial|espec|maestr)/.test(norm)) return ROLE_PALETTES[5];
  if (/(aux|ayud|oper|peon|apoyo)/.test(norm)) return ROLE_PALETTES[2];
  if (/(cond|chofer|repart|logist|carret)/.test(norm)) return ROLE_PALETTES[3];
  if (/(caj|atencion|recep|vent|mostr|depend)/.test(norm)) return ROLE_PALETTES[4];
  if (/(almacen|limp|manten|segur)/.test(norm)) return ROLE_PALETTES[5];
  let hash = 0;
  for (let i = 0; i < norm.length; i++) hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  return ROLE_PALETTES[hash % ROLE_PALETTES.length];
}

export function sortTeamMembers(members: TeamMember[]): TeamMember[] {
  return [...(members || [])].sort((a, b) => {
    const oa = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder) ? a.sortOrder : Number.MAX_SAFE_INTEGER;
    const ob = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder) ? b.sortOrder : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    return String(a.name || '').localeCompare(String(b.name || ''), 'es');
  });
}

export function classifyShiftPeriod(shift?: ShiftType | null): 'manana' | 'tarde' | 'noche' | 'absence' | 'otro' {
  if (!shift) return 'otro';
  if (isAbsenceShift(shift)) return 'absence';
  const n = String(shift.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const c = String(shift.code || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (n.includes('noche') || c === 'n' || c === 'noc') return 'noche';
  if (n.includes('tarde') || c === 't' || c === 'tar') return 'tarde';
  if (n.includes('manana') || c === 'm' || c === 'man') return 'manana';
  if (shift.hasNightHours) return 'noche';
  const mins = parseTimeMinutes(shift.startTime);
  if (mins !== null) {
    if (mins >= 21 * 60 || mins < 5 * 60) return 'noche';
    if (mins >= 13 * 60 && mins < 21 * 60) return 'tarde';
    if (mins >= 5 * 60 && mins < 13 * 60) return 'manana';
  }
  return 'otro';
}

export function isTardeShiftMissingNight(shift?: ShiftType | null): boolean {
  if (!shift || isAbsenceShift(shift) || shift.hasNightHours) return false;
  const overlap = computeNightOverlapHours(shift.startTime, shift.endTime, '22:00', '06:00');
  return overlap > 0;
}

export function ledgerIdFromYearMember(year: number, memberId: string): string {
  return sanitizeId(`y${year}_${memberId}`);
}

export function vacationPlanIdFromYearMember(year: number, memberId: string): string {
  return sanitizeId(`vac${year}_${memberId}`);
}

export const DEFAULT_JEFE_SSTT_VACATION_DAYS = 30;
export const DEFAULT_FIJO_VACATION_DAYS = 50;
export const DEFAULT_FD_VACATION_DAYS = 42;
export const DEFAULT_AP_DAYS = 1;

const LEGACY_VAC_ALLOWANCE_VALUES = new Set([51, 31, 26]);

export type MemberContractType =
  | 'jefe_sstt'
  | 'fijo_discontinuo'
  | 'prejubilacion'
  | 'sustitucion_vacaciones'
  | 'fijo';

export function getMemberContractType(
  member?: { name?: string | null; role?: string | null; notes?: string | null } | null
): MemberContractType {
  if (!member) return 'fijo';
  const txt = `${member.role || ''} ${member.notes || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const nameNorm = String(member.name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (txt.includes('discontinuo') || /\bfd\b/.test(txt) || /\bsfd\b/.test(txt)) {
    return 'fijo_discontinuo';
  }
  if (isLeaderMember(member)) {
    return 'jefe_sstt';
  }
  if (txt.includes('prejubilac') || txt.includes('relevo')) {
    return 'prejubilacion';
  }
  if (txt.includes('sustituc') && txt.includes('vacac')) {
    return 'sustitucion_vacaciones';
  }
  if (nameNorm.includes('mingorance')) {
    return 'fijo_discontinuo';
  }
  if (nameNorm.includes('frederic') || nameNorm.includes('perrin')) {
    return 'prejubilacion';
  }
  if (nameNorm.includes('kevin')) {
    return 'sustitucion_vacaciones';
  }
  return 'fijo';
}

export function getMemberContractLabel(
  member?: { name?: string | null; role?: string | null; notes?: string | null } | null
): string {
  switch (getMemberContractType(member)) {
    case 'jefe_sstt':
      return 'Jefe / Responsable SSTT';
    case 'fijo_discontinuo':
      return 'Fijo discontinuo';
    case 'prejubilacion':
      return 'Cobertura prejubilación';
    case 'sustitucion_vacaciones':
      return 'Sustitución de vacaciones';
    default:
      return 'Fijo';
  }
}

export function getSuggestedContractUpdate(
  member?: { name?: string | null; role?: string | null; notes?: string | null } | null
): { role?: string; notes?: string } | null {
  if (!member) return null;
  const roleStr = String(member.role || '').trim();
  const notesStr = String(member.notes || '').trim();
  const roleNorm = roleStr.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const notesNorm = notesStr.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const nameNorm = String(member.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const patch: { role?: string; notes?: string } = {};
  if (nameNorm.includes('mingorance')) {
    if (!roleNorm || roleNorm === 'piscinero') {
      patch.role = 'Piscinero Fijo Discontinuo';
    }
    if (!notesNorm.includes('discontinuo') && !/\bfd\b/.test(notesNorm)) {
      patch.notes = notesStr ? `FD · ${notesStr}` : 'FD · Rotación independiente Piscina';
    }
  } else if (nameNorm.includes('frederic') || nameNorm.includes('perrin')) {
    if (!notesNorm.includes('prejubilac') && !notesNorm.includes('relevo')) {
      patch.notes = notesStr
        ? `${notesStr} · Cobertura prejubilación`
        : 'Rotación independiente Piscina · Cobertura prejubilación';
    }
  } else if (nameNorm.includes('kevin')) {
    if (!notesNorm.includes('sustituc')) {
      patch.notes = notesStr
        ? `${notesStr} · Contrato sustitución de vacaciones`
        : 'Rotación independiente Piscina · Cobertura fines de semana · Contrato sustitución de vacaciones';
    }
  }
  return patch.role || patch.notes ? patch : null;
}

export function isFijoDiscontinuoMember(
  member?: { name?: string | null; role?: string | null; notes?: string | null } | null
): boolean {
  return getMemberContractType(member) === 'fijo_discontinuo';
}

export function getMemberContractVacationDays(
  member?: { name?: string | null; role?: string | null; notes?: string | null } | null
): number {
  const ct = getMemberContractType(member);
  if (ct === 'jefe_sstt') return DEFAULT_JEFE_SSTT_VACATION_DAYS;
  if (ct === 'fijo_discontinuo') return DEFAULT_FD_VACATION_DAYS;
  return DEFAULT_FIJO_VACATION_DAYS;
}

/**
 * Resolves a member's annual vacation allowance (excluding the separate 1 AP day).
 * Automatically maps legacy bundled/placeholder defaults (51, 31, 26) — and 50 for
 * Jefe SSTT (30) or fijo discontinuo (42) workers previously stored as fijo —
 * to the contract allowance while respecting any other custom value.
 */
export function resolveMemberVacationAllowance(
  member?: { name?: string | null; role?: string | null; notes?: string | null; vacationAllowance?: number } | null,
  ledgerVacAllowance?: number
): number {
  const contractDefault = getMemberContractVacationDays(member);
  const raw =
    typeof ledgerVacAllowance === 'number'
      ? ledgerVacAllowance
      : typeof member?.vacationAllowance === 'number'
      ? member.vacationAllowance
      : undefined;
  if (
    typeof raw !== 'number' ||
    !Number.isFinite(raw) ||
    raw <= 0 ||
    LEGACY_VAC_ALLOWANCE_VALUES.has(raw) ||
    (contractDefault === DEFAULT_FD_VACATION_DAYS && raw === DEFAULT_FIJO_VACATION_DAYS) ||
    (contractDefault === DEFAULT_JEFE_SSTT_VACATION_DAYS && raw === DEFAULT_FIJO_VACATION_DAYS)
  ) {
    return contractDefault;
  }
  return raw;
}

export function createEmptyLedger(year: number, member: TeamMember, ownerId = ''): AnnualHourLedger {
  return {
    id: ledgerIdFromYearMember(year, member.id),
    ownerId,
    year,
    memberId: member.id,
    fuerzasMayorAllowance: 32,
    vacacionesAllowance: resolveMemberVacationAllowance(member),
    vacacionesCarryover: 0,
    hExtrasCarryover: 0,
    apDate: '',
    observations: '',
    months: {},
  };
}

export function normalizeCodeKey(code?: string): string {
  return String(code || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * Matches ONLY "Asuntos propios" (AP), strictly separate from "Permiso retribuido" (P, comp. H.E.).
 */
export function isApShift(shift?: Pick<ShiftType, 'id' | 'code' | 'name'> | null): boolean {
  if (!shift) return false;
  const id = String(shift.id || '');
  const code = normalizeCodeKey(shift.code);
  const nameNorm = String(shift.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (id === 'estado_ap') return true;
  if (code === 'AP') return true;
  if (nameNorm.includes('asuntos propios')) return true;
  return false;
}

/**
 * Matches ONLY "Permiso de matrimonio" (MAT — legal paid leave, does NOT deduct H.E. or vacation).
 */
export function isMarriageLeaveShift(shift?: Pick<ShiftType, 'id' | 'code' | 'name'> | null): boolean {
  if (!shift) return false;
  const id = String(shift.id || '');
  const code = normalizeCodeKey(shift.code);
  const nameNorm = String(shift.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return (
    id === 'estado_matrimonio' ||
    code === 'MAT' ||
    code === 'PMAT' ||
    nameNorm.includes('matrimonio') ||
    nameNorm.includes('boda')
  );
}

/**
 * Matches ONLY "Permiso retribuido" (P — compensación de horas extras), separate from AP and MAT.
 */
export function isPermisoRetribuidoShift(shift?: Pick<ShiftType, 'id' | 'code' | 'name'> | null): boolean {
  if (!shift || isApShift(shift) || isMarriageLeaveShift(shift)) return false;
  const id = String(shift.id || '');
  const code = normalizeCodeKey(shift.code);
  const nameNorm = String(shift.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return id === 'estado_asuntos' || code === 'P' || nameNorm.includes('permiso');
}

/**
 * Matches sick-leave shifts corresponding to IT (Incapacidad Temporal / Baja médica).
 * Strictly excludes BE (Baja empresa).
 */
export function isItShift(shift?: Pick<ShiftType, 'id' | 'code' | 'name'> | null): boolean {
  if (!shift) return false;
  const id = String(shift.id || '');
  const code = normalizeCodeKey(shift.code);
  const nameNorm = String(shift.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (id === 'estado_be' || code === 'BE' || nameNorm.includes('baja empresa')) return false;
  return (
    id === 'estado_enfermo' ||
    code === 'IT' ||
    code === 'ENF' ||
    nameNorm.includes('baja medica') ||
    nameNorm.includes('incapacidad temporal')
  );
}

export function isPiscinaShift(shift?: ShiftType | null): boolean {
  if (!shift || isAbsenceShift(shift)) return false;
  if (PISCINA_SHIFT_IDS.includes(shift.id)) return true;
  const n = String(shift.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const c = normalizeCodeKey(shift.code);
  return n.includes('piscina') || c === 'M6';
}

export function isPiscineroMember(member?: TeamMember | null): boolean {
  if (!member) return false;
  const roleNorm = String(member.role || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (roleNorm.includes('piscin')) return true;

  const nameNorm = String(member.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  const isKnownPiscinero =
    nameNorm.includes('lasheras') ||
    nameNorm.includes('mingorance') ||
    nameNorm.includes('frederic') ||
    nameNorm.includes('perrin') ||
    nameNorm.includes('kevin');
  if (isKnownPiscinero && (roleNorm === '' || roleNorm.includes('tecnic') || roleNorm.includes('sstt'))) {
    return true;
  }
  return false;
}

export function isLeaderMember(member?: { role?: string | null } | null): boolean {
  if (!member) return false;
  const roleNorm = String(member.role || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return /(responsable|encargad|jefe|jefa|coord|superv|direc)/.test(roleNorm);
}

/**
 * Returns the member's FTE weight for gross headcount ("Plantilla bruta").
 * Angel Lasheras works a 20% reduced schedule (32 h/week vs 40 h/week = 0.8 FTE).
 */
export function getMemberFteWeight(member?: { name?: string | null } | null): number {
  if (!member) return 1;
  const nameNorm = String(member.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (nameNorm.includes('lashera')) return 0.8;
  return 1;
}

export function getAllowedShiftsForMember(member: TeamMember, workShifts: ShiftType[]): ShiftType[] {
  const explicitIds = Array.isArray(member.allowedShiftIds) ? member.allowedShiftIds : [];
  if (explicitIds.length > 0) {
    const filtered = workShifts.filter(s => explicitIds.includes(s.id));
    if (filtered.length > 0) return filtered;
  }
  const hasPoolShifts = workShifts.some(isPiscinaShift);
  if (!hasPoolShifts) return workShifts;
  if (isPiscineroMember(member)) {
    const pool = workShifts.filter(isPiscinaShift);
    return pool.length > 0 ? pool : workShifts;
  }
  const ssttOnly = workShifts.filter(s => !isPiscinaShift(s));
  return ssttOnly.length > 0 ? ssttOnly : workShifts;
}


