import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AiWeeksModal,
  CellPickerModal,
  ClearScheduleModal,
  MemberModal,
  MonthAbsenceRangeInput,
  MonthInspectResult,
  MonthPickerModal,
  MonthPlanDetectedAbsence,
  MonthPlanModal,
  MonthPlanReport,
  ShiftModal,
  TeamModal,
} from './components/ActionModals';
import {
  AssignMemberMonthModal,
  AssignMemberMonthParams,
  AssignMemberMonthResult,
} from './components/AssignMemberMonthModal';
import { BackupModal, TurnosProBackupPayload } from './components/BackupModal';
import { BalancePanelModal } from './components/BalancePanelModal';
import { HistoryTab } from './components/HistoryTab';
import { ImportExcelScheduleModal, ExcelScheduleImportPayload } from './components/ImportExcelScheduleModal';
import { AccountingTab } from './components/AccountingTab';
import { MonthlyGrid } from './components/MonthlyGrid';
import { MyShiftsView } from './components/MyShiftsView';
import { NightControlTab } from './components/NightControlTab';
import { PublicTechScheduleView } from './components/PublicTechScheduleView';
import { ScheduleToolbar } from './components/ScheduleToolbar';
import { ShiftsTab } from './components/ShiftsTab';
import { ShareMemberShiftModal } from './components/ShareMemberShiftModal';
import { ShiftSwapModal } from './components/ShiftSwapModal';
import { StatsModal } from './components/StatsModal';
import { TeamTab } from './components/TeamTab';
import { TopNav } from './components/TopNav';
import { VacationsTab } from './components/VacationsTab';
import { ViewerAccessModal } from './components/ViewerAccessModal';
import { WeeklyGrid } from './components/WeeklyGrid';
import {
  auth,
  db,
  entriesCol,
  entriesColPath,
  entryDoc,
  formatAuthErr,
  googleProvider,
  handleFirestoreError,
  LOCAL_DEMO_STORAGE_KEY,
  OperationType,
  teamSubCol,
  teamSubColPath,
  teamSubDoc,
  testConnection,
} from './services/firebaseClient';
import {
  AiQuestion,
  AiTeamState,
  AnnualHourLedger,
  AnnualMonthHours,
  AnnualVacationPlan,
  AppTab,
  AppUser,
  AuthorizedViewer,
  CellPickerState,
  ClearModalState,
  MemberModalState,
  MemberPrivateInfo,
  MonthPickerState,
  PlanTargetGroup,
  PublicTechLink,
  RotationOptions,
  ScheduleChangeLog,
  ScheduleEntry,
  ScheduleScope,
  ShiftModalState,
  ShiftOverride,
  ShiftType,
  StatsModalState,
  StatsPeriod,
  Team,
  TeamMember,
  TeamModalState,
  TeamWorkspace,
  ViewerAccessScope,
  ViewerInvite,
  ViewMode,
  WeeklySchedule,
} from './types';
import {
  addDays,
  buildNightFields,
  computeNightOverlapHours,
  DAYS,
  DEFAULT_ABSENCE_SHIFTS,
  DEFAULT_ROTATION_OPTIONS,
  DEFAULT_SHIFTS,
  DEFAULT_TEAM_ID,
  formatWeekLabel,
  FULL_MONTHS,
  getMemberContractVacationDays,
  getSuggestedContractUpdate,
  getMondayIso,
  getWeeksInMonth,
  isAbsenceShift,
  isPiscineroMember,
  isTardeShiftMissingNight,
  ledgerIdFromYearMember,
  MONTH_KEYS,
  normalizeCodeKey,
  parseIsoDate,
  parseOverrides,
  resolveMemberShiftId,
  sanitizeId,
  shiftHourString,
  sortTeamMembers,
  SSTT_MEMBERS,
  SSTT_SHIFTS,
  vacationPlanIdFromYearMember,
  weekIdFromMonday,
} from './utils/dateAndShift';
import { buildJanuary2027Entries, JANUARY_2027_WEEKS } from './utils/january2027Preset';
import {
  callScheduleApi,
  enforceSsttMinimumCoverage,
  LockedAbsenceInput,
  LockedExistingEntry,
  MemberEquityStats,
  PreviousWeekContext,
} from './utils/localPlanner';
import { classifyShiftPeriod } from './utils/dateAndShift';
import { RosterDiffResult } from './utils/rosterExcel';
import { exportSchedulePdf } from './utils/pdfExport';
import {
  buildViewerInviteId,
  emailToViewerKey,
  normalizeViewerEmail,
} from './utils/viewerAccess';
import {
  buildPublicTechSnapshots,
  generatePublicTechToken,
  getPublicTechTokenFromUrl,
} from './utils/publicTechLinks';

const OWNER_EMAIL = 'ferny83.13@gmail.com';

function buildWeekLockedAbsencesFromPlans(
  ws: TeamWorkspace,
  targetWeekStart: string,
  allowedDayIndices?: Set<number>
): LockedAbsenceInput[] {
  const plans = ws.vacationPlans || [];
  if (plans.length === 0) return [];
  const shiftMap = new Map(ws.shiftTypes.map(s => [s.id, s]));
  const members = sortTeamMembers(ws.teamMembers).filter(m => m.active);
  const result: LockedAbsenceInput[] = [];

  members.forEach(member => {
    for (let d = 0; d < 7; d++) {
      if (allowedDayIndices && !allowedDayIndices.has(d)) continue;
      const iso = addDays(targetWeekStart, d);
      const yr = Number(iso.slice(0, 4));
      const plan = plans.find(p => Number(p.year) === yr && p.memberId === member.id);
      const shiftId = plan?.days?.[iso];
      if (!shiftId) continue;
      const sh = shiftMap.get(shiftId);
      if (!sh || !isAbsenceShift(sh)) continue;
      result.push({
        memberId: member.id,
        memberName: member.name,
        dayIndex: d,
        shiftTypeId: sh.id,
        shiftCode: sh.code,
        shiftName: sh.name,
      });
    }
  });
  return result;
}

function formatDayNumbersCompact(days: number[]): string {
  const sorted = Array.from(new Set(days)).sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
  return ranges.join(', ');
}

interface LocalDemoStore {
  teams: Team[];
  workspaces: Record<string, TeamWorkspace>;
  entriesByTeamWeek: Record<string, Record<string, ScheduleEntry[]>>;
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Error inesperado en la aplicación.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f6f8f7] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-rose-200 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-bold text-rose-800">No se pudo completar la operación</h2>
            <p className="text-xs text-slate-600 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white text-xs font-semibold cursor-pointer"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ROTATION_STORAGE_PREFIX = 'turnospro_rotation_v2_';
const SSTT_SATFRI_MIGRATION_PREFIX = 'turnospro_sstt_satfri_migrated_v1_';

