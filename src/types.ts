export type AppTab = 'cuadrante' | 'nocturnidad' | 'contabilidad' | 'vacaciones' | 'equipo' | 'turnos' | 'historial';
export type ScheduleScope = 'semana' | 'mes';
export type ViewMode = 'all' | 'single';
export type StatsPeriod = 'semana' | 'mes' | 'todo';
export type RotationMode =
  | 'auto'
  | 'weekly_same_shift'
  | 'balance_mixed'
  | 'fixed_shift_rotate_rest'
  | 'sstt_sat_fri_1t'
  | 'piscina_low_10_4';
export type PlanTargetGroup = 'all' | 'sstt' | 'piscina';
export type PiscinaSeason = 'auto' | 'low' | 'high';

export interface FirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export interface Team {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  isDefault: boolean;
}

export interface ShiftType {
  id: string;
  ownerId?: string;
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  color: string;
  minStaff: number;
  maxStaff: number;
  sortOrder: number;
  active: boolean;
  hasNightHours?: boolean;
  nightStartTime?: string;
  nightEndTime?: string;
  nightHours?: number;
}

export interface TeamMember {
  id: string;
  ownerId?: string;
  name: string;
  role: string;
  employeeNumber?: string;
  vacationAllowance?: number;
  allowedShiftIds: string[];
  preferredShiftIds: string[];
  unavailableDays: string[];
  maxWeeklyShifts: number;
  notes: string;
  sortOrder?: number;
  active: boolean;
}

export interface ScheduleEntry {
  id: string;
  ownerId?: string;
  weekId: string;
  dayIndex: number;
  shiftTypeId: string;
  memberId: string;
  memberName: string;
  note?: string;
  extraHours?: number;
  compensatedHours?: number;
}

export interface ShiftOverride {
  startTime?: string;
  endTime?: string;
}

export interface WeeklySchedule {
  id: string;
  ownerId?: string;
  weekStart: string;
  label: string;
  instructions?: string;
  summary?: string;
  status?: 'draft' | 'published';
  shiftOverrides?: Record<string, ShiftOverride>;
  shiftOverridesJson?: string;
}

export type AccountingConceptKey =
  | 'hExtras'
  | 'disfrutados'
  | 'fuerzasMayor'
  | 'vacaciones'
  | 'asuntosPropios'
  | 'bajasHoras'
  | 'formacion'
  | 'ccooHoras'
  | 'otros'
  | 'nocturnidadManual';

export interface AnnualMonthHours {
  hExtras?: number;
  disfrutados?: number;
  fuerzasMayor?: number;
  vacaciones?: number;
  asuntosPropios?: number;
  bajasHoras?: number;
  formacion?: number;
  ccooHoras?: number;
  otros?: number;
  nocturnidadManual?: number;
  note?: string;
}

export interface AnnualHourLedger {
  id: string;
  ownerId?: string;
  year: number;
  memberId: string;
  fuerzasMayorAllowance: number;
  vacacionesAllowance: number;
  vacacionesCarryover?: number;
  hExtrasCarryover?: number;
  apDate: string;
  observations: string;
  months: Record<string, AnnualMonthHours>;
}

export interface AnnualVacationPlan {
  id: string;
  ownerId?: string;
  year: number;
  memberId: string;
  memberName: string;
  sourceFileName: string;
  updatedAt: string;
  days: Record<string, string>;
}

export interface TeamWorkspace {
  shiftTypes: ShiftType[];
  teamMembers: TeamMember[];
  schedules: WeeklySchedule[];
  entries: ScheduleEntry[];
  ledgers?: AnnualHourLedger[];
  vacationPlans?: AnnualVacationPlan[];
  changes?: ScheduleChangeLog[];
}

export interface GroupRuleProfile {
  rotationMode: RotationMode;
  balanceTardes: boolean;
  balanceMorningNight: boolean;
  balanceWeekends: boolean;
  respectConstraints: boolean;
  avoidNightToMorning: boolean;
  consecutiveRestDays: boolean;
  markRestWithFreeCode: boolean;
  instructions: string;
  piscinaSeason?: PiscinaSeason;
  piscinaLowWorkDays?: number;
  piscinaLowRestDays?: number;
  piscinaCoverShiftType?: 'manana' | 'tarde';
  piscinaMainMemberId?: string;
  piscinaFdMemberId?: string;
  piscinaCycleAnchorDate?: string;
}