function loadSavedRotationOptions(teamId: string): RotationOptions {
  const base: RotationOptions = {
    ...DEFAULT_ROTATION_OPTIONS,
    excludeFromTardesMemberIds: [...DEFAULT_ROTATION_OPTIONS.excludeFromTardesMemberIds],
    ssttRules: DEFAULT_ROTATION_OPTIONS.ssttRules ? { ...DEFAULT_ROTATION_OPTIONS.ssttRules } : undefined,
    piscinaRules: DEFAULT_ROTATION_OPTIONS.piscinaRules ? { ...DEFAULT_ROTATION_OPTIONS.piscinaRules } : undefined,
  };
  try {
    const raw = localStorage.getItem(`${ROTATION_STORAGE_PREFIX}${teamId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RotationOptions>;
      if (parsed && typeof parsed === 'object') {
        const mergedSstt = parsed.ssttRules ? { ...base.ssttRules!, ...parsed.ssttRules } : base.ssttRules;
        const migrationKey = `${SSTT_SATFRI_MIGRATION_PREFIX}${teamId}`;
        if (mergedSstt && !localStorage.getItem(migrationKey)) {
          if (mergedSstt.rotationMode === 'auto') {
            mergedSstt.rotationMode = 'sstt_sat_fri_1t';
            mergedSstt.balanceWeekends = true;
            mergedSstt.balanceTardes = true;
          }
          localStorage.setItem(migrationKey, '1');
        }
        return {
          ...base,
          ...parsed,
          excludeFromTardesMemberIds: Array.isArray(parsed.excludeFromTardesMemberIds)
            ? parsed.excludeFromTardesMemberIds
            : base.excludeFromTardesMemberIds,
          ssttRules: mergedSstt,
          piscinaRules: parsed.piscinaRules ? { ...base.piscinaRules!, ...parsed.piscinaRules } : base.piscinaRules,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return base;
}

function saveRotationOptionsToStorage(teamId: string, opts: RotationOptions) {
  try {
    localStorage.setItem(`${ROTATION_STORAGE_PREFIX}${teamId}`, JSON.stringify(opts));
  } catch {
    // ignore storage errors
  }
}

function createInitialAiState(weekStart: string, instructions = '', teamId = DEFAULT_TEAM_ID): AiTeamState {
  return {
    expanded: true,
    showRotationAdvanced: false,
    rotationOptions: loadSavedRotationOptions(teamId),
    instructions,
    syncedWeekStart: weekStart,
    questions: [],
    answers: {},
    chatHistory: [],
    chatInput: '',
    warnings: [],
    loadingMode: null,
    generateProgress: null,
    multiWeekResultMsg: null,
    errorMsg: null,
    selectedWeekCount: 1,
  };
}

function buildInitialLocalDemoStore(): LocalDemoStore {
  const defaultTeam: Team = {
    id: DEFAULT_TEAM_ID,
    ownerId: 'local_demo',
    name: 'Equipo principal',
    description: '',
    isDefault: true,
  };
  const sampleMembers: TeamMember[] = [
    {
      id: 'mem_1',
      name: 'Rafa',
      role: 'Encargado/a',
      allowedShiftIds: [],
      preferredShiftIds: [],
      unavailableDays: [],
      maxWeeklyShifts: 5,
      notes: '',
      sortOrder: 0,
      active: true,
    },
    {
      id: 'mem_2',
      name: 'Paco',
      role: 'Técnico/a',
      allowedShiftIds: [],
      preferredShiftIds: [],
      unavailableDays: [],
      maxWeeklyShifts: 5,
      notes: '',
      sortOrder: 1,
      active: true,
    },
    {
      id: 'mem_3',
      name: 'Juan',
      role: 'Operario/a',
      allowedShiftIds: [],
      preferredShiftIds: [],
      unavailableDays: [],
      maxWeeklyShifts: 5,
      notes: '',
      sortOrder: 2,
      active: true,
    },
  ];
  return {
    teams: [defaultTeam],
    workspaces: {
      [DEFAULT_TEAM_ID]: {
        shiftTypes: DEFAULT_SHIFTS.map(s => ({ ...s })),
        teamMembers: sampleMembers,
        schedules: [],
        entries: [],
        ledgers: [],
        vacationPlans: [],
      },
    },
    entriesByTeamWeek: {
      [DEFAULT_TEAM_ID]: {},
    },
  };
}

function loadLocalDemoStore(): LocalDemoStore {
  try {
    const raw = localStorage.getItem(LOCAL_DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalDemoStore;
      if (parsed && Array.isArray(parsed.teams) && parsed.teams.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return buildInitialLocalDemoStore();
}

function clampStr(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function sanitizeExtraHours(value: unknown): number {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(Math.min(24, num) * 100) / 100;
}

function TurnosProApp() {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [tab, setTab] = useState<AppTab>('cuadrante');
  const [scope, setScope] = useState<ScheduleScope>('mes');
  const [weekStart, setWeekStart] = useState<string>(() => getMondayIso());
  const [monthCursor, setMonthCursor] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [teams, setTeams] = useState<Team[]>([]);
  const [activeTeamId, setActiveTeamId] = useState<string>(DEFAULT_TEAM_ID);
  const [viewMode, setViewMode] = useState<ViewMode>('all');
  const [workspaces, setWorkspaces] = useState<Record<string, TeamWorkspace>>({});
  const [monthEntries, setMonthEntries] = useState<Record<string, Record<string, ScheduleEntry[]>>>({});

  const [roleFilterByTeam, setRoleFilterByTeam] = useState<Record<string, string>>({});
  const [sortModeByTeam, setSortModeByTeam] = useState<Record<string, boolean>>({});
  const [selectedShift, setSelectedShift] = useState<{ teamId: string; shiftTypeId: string } | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<{ teamId: string; entryId: string } | null>(null);
  const [selectedMonthShift, setSelectedMonthShift] = useState<{ teamId: string; shiftTypeId: string } | null>(null);

  const [aiByTeam, setAiByTeam] = useState<Record<string, AiTeamState>>({});
  const [cellPicker, setCellPicker] = useState<CellPickerState | null>(null);
  const [monthPicker, setMonthPicker] = useState<MonthPickerState | null>(null);
  const [assignMemberMonthModal, setAssignMemberMonthModal] = useState<{
    teamId: string;
    memberId?: string;
    initialShiftId?: string;
  } | null>(null);
  const [aiWeeksModalTeamId, setAiWeeksModalTeamId] = useState<string | null>(null);
  const [aiWeeksModalTargetGroup, setAiWeeksModalTargetGroup] = useState<PlanTargetGroup>('all');
  const [monthPlanModalTeamId, setMonthPlanModalTeamId] = useState<string | null>(null);
  const [monthPlanModalInitialGroup, setMonthPlanModalInitialGroup] = useState<PlanTargetGroup | undefined>(undefined);
  const [statsModal, setStatsModal] = useState<StatsModalState | null>(null);
  const [shareMemberModal, setShareMemberModal] = useState<{
    teamId: string;
    memberId: string;
    initialPeriod: 'mes' | 'semana';
  } | null>(null);
  const [allStatsEntries, setAllStatsEntries] = useState<ScheduleEntry[]>([]);
  const [clearModal, setClearModal] = useState<ClearModalState | null>(null);
  const [memberModal, setMemberModal] = useState<MemberModalState | null>(null);
  const [shiftModal, setShiftModal] = useState<ShiftModalState | null>(null);
  const [teamModal, setTeamModal] = useState<TeamModalState | null>(null);
  const [accountingYear, setAccountingYear] = useState<number>(() => new Date().getFullYear());
  const [vacationsYear, setVacationsYear] = useState<number>(() => new Date().getFullYear());
  const [yearEntriesByTeam, setYearEntriesByTeam] = useState<Record<string, ScheduleEntry[]>>({});
  const [loadingYearEntries, setLoadingYearEntries] = useState(false);
  const [entriesMutationTick, setEntriesMutationTick] = useState(0);
  const accountingWeekCacheRef = useRef<{ mutationKey: string; weeks: Map<string, ScheduleEntry[]> }>({
    mutationKey: '',
    weeks: new Map(),
  });

  const [publicTechToken] = useState<string | null>(() =>
    getPublicTechTokenFromUrl()
  );
  const [authorizedViewers, setAuthorizedViewers] = useState<AuthorizedViewer[]>([]);
  const [publicTechLinks, setPublicTechLinks] = useState<PublicTechLink[]>([]);
  const [syncingPublicLinks, setSyncingPublicLinks] = useState(false);
  const [sharedWorkspaces, setSharedWorkspaces] = useState<ViewerInvite[]>([]);
  const [selectedViewerOwnerId, setSelectedViewerOwnerId] = useState<string | null>(null);
  const [viewerAccessModalOpen, setViewerAccessModalOpen] = useState(false);
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [balanceModalOpen, setBalanceModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [importExcelModalTeamId, setImportExcelModalTeamId] = useState<string | null>(null);
  const [myShiftsMode, setMyShiftsMode] = useState(false);
  const [myShiftsMemberId, setMyShiftsMemberId] = useState<string>(() => {
    try {
      return localStorage.getItem('turnospro_my_member') || '';
    } catch {
      return '';
    }
  });
  const [invitesLoaded, setInvitesLoaded] = useState(false);
  const [privateEmpNumbersByTeam, setPrivateEmpNumbersByTeam] = useState<
    Record<string, Record<string, string>>
  >({});

  const localStoreRef = useRef<LocalDemoStore>(loadLocalDemoStore());
  const seededAbsencesRef = useRef<Set<string>>(new Set());
  const migratedEmpNumbersRef = useRef<Set<string>>(new Set());
  const autoSelectedViewerRef = useRef<string | null>(null);
  const sharedWorkspacesRef = useRef<ViewerInvite[]>([]);
  sharedWorkspacesRef.current = sharedWorkspaces;
  const publicTechLinksRef = useRef<PublicTechLink[]>([]);
  publicTechLinksRef.current = publicTechLinks;

  const isAppOwner = Boolean(
    user && !user.isLocalDemo && normalizeViewerEmail(user.email || '') === OWNER_EMAIL
  );

  const activeViewerGrant = useMemo(() => {
    if (!user || user.isLocalDemo || !selectedViewerOwnerId) return null;
    return sharedWorkspaces.find(w => w.ownerId === selectedViewerOwnerId && w.active) || null;
  }, [user, selectedViewerOwnerId, sharedWorkspaces]);

  const isReadOnly = Boolean(activeViewerGrant) || (Boolean(user) && !isAppOwner);
  const isTechnicianOnly =
    Boolean(activeViewerGrant) && activeViewerGrant?.accessScope === 'cuadrante_only';
  const linkedMemberId = isTechnicianOnly ? activeViewerGrant?.linkedMemberId || '' : '';
  const workspaceOwnerUid = activeViewerGrant
    ? activeViewerGrant.ownerId
    : isAppOwner
    ? user?.uid || ''
    : '';
  const canViewEmployeeNumbers = isReadOnly
    ? !isTechnicianOnly && Boolean(activeViewerGrant?.canViewEmployeeNumbers)
    : isAppOwner;

  useEffect(() => {
    if (isTechnicianOnly) {
      setTab('cuadrante');
      if (linkedMemberId) {
        setMyShiftsMode(true);
      }
    }
  }, [isTechnicianOnly, linkedMemberId]);

  const displayWorkspaces = useMemo(() => {
    const next: Record<string, TeamWorkspace> = {};
    Object.entries(workspaces).forEach(([teamId, ws]) => {
      const empMap = privateEmpNumbersByTeam[teamId] || {};
      const publishedIds = new Set(
        ws.schedules.filter(s => s.status === 'published').map(s => s.id)
      );
      const membersFiltered =
        isTechnicianOnly && linkedMemberId
          ? ws.teamMembers.filter(m => m.id === linkedMemberId)
          : ws.teamMembers;

      next[teamId] = {
        ...ws,
        teamMembers: membersFiltered.map(m => ({
          ...m,
          employeeNumber:
            user?.isLocalDemo
              ? m.employeeNumber || ''
              : canViewEmployeeNumbers
              ? empMap[m.id] ?? m.employeeNumber ?? ''
              : '',
        })),
        entries: isTechnicianOnly
          ? ws.entries.filter(e => publishedIds.has(e.weekId))
          : ws.entries,
      };
    });
    return next;
  }, [workspaces, privateEmpNumbersByTeam, canViewEmployeeNumbers, user, isTechnicianOnly, linkedMemberId]);

  const displayMonthEntries = useMemo(() => {
    if (!isTechnicianOnly) return monthEntries;
    const filtered: Record<string, Record<string, ScheduleEntry[]>> = {};
    Object.entries(monthEntries).forEach(([teamId, byWeek]) => {
      const ws = workspaces[teamId];
      const publishedIds = new Set(
        (ws?.schedules || []).filter(s => s.status === 'published').map(s => s.id)
      );
      const nextWeeks: Record<string, ScheduleEntry[]> = {};
      Object.entries(byWeek).forEach(([wId, list]) => {
        if (!publishedIds.has(wId)) {
          nextWeeks[wId] = [];
        } else if (linkedMemberId) {
          nextWeeks[wId] = list.filter(e => e.memberId === linkedMemberId);
        } else {
          nextWeeks[wId] = list;
        }
      });
      filtered[teamId] = nextWeeks;
    });
    return filtered;
  }, [monthEntries, workspaces, isTechnicianOnly, linkedMemberId]);

  const weekId = useMemo(() => weekIdFromMonday(weekStart), [weekStart]);
  const weekLabel = useMemo(() => formatWeekLabel(weekStart), [weekStart]);
  const monthLabel = useMemo(
    () => `${FULL_MONTHS[monthCursor.month]} ${monthCursor.year}`,
    [monthCursor]
  );
  const monthRows = useMemo(
    () => getWeeksInMonth(monthCursor.year, monthCursor.month),
    [monthCursor]
  );

  const activeTeam = useMemo(
    () => teams.find(t => t.id === activeTeamId) || teams[0],
    [teams, activeTeamId]
  );

  const visibleTeams = useMemo(() => {
    if (viewMode === 'single' && activeTeam) return [activeTeam];
    return teams;
  }, [teams, viewMode, activeTeam]);

  const getAiState = useCallback(
    (teamId: string): AiTeamState => {
      if (aiByTeam[teamId]) return aiByTeam[teamId];
      const sched = (workspaces[teamId]?.schedules || []).find(s => s.id === weekId);
      return createInitialAiState(weekStart, sched?.instructions || '', teamId);
    },
    [aiByTeam, workspaces, weekId, weekStart]
  );

  const updateAiState = useCallback(
    (teamId: string, patch: Partial<AiTeamState>) => {
      setAiByTeam(prev => {
        const current = prev[teamId] || createInitialAiState(weekStart, '', teamId);
        const updated = { ...current, ...patch };
        if (patch.rotationOptions) {
          saveRotationOptionsToStorage(teamId, updated.rotationOptions);
        }
        return {
          ...prev,
          [teamId]: updated,
        };
      });
    },
    [weekStart]
  );

  const syncLocalDemoToReact = useCallback(
    (targetWeekId: string, targetMonthRows: typeof monthRows) => {
      const store = localStoreRef.current;
      try {
        localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, JSON.stringify(store));
      } catch {
        // ignore quota errors
      }
      setTeams([...store.teams]);
      const nextWorkspaces: Record<string, TeamWorkspace> = {};
      const nextMonth: Record<string, Record<string, ScheduleEntry[]>> = {};
      store.teams.forEach(t => {
        const ws = store.workspaces[t.id] || {
          shiftTypes: DEFAULT_SHIFTS.map(s => ({ ...s })),
          teamMembers: [],
          schedules: [],
          entries: [],
          ledgers: [],
          vacationPlans: [],
        };
        const teamWeeks = store.entriesByTeamWeek[t.id] || {};
        nextWorkspaces[t.id] = {
          ...ws,
          ledgers: [...(ws.ledgers || [])],
          vacationPlans: [...(ws.vacationPlans || [])],
          entries: [...(teamWeeks[targetWeekId] || [])],
        };
        nextMonth[t.id] = {};
        targetMonthRows.forEach(row => {
          nextMonth[t.id][row.weekId] = [...(teamWeeks[row.weekId] || [])];
        });
      });
      setWorkspaces(nextWorkspaces);
      setMonthEntries(nextMonth);
    },
    []
  );

  useEffect(() => {
    if (publicTechToken) return;
    testConnection();
    try {
      sessionStorage.removeItem('turnospro_demo_session');
    } catch {
      // ignore storage errors
    }

    const hadPendingRedirect = sessionStorage.getItem('turnospro_pending_redirect') === '1';
    getRedirectResult(auth)
      .then(result => {
        if (hadPendingRedirect) {
          sessionStorage.removeItem('turnospro_pending_redirect');
        }
        if (result?.user) {
          setAuthError(null);
          setUser({
            uid: result.user.uid,
            email: result.user.email,
            displayName: result.user.displayName,
            isLocalDemo: false,
          });
        } else if (hadPendingRedirect && !auth.currentUser) {
          setAuthError(
            'El navegador bloqueó el retorno de sesión dentro de esta vista previa. Pulsa "Entrar con Google" o abre la app en una pestaña nueva.'
          );
        }
      })
      .catch(err => {
        sessionStorage.removeItem('turnospro_pending_redirect');
        setAuthError(formatAuthErr(err));
      });

    const unsub = onAuthStateChanged(auth, fbUser => {
      if (fbUser) {
        sessionStorage.removeItem('turnospro_pending_redirect');
        setAuthError(null);
        setUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
          isLocalDemo: false,
        });
      } else {
        setUser(null);
        setTeams([]);
        setWorkspaces({});
        setMonthEntries({});
        setYearEntriesByTeam({});
        accountingWeekCacheRef.current = { mutationKey: '', weeks: new Map() };
        setAuthorizedViewers([]);
        setPublicTechLinks([]);
        setSharedWorkspaces([]);
        setSelectedViewerOwnerId(null);
        setViewerAccessModalOpen(false);
        setInvitesLoaded(false);
        setPrivateEmpNumbersByTeam({});
        autoSelectedViewerRef.current = null;
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [publicTechToken]);

  useEffect(() => {
    if (!user || !user.isLocalDemo) return;
    syncLocalDemoToReact(weekId, monthRows);
  }, [user, weekId, monthRows, syncLocalDemoToReact]);

  useEffect(() => {
    if (!authReady || !user || user.isLocalDemo || !user.email) {
      setSharedWorkspaces([]);
      setInvitesLoaded(true);
      return;
    }

    setInvitesLoaded(false);
    const emailLower = normalizeViewerEmail(user.email);
    const isOwnerAccount = emailLower === OWNER_EMAIL;
    const unsub = onSnapshot(
      query(collection(db, 'viewerInvites'), where('viewerEmail', '==', emailLower), limit(50)),
      snap => {
        const activeInvites: ViewerInvite[] = snap.docs
          .map(d => ({
            id: d.id,
            ...(d.data() as Omit<ViewerInvite, 'id'>),
          }))
          .filter(inv => inv.active && inv.ownerId !== user.uid);
        setSharedWorkspaces(activeInvites);
        setInvitesLoaded(true);
        setSelectedViewerOwnerId(prev => {
          if (prev && !activeInvites.some(inv => inv.ownerId === prev)) {
            setWorkspaceError('Tu acceso de solo lectura fue pausado o revocado por el propietario.');
            return isOwnerAccount ? null : activeInvites[0]?.ownerId || null;
          }
          if (!isOwnerAccount && !prev && activeInvites.length > 0) {
            return activeInvites[0].ownerId;
          }
          return prev;
        });
      },
      err => {
        console.error('viewerInvites listener error:', err);
        setInvitesLoaded(true);
      }
    );

    return () => unsub();
  }, [authReady, user]);

  useEffect(() => {
    if (!authReady || !user || user.isLocalDemo || !isAppOwner || isReadOnly) {
      setAuthorizedViewers([]);
      return;
    }
    const uid = user.uid;
    const path = `users/${uid}/authorizedViewers`;
    const unsub = onSnapshot(
      query(collection(db, 'users', uid, 'authorizedViewers'), where('ownerId', '==', uid), limit(100)),
      snap => {
        const list: AuthorizedViewer[] = snap.docs
          .map(d => ({
            id: d.id,
            ...(d.data() as Omit<AuthorizedViewer, 'id'>),
          }))
          .sort((a, b) => a.viewerEmail.localeCompare(b.viewerEmail, 'es'));
        setAuthorizedViewers(list);
      },
      err => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [authReady, user, isAppOwner, isReadOnly]);

  useEffect(() => {
    if (!authReady || !user || user.isLocalDemo || !isAppOwner || isReadOnly) {
      setPublicTechLinks([]);
      return;
    }
    const uid = user.uid;
    const unsub = onSnapshot(
      query(collection(db, 'publicTechLinks'), where('ownerId', '==', uid), limit(100)),
      snap => {
        const list: PublicTechLink[] = snap.docs
          .map(d => ({
            id: d.id,
            ...(d.data() as Omit<PublicTechLink, 'id'>),
          }))
          .sort((a, b) => a.label.localeCompare(b.label, 'es'));
        setPublicTechLinks(list);
      },
      err => {
        handleFirestoreError(err, OperationType.LIST, 'publicTechLinks');
      }
    );
    return () => unsub();
  }, [authReady, user, isAppOwner, isReadOnly]);

  useEffect(() => {
    if (!authReady || !user || user.isLocalDemo || !invitesLoaded || !workspaceOwnerUid) return;
    if (!isAppOwner && !activeViewerGrant) return;
    let cancelled = false;
    const uid = workspaceOwnerUid;

    setTeams([]);
    setWorkspaces({});
    setMonthEntries({});
    setYearEntriesByTeam({});
    accountingWeekCacheRef.current = { mutationKey: '', weeks: new Map() };
    setPrivateEmpNumbersByTeam({});

    const initUserWorkspace = async () => {
      if (isReadOnly || !isAppOwner) return;
      const userDocPath = `users/${uid}`;
      try {
        await setDoc(
          doc(db, 'users', uid),
          {
            uid,
            email: clampStr(user.email || '', 200),
            displayName: clampStr(user.displayName || '', 120),
          },
          { merge: true }
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userDocPath);
      }

      const teamsPath = `users/${uid}/teams`;
      const teamsColRef = query(collection(db, 'users', uid, 'teams'), where('ownerId', '==', uid), limit(50));
      let teamsSnap;
      try {
        teamsSnap = await getDocs(teamsColRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, teamsPath);
      }
      if (cancelled || !teamsSnap) return;

      if (teamsSnap.empty) {
        if (sharedWorkspacesRef.current.length > 0 && autoSelectedViewerRef.current !== user.uid) {
          autoSelectedViewerRef.current = user.uid;
          setSelectedViewerOwnerId(sharedWorkspacesRef.current[0].ownerId);
          return;
        }

        const defaultTeam: Team = {
          id: DEFAULT_TEAM_ID,
          ownerId: uid,
          name: 'Equipo principal',
          description: '',
          isDefault: true,
        };
        const defaultTeamDocPath = `users/${uid}/teams/${DEFAULT_TEAM_ID}`;
        try {
          await setDoc(doc(db, 'users', uid, 'teams', DEFAULT_TEAM_ID), defaultTeam, { merge: true });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, defaultTeamDocPath);
        }
        const shiftsPath = teamSubColPath(uid, DEFAULT_TEAM_ID, 'shiftTypes');
        try {
          const shiftsSnap = await getDocs(
            query(teamSubCol(uid, DEFAULT_TEAM_ID, 'shiftTypes'), where('ownerId', '==', uid), limit(50))
          );
          if (shiftsSnap.empty) {
            const batch = writeBatch(db);
            DEFAULT_SHIFTS.forEach(sh => {
              batch.set(teamSubDoc(uid, DEFAULT_TEAM_ID, 'shiftTypes', sh.id), {
                ...sh,
                ownerId: uid,
              });
            });
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, shiftsPath);
        }
      }
    };

    initUserWorkspace().catch(err => {
      setWorkspaceError(err instanceof Error ? err.message : formatAuthErr(err));
    });

    const teamsPath = `users/${uid}/teams`;
    const unsubTeams = onSnapshot(
      query(collection(db, 'users', uid, 'teams'), where('ownerId', '==', uid), limit(50)),
      snap => {
        const loaded: Team[] = snap.docs.map(d => ({
          id: d.id,
          ...(d.data() as Omit<Team, 'id'>),
        }));
        if (loaded.length === 0) {
          if (isReadOnly) {
            setTeams([]);
          } else {
            setTeams([
              {
                id: DEFAULT_TEAM_ID,
                ownerId: uid,
                name: 'Equipo principal',
                description: '',
                isDefault: true,
              },
            ]);
          }
        } else {
          loaded.sort((a, b) => {
            if (a.isDefault && !b.isDefault) return -1;
            if (!a.isDefault && b.isDefault) return 1;
            return String(a.name || '').localeCompare(String(b.name || ''), 'es');
          });
          setTeams(loaded);
        }
      },
      err => {
        if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') {
          setWorkspaceError('No tienes permiso para acceder a este cuadrante compartido.');
          setSelectedViewerOwnerId(null);
          return;
        }
        handleFirestoreError(err, OperationType.LIST, teamsPath);
      }
    );

    return () => {
      cancelled = true;
      unsubTeams();
    };
  }, [authReady, user, invitesLoaded, workspaceOwnerUid, isReadOnly, isAppOwner, activeViewerGrant]);

  useEffect(() => {
    if (teams.length > 0 && !teams.some(t => t.id === activeTeamId)) {
      setActiveTeamId(teams[0].id);
    }
  }, [teams, activeTeamId]);

  useEffect(() => {
    if (!authReady || !user || user.isLocalDemo || !workspaceOwnerUid || teams.length === 0) return;

    const uid = workspaceOwnerUid;
    const unsubs: Array<() => void> = [];
    const onListenerError = (path: string) => (err: unknown) => {
      if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') {
        setWorkspaceError('Tu acceso de solo lectura fue modificado o revocado.');
        return;
      }
      handleFirestoreError(err, OperationType.LIST, path);
    };

    teams.forEach(team => {
      const shiftPath = teamSubColPath(uid, team.id, 'shiftTypes');
      unsubs.push(
        onSnapshot(
          query(teamSubCol(uid, team.id, 'shiftTypes'), where('ownerId', '==', uid), limit(100)),
          snap => {
            const shifts: ShiftType[] = snap.docs.map(d => ({
              id: d.id,
              ...(d.data() as Omit<ShiftType, 'id'>),
            }));

            const seedKey = `${uid}::${team.id}`;
            if (!isReadOnly && !seededAbsencesRef.current.has(seedKey) && shifts.length > 0) {
              const missing = DEFAULT_ABSENCE_SHIFTS.filter(abs => !shifts.some(s => s.id === abs.id));
              const legacyRenames = shifts.filter(
                s =>
                  (s.id === 'turno_m81' &&
                    (s.name === 'Mañana Pisos' || s.name === 'Guardia Habitaciones')) ||
                  (s.id === 'turno_m82' &&
                    (s.name === 'Mañana Habitaciones' || s.name === 'Guardia Zonas Comunes (ZZCC)')) ||
                  (s.id === 'estado_asuntos' &&
                    String(s.code || '').toUpperCase() === 'P' &&
                    s.name === 'Permiso retribuido')
              );
              const missingNightShifts = shifts.filter(s => {
                if (isAbsenceShift(s)) return false;
                const ov = computeNightOverlapHours(s.startTime, s.endTime, '22:00', '06:00');
                return ov > 0 && (!s.hasNightHours || Number(s.nightHours || 0) <= 0);
              });
              seededAbsencesRef.current.add(seedKey);
              if (missing.length > 0 || legacyRenames.length > 0 || missingNightShifts.length > 0) {
                const batch = writeBatch(db);
                missing.forEach(m => {
                  batch.set(teamSubDoc(uid, team.id, 'shiftTypes', m.id), {
                    ...m,
                    ownerId: uid,
                  });
                });
                legacyRenames.forEach(s => {
                  const newName =
                    s.id === 'turno_m81'
                      ? 'Guardia Habitaciones · Ext. 31533'
                      : s.id === 'turno_m82'
                      ? 'Guardia ZZCC · Ext. 31532'
                      : 'Permiso retribuido (comp. H.E.)';
                  batch.set(
                    teamSubDoc(uid, team.id, 'shiftTypes', s.id),
                    { ...s, ownerId: uid, name: newName },
                    { merge: true }
                  );
                });
                missingNightShifts.forEach(s => {
                  const ov = computeNightOverlapHours(s.startTime, s.endTime, '22:00', '06:00');
                  batch.set(
                    teamSubDoc(uid, team.id, 'shiftTypes', s.id),
                    {
                      hasNightHours: true,
                      nightStartTime: '22:00',
                      nightEndTime: '06:00',
                      nightHours: ov,
                    },
                    { merge: true }
                  );
                });
                batch.commit().catch(err => handleFirestoreError(err, OperationType.WRITE, shiftPath));
              }
            }

            const displayShifts = shifts.map(s => {
              let next = s;
              if (
                s.id === 'turno_m81' &&
                (s.name === 'Mañana Pisos' || s.name === 'Guardia Habitaciones')
              ) {
                next = { ...next, name: 'Guardia Habitaciones · Ext. 31533' };
              }
              if (
                s.id === 'turno_m82' &&
                (s.name === 'Mañana Habitaciones' || s.name === 'Guardia Zonas Comunes (ZZCC)')
              ) {
                next = { ...next, name: 'Guardia ZZCC · Ext. 31532' };
              }
              if (!isAbsenceShift(next)) {
                const ov = computeNightOverlapHours(next.startTime, next.endTime, '22:00', '06:00');
                if (ov > 0 && (!next.hasNightHours || Number(next.nightHours || 0) <= 0)) {
                  next = {
                    ...next,
                    hasNightHours: true,
                    nightStartTime: '22:00',
                    nightEndTime: '06:00',
                    nightHours: ov,
                  };
                }
              }
              return next;
            });

            setWorkspaces(prev => {
              const curr = prev[team.id] || {
                shiftTypes: [],
                teamMembers: [],
                schedules: [],
                entries: [],
              };
              return { ...prev, [team.id]: { ...curr, shiftTypes: displayShifts } };
            });
          },
          onListenerError(shiftPath)
        )
      );

      const memberPath = teamSubColPath(uid, team.id, 'teamMembers');
      unsubs.push(
        onSnapshot(
          query(teamSubCol(uid, team.id, 'teamMembers'), where('ownerId', '==', uid), limit(200)),
          snap => {
            const members: TeamMember[] = snap.docs.map(d => ({
              id: d.id,
              ...(d.data() as Omit<TeamMember, 'id'>),
            }));

            const migKey = `${uid}::${team.id}`;
            if (!isReadOnly && !migratedEmpNumbersRef.current.has(migKey)) {
              const withEmp = members.filter(
                m => typeof m.employeeNumber === 'string' && m.employeeNumber.trim().length > 0
              );
              migratedEmpNumbersRef.current.add(migKey);
              if (withEmp.length > 0) {
                const batch = writeBatch(db);
                withEmp.forEach(m => {
                  const privRec: MemberPrivateInfo = {
                    id: m.id,
                    ownerId: uid,
                    memberId: m.id,
                    employeeNumber: clampStr(m.employeeNumber || '', 24),
                  };
                  batch.set(teamSubDoc(uid, team.id, 'memberPrivateInfo', m.id), privRec, {
                    merge: true,
                  });
                  batch.set(
                    teamSubDoc(uid, team.id, 'teamMembers', m.id),
                    { employeeNumber: '' },
                    { merge: true }
                  );
                });
                batch.commit().catch(err => {
                  migratedEmpNumbersRef.current.delete(migKey);
                  console.error('employeeNumber migration error:', err);
                });
              }
            }

            setWorkspaces(prev => {
              const curr = prev[team.id] || {
                shiftTypes: [],
                teamMembers: [],
                schedules: [],
                entries: [],
              };
              return { ...prev, [team.id]: { ...curr, teamMembers: members } };
            });
          },
          onListenerError(memberPath)
        )
      );

      const schedPath = teamSubColPath(uid, team.id, 'weeklySchedules');
      const schedQuery = isTechnicianOnly
        ? query(
            teamSubCol(uid, team.id, 'weeklySchedules'),
            where('ownerId', '==', uid),
            where('status', '==', 'published'),
            limit(200)
          )
        : query(teamSubCol(uid, team.id, 'weeklySchedules'), where('ownerId', '==', uid), limit(200));
      unsubs.push(
        onSnapshot(
          schedQuery,
          snap => {
            const schedules: WeeklySchedule[] = snap.docs.map(d => {
              const data = d.data() as WeeklySchedule & { shiftOverridesJson?: string };
              return {
                ...data,
                id: d.id,
                shiftOverrides: data.shiftOverrides || parseOverrides(data.shiftOverridesJson),
              };
            });
            setWorkspaces(prev => {
              const curr = prev[team.id] || {
                shiftTypes: [],
                teamMembers: [],
                schedules: [],
                entries: [],
              };
              return { ...prev, [team.id]: { ...curr, schedules } };
            });
          },
          onListenerError(schedPath)
        )
      );

      if (!isTechnicianOnly) {
        const ledgerPath = teamSubColPath(uid, team.id, 'annualHourLedgers');
        unsubs.push(
          onSnapshot(
            query(teamSubCol(uid, team.id, 'annualHourLedgers'), where('ownerId', '==', uid), limit(200)),
            snap => {
              const ledgers: AnnualHourLedger[] = snap.docs.map(d => ({
                id: d.id,
                ...(d.data() as Omit<AnnualHourLedger, 'id'>),
              }));
              setWorkspaces(prev => {
                const curr = prev[team.id] || {
                  shiftTypes: [],
                  teamMembers: [],
                  schedules: [],
                  entries: [],
                  ledgers: [],
                };
                return { ...prev, [team.id]: { ...curr, ledgers } };
              });
            },
            onListenerError(ledgerPath)
          )
        );

        const vacPlanPath = teamSubColPath(uid, team.id, 'annualVacationPlans');
        unsubs.push(
          onSnapshot(
            query(teamSubCol(uid, team.id, 'annualVacationPlans'), where('ownerId', '==', uid), limit(200)),
            snap => {
              const vacationPlans: AnnualVacationPlan[] = snap.docs.map(d => ({
                id: d.id,
                ...(d.data() as Omit<AnnualVacationPlan, 'id'>),
              }));
              setWorkspaces(prev => {
                const curr = prev[team.id] || {
                  shiftTypes: [],
                  teamMembers: [],
                  schedules: [],
                  entries: [],
                  ledgers: [],
                  vacationPlans: [],
                };
                return { ...prev, [team.id]: { ...curr, vacationPlans } };
              });
            },
            onListenerError(vacPlanPath)
          )
        );

        const changesPath = teamSubColPath(uid, team.id, 'scheduleChanges');
        unsubs.push(
          onSnapshot(
            query(teamSubCol(uid, team.id, 'scheduleChanges'), where('ownerId', '==', uid), limit(100)),
            snap => {
              const changes: ScheduleChangeLog[] = snap.docs.map(d => ({
                id: d.id,
                ...(d.data() as Omit<ScheduleChangeLog, 'id'>),
              }));
              setWorkspaces(prev => {
                const curr = prev[team.id] || {
                  shiftTypes: [],
                  teamMembers: [],
                  schedules: [],
                  entries: [],
                };
                return { ...prev, [team.id]: { ...curr, changes } };
              });
            },
            err => {
              if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') return;
              handleFirestoreError(err, OperationType.LIST, changesPath);
            }
          )
        );
      }

      const entriesPath = entriesColPath(uid, team.id, weekId);
      unsubs.push(
        onSnapshot(
          query(entriesCol(uid, team.id, weekId), where('ownerId', '==', uid), limit(500)),
          snap => {
            const entries: ScheduleEntry[] = snap.docs.map(d => ({
              id: d.id,
              ...(d.data() as Omit<ScheduleEntry, 'id'>),
            }));
            setWorkspaces(prev => {
              const curr = prev[team.id] || {
                shiftTypes: [],
                teamMembers: [],
                schedules: [],
                entries: [],
                ledgers: [],
              };
              return { ...prev, [team.id]: { ...curr, entries } };
            });
          },
            err => {
              if (isTechnicianOnly && (err as { code?: string })?.code === 'permission-denied') {
                setWorkspaces(prev => {
                  const curr = prev[team.id] || {
                    shiftTypes: [],
                    teamMembers: [],
                    schedules: [],
                    entries: [],
                    ledgers: [],
                  };
                  return { ...prev, [team.id]: { ...curr, entries: [] } };
                });
                return;
              }
              onListenerError(entriesPath)(err);
            }
          )
        );
    });

    return () => {
      unsubs.forEach(u => u());
    };
  }, [authReady, user, workspaceOwnerUid, isReadOnly, isTechnicianOnly, teams, weekId]);

  useEffect(() => {
    if (!canViewEmployeeNumbers || !authReady || !user || user.isLocalDemo || !workspaceOwnerUid || teams.length === 0) {
      setPrivateEmpNumbersByTeam({});
      return;
    }

    const uid = workspaceOwnerUid;
    const unsubs: Array<() => void> = [];

    teams.forEach(team => {
      const privPath = teamSubColPath(uid, team.id, 'memberPrivateInfo');
      unsubs.push(
        onSnapshot(
          query(teamSubCol(uid, team.id, 'memberPrivateInfo'), where('ownerId', '==', uid), limit(200)),
          snap => {
            const map: Record<string, string> = {};
            snap.docs.forEach(d => {
              const data = d.data() as MemberPrivateInfo;
              if (data.memberId && typeof data.employeeNumber === 'string') {
                map[data.memberId] = data.employeeNumber;
              }
            });
            setPrivateEmpNumbersByTeam(prev => ({
              ...prev,
              [team.id]: map,
            }));
          },
          err => {
            if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') {
              setPrivateEmpNumbersByTeam(prev => {
                const next = { ...prev };
                delete next[team.id];
                return next;
              });
              return;
            }
            handleFirestoreError(err, OperationType.LIST, privPath);
          }
        )
      );
    });

    return () => {
      unsubs.forEach(u => u());
    };
  }, [canViewEmployeeNumbers, authReady, user, workspaceOwnerUid, isReadOnly, teams]);

  useEffect(() => {
    if (!authReady || !user || user.isLocalDemo || !workspaceOwnerUid || teams.length === 0) return;
    if (scope !== 'mes' && tab !== 'nocturnidad' && !statsModal) return;

    const uid = workspaceOwnerUid;
    const unsubs: Array<() => void> = [];
    teams.forEach(team => {
      monthRows.forEach(row => {
        const path = entriesColPath(uid, team.id, row.weekId);
        unsubs.push(
          onSnapshot(
            query(entriesCol(uid, team.id, row.weekId), where('ownerId', '==', uid), limit(500)),
            snap => {
              const entries: ScheduleEntry[] = snap.docs.map(d => ({
                id: d.id,
                ...(d.data() as Omit<ScheduleEntry, 'id'>),
              }));
              setMonthEntries(prev => ({
                ...prev,
                [team.id]: {
                  ...(prev[team.id] || {}),
                  [row.weekId]: entries,
                },
              }));
            },
            err => {
              if (isTechnicianOnly && (err as { code?: string })?.code === 'permission-denied') {
                setMonthEntries(prev => ({
                  ...prev,
                  [team.id]: {
                    ...(prev[team.id] || {}),
                    [row.weekId]: [],
                  },
                }));
                return;
              }
              if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') {
                setWorkspaceError('Tu acceso de solo lectura fue modificado o revocado.');
                return;
              }
              handleFirestoreError(err, OperationType.LIST, path);
            }
          )
        );
      });
    });

    return () => {
      unsubs.forEach(u => u());
    };
  }, [authReady, user, workspaceOwnerUid, isReadOnly, teams, scope, tab, monthRows, statsModal]);

  const activeTeamScheduleCount = activeTeam ? (workspaces[activeTeam.id]?.schedules || []).length : 0;
  const activeTeamCurrentEntriesCount = activeTeam ? (workspaces[activeTeam.id]?.entries || []).length : 0;

  useEffect(() => {
    if (tab !== 'contabilidad' || !user || !activeTeam) return;
    const teamId = activeTeam.id;

    if (user.isLocalDemo) {
      const teamWeeks = localStoreRef.current.entriesByTeamWeek[teamId] || {};
      const combined = Object.values(teamWeeks).flat();
      setYearEntriesByTeam(prev => ({ ...prev, [teamId]: combined }));
      return;
    }

    const uid = workspaceOwnerUid;
    if (!uid) return;

    const schedules = workspaces[teamId]?.schedules || [];
    const minBoundary = `${accountingYear - 2}-12-20`;
    const maxBoundary = `${accountingYear + 1}-01-07`;
    const targetWeekIds = Array.from(
      new Set(
        schedules
          .filter(s => s.weekStart >= minBoundary && s.weekStart <= maxBoundary)
          .map(s => s.id)
      )
    );

    if (targetWeekIds.length === 0) {
      setYearEntriesByTeam(prev => ({ ...prev, [teamId]: [] }));
      return;
    }

    const mutationKey = `${uid}::${teamId}::${activeTeamScheduleCount}::${activeTeamCurrentEntriesCount}::${entriesMutationTick}`;
    if (accountingWeekCacheRef.current.mutationKey !== mutationKey) {
      accountingWeekCacheRef.current = { mutationKey, weeks: new Map() };
    }
    const cache = accountingWeekCacheRef.current.weeks;
    const missingWeekIds = targetWeekIds.filter(wId => !cache.has(wId));

    if (missingWeekIds.length === 0) {
      const combined = targetWeekIds.flatMap(wId => cache.get(wId) || []);
      setYearEntriesByTeam(prev => ({ ...prev, [teamId]: combined }));
      return;
    }

    let cancelled = false;
    setLoadingYearEntries(true);
    Promise.all(
      missingWeekIds.map(wId =>
        getDocs(query(entriesCol(uid, teamId, wId), where('ownerId', '==', uid), limit(500))).then(
          snap => ({
            wId,
            docs: snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<ScheduleEntry, 'id'>) })),
          })
        )
      )
    )
      .then(results => {
        if (cancelled) return;
        results.forEach(({ wId, docs }) => {
          cache.set(wId, docs);
        });
        const combined = targetWeekIds.flatMap(wId => cache.get(wId) || []);
        setYearEntriesByTeam(prev => ({ ...prev, [teamId]: combined }));
      })
      .catch(err => {
        if (!cancelled) {
          if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') {
            setWorkspaceError('Tu acceso de solo lectura fue modificado o revocado.');
            return;
          }
          handleFirestoreError(err, OperationType.LIST, entriesColPath(uid, teamId, weekId));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingYearEntries(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tab, user, workspaceOwnerUid, isReadOnly, activeTeam?.id, accountingYear, activeTeamScheduleCount, activeTeamCurrentEntriesCount, entriesMutationTick]);

  useEffect(() => {
    setAiByTeam(prev => {
      let changed = false;
      const next = { ...prev };
      teams.forEach(t => {
        const cur = next[t.id];
        const sched = (workspaces[t.id]?.schedules || []).find(s => s.id === weekId);
        if (!cur || cur.syncedWeekStart !== weekStart) {
          changed = true;
          next[t.id] = {
            ...(cur || createInitialAiState(weekStart, '', t.id)),
            syncedWeekStart: weekStart,
            instructions: sched?.instructions || (cur?.instructions || ''),
            warnings: [],
            multiWeekResultMsg: null,
          };
        }
      });
      return changed ? next : prev;
    });
  }, [weekStart, weekId, teams, workspaces]);

  const selectWeek = (mondayIso: string) => {
    setWeekStart(mondayIso);
    const dt = parseIsoDate(mondayIso);
    setMonthCursor({ year: dt.getFullYear(), month: dt.getMonth() });
  };

  const stepMonth = (delta: number) => {
    setMonthCursor(prev => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const resetCurrentMonth = () => {
    const now = new Date();
    setMonthCursor({ year: now.getFullYear(), month: now.getMonth() });
  };

  const ensureScheduleDoc = async (
    teamId: string,
    targetWeekStart: string,
    targetWeekLabel: string,
    patch: Partial<WeeklySchedule> = {}
  ) => {
    if (!user || isReadOnly) return;
    const wId = weekIdFromMonday(targetWeekStart);
    const existingSched = (workspaces[teamId]?.schedules || []).find(s => s.id === wId);
    const hasPatch = Object.keys(patch).length > 0;
    if (existingSched && !hasPatch) return;

    const cleanPatch: Partial<WeeklySchedule> = { ...patch };
    if (cleanPatch.instructions !== undefined) {
      cleanPatch.instructions = clampStr(cleanPatch.instructions, 1000);
    }
    if (cleanPatch.summary !== undefined) {
      cleanPatch.summary = clampStr(cleanPatch.summary, 800);
    }

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      const ws = store.workspaces[teamId];
      if (!ws) return;
      const idx = ws.schedules.findIndex(s => s.id === wId);
      const base: WeeklySchedule =
        idx >= 0
          ? ws.schedules[idx]
          : {
              id: wId,
              ownerId: user.uid,
              weekStart: targetWeekStart,
              label: clampStr(targetWeekLabel, 80),
              status: 'draft',
            };
      const updated = { ...base, ...cleanPatch };
      if (idx >= 0) ws.schedules[idx] = updated;
      else ws.schedules.push(updated);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const schedPath = `${teamSubColPath(user.uid, teamId, 'weeklySchedules')}/${sanitizeId(wId)}`;
    try {
      await setDoc(
        teamSubDoc(user.uid, teamId, 'weeklySchedules', wId),
        {
          id: sanitizeId(wId),
          ownerId: user.uid,
          weekStart: targetWeekStart,
          label: clampStr(targetWeekLabel, 80),
          status: existingSched?.status || 'draft',
          ...cleanPatch,
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, schedPath);
    }
  };

  const setMemberDayShift = async (
    teamId: string,
    dayIndex: number,
    shiftTypeId: string,
    member: TeamMember,
    targetWeekStart = weekStart,
    targetWeekLabel = weekLabel,
    details?: { extraHours?: number; compensatedHours?: number; note?: string }
  ) => {
    if (!user || isReadOnly) return;
    const targetWeekId = weekIdFromMonday(targetWeekStart);
    const entryId = sanitizeId(`${member.id}__d${dayIndex}__${shiftTypeId}`);
    const currentEntries = user.isLocalDemo
      ? localStoreRef.current.entriesByTeamWeek[teamId]?.[targetWeekId] || []
      : targetWeekId === weekId
      ? workspaces[teamId]?.entries || []
      : monthEntries[teamId]?.[targetWeekId] || [];
    const existingForCell = currentEntries.find(
      e => e.memberId === member.id && e.dayIndex === dayIndex
    );

    const extraHoursVal =
      details?.extraHours !== undefined
        ? sanitizeExtraHours(details.extraHours)
        : sanitizeExtraHours(existingForCell?.extraHours);
    const compensatedHoursVal =
      details?.compensatedHours !== undefined
        ? sanitizeExtraHours(details.compensatedHours)
        : sanitizeExtraHours(existingForCell?.compensatedHours);
    const noteVal =
      details?.note !== undefined
        ? clampStr(details.note, 300)
        : clampStr(existingForCell?.note || '', 300);

    const nextRecord: ScheduleEntry = {
      id: entryId,
      ownerId: user.uid,
      weekId: targetWeekId,
      dayIndex,
      shiftTypeId: sanitizeId(shiftTypeId),
      memberId: sanitizeId(member.id),
      memberName: clampStr(member.name, 80),
      note: noteVal,
      ...(extraHoursVal > 0 ? { extraHours: extraHoursVal } : {}),
      ...(compensatedHoursVal > 0 ? { compensatedHours: compensatedHoursVal } : {}),
    };

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      if (!store.entriesByTeamWeek[teamId]) store.entriesByTeamWeek[teamId] = {};
      const existing = store.entriesByTeamWeek[teamId][targetWeekId] || [];
      const filtered = existing.filter(e => !(e.memberId === member.id && e.dayIndex === dayIndex));
      filtered.push(nextRecord);
      store.entriesByTeamWeek[teamId][targetWeekId] = filtered;
      await ensureScheduleDoc(teamId, targetWeekStart, targetWeekLabel);
      setEntriesMutationTick(t => t + 1);
      return;
    }

    await ensureScheduleDoc(teamId, targetWeekStart, targetWeekLabel);
    const toRemove = currentEntries.filter(
      e => e.memberId === member.id && e.dayIndex === dayIndex && e.id !== entryId
    );

    const colPath = entriesColPath(user.uid, teamId, targetWeekId);
    try {
      const batch = writeBatch(db);
      toRemove.forEach(e => {
        batch.delete(entryDoc(user.uid, teamId, targetWeekId, e.id));
      });
      batch.set(entryDoc(user.uid, teamId, targetWeekId, entryId), nextRecord);
      await batch.commit();
      setEntriesMutationTick(t => t + 1);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const assignShiftToMemberMonth = async (
    teamId: string,
    params: AssignMemberMonthParams
  ): Promise<AssignMemberMonthResult> => {
    if (!user || isReadOnly) return { updatedDays: 0, skippedDays: 0 };
    const ws = workspaces[teamId];
    if (!ws) return { updatedDays: 0, skippedDays: 0 };
    const member = ws.teamMembers.find(m => m.id === params.memberId);
    if (!member) return { updatedDays: 0, skippedDays: 0 };

    const isClear = params.shiftTypeId === '__CLEAR__';
    const shift = isClear ? null : ws.shiftTypes.find(s => s.id === params.shiftTypeId);
    if (!isClear && !shift) return { updatedDays: 0, skippedDays: 0 };

    const targetDays: Array<{
      weekStart: string;
      weekId: string;
      weekLabel: string;
      dayIndex: number;
      dayNumber: number;
    }> = [];
    monthRows.forEach(row => {
      row.dates.forEach(d => {
        if (d.inMonth && d.dayNumber >= params.fromDay && d.dayNumber <= params.toDay) {
          targetDays.push({
            weekStart: row.weekStart,
            weekId: row.weekId,
            weekLabel: row.label,
            dayIndex: d.dayIndex,
            dayNumber: d.dayNumber,
          });
        }
      });
    });

    if (targetDays.length === 0) return { updatedDays: 0, skippedDays: 0 };

    const weekIds = Array.from(new Set(targetDays.map(d => d.weekId)));
    const existingByWeek = await readTeamWeeksEntries(teamId, weekIds);

    const cleanMemberId = sanitizeId(member.id);
    const cleanMemberName = clampStr(member.name, 80);
    const cleanShiftId = shift ? sanitizeId(shift.id) : '';
    const cleanNote = clampStr(params.note || '', 300);

    let updatedDays = 0;
    let skippedDays = 0;

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      if (!store.entriesByTeamWeek[teamId]) store.entriesByTeamWeek[teamId] = {};
      const touchedWeeks = new Map<string, { weekStart: string; weekLabel: string }>();

      targetDays.forEach(d => {
        const currentList = store.entriesByTeamWeek[teamId][d.weekId] || [];
        const cellEntries = currentList.filter(
          e => e.memberId === cleanMemberId && Number(e.dayIndex) === d.dayIndex
        );
        if (isClear) {
          if (cellEntries.length === 0) return;
          store.entriesByTeamWeek[teamId][d.weekId] = currentList.filter(
            e => !(e.memberId === cleanMemberId && Number(e.dayIndex) === d.dayIndex)
          );
          updatedDays += 1;
          return;
        }
        if (params.onlyEmpty && cellEntries.length > 0) {
          skippedDays += 1;
          return;
        }
        const entryId = sanitizeId(`${cleanMemberId}__d${d.dayIndex}__${cleanShiftId}`);
        const filtered = currentList.filter(
          e => !(e.memberId === cleanMemberId && Number(e.dayIndex) === d.dayIndex)
        );
        filtered.push({
          id: entryId,
          ownerId: user.uid,
          weekId: d.weekId,
          dayIndex: d.dayIndex,
          shiftTypeId: cleanShiftId,
          memberId: cleanMemberId,
          memberName: cleanMemberName,
          note: cleanNote,
        });
        store.entriesByTeamWeek[teamId][d.weekId] = filtered;
        touchedWeeks.set(d.weekId, { weekStart: d.weekStart, weekLabel: d.weekLabel });
        updatedDays += 1;
      });

      for (const w of touchedWeeks.values()) {
        await ensureScheduleDoc(teamId, w.weekStart, w.weekLabel);
      }
      syncLocalDemoToReact(weekId, monthRows);
      setEntriesMutationTick(t => t + 1);
      if (updatedDays > 0) {
        const rangeTxt = `días ${params.fromDay}–${params.toDay}`;
        const summary = isClear
          ? `Vaciados ${updatedDays} día(s) de ${member.name} (${rangeTxt})`
          : `Asignado ${shift!.code} a ${member.name} en ${updatedDays} día(s) (${rangeTxt})`;
        await logScheduleChange(teamId, isClear ? 'clear' : 'edit', summary, monthLabel);
      }
      return { updatedDays, skippedDays };
    }

    const touchedWeeks = new Map<string, { weekStart: string; weekLabel: string }>();
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    let firstErrorWeekId = weekIds[0];

    targetDays.forEach(d => {
      const currentList = existingByWeek[d.weekId] || [];
      const cellEntries = currentList.filter(
        e => e.memberId === cleanMemberId && Number(e.dayIndex) === d.dayIndex
      );

      if (isClear) {
        if (cellEntries.length === 0) return;
        cellEntries.forEach(e => {
          ops.push(b => b.delete(entryDoc(user.uid, teamId, d.weekId, e.id)));
        });
        updatedDays += 1;
        return;
      }

      if (params.onlyEmpty && cellEntries.length > 0) {
        skippedDays += 1;
        return;
      }

      const entryId = sanitizeId(`${cleanMemberId}__d${d.dayIndex}__${cleanShiftId}`);
      cellEntries
        .filter(e => e.id !== entryId)
        .forEach(e => {
          ops.push(b => b.delete(entryDoc(user.uid, teamId, d.weekId, e.id)));
        });

      const nextRecord: ScheduleEntry = {
        id: entryId,
        ownerId: user.uid,
        weekId: d.weekId,
        dayIndex: d.dayIndex,
        shiftTypeId: cleanShiftId,
        memberId: cleanMemberId,
        memberName: cleanMemberName,
        note: cleanNote,
      };
      ops.push(b => b.set(entryDoc(user.uid, teamId, d.weekId, entryId), nextRecord));
      touchedWeeks.set(d.weekId, { weekStart: d.weekStart, weekLabel: d.weekLabel });
      updatedDays += 1;
    });

    if (ops.length === 0) {
      return { updatedDays: 0, skippedDays };
    }

    for (const w of touchedWeeks.values()) {
      await ensureScheduleDoc(teamId, w.weekStart, w.weekLabel);
    }

    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK).forEach(fn => fn(batch));
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, entriesColPath(user.uid, teamId, firstErrorWeekId));
        throw err;
      }
    }

    setEntriesMutationTick(t => t + 1);
    const rangeTxt = `días ${params.fromDay}–${params.toDay}`;
    const summary = isClear
      ? `Vaciados ${updatedDays} día(s) de ${member.name} (${rangeTxt})`
      : `Asignado ${shift!.code} a ${member.name} en ${updatedDays} día(s) (${rangeTxt})`;
    await logScheduleChange(teamId, isClear ? 'clear' : 'edit', summary, monthLabel);
    return { updatedDays, skippedDays };
  };

  const deleteEntry = async (teamId: string, entryId: string, targetWeekId = weekId) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      const list = store.entriesByTeamWeek[teamId]?.[targetWeekId] || [];
      if (store.entriesByTeamWeek[teamId]) {
        store.entriesByTeamWeek[teamId][targetWeekId] = list.filter(e => e.id !== entryId);
      }
      syncLocalDemoToReact(weekId, monthRows);
      setEntriesMutationTick(t => t + 1);
      return;
    }
    const path = `${entriesColPath(user.uid, teamId, targetWeekId)}/${sanitizeId(entryId)}`;
    try {
      await deleteDoc(entryDoc(user.uid, teamId, targetWeekId, entryId));
      setEntriesMutationTick(t => t + 1);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const moveEntry = async (
    teamId: string,
    entryId: string,
    targetDayIndex: number,
    targetShiftId: string,
    targetMember: TeamMember
  ) => {
    if (!user || isReadOnly) return;
    const entries = workspaces[teamId]?.entries || [];
    const oldEntry = entries.find(e => e.id === entryId);
    if (!oldEntry) return;
    if (oldEntry.memberId === targetMember.id && oldEntry.dayIndex === targetDayIndex) {
      setSelectedEntry(null);
      return;
    }
    const newId = sanitizeId(`${targetMember.id}__d${targetDayIndex}__${targetShiftId}`);
    const extraHoursVal = sanitizeExtraHours(oldEntry.extraHours);
    const compensatedHoursVal = sanitizeExtraHours(oldEntry.compensatedHours);
    const movedRecord: ScheduleEntry = {
      id: newId,
      ownerId: user.uid,
      weekId,
      dayIndex: targetDayIndex,
      shiftTypeId: sanitizeId(targetShiftId),
      memberId: sanitizeId(targetMember.id),
      memberName: clampStr(targetMember.name, 80),
      note: clampStr(oldEntry.note || '', 300),
      ...(extraHoursVal > 0 ? { extraHours: extraHoursVal } : {}),
      ...(compensatedHoursVal > 0 ? { compensatedHours: compensatedHoursVal } : {}),
    };

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      const list = store.entriesByTeamWeek[teamId]?.[weekId] || [];
      const filtered = list.filter(
        e => e.id !== entryId && !(e.memberId === targetMember.id && e.dayIndex === targetDayIndex)
      );
      filtered.push(movedRecord);
      if (!store.entriesByTeamWeek[teamId]) store.entriesByTeamWeek[teamId] = {};
      store.entriesByTeamWeek[teamId][weekId] = filtered;
      syncLocalDemoToReact(weekId, monthRows);
      setSelectedEntry(null);
      setEntriesMutationTick(t => t + 1);
      return;
    }

    const replacing = entries.filter(
      e => e.memberId === targetMember.id && e.dayIndex === targetDayIndex && e.id !== entryId
    );
    const colPath = entriesColPath(user.uid, teamId, weekId);
    try {
      const batch = writeBatch(db);
      batch.delete(entryDoc(user.uid, teamId, weekId, entryId));
      replacing.forEach(e => batch.delete(entryDoc(user.uid, teamId, weekId, e.id)));
      batch.set(entryDoc(user.uid, teamId, weekId, newId), movedRecord);
      await batch.commit();
      setSelectedEntry(null);
      setEntriesMutationTick(t => t + 1);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const offsetWeekHours = async (teamId: string, delta: number) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const sched = ws.schedules.find(s => s.id === weekId);
    const nextOverrides: Record<string, ShiftOverride> = { ...(sched?.shiftOverrides || {}) };
    ws.shiftTypes
      .filter(s => s.active && !isAbsenceShift(s))
      .forEach(sh => {
        const curStart = nextOverrides[sh.id]?.startTime || sh.startTime;
        const curEnd = nextOverrides[sh.id]?.endTime || sh.endTime;
        nextOverrides[sh.id] = {
          startTime: shiftHourString(curStart, delta),
          endTime: shiftHourString(curEnd, delta),
        };
      });
    await ensureScheduleDoc(teamId, weekStart, weekLabel, {
      shiftOverrides: nextOverrides,
    });
  };

  const moveMemberOrder = async (
    teamId: string,
    memberId: string,
    delta: number,
    onlyActive: boolean
  ) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const list = sortTeamMembers(
      onlyActive ? ws.teamMembers.filter(m => m.active) : ws.teamMembers
    );
    const idx = list.findIndex(m => m.id === memberId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      reordered.forEach((m, i) => {
        const ref = store.workspaces[teamId].teamMembers.find(x => x.id === m.id);
        if (ref) ref.sortOrder = i;
      });
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'teamMembers');
    try {
      const batch = writeBatch(db);
      reordered.forEach((m, i) => {
        batch.set(teamSubDoc(user.uid, teamId, 'teamMembers', m.id), { sortOrder: i }, { merge: true });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const reorderMembersDrag = async (teamId: string, dragId: string, dropId: string) => {
    if (!user || isReadOnly || dragId === dropId) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const list = sortTeamMembers(ws.teamMembers);
    const fromIdx = list.findIndex(m => m.id === dragId);
    const toIdx = list.findIndex(m => m.id === dropId);
    if (fromIdx < 0 || toIdx < 0) return;
    const reordered = [...list];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      reordered.forEach((m, i) => {
        const ref = store.workspaces[teamId].teamMembers.find(x => x.id === m.id);
        if (ref) ref.sortOrder = i;
      });
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'teamMembers');
    try {
      const batch = writeBatch(db);
      reordered.forEach((m, i) => {
        batch.set(teamSubDoc(user.uid, teamId, 'teamMembers', m.id), { sortOrder: i }, { merge: true });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const saveMember = async (
    teamId: string,
    data: Omit<TeamMember, 'id'> & { id?: string }
  ) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    const id = data.id ? sanitizeId(data.id) : sanitizeId(`mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    const sortOrder =
      typeof data.sortOrder === 'number' ? data.sortOrder : ws?.teamMembers.length || 0;
    const cleanEmpNumber = clampStr(data.employeeNumber || '', 24);
    const record: TeamMember = {
      id,
      ownerId: user.uid,
      name: clampStr(data.name, 80),
      role: clampStr(data.role, 60),
      employeeNumber: user.isLocalDemo ? cleanEmpNumber : '',
      vacationAllowance: Math.max(
        0,
        Math.min(365, Number(data.vacationAllowance ?? getMemberContractVacationDays(data)))
      ),
      allowedShiftIds: (data.allowedShiftIds || []).slice(0, 30),
      preferredShiftIds: (data.preferredShiftIds || []).slice(0, 30),
      unavailableDays: (data.unavailableDays || []).slice(0, 7),
      maxWeeklyShifts: Math.max(1, Math.min(7, Number(data.maxWeeklyShifts || 5))),
      notes: clampStr(data.notes, 500),
      sortOrder,
      active: data.active !== false,
    };

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      const list = store.workspaces[teamId].teamMembers;
      const idx = list.findIndex(m => m.id === id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const docPath = `${teamSubColPath(user.uid, teamId, 'teamMembers')}/${id}`;
    try {
      const batch = writeBatch(db);
      batch.set(teamSubDoc(user.uid, teamId, 'teamMembers', id), record, { merge: true });
      const privRec: MemberPrivateInfo = {
        id,
        ownerId: user.uid,
        memberId: id,
        employeeNumber: cleanEmpNumber,
      };
      batch.set(teamSubDoc(user.uid, teamId, 'memberPrivateInfo', id), privRec, { merge: true });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    }
  };

  const saveLedger = async (teamId: string, ledger: AnnualHourLedger) => {
    if (!user || isReadOnly) return;
    const yearInt = Math.max(2020, Math.min(2100, Math.trunc(Number(ledger.year || accountingYear))));
    const cleanMemberId = sanitizeId(ledger.memberId);
    const id = ledgerIdFromYearMember(yearInt, cleanMemberId);

    const cleanMonths: Record<string, AnnualMonthHours> = {};
    MONTH_KEYS.forEach(mk => {
      const src = ledger.months?.[mk];
      if (!src) return;
      const mObj: AnnualMonthHours = {};
      (
        [
          'hExtras',
          'disfrutados',
          'fuerzasMayor',
          'vacaciones',
          'asuntosPropios',
          'bajasHoras',
          'formacion',
          'ccooHoras',
          'otros',
          'nocturnidadManual',
        ] as const
      ).forEach(k => {
        const val = src[k];
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 1000) {
          mObj[k] = Math.round(val * 100) / 100;
        }
      });
      if (typeof src.note === 'string' && src.note.trim()) {
        mObj.note = clampStr(src.note, 200);
      }
      if (Object.keys(mObj).length > 0) {
        cleanMonths[mk] = mObj;
      }
    });

    const memberForDefault = workspaces[teamId]?.teamMembers.find(m => m.id === cleanMemberId);
    const defaultVac = getMemberContractVacationDays(memberForDefault);

    const record: AnnualHourLedger = {
      id,
      ownerId: user.uid,
      year: yearInt,
      memberId: cleanMemberId,
      fuerzasMayorAllowance: Math.max(0, Math.min(500, Number(ledger.fuerzasMayorAllowance ?? 32))),
      vacacionesAllowance: Math.max(0, Math.min(365, Number(ledger.vacacionesAllowance ?? defaultVac))),
      vacacionesCarryover: Math.max(
        -365,
        Math.min(365, Number.isFinite(Number(ledger.vacacionesCarryover)) ? Math.round(Number(ledger.vacacionesCarryover) * 100) / 100 : 0)
      ),
      ...(typeof ledger.hExtrasCarryover === 'number' && Number.isFinite(ledger.hExtrasCarryover)
        ? {
            hExtrasCarryover: Math.max(
              -1000,
              Math.min(2000, Math.round(ledger.hExtrasCarryover * 100) / 100)
            ),
          }
        : {}),
      apDate: clampStr(ledger.apDate || '', 40),
      observations: clampStr(ledger.observations || '', 1000),
      months: cleanMonths,
    };

    if (user.isLocalDemo) {
      const ws = localStoreRef.current.workspaces[teamId];
      if (!ws) return;
      if (!ws.ledgers) ws.ledgers = [];
      const idx = ws.ledgers.findIndex(l => l.id === id);
      if (idx >= 0) ws.ledgers[idx] = record;
      else ws.ledgers.push(record);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const docPath = `${teamSubColPath(user.uid, teamId, 'annualHourLedgers')}/${id}`;
    try {
      await setDoc(teamSubDoc(user.uid, teamId, 'annualHourLedgers', id), record, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    }
  };

  const syncContractAllowances = async (teamId: string, targetYear: number) => {
    if (!user || !isAppOwner || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const active = ws.teamMembers.filter(m => m.active);
    if (active.length === 0) return;

    if (user.isLocalDemo) {
      const storeWs = localStoreRef.current.workspaces[teamId];
      if (!storeWs) return;
      storeWs.teamMembers = storeWs.teamMembers.map(m => {
        if (!m.active) return m;
        const patch = getSuggestedContractUpdate(m);
        return {
          ...m,
          ...(patch?.role ? { role: patch.role } : {}),
          ...(patch?.notes ? { notes: patch.notes } : {}),
          vacationAllowance: getMemberContractVacationDays(m),
        };
      });
      if (!storeWs.ledgers) storeWs.ledgers = [];
      active.forEach(m => {
        const expected = getMemberContractVacationDays(m);
        const id = ledgerIdFromYearMember(targetYear, m.id);
        const idx = storeWs.ledgers!.findIndex(l => l.id === id);
        if (idx >= 0) {
          storeWs.ledgers![idx] = { ...storeWs.ledgers![idx], vacacionesAllowance: expected };
        }
      });
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    active.forEach(m => {
      const expected = getMemberContractVacationDays(m);
      const patch = getSuggestedContractUpdate(m);
      if (m.vacationAllowance !== expected || patch) {
        const cleanMember: TeamMember = {
          id: sanitizeId(m.id),
          ownerId: user.uid,
          name: clampStr(m.name, 80),
          role: clampStr(patch?.role || m.role, 60),
          employeeNumber: '',
          vacationAllowance: expected,
          allowedShiftIds: (m.allowedShiftIds || []).slice(0, 30),
          preferredShiftIds: (m.preferredShiftIds || []).slice(0, 30),
          unavailableDays: (m.unavailableDays || []).slice(0, 7),
          maxWeeklyShifts: Math.max(1, Math.min(7, Number(m.maxWeeklyShifts || 5))),
          notes: clampStr(patch?.notes ?? (m.notes || ''), 500),
          sortOrder: typeof m.sortOrder === 'number' ? m.sortOrder : 0,
          active: m.active !== false,
        };
        ops.push(b => b.set(teamSubDoc(user.uid, teamId, 'teamMembers', m.id), cleanMember, { merge: true }));
      }
      const id = ledgerIdFromYearMember(targetYear, m.id);
      const existingLedger = (ws.ledgers || []).find(
        l => l.id === id || (l.year === targetYear && l.memberId === m.id)
      );
      if (existingLedger && existingLedger.vacacionesAllowance !== expected) {
        const updatedLedger: AnnualHourLedger = {
          id: sanitizeId(existingLedger.id),
          ownerId: user.uid,
          year: Math.max(2020, Math.min(2100, Math.trunc(Number(existingLedger.year || targetYear)))),
          memberId: sanitizeId(existingLedger.memberId),
          fuerzasMayorAllowance: Math.max(0, Math.min(500, Number(existingLedger.fuerzasMayorAllowance ?? 32))),
          vacacionesAllowance: expected,
          vacacionesCarryover: Math.max(
            -365,
            Math.min(365, Number.isFinite(Number(existingLedger.vacacionesCarryover)) ? Number(existingLedger.vacacionesCarryover) : 0)
          ),
          ...(typeof existingLedger.hExtrasCarryover === 'number' &&
          Number.isFinite(existingLedger.hExtrasCarryover)
            ? {
                hExtrasCarryover: Math.max(
                  -1000,
                  Math.min(2000, Math.round(existingLedger.hExtrasCarryover * 100) / 100)
                ),
              }
            : {}),
          apDate: clampStr(existingLedger.apDate || '', 40),
          observations: clampStr(existingLedger.observations || '', 1000),
          months: existingLedger.months || {},
        };
        ops.push(b => b.set(teamSubDoc(user.uid, teamId, 'annualHourLedgers', existingLedger.id), updatedLedger, { merge: true }));
      }
    });

    if (ops.length === 0) return;
    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK).forEach(fn => fn(batch));
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, teamSubColPath(user.uid, teamId, 'annualHourLedgers'));
        return;
      }
    }
    await logScheduleChange(
      teamId,
      'edit',
      `Ajustadas bolsas anuales a 30 vac. (jefe SSTT) / 50 vac. (fijos) / 42 vac. (fijos discontinuos) · AP aparte`,
      String(targetYear)
    );
  };

  const applyVacationDaysToExistingSchedules = async (
    teamId: string,
    memberDays: Array<{
      memberId: string;
      memberName: string;
      days: Record<string, string>;
      previousDays?: Record<string, string>;
    }>
  ) => {
    if (!user || isReadOnly) return;
    const byWeekStart = new Map<
      string,
      Array<{ dayIndex: number; memberId: string; memberName: string; shiftTypeId: string }>
    >();
    const removalsByWeekStart = new Map<
      string,
      Array<{ dayIndex: number; memberId: string; prevShiftTypeId: string }>
    >();

    memberDays.forEach(item => {
      Object.entries(item.days).forEach(([iso, shiftTypeId]) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
        const dt = parseIsoDate(iso);
        const mon = getMondayIso(dt);
        const dayIndex = (dt.getDay() + 6) % 7;
        if (!byWeekStart.has(mon)) byWeekStart.set(mon, []);
        byWeekStart.get(mon)!.push({
          dayIndex,
          memberId: item.memberId,
          memberName: item.memberName,
          shiftTypeId,
        });
      });
      if (item.previousDays) {
        Object.entries(item.previousDays).forEach(([iso, prevShiftTypeId]) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || item.days[iso]) return;
          const dt = parseIsoDate(iso);
          const mon = getMondayIso(dt);
          const dayIndex = (dt.getDay() + 6) % 7;
          if (!removalsByWeekStart.has(mon)) removalsByWeekStart.set(mon, []);
          removalsByWeekStart.get(mon)!.push({
            dayIndex,
            memberId: item.memberId,
            prevShiftTypeId,
          });
        });
      }
    });

    const weekStarts = Array.from(
      new Set([...byWeekStart.keys(), ...removalsByWeekStart.keys()])
    ).sort();
    if (weekStarts.length === 0) return;

    const weekIds = weekStarts.map(weekIdFromMonday);
    const existingByWeek = await readTeamWeeksEntries(teamId, weekIds);

    for (const wStart of weekStarts) {
      const wId = weekIdFromMonday(wStart);
      const patches = byWeekStart.get(wStart) || [];
      const removals = removalsByWeekStart.get(wStart) || [];
      const patchKeys = new Set(patches.map(p => `${p.memberId}::${p.dayIndex}`));
      const removalKeys = new Set(
        removals.map(r => `${r.memberId}::${r.dayIndex}::${r.prevShiftTypeId}`)
      );
      const kept = (existingByWeek[wId] || []).filter(e => {
        if (patchKeys.has(`${e.memberId}::${e.dayIndex}`)) return false;
        if (removalKeys.has(`${e.memberId}::${e.dayIndex}::${e.shiftTypeId}`)) return false;
        return true;
      });
      const added: ScheduleEntry[] = patches.map(p => ({
        id: sanitizeId(`${p.memberId}__d${p.dayIndex}__${p.shiftTypeId}`),
        ownerId: user.uid,
        weekId: wId,
        dayIndex: p.dayIndex,
        shiftTypeId: sanitizeId(p.shiftTypeId),
        memberId: sanitizeId(p.memberId),
        memberName: clampStr(p.memberName, 80),
        note: '',
      }));
      await saveWeekEntriesBatch(teamId, wStart, formatWeekLabel(wStart), [...kept, ...added]);
    }

    setEntriesMutationTick(t => t + 1);
    if (user.isLocalDemo) {
      syncLocalDemoToReact(weekId, monthRows);
    }
  };

  const removeExtraVacEntriesFromSchedules = async (
    teamId: string,
    items: Array<{ memberId: string; dates: string[] }>
  ): Promise<number> => {
    if (!user || isReadOnly) return 0;
    const ws = workspaces[teamId];
    if (!ws) return 0;
    const shiftMap = new Map(ws.shiftTypes.map(s => [s.id, s]));
    const byWeekStart = new Map<string, Set<string>>();

    items.forEach(item => {
      item.dates.forEach(iso => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
        const dt = parseIsoDate(iso);
        const mon = getMondayIso(dt);
        const dayIndex = (dt.getDay() + 6) % 7;
        if (!byWeekStart.has(mon)) byWeekStart.set(mon, new Set());
        byWeekStart.get(mon)!.add(`${item.memberId}::${dayIndex}`);
      });
    });

    const weekStarts = Array.from(byWeekStart.keys()).sort();
    if (weekStarts.length === 0) return 0;
    const existingByWeek = await readTeamWeeksEntries(teamId, weekStarts.map(weekIdFromMonday));

    let removedCount = 0;
    for (const wStart of weekStarts) {
      const wId = weekIdFromMonday(wStart);
      const targets = byWeekStart.get(wStart)!;
      const orig = existingByWeek[wId] || [];
      const kept = orig.filter(e => {
        if (!targets.has(`${e.memberId}::${e.dayIndex}`)) return true;
        const sh = shiftMap.get(e.shiftTypeId);
        const code = normalizeCodeKey(sh?.code || '');
        const isVac = e.shiftTypeId === 'estado_vacaciones' || code === 'V' || code === 'VAC';
        if (isVac) {
          removedCount += 1;
          return false;
        }
        return true;
      });
      if (kept.length !== orig.length) {
        await saveWeekEntriesBatch(teamId, wStart, formatWeekLabel(wStart), kept);
      }
    }

    setEntriesMutationTick(t => t + 1);
    if (user.isLocalDemo) {
      syncLocalDemoToReact(weekId, monthRows);
    }
    if (removedCount > 0) {
      await logScheduleChange(
        teamId,
        'edit',
        `Eliminados ${removedCount} día(s) V sobrantes del cuadrante para coincidir con Plan Vacaciones`,
        String(accountingYear)
      );
    }
    return removedCount;
  };

  const saveVacationPlans = async (
    teamId: string,
    params: {
      year: number;
      replaceYear: boolean;
      applyToSchedules: boolean;
      sourceFileName: string;
      memberDays: Array<{ memberId: string; memberName: string; days: Record<string, string> }>;
    }
  ) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;

    const yearInt = Math.max(2020, Math.min(2100, Math.trunc(Number(params.year || vacationsYear))));
    const updatedAt = new Date().toISOString().slice(0, 19);
    const sourceFileName = clampStr(params.sourceFileName || '', 160);
    const existingPlansForYear = (ws.vacationPlans || []).filter(p => Number(p.year) === yearInt);

    const recordsToSave: AnnualVacationPlan[] = params.memberDays.map(item => {
      const cleanMemberId = sanitizeId(item.memberId);
      const existingPlan = !params.replaceYear
        ? existingPlansForYear.find(p => p.memberId === cleanMemberId)
        : undefined;
      const mergedDays: Record<string, string> = { ...(existingPlan?.days || {}) };
      Object.entries(item.days).forEach(([iso, shiftId]) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && Number(iso.slice(0, 4)) === yearInt && Object.keys(mergedDays).length < 366) {
          mergedDays[iso] = sanitizeId(shiftId);
        }
      });
      return {
        id: vacationPlanIdFromYearMember(yearInt, cleanMemberId),
        ownerId: user.uid,
        year: yearInt,
        memberId: cleanMemberId,
        memberName: clampStr(item.memberName || 'Personal', 80),
        sourceFileName,
        updatedAt,
        days: mergedDays,
      };
    });

    const savedIds = new Set(recordsToSave.map(r => r.id));
    const toDeleteIds = params.replaceYear
      ? existingPlansForYear.filter(p => !savedIds.has(p.id)).map(p => p.id)
      : [];

    if (user.isLocalDemo) {
      const storeWs = localStoreRef.current.workspaces[teamId];
      if (!storeWs) return;
      const kept = (storeWs.vacationPlans || []).filter(
        p => Number(p.year) !== yearInt || (!params.replaceYear && !savedIds.has(p.id))
      );
      storeWs.vacationPlans = [...kept, ...recordsToSave];
      syncLocalDemoToReact(weekId, monthRows);
    } else {
      const colPath = teamSubColPath(user.uid, teamId, 'annualVacationPlans');
      try {
        const batch = writeBatch(db);
        toDeleteIds.forEach(pId => {
          batch.delete(teamSubDoc(user.uid, teamId, 'annualVacationPlans', pId));
        });
        recordsToSave.forEach(rec => {
          batch.set(teamSubDoc(user.uid, teamId, 'annualVacationPlans', rec.id), rec, { merge: true });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, colPath);
      }
    }

    if (params.applyToSchedules) {
      await applyVacationDaysToExistingSchedules(
        teamId,
        recordsToSave.map(r => ({ memberId: r.memberId, memberName: r.memberName, days: r.days }))
      );
    }
  };

  const updateMemberPlanDays = async (
    teamId: string,
    params: {
      year: number;
      member: TeamMember;
      days: Record<string, string>;
      sourceFileName?: string;
      applyToSchedules?: boolean;
    }
  ) => {
    if (!user || isReadOnly) return;
    const yearInt = Math.max(2020, Math.min(2100, Math.trunc(Number(params.year || vacationsYear))));
    const cleanMemberId = sanitizeId(params.member.id);
    const planId = vacationPlanIdFromYearMember(yearInt, cleanMemberId);

    const cleanDays: Record<string, string> = {};
    Object.entries(params.days).forEach(([iso, shiftId]) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && Number(iso.slice(0, 4)) === yearInt && Object.keys(cleanDays).length < 366) {
        cleanDays[iso] = sanitizeId(shiftId);
      }
    });

    const record: AnnualVacationPlan = {
      id: planId,
      ownerId: user.uid,
      year: yearInt,
      memberId: cleanMemberId,
      memberName: clampStr(params.member.name, 80),
      sourceFileName: clampStr(params.sourceFileName || 'Edición manual', 160),
      updatedAt: new Date().toISOString().slice(0, 19),
      days: cleanDays,
    };

    if (user.isLocalDemo) {
      const storeWs = localStoreRef.current.workspaces[teamId];
      if (!storeWs) return;
      if (!storeWs.vacationPlans) storeWs.vacationPlans = [];
      const idx = storeWs.vacationPlans.findIndex(p => p.id === planId);
      if (idx >= 0) storeWs.vacationPlans[idx] = record;
      else storeWs.vacationPlans.push(record);
      syncLocalDemoToReact(weekId, monthRows);
    } else {
      const docPath = `${teamSubColPath(user.uid, teamId, 'annualVacationPlans')}/${planId}`;
      try {
        await setDoc(teamSubDoc(user.uid, teamId, 'annualVacationPlans', planId), record, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
    }

    if (params.applyToSchedules) {
      const previousPlan = (workspaces[teamId]?.vacationPlans || []).find(p => p.id === planId);
      await applyVacationDaysToExistingSchedules(teamId, [
        {
          memberId: cleanMemberId,
          memberName: params.member.name,
          days: cleanDays,
          previousDays: previousPlan?.days,
        },
      ]);
    }
  };

  const clearYearVacationPlans = async (teamId: string, targetYear: number) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const plansForYear = (ws.vacationPlans || []).filter(p => Number(p.year) === targetYear);
    if (plansForYear.length === 0) return;

    if (user.isLocalDemo) {
      const storeWs = localStoreRef.current.workspaces[teamId];
      if (!storeWs) return;
      storeWs.vacationPlans = (storeWs.vacationPlans || []).filter(p => Number(p.year) !== targetYear);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'annualVacationPlans');
    try {
      const batch = writeBatch(db);
      plansForYear.forEach(p => {
        batch.delete(teamSubDoc(user.uid, teamId, 'annualVacationPlans', p.id));
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, colPath);
    }
  };

  const enableTardeNightHours = async (teamId: string) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const targets = ws.shiftTypes.filter(isTardeShiftMissingNight);
    if (targets.length === 0) return;

    if (user.isLocalDemo) {
      const list = localStoreRef.current.workspaces[teamId].shiftTypes;
      targets.forEach(t => {
        const nh = computeNightOverlapHours(t.startTime, t.endTime, '22:00', '06:00');
        const idx = list.findIndex(s => s.id === t.id);
        if (idx >= 0) {
          list[idx] = {
            ...list[idx],
            hasNightHours: true,
            nightStartTime: '22:00',
            nightEndTime: '06:00',
            nightHours: nh,
          };
        }
      });
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'shiftTypes');
    try {
      const batch = writeBatch(db);
      targets.forEach(t => {
        const nh = computeNightOverlapHours(t.startTime, t.endTime, '22:00', '06:00');
        batch.set(
          teamSubDoc(user.uid, teamId, 'shiftTypes', t.id),
          {
            hasNightHours: true,
            nightStartTime: '22:00',
            nightEndTime: '06:00',
            nightHours: nh,
          },
          { merge: true }
        );
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const repairMisassignedPoolShiftsInMonth = async (teamId: string) => {
    if (!user || !isAppOwner || isReadOnly) return;
    const ws = workspaces[teamId];
    if (!ws) return;
    const shiftIds = new Set(ws.shiftTypes.map(s => s.id));
    const memberById = new Map(ws.teamMembers.map(m => [m.id, m]));
    const teamMonth = monthEntries[teamId] || {};

    const updates: Array<{ weekId: string; entryId: string; nextShiftId: string }> = [];
    monthRows.forEach(row => {
      const entries = teamMonth[row.weekId] || [];
      const inMonthDays = new Set(row.dates.filter(d => d.inMonth).map(d => d.dayIndex));
      entries.forEach(e => {
        if (!inMonthDays.has(Number(e.dayIndex))) return;
        const member = memberById.get(e.memberId);
        if (!member || isPiscineroMember(member)) return;
        const resolved = resolveMemberShiftId(e.shiftTypeId, member);
        if (resolved !== e.shiftTypeId && shiftIds.has(resolved)) {
          updates.push({ weekId: row.weekId, entryId: e.id, nextShiftId: resolved });
        }
      });
    });

    if (updates.length === 0) return;

    const CHUNK = 400;
    for (let i = 0; i < updates.length; i += CHUNK) {
      const batch = writeBatch(db);
      updates.slice(i, i + CHUNK).forEach(u => {
        batch.set(
          entryDoc(user.uid, teamId, u.weekId, u.entryId),
          { shiftTypeId: u.nextShiftId },
          { merge: true }
        );
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, entriesColPath(user.uid, teamId, updates[i].weekId));
        return;
      }
    }
    setEntriesMutationTick(t => t + 1);
  };

  const loadSsttShifts = async (teamId: string) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      const wsLocal = localStoreRef.current.workspaces[teamId];
      if (!wsLocal) return;
      const byId = new Map(wsLocal.shiftTypes.filter(s => s.id !== 'turno_m83').map(s => [s.id, s]));
      SSTT_SHIFTS.forEach(sh => {
        byId.set(sh.id, { ...sh, ownerId: user.uid });
      });
      wsLocal.shiftTypes = Array.from(byId.values());
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'shiftTypes');
    try {
      const batch = writeBatch(db);
      SSTT_SHIFTS.forEach(sh => {
        batch.set(teamSubDoc(user.uid, teamId, 'shiftTypes', sh.id), {
          ...sh,
          ownerId: user.uid,
        });
      });
      batch.delete(teamSubDoc(user.uid, teamId, 'shiftTypes', 'turno_m83'));
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const loadSsttTemplate = async (teamId: string): Promise<Map<string, TeamMember>> => {
    const memberByPresetId = new Map<string, TeamMember>();
    if (!user || isReadOnly) return memberByPresetId;
    await loadSsttShifts(teamId);

    const existingMembers = workspaces[teamId]?.teamMembers || [];
    const normName = (n: string) =>
      n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const existingByName = new Map(existingMembers.map(m => [normName(m.name), m]));
    const existingById = new Map(existingMembers.map(m => [m.id, m]));

    const removedMemberIds = existingMembers
      .filter(m => m.id === 'sstt_11' || normName(m.name).includes('mariano molina'))
      .map(m => m.id);
    if (!removedMemberIds.includes('sstt_11')) {
      removedMemberIds.push('sstt_11');
    }

    const prepared: TeamMember[] = SSTT_MEMBERS.map(preset => {
      const pNorm = normName(preset.name);
      const pTokens = pNorm.split(/\s+/).filter(t => t.length >= 4);
      const match =
        existingById.get(preset.id) ||
        existingByName.get(pNorm) ||
        existingMembers.find(m => {
          const mNorm = normName(m.name);
          return pTokens.some(t => mNorm.includes(t) && (t !== 'miguel' && t !== 'angel' && t !== 'jose' && t !== 'carlos' && t !== 'julio'));
        });
      const resolved: TeamMember = {
        ...preset,
        id: match ? match.id : preset.id,
        ownerId: user.uid,
        unavailableDays: match?.unavailableDays?.length ? match.unavailableDays : preset.unavailableDays,
        notes: match?.notes || preset.notes,
      };
      memberByPresetId.set(preset.id, resolved);
      return resolved;
    });

    if (user.isLocalDemo) {
      const wsLocal = localStoreRef.current.workspaces[teamId];
      if (!wsLocal) return memberByPresetId;
      const removedSet = new Set(removedMemberIds);
      const byId = new Map(wsLocal.teamMembers.filter(m => !removedSet.has(m.id)).map(m => [m.id, m]));
      prepared.forEach(m => byId.set(m.id, m));
      wsLocal.teamMembers = Array.from(byId.values());
      syncLocalDemoToReact(weekId, monthRows);
      return memberByPresetId;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'teamMembers');
    try {
      const batch = writeBatch(db);
      prepared.forEach(m => {
        const cleanEmp = clampStr(m.employeeNumber || '', 24);
        batch.set(
          teamSubDoc(user.uid, teamId, 'teamMembers', m.id),
          { ...m, employeeNumber: '' },
          { merge: true }
        );
        const privRec: MemberPrivateInfo = {
          id: m.id,
          ownerId: user.uid,
          memberId: m.id,
          employeeNumber: cleanEmp,
        };
        batch.set(teamSubDoc(user.uid, teamId, 'memberPrivateInfo', m.id), privRec, {
          merge: true,
        });
      });
      removedMemberIds.forEach(rmId => {
        batch.delete(teamSubDoc(user.uid, teamId, 'teamMembers', rmId));
        batch.delete(teamSubDoc(user.uid, teamId, 'memberPrivateInfo', rmId));
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
    return memberByPresetId;
  };

  const loadJanuary2027Preset = async (teamId: string) => {
    if (!user || isReadOnly) return;
    const memberByPresetId = await loadSsttTemplate(teamId);
    const { entriesByWeekId, janDayIndicesByWeekId } = buildJanuary2027Entries(user.uid, memberByPresetId);

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      if (!store.entriesByTeamWeek[teamId]) store.entriesByTeamWeek[teamId] = {};
      JANUARY_2027_WEEKS.forEach(w => {
        const wId = weekIdFromMonday(w.weekStart);
        const janDays = new Set(janDayIndicesByWeekId[wId] || []);
        const prevList = store.entriesByTeamWeek[teamId][wId] || [];
        const kept = prevList.filter(e => !janDays.has(e.dayIndex));
        store.entriesByTeamWeek[teamId][wId] = [...kept, ...(entriesByWeekId[wId] || [])];
      });
      for (const w of JANUARY_2027_WEEKS) {
        await ensureScheduleDoc(teamId, w.weekStart, w.label, {
          summary: 'Cuadrante oficial Enero 2027 · Hotel Hacienda del Mar Meliá Collection',
        });
      }
      setMonthCursor({ year: 2027, month: 0 });
      setWeekStart('2027-01-04');
      syncLocalDemoToReact('sem_2027_01_04', getWeeksInMonth(2027, 0));
      return;
    }

    for (const w of JANUARY_2027_WEEKS) {
      const wId = weekIdFromMonday(w.weekStart);
      await ensureScheduleDoc(teamId, w.weekStart, w.label, {
        summary: 'Cuadrante oficial Enero 2027 · Hotel Hacienda del Mar Meliá Collection',
      });
      const janDays = new Set(janDayIndicesByWeekId[wId] || []);
      const colPath = entriesColPath(user.uid, teamId, wId);
      try {
        const existingSnap = await getDocs(
          query(entriesCol(user.uid, teamId, wId), where('ownerId', '==', user.uid), limit(500))
        );
        const batch = writeBatch(db);
        existingSnap.docs.forEach(d => {
          const data = d.data() as ScheduleEntry;
          if (janDays.has(Number(data.dayIndex))) {
            batch.delete(d.ref);
          }
        });
        (entriesByWeekId[wId] || []).forEach(entry => {
          batch.set(entryDoc(user.uid, teamId, wId, entry.id), entry);
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, colPath);
      }
    }

    setMonthCursor({ year: 2027, month: 0 });
    setWeekStart('2027-01-04');
  };

  const handleImportExcelSchedule = async (teamId: string, payload: ExcelScheduleImportPayload) => {
    if (!user || !isAppOwner || isReadOnly) {
      throw new Error('No tienes permisos para importar turnos en este espacio.');
    }
    const ws = workspaces[teamId];
    if (!ws) {
      throw new Error('No se encontró el equipo seleccionado.');
    }

    const commitOpsChunked = async (
      ops: Array<
        | { type: 'delete'; ref: ReturnType<typeof entryDoc> }
        | { type: 'set'; ref: ReturnType<typeof entryDoc>; data: ScheduleEntry }
        | { type: 'setMember'; ref: ReturnType<typeof teamSubDoc>; data: TeamMember }
      >,
      errorPath: string
    ) => {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const chunk = ops.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach(op => {
          if (op.type === 'delete') batch.delete(op.ref);
          else if (op.type === 'set') batch.set(op.ref, op.data);
          else batch.set(op.ref, op.data, { merge: true });
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, errorPath);
          throw err;
        }
      }
    };

    const existingMemberById = new Map(ws.teamMembers.map(m => [m.id, m]));
    let nextSortOrder = ws.teamMembers.reduce((max, m) => Math.max(max, Number(m.sortOrder || 0)), -1) + 1;
    const newMemberOps: Array<{ type: 'setMember'; ref: ReturnType<typeof teamSubDoc>; data: TeamMember }> = [];
    const createdMemberByRowIdx = new Map<number, TeamMember>();

    payload.rows.forEach((row, idx) => {
      if (row.action === 'create') {
        const cleanName = clampStr(row.rawName.trim() || `Técnico ${idx + 1}`, 80);
        const baseSlug = sanitizeId(`xlm_${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`);
        let newId = baseSlug || sanitizeId(`xlm_${Date.now()}_${idx}`);
        if (existingMemberById.has(newId)) {
          newId = sanitizeId(`${newId.slice(0, 36)}_${Date.now().toString(36).slice(-4)}_${idx}`);
        }
        const memberRec: TeamMember = {
          id: newId,
          ownerId: user.uid,
          name: cleanName,
          role: '',
          allowedShiftIds: [],
          preferredShiftIds: [],
          unavailableDays: [],
          maxWeeklyShifts: 5,
          notes: '',
          sortOrder: nextSortOrder++,
          active: true,
        };
        existingMemberById.set(newId, memberRec);
        createdMemberByRowIdx.set(idx, memberRec);
        newMemberOps.push({
          type: 'setMember',
          ref: teamSubDoc(user.uid, teamId, 'teamMembers', newId),
          data: memberRec,
        });
      }
    });

    if (newMemberOps.length > 0) {
      await commitOpsChunked(newMemberOps, teamSubColPath(user.uid, teamId, 'teamMembers'));
    }

    const weekDaysMap = new Map<string, Set<number>>();
    payload.datesIncluded.forEach(iso => {
      const dt = parseIsoDate(iso);
      const mon = getMondayIso(dt);
      const dayIdx = (dt.getDay() + 6) % 7;
      if (!weekDaysMap.has(mon)) weekDaysMap.set(mon, new Set<number>());
      weekDaysMap.get(mon)!.add(dayIdx);
    });

    const entriesByWeekStart = new Map<string, Map<string, ScheduleEntry>>();
    payload.rows.forEach((row, idx) => {
      if (row.action === 'skip') return;
      const member =
        row.action === 'create'
          ? createdMemberByRowIdx.get(idx)
          : row.memberId
            ? existingMemberById.get(row.memberId)
            : undefined;
      if (!member) return;

      row.entries.forEach(item => {
        const dt = parseIsoDate(item.iso);
        const mon = getMondayIso(dt);
        const wId = weekIdFromMonday(mon);
        const dayIdx = (dt.getDay() + 6) % 7;
        const availableShiftIds = new Set(ws.shiftTypes.map(s => s.id));
        const resolvedShiftId = resolveMemberShiftId(item.shiftTypeId, member);
        const cleanShiftId = sanitizeId(
          availableShiftIds.has(resolvedShiftId) ? resolvedShiftId : item.shiftTypeId
        );
        const cleanMemberId = sanitizeId(member.id);
        const entryId = sanitizeId(`xl_${cleanMemberId}_${item.iso}`);
        if (!weekDaysMap.has(mon)) weekDaysMap.set(mon, new Set<number>());
        weekDaysMap.get(mon)!.add(dayIdx);
        if (!entriesByWeekStart.has(mon)) entriesByWeekStart.set(mon, new Map<string, ScheduleEntry>());
        const key = `${cleanMemberId}__${dayIdx}`;
        entriesByWeekStart.get(mon)!.set(key, {
          id: entryId,
          ownerId: user.uid,
          weekId: wId,
          dayIndex: dayIdx,
          shiftTypeId: cleanShiftId,
          memberId: cleanMemberId,
          memberName: clampStr(member.name, 80),
          note: '',
        });
      });
    });

    const sortedWeeks = Array.from(weekDaysMap.keys()).sort();
    let totalWrittenEntries = 0;

    for (const wStart of sortedWeeks) {
      const wId = weekIdFromMonday(wStart);
      const wLabel = formatWeekLabel(wStart);
      const dayIndices = weekDaysMap.get(wStart)!;
      const incomingMap = entriesByWeekStart.get(wStart) || new Map<string, ScheduleEntry>();
      const incomingList = Array.from(incomingMap.values());
      const incomingCellKeys = new Set(incomingMap.keys());

      await ensureScheduleDoc(teamId, wStart, wLabel, {
        summary: `Importado desde Excel: ${clampStr(payload.fileName, 100)}`,
      });

      const colPath = entriesColPath(user.uid, teamId, wId);
      let existingSnap;
      try {
        existingSnap = await getDocs(
          query(entriesCol(user.uid, teamId, wId), where('ownerId', '==', user.uid), limit(500))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, colPath);
        throw err;
      }

      const ops: Array<
        | { type: 'delete'; ref: ReturnType<typeof entryDoc> }
        | { type: 'set'; ref: ReturnType<typeof entryDoc>; data: ScheduleEntry }
      > = [];

      existingSnap.docs.forEach(d => {
        const data = d.data() as ScheduleEntry;
        const dIdx = Number(data.dayIndex);
        if (payload.mode === 'replace_days') {
          if (dayIndices.has(dIdx)) {
            ops.push({ type: 'delete', ref: d.ref });
          }
        } else {
          const cellKey = `${sanitizeId(String(data.memberId || ''))}__${dIdx}`;
          if (incomingCellKeys.has(cellKey)) {
            ops.push({ type: 'delete', ref: d.ref });
          }
        }
      });

      incomingList.forEach(entry => {
        ops.push({
          type: 'set',
          ref: entryDoc(user.uid, teamId, wId, entry.id),
          data: entry,
        });
      });

      if (ops.length > 0) {
        await commitOpsChunked(ops, colPath);
      }
      totalWrittenEntries += incomingList.length;
    }

    const monthTitle = payload.label || `${FULL_MONTHS[payload.month0]} ${payload.year}`;
    await logScheduleChange(
      teamId,
      'plan',
      `Importado Excel "${clampStr(payload.fileName, 80)}": ${totalWrittenEntries} turnos en ${monthTitle}${createdMemberByRowIdx.size > 0 ? ` (+${createdMemberByRowIdx.size} personas)` : ''}`,
      monthTitle
    );

    const firstTargetDate = [...payload.datesIncluded].sort()[0];
    const targetWeekStart = firstTargetDate
      ? getMondayIso(parseIsoDate(firstTargetDate))
      : sortedWeeks[0] || getMondayIso(new Date(payload.year, payload.month0, 1));

    setWorkspaceError(null);
    setMonthCursor({ year: payload.year, month: payload.month0 });
    setWeekStart(targetWeekStart);
    setEntriesMutationTick(t => t + 1);
  };

  const deleteMember = async (teamId: string, memberId: string) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      store.workspaces[teamId].teamMembers = store.workspaces[teamId].teamMembers.filter(
        m => m.id !== memberId
      );
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }
    const docPath = `${teamSubColPath(user.uid, teamId, 'teamMembers')}/${sanitizeId(memberId)}`;
    try {
      const batch = writeBatch(db);
      batch.delete(teamSubDoc(user.uid, teamId, 'teamMembers', memberId));
      batch.delete(teamSubDoc(user.uid, teamId, 'memberPrivateInfo', memberId));
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
  };

  const inspectDecJanRoster = async (teamId: string) => {
    const ws = workspaces[teamId];
    const allMembers = sortTeamMembers(ws?.teamMembers || []);
    const activeMembers = allMembers.filter(m => m.active);
    if (!ws || !user) {
      return { keepMembers: activeMembers, extraActiveMembers: [], hasDecJanData: false };
    }

    const targetSchedules = ws.schedules.filter(
      s => s.weekStart >= '2026-11-23' && s.weekStart <= '2027-01-31'
    );
    const activeInDecJanIds = new Set<string>();

    const checkEntries = (entries: ScheduleEntry[], weekStartIso: string) => {
      const base = parseIsoDate(weekStartIso);
      entries.forEach(e => {
        if (!e.memberId || !e.shiftTypeId) return;
        const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + Number(e.dayIndex || 0));
        const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        if (ym === '2026-12' || ym === '2027-01') {
          activeInDecJanIds.add(e.memberId);
        }
      });
    };

    if (user.isLocalDemo) {
      const teamWeeks = localStoreRef.current.entriesByTeamWeek[teamId] || {};
      targetSchedules.forEach(s => {
        checkEntries(teamWeeks[s.id] || [], s.weekStart);
      });
    } else {
      const uid = workspaceOwnerUid || user.uid;
      const snaps = await Promise.all(
        targetSchedules.map(s =>
          getDocs(query(entriesCol(uid, teamId, s.id), where('ownerId', '==', uid), limit(500))).then(
            snap => ({
              weekStart: s.weekStart,
              docs: snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<ScheduleEntry, 'id'>) })),
            })
          )
        )
      );
      snaps.forEach(({ weekStart: wsIso, docs }) => checkEntries(docs, wsIso));
    }

    const hasDecJanData = activeInDecJanIds.size > 0;
    const presetNameKeys = new Set(SSTT_MEMBERS.map(p => normalizeCodeKey(p.name)));
    const presetIds = new Set(SSTT_MEMBERS.map(p => p.id));

    const keepMembers: TeamMember[] = [];
    const extraActiveMembers: TeamMember[] = [];
    activeMembers.forEach(m => {
      const keep = hasDecJanData
        ? activeInDecJanIds.has(m.id)
        : presetIds.has(m.id) || presetNameKeys.has(normalizeCodeKey(m.name));
      if (keep) keepMembers.push(m);
      else extraActiveMembers.push(m);
    });

    return { keepMembers, extraActiveMembers, hasDecJanData };
  };

  const applyRosterCleanup = async (
    teamId: string,
    memberIds: string[],
    mode: 'deactivate' | 'delete'
  ) => {
    if (!user || isReadOnly || memberIds.length === 0) return;
    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      if (mode === 'delete') {
        const dropSet = new Set(memberIds);
        store.workspaces[teamId].teamMembers = store.workspaces[teamId].teamMembers.filter(
          m => !dropSet.has(m.id)
        );
      } else {
        const dropSet = new Set(memberIds);
        store.workspaces[teamId].teamMembers = store.workspaces[teamId].teamMembers.map(m =>
          dropSet.has(m.id) ? { ...m, active: false } : m
        );
      }
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'teamMembers');
    try {
      const chunks: string[][] = [];
      for (let i = 0; i < memberIds.length; i += 200) {
        chunks.push(memberIds.slice(i, i + 200));
      }
      for (const chunk of chunks) {
        const batch = writeBatch(db);
        chunk.forEach(mId => {
          if (mode === 'delete') {
            batch.delete(teamSubDoc(user.uid, teamId, 'teamMembers', mId));
            batch.delete(teamSubDoc(user.uid, teamId, 'memberPrivateInfo', mId));
          } else {
            batch.set(
              teamSubDoc(user.uid, teamId, 'teamMembers', mId),
              { active: false },
              { merge: true }
            );
          }
        });
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, mode === 'delete' ? OperationType.DELETE : OperationType.UPDATE, colPath);
    }
  };

  const applyRosterExcelSync = async (
    teamId: string,
    diff: RosterDiffResult,
    deactivateMissingIds: string[]
  ) => {
    if (!user || isReadOnly) return;
    const nowSortSan = (n: number) => Math.max(0, Math.min(1000, Math.round(Number.isFinite(n) ? n : 0)));
    const deactSet = new Set(deactivateMissingIds);

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      const list = [...(store.workspaces[teamId]?.teamMembers || [])];
      const byId = new Map(list.map(m => [m.id, m]));
      diff.toUpdate.forEach(u => {
        byId.set(u.next.id, { ...u.next, ownerId: user.uid });
      });
      diff.toCreate.forEach(c => {
        byId.set(c.id, { ...c, ownerId: user.uid });
      });
      deactSet.forEach(mId => {
        const cur = byId.get(mId);
        if (cur) byId.set(mId, { ...cur, active: false });
      });
      store.workspaces[teamId].teamMembers = Array.from(byId.values());
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }

    const colPath = teamSubColPath(user.uid, teamId, 'teamMembers');
    try {
      const memberOps: Array<
        | { kind: 'set'; id: string; data: Record<string, unknown> }
        | { kind: 'deactivate'; id: string }
      > = [];
      const privOps: Array<{ id: string; employeeNumber: string }> = [];

      diff.toCreate.forEach(c => {
        const cleanId = sanitizeId(c.id);
        const empNum = clampStr(c.employeeNumber || '', 24);
        memberOps.push({
          kind: 'set',
          id: cleanId,
          data: {
            id: cleanId,
            ownerId: user.uid,
            name: clampStr(c.name, 80),
            role: clampStr(c.role || 'Técnico/a SSTT', 60),
            vacationAllowance: Math.max(0, Math.min(365, Math.round(Number(c.vacationAllowance ?? 50)))),
            allowedShiftIds: (c.allowedShiftIds || []).slice(0, 30),
            preferredShiftIds: (c.preferredShiftIds || []).slice(0, 30),
            unavailableDays: (c.unavailableDays || []).slice(0, 7),
            maxWeeklyShifts: Math.max(1, Math.min(7, Math.round(Number(c.maxWeeklyShifts ?? 5)))),
            notes: clampStr(c.notes || '', 500),
            sortOrder: nowSortSan(Number(c.sortOrder ?? 0)),
            active: Boolean(c.active ?? true),
          },
        });
        if (empNum && canViewEmployeeNumbers) {
          privOps.push({ id: cleanId, employeeNumber: empNum });
        }
      });

      diff.toUpdate.forEach(u => {
        const cleanId = sanitizeId(u.next.id);
        const empNum = clampStr(u.next.employeeNumber || '', 24);
        memberOps.push({
          kind: 'set',
          id: cleanId,
          data: {
            id: cleanId,
            ownerId: user.uid,
            name: clampStr(u.next.name, 80),
            role: clampStr(u.next.role || '', 60),
            vacationAllowance: Math.max(0, Math.min(365, Math.round(Number(u.next.vacationAllowance ?? 50)))),
            allowedShiftIds: (u.next.allowedShiftIds || []).slice(0, 30),
            preferredShiftIds: (u.next.preferredShiftIds || []).slice(0, 30),
            unavailableDays: (u.next.unavailableDays || []).slice(0, 7),
            maxWeeklyShifts: Math.max(1, Math.min(7, Math.round(Number(u.next.maxWeeklyShifts ?? 5)))),
            notes: clampStr(u.next.notes || '', 500),
            sortOrder: nowSortSan(Number(u.next.sortOrder ?? 0)),
            active: Boolean(u.next.active),
          },
        });
        if (u.changedFields.includes('Nº Empleado') && canViewEmployeeNumbers) {
          privOps.push({ id: cleanId, employeeNumber: empNum });
        }
      });

      deactSet.forEach(mId => {
        memberOps.push({ kind: 'deactivate', id: sanitizeId(mId) });
      });

      const batch = writeBatch(db);
      memberOps.forEach(op => {
        if (op.kind === 'deactivate') {
          batch.set(
            teamSubDoc(user.uid, teamId, 'teamMembers', op.id),
            { active: false },
            { merge: true }
          );
        } else {
          batch.set(teamSubDoc(user.uid, teamId, 'teamMembers', op.id), op.data, { merge: false });
        }
      });
      privOps.forEach(p => {
        batch.set(
          teamSubDoc(user.uid, teamId, 'memberPrivateInfo', p.id),
          {
            id: p.id,
            ownerId: user.uid,
            memberId: p.id,
            employeeNumber: p.employeeNumber,
          },
          { merge: true }
        );
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
      throw err;
    }
  };

  const quickAddMember = async (teamId: string, name: string, role: string) => {
    await saveMember(teamId, {
      name,
      role,
      allowedShiftIds: [],
      preferredShiftIds: [],
      unavailableDays: [],
      maxWeeklyShifts: 5,
      notes: '',
      active: true,
    });
  };

  const createShift = async (
    teamId: string,
    data: Omit<ShiftType, 'id' | 'sortOrder' | 'active'>
  ) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    const isAbs = isAbsenceShift({
      ...data,
      id: '',
      sortOrder: 0,
      active: true,
    });
    const prefix = isAbs ? 'estado_' : 'turno_';
    const id = sanitizeId(`${prefix}${data.code}_${Date.now().toString(36)}`);
    const maxSort = (ws?.shiftTypes || []).reduce((acc, s) => Math.max(acc, s.sortOrder || 0), 0);
    const record: ShiftType = {
      id,
      ownerId: user.uid,
      name: clampStr(data.name, 60),
      code: clampStr(data.code, 10).toUpperCase(),
      startTime: clampStr(data.startTime, 5),
      endTime: clampStr(data.endTime, 5),
      color: clampStr(data.color, 16),
      minStaff: Math.max(0, Math.min(100, Number(data.minStaff || 0))),
      maxStaff: Math.max(1, Math.min(100, Number(data.maxStaff || 1))),
      sortOrder: maxSort + 1,
      active: true,
      ...buildNightFields(data),
    };

    if (user.isLocalDemo) {
      localStoreRef.current.workspaces[teamId].shiftTypes.push(record);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }
    const docPath = `${teamSubColPath(user.uid, teamId, 'shiftTypes')}/${id}`;
    try {
      await setDoc(teamSubDoc(user.uid, teamId, 'shiftTypes', id), record, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    }
  };

  const updateShift = async (teamId: string, shiftId: string, patch: Partial<ShiftType>) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      const list = localStoreRef.current.workspaces[teamId].shiftTypes;
      const idx = list.findIndex(s => s.id === shiftId);
      if (idx >= 0) list[idx] = { ...list[idx], ...patch };
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }
    const docPath = `${teamSubColPath(user.uid, teamId, 'shiftTypes')}/${sanitizeId(shiftId)}`;
    try {
      await setDoc(teamSubDoc(user.uid, teamId, 'shiftTypes', shiftId), patch, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    }
  };

  const deleteShift = async (teamId: string, shiftId: string) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      localStoreRef.current.workspaces[teamId].shiftTypes = localStoreRef.current.workspaces[
        teamId
      ].shiftTypes.filter(s => s.id !== shiftId);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }
    const docPath = `${teamSubColPath(user.uid, teamId, 'shiftTypes')}/${sanitizeId(shiftId)}`;
    try {
      await deleteDoc(teamSubDoc(user.uid, teamId, 'shiftTypes', shiftId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
  };

  const quickAddShift = async (
    teamId: string,
    params: { name: string; code: string; color: string; isAbsence: boolean; hasNightHours: boolean }
  ) => {
    await createShift(teamId, {
      name: params.name,
      code: params.code.toUpperCase().slice(0, 8),
      startTime: params.isAbsence ? '00:00' : params.hasNightHours ? '22:00' : '09:00',
      endTime: params.isAbsence ? '00:00' : params.hasNightHours ? '06:00' : '17:00',
      color: params.color,
      minStaff: params.isAbsence ? 0 : 1,
      maxStaff: params.isAbsence ? 50 : 4,
      hasNightHours: !params.isAbsence && params.hasNightHours,
      nightStartTime: !params.isAbsence && params.hasNightHours ? '22:00' : '00:00',
      nightEndTime: !params.isAbsence && params.hasNightHours ? '06:00' : '00:00',
      nightHours: !params.isAbsence && params.hasNightHours ? 8 : 0,
    });
  };

  const createTeam = async (name: string) => {
    if (!user || isReadOnly) return;
    const id = sanitizeId(`eq_${Date.now().toString(36)}`);
    const newTeam: Team = {
      id,
      ownerId: user.uid,
      name: clampStr(name, 80),
      description: '',
      isDefault: false,
    };

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      store.teams.push(newTeam);
      store.workspaces[id] = {
        shiftTypes: DEFAULT_SHIFTS.map(s => ({ ...s })),
        teamMembers: [],
        schedules: [],
        entries: [],
        ledgers: [],
      };
      store.entriesByTeamWeek[id] = {};
      syncLocalDemoToReact(weekId, monthRows);
      setActiveTeamId(id);
      return;
    }

    const teamPath = `users/${user.uid}/teams/${id}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'teams', id), newTeam, { merge: true });
      const batch = writeBatch(db);
      DEFAULT_SHIFTS.forEach(sh => {
        batch.set(teamSubDoc(user.uid, id, 'shiftTypes', sh.id), { ...sh, ownerId: user.uid });
      });
      await batch.commit();
      setActiveTeamId(id);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, teamPath);
    }
  };

  const renameTeam = async (teamId: string, name: string) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      const t = localStoreRef.current.teams.find(x => x.id === teamId);
      if (t) t.name = clampStr(name, 80);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }
    const teamPath = `users/${user.uid}/teams/${sanitizeId(teamId)}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'teams', teamId), { name: clampStr(name, 80) }, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, teamPath);
    }
  };

  const openStatsModal = async (
    teamId: string,
    memberId?: string,
    period: StatsPeriod = scope === 'mes' ? 'mes' : 'semana'
  ) => {
    const ws = workspaces[teamId];
    const sorted = sortTeamMembers(ws?.teamMembers || []);
    const targetMemberId = memberId || sorted[0]?.id || '';
    setStatsModal({ teamId, memberId: targetMemberId, period, loading: period === 'todo' });

    if (period === 'todo') {
      await loadAllHistoryForStats(teamId);
    }
  };

  const loadAllHistoryForStats = async (teamId: string) => {
    if (!user) return;
    if (user.isLocalDemo) {
      const teamWeeks = localStoreRef.current.entriesByTeamWeek[teamId] || {};
      const combined = Object.values(teamWeeks).flat();
      setAllStatsEntries(combined);
      setStatsModal(prev => (prev ? { ...prev, loading: false } : prev));
      return;
    }

    const uid = workspaceOwnerUid;
    if (!uid) return;
    try {
      const schedules = workspaces[teamId]?.schedules || [];
      const weekIds = Array.from(new Set([weekId, ...schedules.map(s => s.id)]));
      const snaps = await Promise.all(
        weekIds.map(wId =>
          getDocs(query(entriesCol(uid, teamId, wId), where('ownerId', '==', uid), limit(500)))
        )
      );
      const combined: ScheduleEntry[] = [];
      snaps.forEach(snap => {
        snap.docs.forEach(d => {
          combined.push({ id: d.id, ...(d.data() as Omit<ScheduleEntry, 'id'>) });
        });
      });
      setAllStatsEntries(combined);
    } catch (err) {
      if (isReadOnly && (err as { code?: string })?.code === 'permission-denied') {
        setWorkspaceError('Tu acceso de solo lectura fue modificado o revocado.');
      } else {
        handleFirestoreError(err, OperationType.LIST, entriesColPath(uid, teamId, weekId));
      }
    } finally {
      setStatsModal(prev => (prev ? { ...prev, loading: false } : prev));
    }
  };

  const isEntryInActiveMonth = (wStart: string, dayIndex: number): boolean => {
    const iso = addDays(wStart, Number(dayIndex));
    const prefix = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, '0')}-`;
    return iso.startsWith(prefix);
  };

  const entryMatchesClearGroup = (teamId: string, memberId: string, targetGroup: PlanTargetGroup): boolean => {
    if (targetGroup === 'all') return true;
    const mem = (workspaces[teamId]?.teamMembers || []).find(m => m.id === memberId);
    if (!mem) return targetGroup === 'sstt';
    return targetGroup === 'piscina' ? isPiscineroMember(mem) : !isPiscineroMember(mem);
  };

  const openClearModal = async (
    teamId: string,
    targetScope: ScheduleScope,
    initialGroup: PlanTargetGroup = 'all'
  ) => {
    setClearModal({
      teamId,
      scope: targetScope,
      targetGroup: initialGroup,
      entryCount: 0,
      countsByGroup: { all: 0, sstt: 0, piscina: 0 },
      loadingCount: true,
      clearing: false,
      confirmed: false,
      errorMsg: null,
    });

    if (!user) return;
    const targetWeeksMeta =
      targetScope === 'semana'
        ? [{ weekId, weekStart }]
        : monthRows.map(r => ({ weekId: r.weekId, weekStart: r.weekStart }));

    const tally = (entries: Array<{ memberId: string; dayIndex: number }>, wStart: string, counts: { all: number; sstt: number; piscina: number }) => {
      entries.forEach(e => {
        if (targetScope === 'mes' && !isEntryInActiveMonth(wStart, e.dayIndex)) return;
        counts.all += 1;
        if (entryMatchesClearGroup(teamId, e.memberId, 'piscina')) counts.piscina += 1;
        else counts.sstt += 1;
      });
    };

    if (user.isLocalDemo) {
      const teamWeeks = localStoreRef.current.entriesByTeamWeek[teamId] || {};
      const counts = { all: 0, sstt: 0, piscina: 0 };
      targetWeeksMeta.forEach(w => tally(teamWeeks[w.weekId] || [], w.weekStart, counts));
      setClearModal(prev =>
        prev
          ? {
              ...prev,
              countsByGroup: counts,
              entryCount: counts[prev.targetGroup],
              loadingCount: false,
            }
          : prev
      );
      return;
    }

    try {
      const snaps = await Promise.all(
        targetWeeksMeta.map(w =>
          getDocs(query(entriesCol(user.uid, teamId, w.weekId), where('ownerId', '==', user.uid), limit(500)))
        )
      );
      const counts = { all: 0, sstt: 0, piscina: 0 };
      snaps.forEach((snap, idx) => {
        const docs = snap.docs.map(d => {
          const data = d.data() as Partial<ScheduleEntry>;
          return { memberId: String(data.memberId || ''), dayIndex: Number(data.dayIndex ?? -1) };
        });
        tally(docs, targetWeeksMeta[idx].weekStart, counts);
      });
      setClearModal(prev =>
        prev
          ? {
              ...prev,
              countsByGroup: counts,
              entryCount: counts[prev.targetGroup],
              loadingCount: false,
            }
          : prev
      );
    } catch (err) {
      setClearModal(prev =>
        prev ? { ...prev, loadingCount: false, errorMsg: (err as Error).message } : prev
      );
    }
  };

  const confirmClearModal = async () => {
    if (!user || isReadOnly || !clearModal) return;
    const { teamId, scope: targetScope, targetGroup } = clearModal;
    setClearModal(prev => (prev ? { ...prev, clearing: true, errorMsg: null } : prev));

    try {
      const targetWeeksMeta =
        targetScope === 'semana'
          ? [{ weekId, weekStart }]
          : monthRows.map(r => ({ weekId: r.weekId, weekStart: r.weekStart }));

      const shouldDelete = (memberId: string, dayIndex: number, wStart: string) => {
        if (targetScope === 'mes' && !isEntryInActiveMonth(wStart, dayIndex)) return false;
        return entryMatchesClearGroup(teamId, memberId, targetGroup);
      };

      if (user.isLocalDemo) {
        const teamWeeks = localStoreRef.current.entriesByTeamWeek[teamId] || {};
        targetWeeksMeta.forEach(w => {
          const list = teamWeeks[w.weekId] || [];
          teamWeeks[w.weekId] = list.filter(e => !shouldDelete(e.memberId, e.dayIndex, w.weekStart));
        });
        syncLocalDemoToReact(weekId, monthRows);
        await logScheduleChange(
          teamId,
          'clear',
          `Vaciado ${targetScope === 'mes' ? 'de mes' : 'de semana'} (${targetGroup})`,
          targetScope === 'mes' ? monthLabel : weekLabel
        );
        setClearModal(null);
        return;
      }

      for (const w of targetWeeksMeta) {
        const snap = await getDocs(
          query(entriesCol(user.uid, teamId, w.weekId), where('ownerId', '==', user.uid), limit(500))
        );
        const refsToDelete = snap.docs
          .filter(d => {
            const data = d.data() as Partial<ScheduleEntry>;
            return shouldDelete(String(data.memberId || ''), Number(data.dayIndex ?? -1), w.weekStart);
          })
          .map(d => d.ref);
        for (let i = 0; i < refsToDelete.length; i += 450) {
          const batch = writeBatch(db);
          refsToDelete.slice(i, i + 450).forEach(ref => batch.delete(ref));
          await batch.commit();
        }
      }
      await logScheduleChange(
        teamId,
        'clear',
        `Vaciado ${targetScope === 'mes' ? 'de mes' : 'de semana'} (${targetGroup})`,
        targetScope === 'mes' ? monthLabel : weekLabel
      );
      if (publicTechLinksRef.current.length > 0) {
        syncPublicTechLinks().catch(console.error);
      }
      setClearModal(null);
    } catch (err) {
      setClearModal(prev =>
        prev ? { ...prev, clearing: false, errorMsg: (err as Error).message } : prev
      );
    }
  };

  const accumulateEquityFromWeek = (
    stats: Record<string, MemberEquityStats>,
    weekStartIso: string,
    entries: Array<{ dayIndex: number; shiftTypeId: string; memberId: string; memberName: string }>,
    shiftTypes: ShiftType[],
    members: TeamMember[]
  ) => {
    const shiftById = new Map(shiftTypes.map(s => [s.id, s]));
    const normStr = (s: string) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
    const wkndMembers = new Set<string>();
    const seenMembers = new Set<string>();

    const ensure = (mId: string): MemberEquityStats => {
      if (!stats[mId]) {
        stats[mId] = {
          tardeDays: 0,
          m81Days: 0,
          m82Days: 0,
          weekendDays: 0,
          weekendBlocks: 0,
          lastTardeWeekStart: '',
          lastM81WeekStart: '',
          lastM82WeekStart: '',
          lastWeekendWeekStart: '',
          totalWeeksSeen: 0,
        };
      }
      return stats[mId];
    };

    const bumpLatest = (cur: string, next: string) => (!cur || next > cur ? next : cur);

    entries.forEach(e => {
      const m = members.find(
        x => (e.memberId && x.id === e.memberId) || normStr(x.name) === normStr(e.memberName)
      );
      if (!m) return;
      const st = ensure(m.id);
      seenMembers.add(m.id);
      const sh = shiftById.get(e.shiftTypeId);
      if (!sh || isAbsenceShift(sh)) return;
      const d = Number(e.dayIndex);
      if (d === 5 || d === 6) {
        st.weekendDays += 1;
        wkndMembers.add(m.id);
        st.lastWeekendWeekStart = bumpLatest(st.lastWeekendWeekStart, weekStartIso);
      }
      if (classifyShiftPeriod(sh) === 'tarde') {
        st.tardeDays += 1;
        st.lastTardeWeekStart = bumpLatest(st.lastTardeWeekStart, weekStartIso);
      }
      const codeCompact = normStr(sh.code || '').replace(/\s+/g, '');
      const nameCompact = normStr(sh.name || '').replace(/\s+/g, '');
      if (sh.id === 'turno_m81' || codeCompact === 'm81' || nameCompact.includes('m81')) {
        st.m81Days += 1;
        st.lastM81WeekStart = bumpLatest(st.lastM81WeekStart, weekStartIso);
      } else if (sh.id === 'turno_m82' || codeCompact === 'm82' || nameCompact.includes('m82')) {
        st.m82Days += 1;
        st.lastM82WeekStart = bumpLatest(st.lastM82WeekStart, weekStartIso);
      }
    });

    wkndMembers.forEach(mId => {
      ensure(mId).weekendBlocks += 1;
    });
    seenMembers.forEach(mId => {
      ensure(mId).totalWeeksSeen += 1;
    });
  };

  const buildPreviousWeeksContext = async (
    teamId: string,
    targetWeekStart: string
  ): Promise<PreviousWeekContext[]> => {
    const ws = workspaces[teamId];
    if (!ws) return [];
    const baseShifts = ws.shiftTypes;
    const prevMon = [
      addDays(targetWeekStart, -21),
      addDays(targetWeekStart, -14),
      addDays(targetWeekStart, -7),
    ];
    const results: PreviousWeekContext[] = [];

    for (const pStart of prevMon) {
      const pId = weekIdFromMonday(pStart);
      let rawEntries: ScheduleEntry[] = [];
      if (user?.isLocalDemo) {
        rawEntries = localStoreRef.current.entriesByTeamWeek[teamId]?.[pId] || [];
      } else if (user) {
        try {
          const snap = await getDocs(
            query(entriesCol(user.uid, teamId, pId), where('ownerId', '==', user.uid), limit(500))
          );
          rawEntries = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<ScheduleEntry, 'id'>) }));
        } catch {
          rawEntries = [];
        }
      }
      if (rawEntries.length > 0) {
        const sched = ws.schedules.find(s => s.id === pId);
        results.push({
          weekStart: pStart,
          label: formatWeekLabel(pStart),
          instructions: sched?.instructions || '',
          entries: rawEntries.map(e => {
            const sh = baseShifts.find(s => s.id === e.shiftTypeId);
            return {
              dayIndex: e.dayIndex,
              dayKey: DAYS[e.dayIndex]?.key || 'lun',
              shiftTypeId: e.shiftTypeId,
              shiftName: sh?.name || e.shiftTypeId,
              memberId: e.memberId,
              memberName: e.memberName,
            };
          }),
        });
      }
    }
    return results;
  };

  const buildEquityHistoryContext = async (
    teamId: string,
    targetWeekStart: string
  ): Promise<Record<string, MemberEquityStats>> => {
    const ws = workspaces[teamId];
    if (!ws || !user) return {};
    const stats: Record<string, MemberEquityStats> = {};
    // Gather existing historical schedule weeks strictly before targetWeekStart (up to last 60 weeks so full prior year is included)
    const pastWeeks = ws.schedules
      .filter(s => s.weekStart && s.weekStart < targetWeekStart)
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .slice(-60);

    for (const sched of pastWeeks) {
      let rawEntries: ScheduleEntry[] = [];
      if (user.isLocalDemo) {
        rawEntries = localStoreRef.current.entriesByTeamWeek[teamId]?.[sched.id] || [];
      } else {
        try {
          const snap = await getDocs(
            query(entriesCol(user.uid, teamId, sched.id), where('ownerId', '==', user.uid), limit(500))
          );
          rawEntries = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<ScheduleEntry, 'id'>) }));
        } catch {
          rawEntries = [];
        }
      }
      if (rawEntries.length > 0) {
        accumulateEquityFromWeek(stats, sched.weekStart, rawEntries, ws.shiftTypes, ws.teamMembers);
      }
    }
    return stats;
  };

  const handleAskCriteria = async (teamId: string) => {
    const ws = workspaces[teamId];
    const ai = getAiState(teamId);
    if (!ws) return;
    updateAiState(teamId, { loadingMode: 'criteria', errorMsg: null });
    try {
      const previousWeeks = await buildPreviousWeeksContext(teamId, weekStart);
      const data = (await callScheduleApi({
        mode: 'ask_criteria',
        weekStart,
        weekLabel,
        shiftTypes: ws.shiftTypes,
        teamMembers: sortTeamMembers(ws.teamMembers),
        instructions: ai.instructions,
        rotationOptions: ai.rotationOptions,
        chatHistory: ai.chatHistory,
        previousWeeks,
      })) as { summary?: string; questions?: AiQuestion[] };

      updateAiState(teamId, {
        loadingMode: null,
        questions: Array.isArray(data.questions) ? data.questions : [],
        chatHistory: data.summary
          ? [...ai.chatHistory, { role: 'assistant', text: data.summary }]
          : ai.chatHistory,
      });
    } catch (err) {
      updateAiState(teamId, { loadingMode: null, errorMsg: (err as Error).message });
    }
  };

  const handleSendChat = async (teamId: string) => {
    const ws = workspaces[teamId];
    const ai = getAiState(teamId);
    const msgText = ai.chatInput.trim();
    if (!ws || !msgText) return;

    const nextHistory = [...ai.chatHistory, { role: 'user' as const, text: msgText }];
    updateAiState(teamId, {
      loadingMode: 'chat',
      chatInput: '',
      chatHistory: nextHistory,
      errorMsg: null,
    });

    try {
      const previousWeeks = await buildPreviousWeeksContext(teamId, weekStart);
      const data = (await callScheduleApi({
        mode: 'chat',
        weekStart,
        weekLabel,
        shiftTypes: ws.shiftTypes,
        teamMembers: sortTeamMembers(ws.teamMembers),
        instructions: ai.instructions,
        rotationOptions: ai.rotationOptions,
        chatHistory: nextHistory,
        previousWeeks,
      })) as { reply?: string; refinedCriteria?: string };

      updateAiState(teamId, {
        loadingMode: null,
        instructions: data.refinedCriteria ? data.refinedCriteria : ai.instructions,
        chatHistory: data.reply
          ? [...nextHistory, { role: 'assistant', text: data.reply }]
          : nextHistory,
      });
    } catch (err) {
      updateAiState(teamId, { loadingMode: null, errorMsg: (err as Error).message });
    }
  };

  const handleGenerateSchedule = async (
    teamId: string,
    totalWeeks: number,
    useLocalRulesOnly: boolean,
    targetGroup: PlanTargetGroup = 'all'
  ) => {
    if (!user || isReadOnly) return;
    const ws = workspaces[teamId];
    const ai = getAiState(teamId);
    if (!ws) return;

    const groupShortLabel =
      targetGroup === 'sstt' ? 'solo SSTT' : targetGroup === 'piscina' ? 'solo Piscineros' : 'SSTT + Piscineros';

    updateAiState(teamId, {
      loadingMode: 'generate',
      generateProgress:
        totalWeeks > 1
          ? `Generando semana 1 de ${totalWeeks} (${groupShortLabel})...`
          : `Generando cuadrante (${groupShortLabel})...`,
      errorMsg: null,
      warnings: [],
      multiWeekResultMsg: null,
    });

    try {
      const answeredCriteria = ai.questions
        .map(q => ({ question: q.question, answer: (ai.answers[q.id] || '').trim() }))
        .filter(x => x.answer.length > 0);

      let rollingPrevWeeks = await buildPreviousWeeksContext(teamId, weekStart);
      const rollingEquity = await buildEquityHistoryContext(teamId, weekStart);
      const allWarnings: string[] = [];
      let totalAnnualVacDaysUsed = 0;

      for (let wIdx = 0; wIdx < totalWeeks; wIdx++) {
        const targetStart = addDays(weekStart, wIdx * 7);
        const targetLabel = formatWeekLabel(targetStart);
        const targetWeekId = weekIdFromMonday(targetStart);

        if (totalWeeks > 1) {
          updateAiState(teamId, {
            generateProgress: `Generando semana ${wIdx + 1} de ${totalWeeks} (${targetLabel})...`,
          });
        }

        const memberMatchesGroup = (mId: string) => {
          if (targetGroup === 'all') return true;
          const mem = ws.teamMembers.find(m => m.id === mId);
          if (!mem) return false;
          return targetGroup === 'piscina' ? isPiscineroMember(mem) : !isPiscineroMember(mem);
        };

        const weekLockedAbsences = buildWeekLockedAbsencesFromPlans(ws, targetStart).filter(la =>
          memberMatchesGroup(la.memberId)
        );
        const nextWeekLockedAbsences = buildWeekLockedAbsencesFromPlans(ws, addDays(targetStart, 7)).filter(la =>
          memberMatchesGroup(la.memberId)
        );
        totalAnnualVacDaysUsed += weekLockedAbsences.length;

        const vacSummaryByMember = new Map<string, string[]>();
        weekLockedAbsences.forEach(la => {
          if (!vacSummaryByMember.has(la.memberName)) vacSummaryByMember.set(la.memberName, []);
          vacSummaryByMember.get(la.memberName)!.push(`${DAYS[la.dayIndex]?.short || ''}:${la.shiftCode}`);
        });
        const vacContextLine =
          vacSummaryByMember.size > 0
            ? `Vacaciones/ausencias del plan anual en esta semana (respetar obligatoriamente): ${Array.from(
                vacSummaryByMember.entries()
              )
                .map(([name, list]) => `${name} (${list.join(', ')})`)
                .join('; ')}.`
            : '';
        const effectiveInstructions = vacContextLine
          ? clampStr(`${ai.instructions ? `${ai.instructions.trim()}\n` : ''}${vacContextLine}`, 1000)
          : ai.instructions;

        const data = (await callScheduleApi(
          {
            mode: 'generate',
            weekStart: targetStart,
            weekLabel: targetLabel,
            shiftTypes: ws.shiftTypes,
            teamMembers: sortTeamMembers(ws.teamMembers),
            instructions: effectiveInstructions,
            rotationOptions: ai.rotationOptions,
            answeredCriteria,
            chatHistory: ai.chatHistory,
            previousWeeks: rollingPrevWeeks.slice(-3),
            equityHistory: rollingEquity,
            lockedAbsences: weekLockedAbsences,
            nextWeekLockedAbsences,
            rotationStep: wIdx,
            totalWeeksToGenerate: totalWeeks,
            targetGroup,
          },
          useLocalRulesOnly
        )) as {
          summary?: string;
          warnings?: string[];
          assignments?: Array<{
            dayIndex: number;
            shiftTypeId: string;
            memberId: string;
            memberName: string;
            note?: string;
          }>;
        };

        const rawAssignments = (Array.isArray(data.assignments) ? data.assignments : []).filter(a =>
          memberMatchesGroup(a.memberId)
        );
        const lockedByCell = new Map<string, LockedAbsenceInput>();
        weekLockedAbsences.forEach(la => lockedByCell.set(`${la.memberId}::${la.dayIndex}`, la));

        const mergedWithAbs = rawAssignments.filter(a => !lockedByCell.has(`${a.memberId}::${a.dayIndex}`));
        weekLockedAbsences.forEach(la => {
          mergedWithAbs.push({
            dayIndex: la.dayIndex,
            shiftTypeId: la.shiftTypeId,
            memberId: la.memberId,
            memberName: la.memberName,
            note: '',
          });
        });

        const enforcedWeek = enforceSsttMinimumCoverage({
          assignments: mergedWithAbs,
          teamMembers: sortTeamMembers(ws.teamMembers),
          shiftTypes: ws.shiftTypes,
          rotationOptions: ai.rotationOptions,
          lockedAbsences: weekLockedAbsences,
          nextWeekLockedAbsences,
          previousWeeks: rollingPrevWeeks.slice(-3),
          equityHistory: rollingEquity,
          targetGroup,
        });
        const assignments = enforcedWeek.assignments;

        const weekWarnList: string[] = (Array.isArray(data.warnings) ? data.warnings : []).filter(
          w => !/^(Finde SSTT|Mín\. SSTT|SSTT (Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo))/i.test(String(w || '').trim())
        );
        enforcedWeek.warnings.forEach(w => {
          weekWarnList.push(w);
        });
        weekWarnList.forEach(w => {
          allWarnings.push(totalWeeks > 1 ? `[${targetLabel}] ${w}` : w);
        });

        let finalWeekAssignmentsForHistory: Array<{
          dayIndex: number;
          shiftTypeId: string;
          memberId: string;
          memberName: string;
        }> = assignments;

        if (user.isLocalDemo) {
          const store = localStoreRef.current;
          if (!store.entriesByTeamWeek[teamId]) store.entriesByTeamWeek[teamId] = {};
          const existingLocal = store.entriesByTeamWeek[teamId][targetWeekId] || [];
          const preservedOtherGroup = existingLocal.filter(e => !memberMatchesGroup(e.memberId));
          const newGroupEntries: ScheduleEntry[] = assignments.map(a => ({
            id: sanitizeId(`${a.memberId}__d${a.dayIndex}__${a.shiftTypeId}`),
            ownerId: user.uid,
            weekId: targetWeekId,
            dayIndex: a.dayIndex,
            shiftTypeId: a.shiftTypeId,
            memberId: a.memberId,
            memberName: clampStr(a.memberName, 80),
            note: clampStr(a.note || '', 300),
          }));
          const mergedLocal = [...preservedOtherGroup, ...newGroupEntries];
          store.entriesByTeamWeek[teamId][targetWeekId] = mergedLocal;
          finalWeekAssignmentsForHistory = mergedLocal;
          await ensureScheduleDoc(teamId, targetStart, targetLabel, {
            instructions: ai.instructions,
            summary: data.summary || '',
          });
        } else {
          await ensureScheduleDoc(teamId, targetStart, targetLabel, {
            instructions: ai.instructions,
            summary: data.summary || '',
          });
          const colPath = entriesColPath(user.uid, teamId, targetWeekId);
          try {
            const existingSnap = await getDocs(
              query(entriesCol(user.uid, teamId, targetWeekId), where('ownerId', '==', user.uid), limit(500))
            );
            const preservedOtherGroup: ScheduleEntry[] = [];
            const batch = writeBatch(db);
            existingSnap.docs.forEach(d => {
              const rowData = d.data() as Omit<ScheduleEntry, 'id'>;
              if (memberMatchesGroup(rowData.memberId)) {
                batch.delete(d.ref);
              } else {
                preservedOtherGroup.push({ id: d.id, ...rowData });
              }
            });
            assignments.forEach(a => {
              const eId = sanitizeId(`${a.memberId}__d${a.dayIndex}__${a.shiftTypeId}`);
              batch.set(entryDoc(user.uid, teamId, targetWeekId, eId), {
                id: eId,
                ownerId: user.uid,
                weekId: targetWeekId,
                dayIndex: a.dayIndex,
                shiftTypeId: sanitizeId(a.shiftTypeId),
                memberId: sanitizeId(a.memberId),
                memberName: clampStr(a.memberName, 80),
                note: clampStr(a.note || '', 300),
              });
            });
            await batch.commit();
            setEntriesMutationTick(t => t + 1);
            finalWeekAssignmentsForHistory = [...preservedOtherGroup, ...assignments];
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, colPath);
          }
        }

        accumulateEquityFromWeek(
          rollingEquity,
          targetStart,
          finalWeekAssignmentsForHistory,
          ws.shiftTypes,
          ws.teamMembers
        );
        rollingPrevWeeks = [
          ...rollingPrevWeeks,
          {
            weekStart: targetStart,
            label: targetLabel,
            instructions: effectiveInstructions,
            entries: finalWeekAssignmentsForHistory.map(a => {
              const sh = ws.shiftTypes.find(s => s.id === a.shiftTypeId);
              return {
                dayIndex: a.dayIndex,
                dayKey: DAYS[a.dayIndex]?.key || 'lun',
                shiftTypeId: a.shiftTypeId,
                shiftName: sh?.name || a.shiftTypeId,
                memberId: a.memberId,
                memberName: a.memberName,
              };
            }),
          },
        ];
      }

      const vacSuffix =
        totalAnnualVacDaysUsed > 0
          ? ` Se han respetado ${totalAnnualVacDaysUsed} día(s) de vacaciones/ausencias del plan anual.`
          : '';

      const scopeDesc =
        targetGroup === 'sstt'
          ? ' · Solo SSTT (Piscineros intactos)'
          : targetGroup === 'piscina'
          ? ' · Solo Piscineros (SSTT intacto)'
          : '';
      updateAiState(teamId, {
        loadingMode: null,
        generateProgress: null,
        warnings: allWarnings.slice(0, 12),
        multiWeekResultMsg:
          totalWeeks > 1
            ? `Cuadrante generado correctamente para ${totalWeeks} semanas consecutivas (${
                useLocalRulesOnly ? 'pauta exacta' : 'IA'
              }${scopeDesc}).${vacSuffix}`
            : `Cuadrante semanal generado (${useLocalRulesOnly ? 'pauta exacta' : 'IA'}${scopeDesc}).${vacSuffix}`,
      });
    } catch (err) {
      updateAiState(teamId, {
        loadingMode: null,
        generateProgress: null,
        errorMsg: (err as Error).message,
      });
    }
  };

  const readTeamWeeksEntries = useCallback(
    async (teamId: string, weekIds: string[]): Promise<Record<string, ScheduleEntry[]>> => {
      const result: Record<string, ScheduleEntry[]> = {};
      if (!user) return result;
      if (user.isLocalDemo) {
        const teamWeeks = localStoreRef.current.entriesByTeamWeek[teamId] || {};
        weekIds.forEach(wId => {
          result[wId] = [...(teamWeeks[wId] || [])];
        });
        return result;
      }

      const uid = workspaceOwnerUid;
      if (!uid) return result;
      const snaps = await Promise.all(
        weekIds.map(wId =>
          getDocs(query(entriesCol(uid, teamId, wId), where('ownerId', '==', uid), limit(500))).then(
            snap => ({
              wId,
              entries: snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<ScheduleEntry, 'id'>) })),
            })
          )
        )
      );
      snaps.forEach(({ wId, entries }) => {
        result[wId] = entries;
      });
      return result;
    },
    [user, workspaceOwnerUid]
  );

  const inspectMonthAbsences = useCallback(
    async (teamId: string, targetYear: number, targetMonth0: number): Promise<MonthInspectResult> => {
      const ws = workspaces[teamId];
      if (!ws) return { detectedSummary: [], existingByWeek: {} };

      const rows = getWeeksInMonth(targetYear, targetMonth0);
      const existingByWeek = await readTeamWeeksEntries(
        teamId,
        rows.map(r => r.weekId)
      );

      const shiftMap = new Map(ws.shiftTypes.map(s => [s.id, s]));
      const memberMap = new Map(ws.teamMembers.map(m => [m.id, m]));
      const dayLookup = new Map<string, number>();
      rows.forEach(r => {
        r.dates.forEach(d => {
          if (d.inMonth) dayLookup.set(`${r.weekId}::${d.dayIndex}`, d.dayNumber);
        });
      });

      const grouped = new Map<
        string,
        {
          memberId: string;
          memberName: string;
          sortOrder: number;
          shiftTypeId: string;
          shiftCode: string;
          shiftName: string;
          days: number[];
          fromGrid: boolean;
          fromPlan: boolean;
        }
      >();

      rows.forEach(r => {
        (existingByWeek[r.weekId] || []).forEach(e => {
          const dayNum = dayLookup.get(`${r.weekId}::${e.dayIndex}`);
          if (dayNum === undefined) return;
          const sh = shiftMap.get(e.shiftTypeId);
          if (!sh || !isAbsenceShift(sh)) return;
          const upper = String(sh.code || '').trim().toUpperCase();
          if (sh.id === 'estado_libre' || upper === 'D' || upper === 'L') return;

          const mem = memberMap.get(e.memberId);
          const key = `${e.memberId}::${sh.id}`;
          if (!grouped.has(key)) {
            grouped.set(key, {
              memberId: e.memberId,
              memberName: mem?.name || e.memberName,
              sortOrder: mem?.sortOrder ?? 999,
              shiftTypeId: sh.id,
              shiftCode: sh.code,
              shiftName: sh.name,
              days: [],
              fromGrid: false,
              fromPlan: false,
            });
          }
          const g = grouped.get(key)!;
          g.days.push(dayNum);
          g.fromGrid = true;
        });

        const inSet = new Set(r.dates.filter(d => d.inMonth).map(d => d.dayIndex));
        const annualLocked = buildWeekLockedAbsencesFromPlans(ws, r.weekStart, inSet);
        annualLocked.forEach(la => {
          const dayNum = dayLookup.get(`${r.weekId}::${la.dayIndex}`);
          if (dayNum === undefined) return;
          const mem = memberMap.get(la.memberId);
          const key = `${la.memberId}::${la.shiftTypeId}`;
          if (!grouped.has(key)) {
            grouped.set(key, {
              memberId: la.memberId,
              memberName: mem?.name || la.memberName,
              sortOrder: mem?.sortOrder ?? 999,
              shiftTypeId: la.shiftTypeId,
              shiftCode: la.shiftCode,
              shiftName: la.shiftName,
              days: [],
              fromGrid: false,
              fromPlan: false,
            });
          }
          const g = grouped.get(key)!;
          g.days.push(dayNum);
          g.fromPlan = true;
        });
      });

      const detectedSummary: MonthPlanDetectedAbsence[] = Array.from(grouped.values())
        .sort((a, b) => a.sortOrder - b.sortOrder || a.shiftCode.localeCompare(b.shiftCode, 'es'))
        .map(g => ({
          memberId: g.memberId,
          memberName: g.memberName,
          shiftTypeId: g.shiftTypeId,
          shiftCode: g.shiftCode,
          shiftName: g.shiftName,
          daysText: formatDayNumbersCompact(g.days),
          daysCount: Array.from(new Set(g.days)).length,
          source: g.fromGrid && g.fromPlan ? 'ambos' : g.fromPlan ? 'plan' : 'cuadrante',
        }));

      return { detectedSummary, existingByWeek };
    },
    [workspaces, readTeamWeeksEntries]
  );

  const handleInspectModalMonth = useCallback(
    (targetYear: number, targetMonth0: number) => {
      if (!monthPlanModalTeamId) {
        return Promise.resolve({ detectedSummary: [], existingByWeek: {} });
      }
      return inspectMonthAbsences(monthPlanModalTeamId, targetYear, targetMonth0);
    },
    [monthPlanModalTeamId, inspectMonthAbsences]
  );

  const saveWeekEntriesBatch = async (
    teamId: string,
    targetWeekStart: string,
    targetWeekLabel: string,
    finalEntries: ScheduleEntry[],
    schedPatch: Partial<WeeklySchedule> = {}
  ) => {
    if (!user) return;
    const targetWeekId = weekIdFromMonday(targetWeekStart);

    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      if (!store.entriesByTeamWeek[teamId]) store.entriesByTeamWeek[teamId] = {};
      store.entriesByTeamWeek[teamId][targetWeekId] = finalEntries;
      await ensureScheduleDoc(teamId, targetWeekStart, targetWeekLabel, schedPatch);
      return;
    }

    await ensureScheduleDoc(teamId, targetWeekStart, targetWeekLabel, schedPatch);
    const colPath = entriesColPath(user.uid, teamId, targetWeekId);
    try {
      const existingSnap = await getDocs(
        query(entriesCol(user.uid, teamId, targetWeekId), where('ownerId', '==', user.uid), limit(500))
      );
      const batch = writeBatch(db);
      existingSnap.docs.forEach(d => batch.delete(d.ref));
      finalEntries.forEach(entry => {
        const cleanId = sanitizeId(`${entry.memberId}__d${entry.dayIndex}__${entry.shiftTypeId}`);
        const extra = sanitizeExtraHours(entry.extraHours);
        const comp = sanitizeExtraHours(entry.compensatedHours);
        batch.set(entryDoc(user.uid, teamId, targetWeekId, cleanId), {
          id: cleanId,
          ownerId: user.uid,
          weekId: targetWeekId,
          dayIndex: entry.dayIndex,
          shiftTypeId: sanitizeId(entry.shiftTypeId),
          memberId: sanitizeId(entry.memberId),
          memberName: clampStr(entry.memberName, 80),
          note: clampStr(entry.note || '', 300),
          ...(extra > 0 ? { extraHours: extra } : {}),
          ...(comp > 0 ? { compensatedHours: comp } : {}),
        });
      });
      await batch.commit();
      setEntriesMutationTick(t => t + 1);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, colPath);
    }
  };

  const executePlanMonth = async (
    teamId: string,
    params: {
      targetYear: number;
      targetMonth0: number;
      mode: 'ai' | 'local' | 'copy_prev';
      targetGroup: PlanTargetGroup;
      instructions: string;
      rotationOptionsPatch?: Partial<RotationOptions>;
      onlyEmptyDays: boolean;
      addedAbsenceRanges: MonthAbsenceRangeInput[];
      excludedAbsenceKeys?: string[];
      existingByWeek: Record<string, ScheduleEntry[]>;
      onProgress: (msg: string) => void;
    }
  ): Promise<MonthPlanReport> => {
    if (!user || isReadOnly) {
      throw new Error('Debes iniciar sesión como propietario para guardar el cuadrante.');
    }
    const ws = workspaces[teamId];
    if (!ws) {
      throw new Error('No se encontró la configuración del equipo.');
    }

    const {
      targetYear,
      targetMonth0,
      mode,
      targetGroup,
      instructions,
      rotationOptionsPatch,
      onlyEmptyDays,
      addedAbsenceRanges,
      excludedAbsenceKeys = [],
      existingByWeek,
      onProgress,
    } = params;
    const excludedAbsSet = new Set(excludedAbsenceKeys);

    const targetLabel = `${FULL_MONTHS[targetMonth0]} ${targetYear}`;
    const targetRows = getWeeksInMonth(targetYear, targetMonth0);
    const sortedMembers = sortTeamMembers(ws.teamMembers);
    const memberInTargetGroup = (mId: string) => {
      if (targetGroup === 'all') return true;
      const mem = sortedMembers.find(m => m.id === mId);
      if (!mem) return false;
      return targetGroup === 'piscina' ? isPiscineroMember(mem) : !isPiscineroMember(mem);
    };
    const isPoolShiftLocal = (sh: ShiftType) => {
      const n = String(sh.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      return sh.id.startsWith('turno_piscina_') || sh.id === 'turno_m6' || n.includes('piscina') || sh.code === 'M6';
    };
    const activeMembers = sortedMembers.filter(m => m.active && memberInTargetGroup(m.id));
    const shiftMap = new Map(ws.shiftTypes.map(s => [s.id, s]));
    const workShifts = ws.shiftTypes.filter(s => s.active && !isAbsenceShift(s));
    const memberById = new Map(sortedMembers.map(m => [m.id, m]));
    const ai = getAiState(teamId);
    const effectiveRotationOptions: RotationOptions = rotationOptionsPatch
      ? { ...ai.rotationOptions, ...rotationOptionsPatch }
      : ai.rotationOptions;
    if (rotationOptionsPatch) {
      updateAiState(teamId, { rotationOptions: effectiveRotationOptions });
    }

    const inMonthDaysByWeekId = new Map<string, Set<number>>();
    const dayNumberToCell = new Map<number, { weekId: string; dayIndex: number }>();
    const cellToDayNumber = new Map<string, number>();

    targetRows.forEach(r => {
      const set = new Set<number>();
      r.dates.forEach(d => {
        if (d.inMonth) {
          set.add(d.dayIndex);
          dayNumberToCell.set(d.dayNumber, { weekId: r.weekId, dayIndex: d.dayIndex });
          cellToDayNumber.set(`${r.weekId}::${d.dayIndex}`, d.dayNumber);
        }
      });
      inMonthDaysByWeekId.set(r.weekId, set);
    });

    const lockedAbsByWeek = new Map<string, Map<string, LockedAbsenceInput>>();
    targetRows.forEach(r => {
      const map = new Map<string, LockedAbsenceInput>();
      const inSet = inMonthDaysByWeekId.get(r.weekId) || new Set<number>();
      (existingByWeek[r.weekId] || []).forEach(e => {
        if (!inSet.has(e.dayIndex) || !memberInTargetGroup(e.memberId)) return;
        const sh = shiftMap.get(e.shiftTypeId);
        if (!sh || !isAbsenceShift(sh)) return;
        const upper = String(sh.code || '').trim().toUpperCase();
        if (sh.id === 'estado_libre' || upper === 'D' || upper === 'L') return;
        if (excludedAbsSet.has(`${e.memberId}::${sh.id}`)) return;
        const mem = memberById.get(e.memberId);
        map.set(`${e.memberId}::${e.dayIndex}`, {
          memberId: e.memberId,
          memberName: mem?.name || e.memberName,
          dayIndex: e.dayIndex,
          shiftTypeId: sh.id,
          shiftCode: sh.code,
          shiftName: sh.name,
        });
      });
      const annualPlanLocked = buildWeekLockedAbsencesFromPlans(ws, r.weekStart, inSet).filter(
        la => memberInTargetGroup(la.memberId) && !excludedAbsSet.has(`${la.memberId}::${la.shiftTypeId}`)
      );
      annualPlanLocked.forEach(la => {
        const cellKey = `${la.memberId}::${la.dayIndex}`;
        if (!map.has(cellKey)) {
          map.set(cellKey, la);
        }
      });
      lockedAbsByWeek.set(r.weekId, map);
    });

    addedAbsenceRanges.forEach(rng => {
      const lo = Math.min(rng.startDay, rng.endDay);
      const hi = Math.max(rng.startDay, rng.endDay);
      for (let dayNum = lo; dayNum <= hi; dayNum++) {
        const cell = dayNumberToCell.get(dayNum);
        if (!cell) continue;
        const map = lockedAbsByWeek.get(cell.weekId);
        if (!map) continue;
        map.set(`${rng.memberId}::${cell.dayIndex}`, {
          memberId: rng.memberId,
          memberName: rng.memberName,
          dayIndex: cell.dayIndex,
          shiftTypeId: rng.shiftTypeId,
          shiftCode: rng.shiftCode,
          shiftName: rng.shiftName,
        });
      }
    });

    const vacAgg = new Map<
      string,
      {
        memberName: string;
        sortOrder: number;
        shiftCode: string;
        shiftName: string;
        days: number[];
      }
    >();

    lockedAbsByWeek.forEach((weekMap, wId) => {
      weekMap.forEach(la => {
        const dNum = cellToDayNumber.get(`${wId}::${la.dayIndex}`);
        if (dNum === undefined) return;
        const mem = memberById.get(la.memberId);
        const key = `${la.memberId}::${la.shiftTypeId}`;
        if (!vacAgg.has(key)) {
          vacAgg.set(key, {
            memberName: mem?.name || la.memberName,
            sortOrder: mem?.sortOrder ?? 999,
            shiftCode: la.shiftCode,
            shiftName: la.shiftName,
            days: [],
          });
        }
        vacAgg.get(key)!.days.push(dNum);
      });
    });

    const vacListSorted = Array.from(vacAgg.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.shiftCode.localeCompare(b.shiftCode, 'es')
    );

    const vacationReport = vacListSorted.map(item => {
      const uniqCount = Array.from(new Set(item.days)).length;
      const daysTxt = formatDayNumbersCompact(item.days);
      return `${item.memberName} · ${item.shiftName} (${item.shiftCode}): días ${daysTxt} (${uniqCount} ${
        uniqCount === 1 ? 'día' : 'días'
      }) — respetado al planificar.`;
    });

    const vacContextShort = vacListSorted
      .map(item => `${item.memberName}: ${item.shiftCode} días ${formatDayNumbersCompact(item.days)}`)
      .join('; ');
    const effectiveInstructions = vacContextShort
      ? clampStr(`${instructions ? `${instructions.trim()}\n` : ''}Ausencias/vacaciones confirmadas en ${targetLabel}: ${vacContextShort}`, 1000)
      : clampStr(instructions, 1000);

    const allWarnings: string[] = [];

    if (mode === 'copy_prev') {
      const prevDt = new Date(targetYear, targetMonth0 - 1, 1);
      const prevLabel = `${FULL_MONTHS[prevDt.getMonth()]} ${prevDt.getFullYear()}`;
      const prevRows = getWeeksInMonth(prevDt.getFullYear(), prevDt.getMonth());
      onProgress(`Leyendo cuadrante de ${prevLabel}...`);
      const prevEntriesByWeek = await readTeamWeeksEntries(
        teamId,
        prevRows.map(r => r.weekId)
      );

      const prevByWeekday: Array<Array<Map<string, ScheduleEntry>>> = [[], [], [], [], [], [], []];
      let totalPrevInMonth = 0;

      prevRows.forEach(pRow => {
        const wEntries = prevEntriesByWeek[pRow.weekId] || [];
        pRow.dates.forEach(d => {
          if (!d.inMonth) return;
          const mMap = new Map<string, ScheduleEntry>();
          wEntries.forEach(e => {
            if (e.dayIndex === d.dayIndex) {
              mMap.set(e.memberId, e);
              totalPrevInMonth += 1;
            }
          });
          prevByWeekday[d.dayIndex].push(mMap);
        });
      });

      if (totalPrevInMonth === 0) {
        throw new Error(`El mes anterior (${prevLabel}) no tiene turnos guardados para copiar.`);
      }

      const targetOcc = [0, 0, 0, 0, 0, 0, 0];

      for (let wIdx = 0; wIdx < targetRows.length; wIdx++) {
        const row = targetRows[wIdx];
        onProgress(`Copiando semana ${wIdx + 1} de ${targetRows.length} (${row.shortRange})...`);
        const inSet = inMonthDaysByWeekId.get(row.weekId) || new Set<number>();
        const existingList = existingByWeek[row.weekId] || [];
        const preservedOutOfMonth = existingList.filter(e => !inSet.has(e.dayIndex));
        const preservedOtherGroupInMonth = existingList.filter(
          e => inSet.has(e.dayIndex) && !memberInTargetGroup(e.memberId)
        );
        const existingInMonthByCell = new Map<string, ScheduleEntry>();
        existingList.forEach(e => {
          if (inSet.has(e.dayIndex) && memberInTargetGroup(e.memberId)) {
            existingInMonthByCell.set(`${e.memberId}::${e.dayIndex}`, e);
          }
        });
        const weekLocked = lockedAbsByWeek.get(row.weekId) || new Map<string, LockedAbsenceInput>();

        const newInMonth: ScheduleEntry[] = [...preservedOtherGroupInMonth];
        row.dates.forEach(d => {
          if (!d.inMonth) return;
          const occ = targetOcc[d.dayIndex]++;
          const weekdayList = prevByWeekday[d.dayIndex];
          const srcMap = weekdayList.length > 0 ? weekdayList[occ % weekdayList.length] : null;

          activeMembers.forEach(m => {
            const locked = weekLocked.get(`${m.id}::${d.dayIndex}`);
            if (locked) {
              newInMonth.push({
                id: sanitizeId(`${m.id}__d${d.dayIndex}__${locked.shiftTypeId}`),
                ownerId: user.uid,
                weekId: row.weekId,
                dayIndex: d.dayIndex,
                shiftTypeId: locked.shiftTypeId,
                memberId: m.id,
                memberName: clampStr(m.name, 80),
                note: '',
              });
              return;
            }

            const existingCell = existingInMonthByCell.get(`${m.id}::${d.dayIndex}`);
            if (onlyEmptyDays && existingCell) {
              newInMonth.push(existingCell);
              return;
            }

            const srcEntry = srcMap?.get(m.id);
            if (srcEntry) {
              newInMonth.push({
                id: sanitizeId(`${m.id}__d${d.dayIndex}__${srcEntry.shiftTypeId}`),
                ownerId: user.uid,
                weekId: row.weekId,
                dayIndex: d.dayIndex,
                shiftTypeId: srcEntry.shiftTypeId,
                memberId: m.id,
                memberName: clampStr(m.name, 80),
                note: clampStr(srcEntry.note || '', 300),
              });
            }
          });
        });

        row.dates.forEach(d => {
          if (!d.inMonth) return;
          const absentThatDay = newInMonth.filter(e => {
            if (e.dayIndex !== d.dayIndex) return false;
            const sh = shiftMap.get(e.shiftTypeId);
            const upper = String(sh?.code || '').trim().toUpperCase();
            return Boolean(sh && isAbsenceShift(sh) && sh.id !== 'estado_libre' && upper !== 'D' && upper !== 'L');
          }).length;
          workShifts.forEach(sh => {
            const pSh = isPoolShiftLocal(sh);
            if (targetGroup === 'sstt' && pSh) return;
            if (targetGroup === 'piscina' && !pSh) return;
            if (Number(sh.minStaff || 0) <= 0) return;
            const cnt = newInMonth.filter(e => e.dayIndex === d.dayIndex && e.shiftTypeId === sh.id).length;
            if (cnt < Number(sh.minStaff || 0)) {
              allWarnings.push(
                `[${d.dayNumber} ${FULL_MONTHS[targetMonth0].slice(0, 3)}] ${sh.name}: ${cnt}/${sh.minStaff} mín.${
                  absentThatDay > 0 ? ` (${absentThatDay} ausencia/s)` : ''
                }`
              );
            }
          });
        });

        await saveWeekEntriesBatch(teamId, row.weekStart, row.label, [...preservedOutOfMonth, ...newInMonth], {
          summary: `Patrón copiado desde ${prevLabel} · ${row.label}`,
        });
      }

      setMonthCursor({ year: targetYear, month: targetMonth0 });
      setWeekStart(targetRows[0].weekStart);
      if (user.isLocalDemo) {
        syncLocalDemoToReact(weekIdFromMonday(targetRows[0].weekStart), targetRows);
      }

      return {
        targetLabel,
        summary: `Se copió el patrón semanal de ${prevLabel} sobre las ${targetRows.length} semanas de ${targetLabel}, manteniendo todas las vacaciones y ausencias bloqueadas.`,
        vacationReport,
        warnings: allWarnings.slice(0, 20),
      };
    }

    const useLocalOnly = mode === 'local';
    const answeredCriteria = ai.questions
      .map(q => ({ question: q.question, answer: (ai.answers[q.id] || '').trim() }))
      .filter(x => x.answer.length > 0);

    let rollingPrevWeeks = await buildPreviousWeeksContext(teamId, targetRows[0].weekStart);
    const rollingEquity = await buildEquityHistoryContext(teamId, targetRows[0].weekStart);

    for (let wIdx = 0; wIdx < targetRows.length; wIdx++) {
      const row = targetRows[wIdx];
      onProgress(
        `Generando semana ${wIdx + 1} de ${targetRows.length} (${row.shortRange}) ${
          useLocalOnly ? 'con reglas locales' : 'con IA'
        }...`
      );

      const weekLockedMap = lockedAbsByWeek.get(row.weekId) || new Map<string, LockedAbsenceInput>();
      const weekLockedList = Array.from(weekLockedMap.values());
      const nextRow = wIdx + 1 < targetRows.length ? targetRows[wIdx + 1] : null;
      const nextWeekLockedList = nextRow
        ? Array.from((lockedAbsByWeek.get(nextRow.weekId) || new Map<string, LockedAbsenceInput>()).values())
        : buildWeekLockedAbsencesFromPlans(ws, addDays(row.weekStart, 7)).filter(
            la => memberInTargetGroup(la.memberId) && !excludedAbsSet.has(`${la.memberId}::${la.shiftTypeId}`)
          );

      // When preserving existing manual shifts in this week, pass them to the planner so rotation adapts around them
      const weekLockedExisting: LockedExistingEntry[] = onlyEmptyDays
        ? (existingByWeek[row.weekId] || [])
            .filter(e => {
              const inSetForW = inMonthDaysByWeekId.get(row.weekId);
              return inSetForW?.has(e.dayIndex) && memberInTargetGroup(e.memberId) && !weekLockedMap.has(`${e.memberId}::${e.dayIndex}`);
            })
            .map(e => ({
              memberId: e.memberId,
              memberName: e.memberName,
              dayIndex: e.dayIndex,
              shiftTypeId: e.shiftTypeId,
            }))
        : [];

      const data = (await callScheduleApi(
        {
          mode: 'generate',
          weekStart: row.weekStart,
          weekLabel: row.label,
          shiftTypes: ws.shiftTypes,
          teamMembers: sortedMembers,
          instructions: effectiveInstructions,
          rotationOptions: effectiveRotationOptions,
          answeredCriteria,
          chatHistory: ai.chatHistory,
          previousWeeks: rollingPrevWeeks.slice(-3),
          equityHistory: rollingEquity,
          lockedAbsences: weekLockedList,
          lockedExistingEntries: weekLockedExisting,
          nextWeekLockedAbsences: nextWeekLockedList,
          rotationStep: wIdx,
          totalWeeksToGenerate: targetRows.length,
          targetGroup,
        },
        useLocalOnly
      )) as {
        summary?: string;
        warnings?: string[];
        assignments?: Array<{
          dayIndex: number;
          shiftTypeId: string;
          memberId: string;
          memberName: string;
          note?: string;
        }>;
      };

      const rawAssignments = Array.isArray(data.assignments) ? data.assignments : [];
      const inSet = inMonthDaysByWeekId.get(row.weekId) || new Set<number>();
      const existingList = existingByWeek[row.weekId] || [];
      const preservedOutOfMonth = existingList.filter(e => !inSet.has(e.dayIndex));
      const existingInMonthByCell = new Map<string, ScheduleEntry>();
      const preservedOtherGroupInMonth: ScheduleEntry[] = [];
      existingList.forEach(e => {
        if (!inSet.has(e.dayIndex)) return;
        if (memberInTargetGroup(e.memberId)) {
          existingInMonthByCell.set(`${e.memberId}::${e.dayIndex}`, e);
        } else {
          preservedOtherGroupInMonth.push(e);
        }
      });

      const mergedByCell = new Map<string, ScheduleEntry>();
      preservedOtherGroupInMonth.forEach(e => {
        mergedByCell.set(`${e.memberId}::${e.dayIndex}`, e);
      });

      rawAssignments.forEach(a => {
        if (!inSet.has(a.dayIndex) || !memberInTargetGroup(a.memberId)) return;
        const cellKey = `${a.memberId}::${a.dayIndex}`;
        mergedByCell.set(cellKey, {
          id: sanitizeId(`${a.memberId}__d${a.dayIndex}__${a.shiftTypeId}`),
          ownerId: user.uid,
          weekId: row.weekId,
          dayIndex: a.dayIndex,
          shiftTypeId: a.shiftTypeId,
          memberId: a.memberId,
          memberName: clampStr(a.memberName, 80),
          note: clampStr(a.note || '', 300),
        });
      });

      if (onlyEmptyDays) {
        existingInMonthByCell.forEach((entry, cellKey) => {
          mergedByCell.set(cellKey, entry);
        });
      }

      weekLockedMap.forEach((la, cellKey) => {
        mergedByCell.set(cellKey, {
          id: sanitizeId(`${la.memberId}__d${la.dayIndex}__${la.shiftTypeId}`),
          ownerId: user.uid,
          weekId: row.weekId,
          dayIndex: la.dayIndex,
          shiftTypeId: la.shiftTypeId,
          memberId: la.memberId,
          memberName: clampStr(la.memberName, 80),
          note: '',
        });
      });

      const enforcedMonthWeek = enforceSsttMinimumCoverage({
        assignments: Array.from(mergedByCell.values()),
        teamMembers: sortedMembers,
        shiftTypes: ws.shiftTypes,
        rotationOptions: effectiveRotationOptions,
        lockedAbsences: weekLockedList,
        lockedExistingEntries: weekLockedExisting,
        nextWeekLockedAbsences: nextWeekLockedList,
        previousWeeks: rollingPrevWeeks.slice(-3),
        equityHistory: rollingEquity,
        targetGroup,
      });

      const newInMonth = enforcedMonthWeek.assignments;
      const finalWeekEntries = [...preservedOutOfMonth, ...newInMonth];

      const apiWarns = (Array.isArray(data.warnings) ? data.warnings : []).filter(
        w => !/^(Finde SSTT|Mín\. SSTT|SSTT (Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo))/i.test(String(w || '').trim())
      );
      enforcedMonthWeek.warnings.forEach(w => {
        apiWarns.push(w);
      });
      if (apiWarns.length > 0) {
        apiWarns.forEach(w => {
          allWarnings.push(`[${row.shortRange}] ${w}`);
        });
      } else {
        row.dates.forEach(d => {
          if (!d.inMonth) return;
          const absCnt = newInMonth.filter(e => {
            if (e.dayIndex !== d.dayIndex) return false;
            const sh = shiftMap.get(e.shiftTypeId);
            const upper = String(sh?.code || '').trim().toUpperCase();
            return Boolean(sh && isAbsenceShift(sh) && sh.id !== 'estado_libre' && upper !== 'D' && upper !== 'L');
          }).length;
          workShifts.forEach(sh => {
            const pSh = isPoolShiftLocal(sh);
            if (targetGroup === 'sstt' && pSh) return;
            if (targetGroup === 'piscina' && !pSh) return;
            if (Number(sh.minStaff || 0) <= 0) return;
            const cnt = newInMonth.filter(e => e.dayIndex === d.dayIndex && e.shiftTypeId === sh.id).length;
            if (cnt < Number(sh.minStaff || 0)) {
              allWarnings.push(
                `[${d.dayNumber} ${FULL_MONTHS[targetMonth0].slice(0, 3)}] ${sh.name}: ${cnt}/${sh.minStaff} mín.${
                  absCnt > 0 ? ` (${absCnt} ausencia/s en ese día)` : ''
                }`
              );
            }
          });
        });
      }

      await saveWeekEntriesBatch(teamId, row.weekStart, row.label, finalWeekEntries, {
        instructions: effectiveInstructions,
        summary: data.summary || '',
      });

      accumulateEquityFromWeek(
        rollingEquity,
        row.weekStart,
        finalWeekEntries,
        ws.shiftTypes,
        ws.teamMembers
      );

      rollingPrevWeeks = [
        ...rollingPrevWeeks,
        {
          weekStart: row.weekStart,
          label: row.label,
          instructions: effectiveInstructions,
          entries: finalWeekEntries.map(e => {
            const sh = shiftMap.get(e.shiftTypeId);
            return {
              dayIndex: e.dayIndex,
              dayKey: DAYS[e.dayIndex]?.key || 'lun',
              shiftTypeId: e.shiftTypeId,
              shiftName: sh?.name || e.shiftTypeId,
              memberId: e.memberId,
              memberName: e.memberName,
            };
          }),
        },
      ];
    }

    setMonthCursor({ year: targetYear, month: targetMonth0 });
    setWeekStart(targetRows[0].weekStart);
    if (user.isLocalDemo) {
      syncLocalDemoToReact(weekIdFromMonday(targetRows[0].weekStart), targetRows);
    }

    const groupDesc =
      targetGroup === 'sstt'
        ? ' · Solo SSTT (Piscineros sin cambios)'
        : targetGroup === 'piscina'
        ? ' · Solo Piscineros (SSTT sin cambios)'
        : '';

    return {
      targetLabel,
      summary: `Se han generado las ${targetRows.length} semanas de ${targetLabel} (${
        useLocalOnly ? 'pauta exacta automática' : 'IA con reglas y contexto'
      }${groupDesc}), encadenando rotaciones y descansos semana a semana.`,
      vacationReport,
      warnings: allWarnings.slice(0, 20),
    };
  };

  const handleGoogleLogin = async (useRedirect = false) => {
    setAuthLoading(true);
    setAuthError(null);
    setWorkspaceError(null);
    try {
      if (useRedirect) {
        sessionStorage.setItem('turnospro_pending_redirect', '1');
        await signInWithRedirect(auth, googleProvider);
      } else {
        const cred = await signInWithPopup(auth, googleProvider);
        if (cred?.user) {
          setUser({
            uid: cred.user.uid,
            email: cred.user.email,
            displayName: cred.user.displayName,
            isLocalDemo: false,
          });
          setAuthReady(true);
        } else {
          setAuthError('Google no devolvió ninguna sesión de usuario. Prueba abrir la app en una pestaña nueva.');
        }
      }
    } catch (err) {
      sessionStorage.removeItem('turnospro_pending_redirect');
      setAuthError(formatAuthErr(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const logScheduleChange = async (
    teamId: string,
    action: ScheduleChangeLog['action'],
    summary: string,
    targetWeekLabel?: string
  ) => {
    if (!user || isReadOnly) return;
    const logId = sanitizeId(`chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
    const record: ScheduleChangeLog = {
      id: logId,
      ownerId: user.uid,
      timestamp: new Date().toISOString().slice(0, 19),
      actorEmail: clampStr(user.email || user.displayName || 'Propietario', 200),
      action,
      summary: clampStr(summary, 300),
      ...(targetWeekLabel ? { weekLabel: clampStr(targetWeekLabel, 80) } : {}),
    };
    if (user.isLocalDemo) {
      const wsLocal = localStoreRef.current.workspaces[teamId];
      if (!wsLocal) return;
      if (!wsLocal.changes) wsLocal.changes = [];
      wsLocal.changes = [record, ...wsLocal.changes].slice(0, 100);
      syncLocalDemoToReact(weekId, monthRows);
      return;
    }
    try {
      await setDoc(teamSubDoc(user.uid, teamId, 'scheduleChanges', logId), record);
    } catch (err) {
      console.error('scheduleChanges log error:', err);
    }
  };

  const handleConfirmSwap = async (
    teamId: string,
    params: {
      memberA: TeamMember;
      memberB: TeamMember;
      dates: string[];
      existingByWeek: Record<string, ScheduleEntry[]>;
      summaryText: string;
    }
  ) => {
    if (!user || isReadOnly) return;
    const { memberA, memberB, dates, existingByWeek, summaryText } = params;
    const byWeek = new Map<string, { weekStart: string; dates: Array<{ iso: string; dayIndex: number }> }>();
    dates.forEach(iso => {
      const dt = parseIsoDate(iso);
      const mon = getMondayIso(dt);
      const wId = weekIdFromMonday(mon);
      const dIdx = (dt.getDay() + 6) % 7;
      if (!byWeek.has(wId)) byWeek.set(wId, { weekStart: mon, dates: [] });
      byWeek.get(wId)!.dates.push({ iso, dayIndex: dIdx });
    });

    for (const [wId, info] of byWeek.entries()) {
      const curList = existingByWeek[wId] || [];
      const daySet = new Set(info.dates.map(d => d.dayIndex));
      const kept = curList.filter(
        e => !(daySet.has(Number(e.dayIndex)) && (e.memberId === memberA.id || e.memberId === memberB.id))
      );
      const added: ScheduleEntry[] = [];
      info.dates.forEach(({ dayIndex }) => {
        const eA = curList.find(e => e.memberId === memberA.id && Number(e.dayIndex) === dayIndex);
        const eB = curList.find(e => e.memberId === memberB.id && Number(e.dayIndex) === dayIndex);
        if (eB) {
          added.push({
            ...eB,
            id: sanitizeId(`${memberA.id}__d${dayIndex}__${eB.shiftTypeId}`),
            ownerId: user.uid,
            weekId: wId,
            memberId: memberA.id,
            memberName: clampStr(memberA.name, 80),
          });
        }
        if (eA) {
          added.push({
            ...eA,
            id: sanitizeId(`${memberB.id}__d${dayIndex}__${eA.shiftTypeId}`),
            ownerId: user.uid,
            weekId: wId,
            memberId: memberB.id,
            memberName: clampStr(memberB.name, 80),
          });
        }
      });
      await saveWeekEntriesBatch(teamId, info.weekStart, formatWeekLabel(info.weekStart), [...kept, ...added]);
    }

    await logScheduleChange(teamId, 'swap', summaryText, scope === 'mes' ? monthLabel : weekLabel);
    if (user.isLocalDemo) {
      syncLocalDemoToReact(weekId, monthRows);
    } else if (publicTechLinksRef.current.length > 0) {
      syncPublicTechLinks().catch(console.error);
    }
  };

  const getPublishStatusForActive = (): 'published' | 'partial' | 'draft' => {
    if (!activeTeam) return 'draft';
    const scheds = workspaces[activeTeam.id]?.schedules || [];
    const targetIds = scope === 'mes' ? monthRows.map(r => r.weekId) : [weekId];
    if (targetIds.length === 0) return 'draft';
    const pubCount = targetIds.filter(id => scheds.find(s => s.id === id)?.status === 'published').length;
    if (pubCount === targetIds.length) return 'published';
    if (pubCount > 0) return 'partial';
    return 'draft';
  };

  const handleTogglePublishActive = async () => {
    if (!user || isReadOnly || !activeTeam) return;
    const currentStatus = getPublishStatusForActive();
    const nextStatus: 'draft' | 'published' = currentStatus === 'published' ? 'draft' : 'published';
    const targets =
      scope === 'mes'
        ? monthRows.map(r => ({ weekStart: r.weekStart, label: r.label }))
        : [{ weekStart, label: weekLabel }];

    for (const t of targets) {
      await ensureScheduleDoc(activeTeam.id, t.weekStart, t.label, { status: nextStatus });
    }
    await logScheduleChange(
      activeTeam.id,
      nextStatus === 'published' ? 'publish' : 'unpublish',
      nextStatus === 'published'
        ? `Publicado ${scope === 'mes' ? `el mes ${monthLabel}` : `la semana ${weekLabel}`}`
        : `Pasado a borrador ${scope === 'mes' ? `el mes ${monthLabel}` : `la semana ${weekLabel}`}`,
      scope === 'mes' ? monthLabel : weekLabel
    );
    if (!user.isLocalDemo && publicTechLinksRef.current.length > 0) {
      syncPublicTechLinks().catch(console.error);
    }
  };

  const handleBuildBackup = async (): Promise<TurnosProBackupPayload> => {
    if (!user || isReadOnly) {
      throw new Error('Solo el propietario puede exportar copias de seguridad.');
    }
    const dataByTeam: TurnosProBackupPayload['dataByTeam'] = {};
    for (const t of teams) {
      const ws = displayWorkspaces[t.id] || workspaces[t.id] || {
        shiftTypes: [],
        teamMembers: [],
        schedules: [],
        entries: [],
        ledgers: [],
        vacationPlans: [],
      };
      const entriesByWeek: Record<string, ScheduleEntry[]> = {};
      if (user.isLocalDemo) {
        const localWeeks = localStoreRef.current.entriesByTeamWeek[t.id] || {};
        Object.entries(localWeeks).forEach(([wId, list]) => {
          entriesByWeek[wId] = [...list];
        });
      } else {
        const weekIds = Array.from(new Set(ws.schedules.map(s => s.id)));
        const loaded = await readTeamWeeksEntries(t.id, weekIds);
        Object.assign(entriesByWeek, loaded);
      }
      dataByTeam[t.id] = {
        shiftTypes: ws.shiftTypes || [],
        teamMembers: ws.teamMembers || [],
        schedules: ws.schedules || [],
        entriesByWeek,
        ledgers: ws.ledgers || [],
        vacationPlans: ws.vacationPlans || [],
      };
    }
    return {
      app: 'TurnosPro',
      version: 1,
      exportedAt: new Date().toISOString(),
      teams,
      dataByTeam,
    };
  };

  const handleRestoreBackup = async (payload: TurnosProBackupPayload) => {
    if (!user || isReadOnly) return;
    if (user.isLocalDemo) {
      const store = localStoreRef.current;
      store.teams = payload.teams.map(t => ({ ...t, ownerId: user.uid }));
      payload.teams.forEach(t => {
        const d = payload.dataByTeam[t.id];
        if (!d) return;
        store.workspaces[t.id] = {
          shiftTypes: (d.shiftTypes || []).map(s => ({ ...s, ownerId: user.uid })),
          teamMembers: (d.teamMembers || []).map(m => ({ ...m, ownerId: user.uid })),
          schedules: (d.schedules || []).map(s => ({ ...s, ownerId: user.uid })),
          entries: [],
          ledgers: (d.ledgers || []).map(l => ({ ...l, ownerId: user.uid })),
          vacationPlans: (d.vacationPlans || []).map(v => ({ ...v, ownerId: user.uid })),
        };
        store.entriesByTeamWeek[t.id] = d.entriesByWeek || {};
      });
      syncLocalDemoToReact(weekId, monthRows);
      await logScheduleChange(teams[0]?.id || DEFAULT_TEAM_ID, 'restore', 'Copia JSON restaurada en modo local');
      return;
    }

    const uid = user.uid;
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    payload.teams.forEach(t => {
      const tid = sanitizeId(t.id);
      ops.push(b =>
        b.set(
          doc(db, 'users', uid, 'teams', tid),
          {
            id: tid,
            ownerId: uid,
            name: clampStr(t.name, 80),
            description: clampStr(t.description || '', 300),
            isDefault: Boolean(t.isDefault),
          },
          { merge: true }
        )
      );
      const d = payload.dataByTeam[t.id];
      if (!d) return;

      (d.shiftTypes || []).forEach(sh => {
        const sid = sanitizeId(sh.id);
        ops.push(b => b.set(teamSubDoc(uid, tid, 'shiftTypes', sid), { ...sh, id: sid, ownerId: uid }, { merge: true }));
      });
      (d.teamMembers || []).forEach(m => {
        const mid = sanitizeId(m.id);
        const emp = clampStr(m.employeeNumber || '', 24);
        ops.push(b =>
          b.set(teamSubDoc(uid, tid, 'teamMembers', mid), { ...m, id: mid, ownerId: uid, employeeNumber: '' }, { merge: true })
        );
        ops.push(b =>
          b.set(
            teamSubDoc(uid, tid, 'memberPrivateInfo', mid),
            { id: mid, ownerId: uid, memberId: mid, employeeNumber: emp },
            { merge: true }
          )
        );
      });
      (d.ledgers || []).forEach(l => {
        const lid = sanitizeId(l.id);
        ops.push(b => b.set(teamSubDoc(uid, tid, 'annualHourLedgers', lid), { ...l, id: lid, ownerId: uid }, { merge: true }));
      });
      (d.vacationPlans || []).forEach(v => {
        const vid = sanitizeId(v.id);
        ops.push(b => b.set(teamSubDoc(uid, tid, 'annualVacationPlans', vid), { ...v, id: vid, ownerId: uid }, { merge: true }));
      });
      (d.schedules || []).forEach(s => {
        if (typeof s.weekStart !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.weekStart)) return;
        const wid = sanitizeId(s.id);
        const safeOverrides: Record<string, ShiftOverride> = {};
        if (s.shiftOverrides && typeof s.shiftOverrides === 'object' && !Array.isArray(s.shiftOverrides)) {
          Object.entries(s.shiftOverrides).slice(0, 50).forEach(([k, v]) => {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
            if (!v || typeof v !== 'object') return;
            const ov: ShiftOverride = {};
            if (typeof v.startTime === 'string' && /^[0-2][0-9]:[0-5][0-9]$/.test(v.startTime)) ov.startTime = v.startTime;
            if (typeof v.endTime === 'string' && /^[0-2][0-9]:[0-5][0-9]$/.test(v.endTime)) ov.endTime = v.endTime;
            if (ov.startTime || ov.endTime) safeOverrides[sanitizeId(k)] = ov;
          });
        }
        const cleanSched: WeeklySchedule = {
          id: wid,
          ownerId: uid,
          weekStart: s.weekStart,
          label: clampStr(s.label || s.weekStart, 80),
          status: s.status === 'published' ? 'published' : 'draft',
          ...(s.instructions ? { instructions: clampStr(s.instructions, 1000) } : {}),
          ...(s.summary ? { summary: clampStr(s.summary, 800) } : {}),
          ...(Object.keys(safeOverrides).length > 0 ? { shiftOverrides: safeOverrides } : {}),
        };
        ops.push(b => b.set(teamSubDoc(uid, tid, 'weeklySchedules', wid), cleanSched, { merge: true }));
      });
      Object.entries(d.entriesByWeek || {}).forEach(([wId, list]) => {
        const wid = sanitizeId(wId);
        (list || []).forEach(e => {
          const eid = sanitizeId(e.id);
          ops.push(b =>
            b.set(
              entryDoc(uid, tid, wid, eid),
              {
                ...e,
                id: eid,
                ownerId: uid,
                weekId: wid,
                note: clampStr(e.note || '', 300),
              },
              { merge: true }
            )
          );
        });
      });
    });

    for (let i = 0; i < ops.length; i += 350) {
      const batch = writeBatch(db);
      ops.slice(i, i + 350).forEach(fn => fn(batch));
      await batch.commit();
    }

    const firstTeamId = payload.teams[0]?.id || activeTeam?.id || DEFAULT_TEAM_ID;
    await logScheduleChange(firstTeamId, 'restore', `Copia JSON restaurada (${payload.exportedAt.slice(0, 10)})`);
    if (publicTechLinksRef.current.length > 0) {
      syncPublicTechLinks().catch(console.error);
    }
  };

  const handleAddViewer = async (params: {
    viewerEmail: string;
    viewerName: string;
    canViewEmployeeNumbers: boolean;
    accessScope: ViewerAccessScope;
    linkedMemberId: string;
  }) => {
    if (!user || user.isLocalDemo || isReadOnly) return;
    const cleanEmail = normalizeViewerEmail(params.viewerEmail);
    const viewerKey = emailToViewerKey(cleanEmail);
    const inviteId = buildViewerInviteId(user.uid, cleanEmail);
    const nowIso = new Date().toISOString().slice(0, 19);
    const safeScope: ViewerAccessScope =
      params.accessScope === 'cuadrante_only' ? 'cuadrante_only' : 'full';
    const safeEmpNum = safeScope === 'full' ? Boolean(params.canViewEmployeeNumbers) : false;
    const safeLinked = safeScope === 'cuadrante_only' ? clampStr(params.linkedMemberId, 128) : '';

    const viewerDoc: AuthorizedViewer = {
      id: viewerKey,
      ownerId: user.uid,
      viewerEmail: cleanEmail,
      viewerName: clampStr(params.viewerName, 120),
      canViewEmployeeNumbers: safeEmpNum,
      accessScope: safeScope,
      linkedMemberId: safeLinked,
      active: true,
      updatedAt: nowIso,
    };

    const inviteDoc: ViewerInvite = {
      id: inviteId,
      ownerId: user.uid,
      ownerEmail: clampStr(user.email || '', 200),
      ownerDisplayName: clampStr(user.displayName || user.email || 'Propietario', 120),
      viewerEmail: cleanEmail,
      viewerName: clampStr(params.viewerName, 120),
      canViewEmployeeNumbers: safeEmpNum,
      accessScope: safeScope,
      linkedMemberId: safeLinked,
      active: true,
      updatedAt: nowIso,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', user.uid, 'authorizedViewers', viewerKey), viewerDoc);
    batch.set(doc(db, 'viewerInvites', inviteId), inviteDoc);
    await batch.commit();
  };

  const handleUpdateViewer = async (
    viewer: AuthorizedViewer,
    patch: {
      canViewEmployeeNumbers?: boolean;
      accessScope?: ViewerAccessScope;
      linkedMemberId?: string;
      active?: boolean;
    }
  ) => {
    if (!user || user.isLocalDemo || isReadOnly) return;
    const nowIso = new Date().toISOString().slice(0, 19);
    const inviteId = buildViewerInviteId(user.uid, viewer.viewerEmail);
    const updatePayload: Record<string, unknown> = { updatedAt: nowIso };
    if (patch.canViewEmployeeNumbers !== undefined) {
      updatePayload.canViewEmployeeNumbers = Boolean(patch.canViewEmployeeNumbers);
    }
    if (patch.accessScope !== undefined) {
      updatePayload.accessScope = patch.accessScope;
    }
    if (patch.linkedMemberId !== undefined) {
      updatePayload.linkedMemberId = clampStr(patch.linkedMemberId, 128);
    }
    if (patch.active !== undefined) {
      updatePayload.active = Boolean(patch.active);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', user.uid, 'authorizedViewers', viewer.id), updatePayload, {
      merge: true,
    });
    batch.set(doc(db, 'viewerInvites', inviteId), updatePayload, { merge: true });
    await batch.commit();
  };

  const handleDeleteViewer = async (viewer: AuthorizedViewer) => {
    if (!user || user.isLocalDemo || isReadOnly) return;
    const inviteId = buildViewerInviteId(user.uid, viewer.viewerEmail);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', user.uid, 'authorizedViewers', viewer.id));
    batch.delete(doc(db, 'viewerInvites', inviteId));
    await batch.commit();
  };

  const syncPublicTechLinks = async (targetLinks?: PublicTechLink[]) => {
    if (!user || user.isLocalDemo || isReadOnly) return;
    const linksToSync = (targetLinks ?? publicTechLinksRef.current).filter(lk => lk.active);
    if (linksToSync.length === 0) return;

    setSyncingPublicLinks(true);
    try {
      const uid = user.uid;
      const freshWorkspaces: Record<string, TeamWorkspace> = {};
      const publishedEntriesByTeamWeek: Record<string, Record<string, ScheduleEntry[]>> = {};

      for (const team of teams) {
        const baseWs = workspaces[team.id] || {
          shiftTypes: [],
          teamMembers: [],
          schedules: [],
          entries: [],
        };
        const schedSnap = await getDocs(
          query(teamSubCol(uid, team.id, 'weeklySchedules'), where('ownerId', '==', uid), limit(250))
        );
        const freshSchedules: WeeklySchedule[] = schedSnap.docs.map(d => ({
          id: d.id,
          ...(d.data() as Omit<WeeklySchedule, 'id'>),
        }));
        freshWorkspaces[team.id] = {
          ...baseWs,
          schedules: freshSchedules,
        };
        const publishedIds = freshSchedules.filter(s => s.status === 'published').map(s => s.id);
        publishedEntriesByTeamWeek[team.id] =
          publishedIds.length > 0 ? await readTeamWeeksEntries(team.id, publishedIds) : {};
      }

      const nowIso = new Date().toISOString().slice(0, 19);
      for (const link of linksToSync) {
        const { availableMonths, months } = buildPublicTechSnapshots({
          teams,
          workspaces: freshWorkspaces,
          publishedEntriesByTeamWeek,
          linkedMemberId: link.linkedMemberId || '',
        });

        const existingMonthsSnap = await getDocs(
          query(collection(db, 'publicTechLinks', link.id, 'months'), where('ownerId', '==', uid), limit(100))
        );
        const keepSet = new Set(availableMonths);
        const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

        availableMonths.forEach(monthKey => {
          ops.push(b =>
            b.set(doc(db, 'publicTechLinks', link.id, 'months', monthKey), {
              id: monthKey,
              token: link.id,
              ownerId: uid,
              updatedAt: nowIso,
              teams: months[monthKey],
            })
          );
        });

        existingMonthsSnap.docs.forEach(d => {
          if (!keepSet.has(d.id)) {
            ops.push(b => b.delete(d.ref));
          }
        });

        ops.push(b =>
          b.set(
            doc(db, 'publicTechLinks', link.id),
            { availableMonths, updatedAt: nowIso },
            { merge: true }
          )
        );

        for (let i = 0; i < ops.length; i += 300) {
          const batch = writeBatch(db);
          ops.slice(i, i + 300).forEach(fn => fn(batch));
          await batch.commit();
        }
      }
    } finally {
      setSyncingPublicLinks(false);
    }
  };

  const handleCreatePublicLink = async (params: {
    label: string;
    linkedMemberId: string;
  }): Promise<PublicTechLink> => {
    if (!user || user.isLocalDemo || isReadOnly) {
      throw new Error('Solo el propietario puede crear enlaces.');
    }
    const token = generatePublicTechToken();
    const nowIso = new Date().toISOString().slice(0, 19);
    const linkDoc: PublicTechLink = {
      id: token,
      ownerId: user.uid,
      label: clampStr(params.label || 'Cuadrante publicado', 120),
      linkedMemberId: clampStr(params.linkedMemberId || '', 128),
      active: true,
      updatedAt: nowIso,
      availableMonths: [],
    };
    await setDoc(doc(db, 'publicTechLinks', token), linkDoc);
    await syncPublicTechLinks([linkDoc]);
    return linkDoc;
  };

  const handleUpdatePublicLink = async (
    link: PublicTechLink,
    patch: { active?: boolean; label?: string; linkedMemberId?: string }
  ) => {
    if (!user || user.isLocalDemo || isReadOnly) return;
    const nowIso = new Date().toISOString().slice(0, 19);
    const updatePayload: Record<string, unknown> = { updatedAt: nowIso };
    if (patch.active !== undefined) updatePayload.active = Boolean(patch.active);
    if (patch.label !== undefined) updatePayload.label = clampStr(patch.label || 'Cuadrante', 120);
    if (patch.linkedMemberId !== undefined) {
      updatePayload.linkedMemberId = clampStr(patch.linkedMemberId, 128);
    }
    await setDoc(doc(db, 'publicTechLinks', link.id), updatePayload, { merge: true });
    if (patch.active === true || patch.linkedMemberId !== undefined) {
      const updatedLink: PublicTechLink = {
        ...link,
        active: patch.active !== undefined ? Boolean(patch.active) : link.active,
        linkedMemberId:
          patch.linkedMemberId !== undefined ? clampStr(patch.linkedMemberId, 128) : link.linkedMemberId,
      };
      if (updatedLink.active) {
        await syncPublicTechLinks([updatedLink]);
      }
    }
  };

  const handleDeletePublicLink = async (link: PublicTechLink) => {
    if (!user || user.isLocalDemo || isReadOnly) return;
    const uid = user.uid;
    const monthsSnap = await getDocs(
      query(collection(db, 'publicTechLinks', link.id, 'months'), where('ownerId', '==', uid), limit(100))
    );
    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    monthsSnap.docs.forEach(d => ops.push(b => b.delete(d.ref)));
    ops.push(b => b.delete(doc(db, 'publicTechLinks', link.id)));
    for (let i = 0; i < ops.length; i += 300) {
      const batch = writeBatch(db);
      ops.slice(i, i + 300).forEach(fn => fn(batch));
      await batch.commit();
    }
  };

  const handleRegeneratePublicLink = async (link: PublicTechLink): Promise<PublicTechLink> => {
    if (!user || user.isLocalDemo || isReadOnly) {
      throw new Error('Solo el propietario puede regenerar enlaces.');
    }
    const fresh = await handleCreatePublicLink({
      label: link.label,
      linkedMemberId: link.linkedMemberId,
    });
    if (!link.active) {
      await handleUpdatePublicLink(fresh, { active: false });
      fresh.active = false;
    }
    await handleDeletePublicLink(link);
    return fresh;
  };

  const handleLogout = async () => {
    setWorkspaceError(null);
    setSelectedViewerOwnerId(null);
    setSharedWorkspaces([]);
    setAuthorizedViewers([]);
    setPublicTechLinks([]);
    setViewerAccessModalOpen(false);
    setSwapModalOpen(false);
    setBalanceModalOpen(false);
    setBackupModalOpen(false);
    setMyShiftsMode(false);
    setPrivateEmpNumbersByTeam({});
    autoSelectedViewerRef.current = null;
    if (user?.isLocalDemo) {
      sessionStorage.removeItem('turnospro_demo_session');
      setUser(null);
      return;
    }
    await signOut(auth);
  };

  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;

  if (publicTechToken) {
    return <PublicTechScheduleView token={publicTechToken} />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f8f7] text-sm text-[#006356] font-medium">
        Cargando TurnosPro...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#d8e1de] rounded-2xl overflow-hidden shadow-xs">
          <div className="bg-[#006356] border-b-2 border-[#c59316] px-6 py-4 text-white">
            <div className="font-hotel-brand text-[12.5px] tracking-wide text-[#f3cf6b]">
              Hotel Hacienda del Mar · Meliá Collection
            </div>
            <h1 className="text-xl font-bold font-display tracking-tight mt-0.5">TurnosPro</h1>
          </div>

          <div className="p-6 sm:p-7 space-y-5">
            <p className="text-sm text-slate-600">
              Planificador semanal y mensual de turnos de SS.TT. y Piscina, nocturnidad, contabilidad anual y PDF A4.
            </p>

            {authError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 leading-relaxed">
                {authError}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={authLoading}
                onClick={() => handleGoogleLogin(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-[#006356] text-white text-sm font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer transition-colors"
              >
                {authLoading ? 'Conectando con Google...' : 'Entrar con Google'}
              </button>

              {isEmbedded ? (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full text-center py-2.5 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
                >
                  Abrir en pestaña nueva para iniciar sesión ↗
                </a>
              ) : (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => handleGoogleLogin(true)}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  Entrar sin ventana emergente (móvil)
                </button>
              )}
            </div>

            <div className="rounded-xl bg-[#edf3f1] border border-[#006356]/20 px-3.5 py-2.5 text-[11px] text-[#004d43] leading-relaxed">
              Acceso privado: solo pueden entrar el responsable y las cuentas autorizadas expresamente.
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isAppOwner && !invitesLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f8f7] text-sm text-[#006356] font-medium">
        Comprobando permisos de acceso...
      </div>
    );
  }

  if (!isAppOwner && sharedWorkspaces.length === 0) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#d8e1de] rounded-2xl overflow-hidden shadow-xs">
          <div className="bg-[#006356] border-b-2 border-[#c59316] px-6 py-4 text-white">
            <div className="font-hotel-brand text-[12.5px] tracking-wide text-[#f3cf6b]">
              Hotel Hacienda del Mar · Meliá Collection
            </div>
            <h1 className="text-xl font-bold font-display tracking-tight mt-0.5">
              Acceso no autorizado
            </h1>
          </div>
          <div className="p-6 space-y-4 text-xs text-slate-700">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 leading-relaxed">
              La cuenta <strong>{user.email || 'seleccionada'}</strong> no tiene permiso para entrar en TurnosPro.
            </div>
            <p className="text-slate-600 leading-relaxed">
              Esta aplicación es privada. Solicita autorización al responsable para acceder con esta cuenta o cambia a una cuenta autorizada.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={authLoading}
                onClick={() => handleGoogleLogin(false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
              >
                Cambiar cuenta
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="py-2.5 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activeWs: TeamWorkspace = (activeTeam && displayWorkspaces[activeTeam.id]) || {
    shiftTypes: [],
    teamMembers: [],
    schedules: [],
    entries: [],
    ledgers: [],
  };

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-900">
      <TopNav
        user={user}
        tab={tab}
        isReadOnly={isReadOnly}
        isTechnicianOnly={isTechnicianOnly}
        isAppOwner={isAppOwner}
        sharedWorkspaces={sharedWorkspaces}
        selectedWorkspaceOwnerId={selectedViewerOwnerId || undefined}
        onSelectWorkspaceOwner={ownerId => {
          setWorkspaceError(null);
          setSelectedViewerOwnerId(ownerId);
        }}
        onOpenViewerAccess={() => setViewerAccessModalOpen(true)}
        onOpenBackup={() => setBackupModalOpen(true)}
        onSelectTab={nextTab => {
          if (isTechnicianOnly && nextTab !== 'cuadrante') return;
          setTab(nextTab);
        }}
        onSwitchAccount={() => handleGoogleLogin(false)}
        onLogout={handleLogout}
      />

      {workspaceError && (
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3">
            <span>{workspaceError}</span>
            <button
              type="button"
              onClick={() => setWorkspaceError(null)}
              className="text-rose-700 font-semibold hover:underline cursor-pointer shrink-0"
            >
              Ocultar
            </button>
          </div>
        </div>
      )}

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        <ScheduleToolbar
          tab={tab}
          scope={scope}
          weekStart={weekStart}
          weekLabel={weekLabel}
          monthLabel={monthLabel}
          monthRows={monthRows}
          teams={teams}
          activeTeam={activeTeam}
          viewMode={viewMode}
          readOnly={isReadOnly}
          isTechnicianOnly={isTechnicianOnly}
          myShiftsMode={myShiftsMode}
          onToggleMyShiftsMode={() => setMyShiftsMode(prev => !prev)}
          onOpenSwap={!isReadOnly ? () => setSwapModalOpen(true) : undefined}
          onOpenBalance={!isTechnicianOnly ? () => setBalanceModalOpen(true) : undefined}
          publishStatus={activeTeam ? getPublishStatusForActive() : undefined}
          onTogglePublish={!isReadOnly && activeTeam ? handleTogglePublishActive : undefined}
          onChangeScope={setScope}
          onSelectWeek={selectWeek}
          onStepMonth={stepMonth}
          onResetCurrentMonth={resetCurrentMonth}
          onOpenStats={() => {
            if (activeTeam) openStatsModal(activeTeam.id);
          }}
          onExportPdf={() =>
            exportSchedulePdf({
              scope,
              teams: visibleTeams,
              workspaces: displayWorkspaces,
              monthEntries: displayMonthEntries,
              weekStart,
              weekId,
              weekLabel,
              monthLabel,
              monthRows,
            })
          }
          onOpenPlanMonth={
            !isReadOnly && activeTeam ? () => setMonthPlanModalTeamId(activeTeam.id) : undefined
          }
          onSelectTeam={teamId => setActiveTeamId(teamId)}
          onOpenRenameTeam={team => {
            if (isReadOnly) return;
            setTeamModal({ mode: 'rename', teamId: team.id, initialName: team.name });
          }}
          onOpenNewTeam={() => {
            if (isReadOnly) return;
            setTeamModal({ mode: 'create', initialName: '' });
          }}
          onChangeViewMode={setViewMode}
        />

        {tab === 'cuadrante' && myShiftsMode && activeTeam && (
          <MyShiftsView
            team={activeTeam}
            ws={activeWs}
            monthLabel={monthLabel}
            monthRows={monthRows}
            teamMonthEntries={displayMonthEntries[activeTeam.id] || {}}
            selectedMemberId={myShiftsMemberId}
            lockedMemberId={linkedMemberId || undefined}
            hideDraftWeeks={isTechnicianOnly}
            onSelectMemberId={id => {
              setMyShiftsMemberId(id);
              try {
                localStorage.setItem('turnospro_my_member', id);
              } catch {
                // ignore storage errors
              }
            }}
            onOpenShareMember={
              !isTechnicianOnly
                ? mId =>
                    setShareMemberModal({
                      teamId: activeTeam.id,
                      memberId: mId,
                      initialPeriod: 'mes',
                    })
                : undefined
            }
          />
        )}

        {tab === 'cuadrante' && !myShiftsMode && scope === 'semana' && (
          <div className="space-y-8">
            {visibleTeams.map((team, idx) => {
              const ws = displayWorkspaces[team.id] || {
                shiftTypes: [],
                teamMembers: [],
                schedules: [],
                entries: [],
              };
              const aiState = getAiState(team.id);
              return (
                <WeeklyGrid
                  key={team.id}
                  team={team}
                  teamIndex={idx}
                  ws={ws}
                  readOnly={isReadOnly}
                  weekStart={weekStart}
                  weekId={weekId}
                  weekLabel={weekLabel}
                  roleFilter={roleFilterByTeam[team.id] || 'all'}
                  sortMode={Boolean(sortModeByTeam[team.id])}
                  selectedShift={selectedShift}
                  selectedEntry={selectedEntry}
                  aiState={aiState}
                  onChangeRoleFilter={role =>
                    setRoleFilterByTeam(prev => ({ ...prev, [team.id]: role }))
                  }
                  onToggleSortMode={() =>
                    setSortModeByTeam(prev => ({ ...prev, [team.id]: !prev[team.id] }))
                  }
                  onMoveMemberOrder={(mId, delta, onlyActive) =>
                    moveMemberOrder(team.id, mId, delta, onlyActive)
                  }
                  onOpenRenameTeam={() =>
                    setTeamModal({ mode: 'rename', teamId: team.id, initialName: team.name })
                  }
                  onOpenTeamStats={() => openStatsModal(team.id)}
                  onOffsetWeekHours={delta => offsetWeekHours(team.id, delta)}
                  onGoToTab={nextTab => {
                    setActiveTeamId(team.id);
                    setTab(nextTab);
                  }}
                  onOpenClearModal={sc => openClearModal(team.id, sc)}
                  onSelectShiftPalette={shiftTypeId => {
                    setSelectedEntry(null);
                    setSelectedShift(shiftTypeId ? { teamId: team.id, shiftTypeId } : null);
                  }}
                  onSelectEntry={entryId => {
                    setSelectedShift(null);
                    setSelectedEntry(entryId ? { teamId: team.id, entryId } : null);
                  }}
                  onSetMemberDayShift={(dIdx, sId, m) => setMemberDayShift(team.id, dIdx, sId, m)}
                  onMoveEntry={(eId, dIdx, sId, m) => moveEntry(team.id, eId, dIdx, sId, m)}
                  onDeleteEntry={eId => deleteEntry(team.id, eId)}
                  onOpenCellPicker={(mId, dIdx) =>
                    setCellPicker({ teamId: team.id, memberId: mId, dayIndex: dIdx })
                  }
                  onOpenMemberStats={mId => openStatsModal(team.id, mId)}
                  onOpenShareMember={
                    !isTechnicianOnly
                      ? mId =>
                          setShareMemberModal({
                            teamId: team.id,
                            memberId: mId,
                            initialPeriod: 'semana',
                          })
                      : undefined
                  }
                  onQuickAddMember={(n, r) => quickAddMember(team.id, n, r)}
                  onQuickAddShift={p => quickAddShift(team.id, p)}
                  onUpdateAiState={patch => updateAiState(team.id, patch)}
                  onUpdateRotation={rotPatch =>
                    updateAiState(team.id, {
                      rotationOptions: {
                        ...getAiState(team.id).rotationOptions,
                        ...rotPatch,
                      },
                    })
                  }
                  onAskCriteria={() => handleAskCriteria(team.id)}
                  onSendChat={() => handleSendChat(team.id)}
                  onOpenWeeksModal={tg => {
                    setAiWeeksModalTargetGroup(tg);
                    setAiWeeksModalTeamId(team.id);
                  }}
                  onGenerateLocalRules={tg => handleGenerateSchedule(team.id, 1, true, tg)}
                  onOpenPlanMonth={initialGroup => {
                    setMonthPlanModalInitialGroup(initialGroup);
                    setMonthPlanModalTeamId(team.id);
                  }}
                />
              );
            })}
          </div>
        )}

        {tab === 'cuadrante' && !myShiftsMode && scope === 'mes' && (
          <div className="space-y-8">
            {visibleTeams.map((team, idx) => {
              const ws = displayWorkspaces[team.id] || {
                shiftTypes: [],
                teamMembers: [],
                schedules: [],
                entries: [],
              };
              return (
                <MonthlyGrid
                  key={team.id}
                  team={team}
                  teamIndex={idx}
                  ws={ws}
                  readOnly={isReadOnly}
                  monthLabel={monthLabel}
                  monthRows={monthRows}
                  teamMonthEntries={displayMonthEntries[team.id] || {}}
                  roleFilter={roleFilterByTeam[team.id] || 'all'}
                  sortMode={Boolean(sortModeByTeam[team.id])}
                  selectedMonthShift={selectedMonthShift}
                  onChangeRoleFilter={role =>
                    setRoleFilterByTeam(prev => ({ ...prev, [team.id]: role }))
                  }
                  onToggleSortMode={() =>
                    setSortModeByTeam(prev => ({ ...prev, [team.id]: !prev[team.id] }))
                  }
                  onMoveMemberOrder={(mId, delta, onlyActive) =>
                    moveMemberOrder(team.id, mId, delta, onlyActive)
                  }
                  onOpenRenameTeam={() =>
                    setTeamModal({ mode: 'rename', teamId: team.id, initialName: team.name })
                  }
                  onOpenTeamStats={() => openStatsModal(team.id, undefined, 'mes')}
                  onOpenClearModal={() => openClearModal(team.id, 'mes')}
                  onOpenWeek={wsDate => {
                    selectWeek(wsDate);
                    setScope('semana');
                  }}
                  onQuickAddMember={(n, r) => quickAddMember(team.id, n, r)}
                  onSelectMonthShift={shiftTypeId =>
                    setSelectedMonthShift(shiftTypeId ? { teamId: team.id, shiftTypeId } : null)
                  }
                  onSetMemberDayInWeek={(wStart, wLabel, dIdx, sId, m) =>
                    setMemberDayShift(team.id, dIdx, sId, m, wStart, wLabel)
                  }
                  onDeleteEntryFromWeek={(wId, eId) => deleteEntry(team.id, eId, wId)}
                  onOpenMonthPicker={picker => setMonthPicker(picker)}
                  onOpenMemberStats={mId => openStatsModal(team.id, mId, 'mes')}
                  onLoadJanuary2027={() => loadJanuary2027Preset(team.id)}
                  onOpenPlanMonth={() => setMonthPlanModalTeamId(team.id)}
                  onOpenImportExcel={() => setImportExcelModalTeamId(team.id)}
                  onOpenAssignMemberMonth={mId =>
                    setAssignMemberMonthModal({ teamId: team.id, memberId: mId })
                  }
                  onOpenShareMember={
                    !isTechnicianOnly
                      ? mId =>
                          setShareMemberModal({
                            teamId: team.id,
                            memberId: mId,
                            initialPeriod: 'mes',
                          })
                      : undefined
                  }
                />
              );
            })}
          </div>
        )}

        {!isTechnicianOnly && tab === 'nocturnidad' && activeTeam && (
          <NightControlTab
            team={activeTeam}
            ws={activeWs}
            readOnly={isReadOnly}
            canViewEmployeeNumbers={canViewEmployeeNumbers}
            monthLabel={monthLabel}
            monthRows={monthRows}
            teamMonthEntries={monthEntries[activeTeam.id] || {}}
            onStepMonth={stepMonth}
            onResetCurrentMonth={resetCurrentMonth}
            onEnableTardeNightHours={() => enableTardeNightHours(activeTeam.id)}
            onRepairPoolShifts={isAppOwner ? () => repairMisassignedPoolShiftsInMonth(activeTeam.id) : undefined}
            onOpenMonthPicker={picker => {
              if (!isReadOnly) setMonthPicker(picker);
            }}
          />
        )}

        {!isTechnicianOnly && tab === 'contabilidad' && activeTeam && (
          <AccountingTab
            team={activeTeam}
            ws={activeWs}
            readOnly={isReadOnly}
            year={accountingYear}
            onChangeYear={setAccountingYear}
            yearEntries={yearEntriesByTeam[activeTeam.id] || []}
            loadingYearEntries={loadingYearEntries}
            onSaveLedger={ledger => saveLedger(activeTeam.id, ledger)}
            onSyncContractAllowances={
              isAppOwner && !isReadOnly
                ? () => syncContractAllowances(activeTeam.id, accountingYear)
                : undefined
            }
            onRemoveExtraVacFromSchedules={
              isAppOwner && !isReadOnly
                ? items => removeExtraVacEntriesFromSchedules(activeTeam.id, items)
                : undefined
            }
          />
        )}

        {!isTechnicianOnly && tab === 'vacaciones' && activeTeam && (
          <VacationsTab
            team={activeTeam}
            ws={activeWs}
            readOnly={isReadOnly}
            year={vacationsYear}
            onChangeYear={setVacationsYear}
            onSaveVacationPlans={params => saveVacationPlans(activeTeam.id, params)}
            onUpdateMemberPlanDays={params => updateMemberPlanDays(activeTeam.id, params)}
            onClearYearPlans={targetYr => clearYearVacationPlans(activeTeam.id, targetYr)}
          />
        )}

        {!isTechnicianOnly && tab === 'equipo' && activeTeam && (
          <TeamTab
            team={activeTeam}
            ws={activeWs}
            readOnly={isReadOnly}
            canViewEmployeeNumbers={canViewEmployeeNumbers}
            onAddMember={() => setMemberModal({ teamId: activeTeam.id, memberId: null })}
            onEditMember={mId => setMemberModal({ teamId: activeTeam.id, memberId: mId })}
            onDeleteMember={mId => deleteMember(activeTeam.id, mId)}
            onOpenMemberStats={mId => openStatsModal(activeTeam.id, mId)}
            onOpenShareMember={mId =>
              setShareMemberModal({
                teamId: activeTeam.id,
                memberId: mId,
                initialPeriod: 'mes',
              })
            }
            onMoveMemberOrder={(mId, delta, onlyActive) =>
              moveMemberOrder(activeTeam.id, mId, delta, onlyActive)
            }
            onReorderMembersDrag={(dragId, dropId) =>
              reorderMembersDrag(activeTeam.id, dragId, dropId)
            }
            onLoadSsttTemplate={async () => {
              await loadSsttTemplate(activeTeam.id);
            }}
            onLoadJanuary2027={() => loadJanuary2027Preset(activeTeam.id)}
            onInspectDecJanRoster={() => inspectDecJanRoster(activeTeam.id)}
            onApplyRosterCleanup={(memberIds, mode) =>
              applyRosterCleanup(activeTeam.id, memberIds, mode)
            }
            onApplyRosterExcel={(diff, deactivateMissingIds) =>
              applyRosterExcelSync(activeTeam.id, diff, deactivateMissingIds)
            }
          />
        )}

        {!isTechnicianOnly && tab === 'turnos' && activeTeam && (
          <ShiftsTab
            team={activeTeam}
            ws={activeWs}
            readOnly={isReadOnly}
            onNewShift={() => setShiftModal({ teamId: activeTeam.id, mode: 'new_shift' })}
            onNewAbsence={() => setShiftModal({ teamId: activeTeam.id, mode: 'new_absence' })}
            onEditTime={sId =>
              setShiftModal({ teamId: activeTeam.id, mode: 'edit_time', shiftId: sId })
            }
            onEditNight={sId =>
              setShiftModal({ teamId: activeTeam.id, mode: 'edit_night', shiftId: sId })
            }
            onDeleteShift={sId => deleteShift(activeTeam.id, sId)}
            onEnableTardeNightHours={() => enableTardeNightHours(activeTeam.id)}
            onLoadSsttShifts={() => loadSsttShifts(activeTeam.id)}
          />
        )}

        {!isTechnicianOnly && tab === 'historial' && activeTeam && (
          <HistoryTab
            team={activeTeam}
            ws={activeWs}
            currentWeekId={weekId}
            onOpenWeek={wsDate => {
              selectWeek(wsDate);
              setScope('semana');
              setTab('cuadrante');
            }}
          />
        )}
      </main>

      {!isReadOnly && cellPicker && displayWorkspaces[cellPicker.teamId] && (
        <CellPickerModal
          picker={cellPicker}
          ws={displayWorkspaces[cellPicker.teamId]}
          weekStart={weekStart}
          weekId={weekId}
          onAssign={(sId, m, details) =>
            setMemberDayShift(
              cellPicker.teamId,
              cellPicker.dayIndex,
              sId,
              m,
              weekStart,
              weekLabel,
              details
            )
          }
          onDeleteEntry={eId => deleteEntry(cellPicker.teamId, eId)}
          onClose={() => setCellPicker(null)}
        />
      )}

      {!isReadOnly && monthPicker && displayWorkspaces[monthPicker.teamId] && (
        <MonthPickerModal
          picker={monthPicker}
          ws={displayWorkspaces[monthPicker.teamId]}
          monthEntries={monthEntries[monthPicker.teamId] || {}}
          onAssign={(sId, m, details) =>
            setMemberDayShift(
              monthPicker.teamId,
              monthPicker.dayIndex,
              sId,
              m,
              monthPicker.weekStart,
              monthPicker.weekLabel,
              details
            )
          }
          onDeleteEntry={eId => deleteEntry(monthPicker.teamId, eId, monthPicker.weekId)}
          onOpenAssignMonth={(mId, shiftId) =>
            setAssignMemberMonthModal({
              teamId: monthPicker.teamId,
              memberId: mId,
              initialShiftId: shiftId,
            })
          }
          onClose={() => setMonthPicker(null)}
        />
      )}

      {!isReadOnly && assignMemberMonthModal && displayWorkspaces[assignMemberMonthModal.teamId] && (
        <AssignMemberMonthModal
          team={teams.find(t => t.id === assignMemberMonthModal.teamId) || teams[0]}
          ws={displayWorkspaces[assignMemberMonthModal.teamId]}
          monthLabel={monthLabel}
          monthRows={monthRows}
          initialMemberId={assignMemberMonthModal.memberId}
          initialShiftId={assignMemberMonthModal.initialShiftId}
          onApply={params => assignShiftToMemberMonth(assignMemberMonthModal.teamId, params)}
          onClose={() => setAssignMemberMonthModal(null)}
        />
      )}

      {!isReadOnly && aiWeeksModalTeamId && (
        <AiWeeksModal
          team={teams.find(t => t.id === aiWeeksModalTeamId) || teams[0]}
          weekStart={weekStart}
          selectedCount={getAiState(aiWeeksModalTeamId).selectedWeekCount || 1}
          targetGroup={aiWeeksModalTargetGroup}
          onSelectCount={n => updateAiState(aiWeeksModalTeamId, { selectedWeekCount: n })}
          onConfirm={() => {
            const targetId = aiWeeksModalTeamId;
            const tg = aiWeeksModalTargetGroup;
            const count = getAiState(targetId).selectedWeekCount || 1;
            setAiWeeksModalTeamId(null);
            handleGenerateSchedule(targetId, count, false, tg);
          }}
          onClose={() => setAiWeeksModalTeamId(null)}
        />
      )}

      {!isReadOnly && monthPlanModalTeamId && displayWorkspaces[monthPlanModalTeamId] && (
        <MonthPlanModal
          team={teams.find(t => t.id === monthPlanModalTeamId) || teams[0]}
          ws={displayWorkspaces[monthPlanModalTeamId]}
          currentMonthCursor={monthCursor}
          initialInstructions={getAiState(monthPlanModalTeamId).instructions || ''}
          initialRotationOptions={getAiState(monthPlanModalTeamId).rotationOptions}
          initialTargetGroup={monthPlanModalInitialGroup}
          onSaveRotationOptions={rotPatch =>
            updateAiState(monthPlanModalTeamId, {
              rotationOptions: {
                ...getAiState(monthPlanModalTeamId).rotationOptions,
                ...rotPatch,
              },
            })
          }
          onInspectMonth={handleInspectModalMonth}
          onExecutePlan={params => executePlanMonth(monthPlanModalTeamId, params)}
          onClose={() => {
            setMonthPlanModalTeamId(null);
            setMonthPlanModalInitialGroup(undefined);
          }}
        />
      )}

      {statsModal && displayWorkspaces[statsModal.teamId] && (
        <StatsModal
          modal={statsModal}
          team={teams.find(t => t.id === statsModal.teamId) || teams[0]}
          ws={displayWorkspaces[statsModal.teamId]}
          weekStart={weekStart}
          weekId={weekId}
          weekLabel={weekLabel}
          monthLabel={monthLabel}
          monthRows={monthRows}
          monthEntries={monthEntries[statsModal.teamId] || {}}
          allEntries={allStatsEntries}
          onChangePeriod={period => {
            setStatsModal(prev =>
              prev ? { ...prev, period, loading: period === 'todo' } : prev
            );
            if (period === 'todo') {
              loadAllHistoryForStats(statsModal.teamId);
            }
          }}
          onSelectMember={memberId =>
            setStatsModal(prev => (prev ? { ...prev, memberId } : prev))
          }
          onOpenShareMember={
            !isTechnicianOnly
              ? (memberId, p) => {
                  const tId = statsModal.teamId;
                  setStatsModal(null);
                  setShareMemberModal({
                    teamId: tId,
                    memberId,
                    initialPeriod: p,
                  });
                }
              : undefined
          }
          onClose={() => setStatsModal(null)}
        />
      )}

      {!isTechnicianOnly && shareMemberModal && displayWorkspaces[shareMemberModal.teamId] && (
        <ShareMemberShiftModal
          team={teams.find(t => t.id === shareMemberModal.teamId) || teams[0]}
          ws={displayWorkspaces[shareMemberModal.teamId]}
          initialMemberId={shareMemberModal.memberId}
          initialPeriod={shareMemberModal.initialPeriod}
          weekStart={weekStart}
          weekId={weekId}
          weekLabel={weekLabel}
          monthLabel={monthLabel}
          monthRows={monthRows}
          teamMonthEntries={displayMonthEntries[shareMemberModal.teamId] || {}}
          publicLinks={publicTechLinks}
          canManageLinks={Boolean(user && !user.isLocalDemo && !isReadOnly && isAppOwner)}
          onCreatePublicLink={
            user && !user.isLocalDemo && !isReadOnly && isAppOwner
              ? handleCreatePublicLink
              : undefined
          }
          onClose={() => setShareMemberModal(null)}
        />
      )}

      {!isReadOnly && clearModal && (
        <ClearScheduleModal
          modal={clearModal}
          team={teams.find(t => t.id === clearModal.teamId) || teams[0]}
          weekLabel={weekLabel}
          monthLabel={monthLabel}
          hasPiscineros={(displayWorkspaces[clearModal.teamId]?.teamMembers || []).some(isPiscineroMember)}
          onChangeTargetGroup={group =>
            setClearModal(prev =>
              prev
                ? {
                    ...prev,
                    targetGroup: group,
                    entryCount: prev.countsByGroup[group],
                    confirmed: false,
                  }
                : prev
            )
          }
          onToggleConfirm={val =>
            setClearModal(prev => (prev ? { ...prev, confirmed: val } : prev))
          }
          onConfirmClear={confirmClearModal}
          onClose={() => setClearModal(null)}
        />
      )}

      {!isReadOnly && memberModal && displayWorkspaces[memberModal.teamId] && (
        <MemberModal
          modal={memberModal}
          team={teams.find(t => t.id === memberModal.teamId) || teams[0]}
          ws={displayWorkspaces[memberModal.teamId]}
          onSave={data => saveMember(memberModal.teamId, data)}
          onClose={() => setMemberModal(null)}
        />
      )}

      {!isReadOnly && shiftModal && displayWorkspaces[shiftModal.teamId] && (
        <ShiftModal
          modal={shiftModal}
          ws={displayWorkspaces[shiftModal.teamId]}
          onCreateShift={data => createShift(shiftModal.teamId, data)}
          onUpdateShift={(sId, patch) => updateShift(shiftModal.teamId, sId, patch)}
          onClose={() => setShiftModal(null)}
        />
      )}

      {!isReadOnly && teamModal && (
        <TeamModal
          modal={teamModal}
          onSave={name => {
            if (teamModal.mode === 'create') createTeam(name);
            else if (teamModal.teamId) renameTeam(teamModal.teamId, name);
          }}
          onClose={() => setTeamModal(null)}
        />
      )}

      {isAppOwner && !isReadOnly && !user.isLocalDemo && viewerAccessModalOpen && (
        <ViewerAccessModal
          viewers={authorizedViewers}
          publicLinks={publicTechLinks}
          members={activeWs.teamMembers}
          syncingLinks={syncingPublicLinks}
          onCreatePublicLink={handleCreatePublicLink}
          onUpdatePublicLink={handleUpdatePublicLink}
          onRegeneratePublicLink={handleRegeneratePublicLink}
          onDeletePublicLink={handleDeletePublicLink}
          onSyncAllPublicLinks={() => syncPublicTechLinks()}
          onAddViewer={handleAddViewer}
          onUpdateViewer={handleUpdateViewer}
          onDeleteViewer={handleDeleteViewer}
          onClose={() => setViewerAccessModalOpen(false)}
        />
      )}

      {!isReadOnly && swapModalOpen && activeTeam && (
        <ShiftSwapModal
          team={activeTeam}
          ws={activeWs}
          defaultDateIso={weekStart}
          monthEntries={monthEntries[activeTeam.id] || {}}
          onReadWeeks={weekIds => readTeamWeeksEntries(activeTeam.id, weekIds)}
          onConfirmSwap={params => handleConfirmSwap(activeTeam.id, params)}
          onClose={() => setSwapModalOpen(false)}
        />
      )}

      {!isTechnicianOnly && balanceModalOpen && activeTeam && (
        <BalancePanelModal
          team={activeTeam}
          ws={activeWs}
          monthLabel={monthLabel}
          monthRows={monthRows}
          teamMonthEntries={monthEntries[activeTeam.id] || {}}
          onClose={() => setBalanceModalOpen(false)}
        />
      )}

      {!isReadOnly && backupModalOpen && (
        <BackupModal
          onBuildBackup={handleBuildBackup}
          onRestoreBackup={handleRestoreBackup}
          onClose={() => setBackupModalOpen(false)}
        />
      )}

      {isAppOwner &&
        !isReadOnly &&
        importExcelModalTeamId &&
        teams.some(t => t.id === importExcelModalTeamId) && (
          <ImportExcelScheduleModal
            team={teams.find(t => t.id === importExcelModalTeamId)!}
            members={workspaces[importExcelModalTeamId]?.teamMembers || []}
            shiftTypes={workspaces[importExcelModalTeamId]?.shiftTypes || []}
            defaultYear={monthCursor.year}
            defaultMonth0={monthCursor.month}
            onImport={payload => handleImportExcelSchedule(importExcelModalTeamId, payload)}
            onClose={() => setImportExcelModalTeamId(null)}
          />
        )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <TurnosProApp />
    </AppErrorBoundary>
  );
}