export interface RotationOptions {
  rotationMode: RotationMode;
  balanceTardes: boolean;
  balanceMorningNight: boolean;
  balanceWeekends: boolean;
  respectConstraints: boolean;
  avoidNightToMorning: boolean;
  consecutiveRestDays: boolean;
  markRestWithFreeCode: boolean;
  cargoCoverageRule: string;
  excludeFromTardesMemberIds: string[];
  ssttRules?: GroupRuleProfile;
  piscinaRules?: GroupRuleProfile;
}

export interface AiQuestion {
  id: string;
  question: string;
  quickOptions: string[];
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiTeamState {
  expanded: boolean;
  showRotationAdvanced: boolean;
  rotationOptions: RotationOptions;
  instructions: string;
  syncedWeekStart: string;
  questions: AiQuestion[];
  answers: Record<string, string>;
  chatHistory: AiChatMessage[];
  chatInput: string;
  warnings: string[];
  loadingMode: 'criteria' | 'chat' | 'generate' | null;
  generateProgress: string | null;
  multiWeekResultMsg: string | null;
  errorMsg: string | null;
  selectedWeekCount: number;
}

export interface CellPickerState {
  teamId: string;
  memberId: string;
  dayIndex: number;
}

export interface MonthPickerState {
  teamId: string;
  memberId: string;
  weekStart: string;
  weekId: string;
  weekLabel: string;
  dayIndex: number;
  dayNumber: number;
  fullDay: string;
  monthShort: string;
}

export interface StatsModalState {
  teamId: string;
  memberId: string;
  period: StatsPeriod;
  loading: boolean;
}

export interface ClearModalState {
  teamId: string;
  scope: ScheduleScope;
  targetGroup: PlanTargetGroup;
  entryCount: number;
  countsByGroup: { all: number; sstt: number; piscina: number };
  loadingCount: boolean;
  clearing: boolean;
  confirmed: boolean;
  errorMsg: string | null;
}

export interface MemberModalState {
  teamId: string;
  memberId: string | null;
}

export interface ShiftModalState {
  teamId: string;
  mode: 'new_shift' | 'new_absence' | 'edit_time' | 'edit_night';
  shiftId?: string;
}

export interface TeamModalState {
  mode: 'create' | 'rename';
  teamId?: string;
  initialName: string;
}

export interface MonthPlanModalState {
  teamId: string;
}

export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  isLocalDemo?: boolean;
}

export type ViewerAccessScope = 'full' | 'cuadrante_only';

export interface AuthorizedViewer {
  id: string;
  ownerId: string;
  viewerEmail: string;
  viewerName: string;
  canViewEmployeeNumbers: boolean;
  accessScope?: ViewerAccessScope;
  linkedMemberId?: string;
  active: boolean;
  updatedAt: string;
}

export interface ViewerInvite {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerDisplayName: string;
  viewerEmail: string;
  viewerName: string;
  canViewEmployeeNumbers: boolean;
  accessScope?: ViewerAccessScope;
  linkedMemberId?: string;
  active: boolean;
  updatedAt: string;
}

export interface MemberPrivateInfo {
  id: string;
  ownerId: string;
  memberId: string;
  employeeNumber: string;
}

export interface ScheduleChangeLog {
  id: string;
  ownerId: string;
  timestamp: string;
  actorEmail: string;
  action: 'edit' | 'swap' | 'publish' | 'unpublish' | 'clear' | 'plan' | 'restore';
  summary: string;
  weekLabel?: string;
}

export interface PublicTechLink {
  id: string;
  ownerId: string;
  label: string;
  linkedMemberId: string;
  active: boolean;
  updatedAt: string;
  availableMonths: string[];
}

export interface PublicTechMemberLite {
  id: string;
  name: string;
  role: string;
}

export interface PublicTechDayCell {
  c: string;
  s: string;
  e: string;
  col: string;
  a: boolean;
  n?: number;
  nt?: string;
}

export interface PublicTechTeamMonth {
  name: string;
  members: PublicTechMemberLite[];
  days: Record<string, Record<string, PublicTechDayCell>>;
}

export interface PublicTechMonth {
  id: string;
  token: string;
  ownerId: string;
  updatedAt: string;
  teams: Record<string, PublicTechTeamMonth>;
}
