import React, { useEffect, useMemo, useState } from 'react';
import {
  AccountingConceptKey,
  AnnualHourLedger,
  AnnualMonthHours,
  ScheduleEntry,
  Team,
  TeamMember,
  TeamWorkspace,
} from '../types';
import {
  applyOverrides,
  computeShiftNightHours,
  createEmptyLedger,
  DEFAULT_AP_DAYS,
  getMemberContractLabel,
  getMemberContractVacationDays,
  getMemberFteWeight,
  getSuggestedContractUpdate,
  isAbsenceShift,
  isApShift,
  isItShift,
  isMarriageLeaveShift,
  isPermisoRetribuidoShift,
  ledgerIdFromYearMember,
  MONTH_KEYS,
  normalizeCodeKey,
  parseIsoDate,
  resolveMemberVacationAllowance,
  sortTeamMembers,
} from '../utils/dateAndShift';
import { exportAccountingPdf } from '../utils/pdfExport';
import {
  HolidayItem,
  loadHolidaysForTeamYear,
  resetHolidaysForTeamYear,
  saveHolidaysForTeamYear,
} from '../utils/holidays';
import { ZoomableGridWrapper } from './ZoomableGridWrapper';

const SHORT_MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const OVERTIME_COMPENSATION_FACTOR = 1.75;

function round2(val: number): number {
  return Math.round((val || 0) * 100) / 100;
}

const CONCEPT_ROWS: Array<{
  key: AccountingConceptKey;
  label: string;
  isNightRow?: boolean;
  isVacRow?: boolean;
  isApRow?: boolean;
  isItRow?: boolean;
  isOtrosRow?: boolean;
  isExtraRow?: boolean;
  hasAllowance?: 'fuerzasMayorAllowance' | 'vacacionesAllowance' | 'apAllowance';
}> = [
  { key: 'hExtras', label: 'H.Extras (×1,75)', isExtraRow: true },
  { key: 'disfrutados', label: 'Disfrutados' },
  { key: 'fuerzasMayor', label: 'H.Fuerzas Mayor', hasAllowance: 'fuerzasMayorAllowance' },
  { key: 'vacaciones', label: 'Vacaciones (días)', isVacRow: true, hasAllowance: 'vacacionesAllowance' },
  { key: 'asuntosPropios', label: 'Asuntos propios (AP)', isApRow: true, hasAllowance: 'apAllowance' },
  { key: 'bajasHoras', label: 'Bajas (IT) - Horas', isItRow: true },
  { key: 'formacion', label: 'Formación' },
  { key: 'ccooHoras', label: 'CC.OO. Horas' },
  { key: 'otros', label: 'Otros (MAT...)', isOtrosRow: true },
  { key: 'nocturnidadManual', label: 'Nocturnidad', isNightRow: true },
];

interface AccountingTabProps {
  team: Team;
  ws: TeamWorkspace;
  year: number;
  onChangeYear: (year: number) => void;
  yearEntries: ScheduleEntry[];
  loadingYearEntries: boolean;
  onSaveLedger: (ledger: AnnualHourLedger) => Promise<void> | void;
  onSyncContractAllowances?: () => Promise<void>;
  onRemoveExtraVacFromSchedules?: (
    items: Array<{ memberId: string; dates: string[] }>
  ) => Promise<number>;
  readOnly?: boolean;
}

function formatNum(val: number): string {
  const rounded = Math.round((val || 0) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

export const AccountingTab: React.FC<AccountingTabProps> = ({
  team,
  ws,
  year,
  onChangeYear,
  yearEntries,
  loadingYearEntries,
  onSaveLedger,
  onSyncContractAllowances,
  onRemoveExtraVacFromSchedules,
  readOnly = false,
}) => {
  const [selectedMemberId, setSelectedMemberId] = useState<string>('all');
  const [editingCell, setEditingCell] = useState<{
    memberId: string;
    monthKey: string;
    concept: AccountingConceptKey;
    value: string;
  } | null>(null);
  const [editingNoteModal, setEditingNoteModal] = useState<{
    member: TeamMember;
    monthKey: string;
    note: string;
  } | null>(null);
  const [editingExtraModal, setEditingExtraModal] = useState<{
    member: TeamMember;
    monthKey: string;
    value: string;
    note: string;
    syncedHours: number;
    cuadranteNotes: string[];
  } | null>(null);
  const [draftApDates, setDraftApDates] = useState<Record<string, string>>({});
  const [draftAllowances, setDraftAllowances] = useState<Record<string, number>>({});
  const [draftCarryovers, setDraftCarryovers] = useState<Record<string, string>>({});
  const [draftExtrasCarryovers, setDraftExtrasCarryovers] = useState<Record<string, string>>({});
  const [draftObservations, setDraftObservations] = useState<Record<string, string>>({});
  const [syncingAllowances, setSyncingAllowances] = useState(false);
  const [savingCarryovers, setSavingCarryovers] = useState(false);
  const [confirmCleanVac, setConfirmCleanVac] = useState(false);
  const [cleaningVac, setCleaningVac] = useState(false);
  const [cleaningIt, setCleaningIt] = useState(false);
  const [pushedNextYearNotice, setPushedNextYearNotice] = useState<string | null>(null);
  const [holidaysState, setHolidaysState] = useState<{ holidays: HolidayItem[]; isCustom: boolean }>(() =>
    loadHolidaysForTeamYear(team.id, year)
  );
  const [showHolidaysModal, setShowHolidaysModal] = useState(false);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');

  useEffect(() => {
    setHolidaysState(loadHolidaysForTeamYear(team.id, year));
    setNewHolidayDate('');
    setNewHolidayName('');
  }, [team.id, year]);

  const holidayMap = useMemo(() => {
    const m = new Map<string, HolidayItem>();
    holidaysState.holidays.forEach(h => m.set(h.date, h));
    return m;
  }, [holidaysState.holidays]);

  const members = sortTeamMembers(ws.teamMembers.filter(m => m.active));
  const visibleMembers =
    selectedMemberId === 'all' ? members : members.filter(m => m.id === selectedMemberId);

  useEffect(() => {
    setDraftApDates({});
    setDraftAllowances({});
    setDraftCarryovers({});
    setDraftExtrasCarryovers({});
    setDraftObservations({});
    setPushedNextYearNotice(null);
  }, [team.id, year]);

  const schedByWeekId = useMemo(
    () => new Map(ws.schedules.map(s => [s.id, s])),
    [ws.schedules]
  );

  // Sync monthly night hours, vacation days (V), AP days (AP — NOT P!), P/partial comp. H.E. hours (disfrutados), IT sick-leave days/hours (excluding BE), marriage leave days/hours (MAT -> Otros, NOT H.E.!), training hours (C), union hours (LS), and extra hours from schedule entries
  const {
    syncedStatsByMemberMonth,
    syncedApDatesByMember,
    syncedVacDatesByMemberMonth,
    syncedItDatesByMemberMonth,
    syncedMatDatesByMemberMonth,
    syncedPrevExtrasByMemberMonth,
    syncedPrevDisfByMemberMonth,
  } = useMemo(() => {
    const map = new Map<
      string,
      {
        nightHours: number;
        vacDays: number;
        apDays: number;
        pDays: number;
        pHours: number;
        partialCompHours: number;
        sickDays: number;
        sickHours: number;
        marriageDays: number;
        marriageHours: number;
        trainingHours: number;
        unionHours: number;
        extraHours: number;
        extraNotes: Array<{ sortKey: string; text: string }>;
      }
    >();
    const prevExtrasMap = new Map<string, number>();
    const prevDisfMap = new Map<string, number>();
    const apDatesMap = new Map<string, Set<string>>();
    const vacDatesMap = new Map<string, Set<string>>();
    const itDatesMap = new Map<string, Set<string>>();
    const matDatesMap = new Map<string, Set<string>>();
    const seenEntryKeys = new Set<string>();
    const seenPrevEntryKeys = new Set<string>();
    const seenAbsenceDates = new Set<string>();
    const seenPrevAbsDates = new Set<string>();
    const memberById = new Map(ws.teamMembers.map(m => [m.id, m]));
    const baseShifts = ws.shiftTypes;

    yearEntries.forEach(e => {
      const sched = schedByWeekId.get(e.weekId);
      const wsIso =
        sched?.weekStart ||
        (e.weekId.startsWith('sem_') ? e.weekId.slice(4).replace(/_/g, '-') : '');
      if (!wsIso) return;
      const baseDt = parseIsoDate(wsIso);
      const dayDt = new Date(baseDt.getFullYear(), baseDt.getMonth(), baseDt.getDate() + Number(e.dayIndex || 0));
      const entryYear = dayDt.getFullYear();
      const dateIso = `${dayDt.getFullYear()}-${String(dayDt.getMonth() + 1).padStart(2, '0')}-${String(
        dayDt.getDate()
      ).padStart(2, '0')}`;
      const uniqAbsKey = `${e.memberId}::${dateIso}`;
      const effShifts = applyOverrides(baseShifts, sched?.shiftOverrides);
      const sh = effShifts.find(s => s.id === e.shiftTypeId) || baseShifts.find(s => s.id === e.shiftTypeId);
      const member = memberById.get(e.memberId);
      const stdDayHours = round2(8 * getMemberFteWeight(member));

      if (entryYear === year - 1) {
        const prevKey = `${e.weekId}::${e.id || `${e.memberId}::${e.dayIndex}::${e.shiftTypeId}`}`;
        if (!seenPrevEntryKeys.has(prevKey)) {
          seenPrevEntryKeys.add(prevKey);
          const pmKey = MONTH_KEYS[dayDt.getMonth()];
          const pk = `${e.memberId}__${pmKey}`;
          const extraH = Math.max(0, Number(e.extraHours || 0));
          if (extraH > 0) {
            prevExtrasMap.set(pk, round2((prevExtrasMap.get(pk) || 0) + extraH));
          }
          const compH = Math.max(0, Number(e.compensatedHours || 0));
          if (sh && isPermisoRetribuidoShift(sh)) {
            if (!seenPrevAbsDates.has(uniqAbsKey)) {
              seenPrevAbsDates.add(uniqAbsKey);
              const hrs = compH > 0 ? compH : stdDayHours;
              prevDisfMap.set(pk, round2((prevDisfMap.get(pk) || 0) + hrs));
            }
          } else if (compH > 0) {
            prevDisfMap.set(pk, round2((prevDisfMap.get(pk) || 0) + compH));
          }
        }
        return;
      }
      if (entryYear !== year) return;

      const entryKey = `${e.weekId}::${e.id || `${e.memberId}::${e.dayIndex}::${e.shiftTypeId}`}`;
      if (seenEntryKeys.has(entryKey)) return;
      seenEntryKeys.add(entryKey);

      const mKey = MONTH_KEYS[dayDt.getMonth()];
      const k = `${e.memberId}__${mKey}`;
      const cur = map.get(k) || {
        nightHours: 0,
        vacDays: 0,
        apDays: 0,
        pDays: 0,
        pHours: 0,
        partialCompHours: 0,
        sickDays: 0,
        sickHours: 0,
        marriageDays: 0,
        marriageHours: 0,
        trainingHours: 0,
        unionHours: 0,
        extraHours: 0,
        extraNotes: [],
      };
      const entryExtraH = Math.max(0, Number(e.extraHours || 0));
      cur.extraHours = round2(cur.extraHours + entryExtraH);
      const entryNoteClean = String(e.note || '').trim();
      if (entryExtraH > 0 || (entryNoteClean && cur.extraNotes.length < 20)) {
        if (entryExtraH > 0) {
          const ddmm = `${String(dayDt.getDate()).padStart(2, '0')}/${String(dayDt.getMonth() + 1).padStart(2, '0')}`;
          cur.extraNotes.push({
            sortKey: dateIso,
            text: `${ddmm} (+${formatNum(entryExtraH)} h)${entryNoteClean ? `: ${entryNoteClean}` : ''}`,
          });
        }
      }
      const compH = Math.max(0, Number(e.compensatedHours || 0));

      if (sh) {
        const code = normalizeCodeKey(sh.code);
        if (isItShift(sh)) {
          if (!seenAbsenceDates.has(uniqAbsKey)) {
            seenAbsenceDates.add(uniqAbsKey);
            cur.sickDays += 1;
            cur.sickHours = round2(cur.sickHours + stdDayHours);
            if (!itDatesMap.has(k)) itDatesMap.set(k, new Set());
            itDatesMap.get(k)!.add(dateIso);
          }
        } else if (isMarriageLeaveShift(sh)) {
          if (!seenAbsenceDates.has(uniqAbsKey)) {
            seenAbsenceDates.add(uniqAbsKey);
            cur.marriageDays += 1;
            cur.marriageHours = round2(cur.marriageHours + stdDayHours);
            if (!matDatesMap.has(k)) matDatesMap.set(k, new Set());
            matDatesMap.get(k)!.add(dateIso);
          }
        } else {
          cur.nightHours += computeShiftNightHours(sh, member);
          if (isAbsenceShift(sh)) {
            if (!seenAbsenceDates.has(uniqAbsKey)) {
              seenAbsenceDates.add(uniqAbsKey);
              if (code === 'V' || code === 'VAC' || sh.id === 'estado_vacaciones') {
                cur.vacDays += 1;
                if (!vacDatesMap.has(k)) vacDatesMap.set(k, new Set());
                vacDatesMap.get(k)!.add(dateIso);
              } else if (isApShift(sh)) {
                cur.apDays += 1;
                const ddmmyyyy = `${String(dayDt.getDate()).padStart(2, '0')}/${String(dayDt.getMonth() + 1).padStart(
                  2,
                  '0'
                )}/${dayDt.getFullYear()}`;
                if (!apDatesMap.has(e.memberId)) apDatesMap.set(e.memberId, new Set());
                apDatesMap.get(e.memberId)!.add(ddmmyyyy);
              } else if (isPermisoRetribuidoShift(sh)) {
                cur.pDays += 1;
                cur.pHours = round2(cur.pHours + (compH > 0 ? compH : stdDayHours));
              } else if (code === 'C' || sh.id === 'estado_curso') {
                cur.trainingHours = round2(cur.trainingHours + stdDayHours);
              } else if (code === 'LS' || sh.id === 'estado_ls') {
                cur.unionHours = round2(cur.unionHours + stdDayHours);
              }
            }
          } else if (compH > 0) {
            cur.partialCompHours = round2(cur.partialCompHours + compH);
            cur.pHours = round2(cur.pHours + compH);
          }
        }
      } else if (isItShift({ id: e.shiftTypeId, code: '', name: '' })) {
        if (!seenAbsenceDates.has(uniqAbsKey)) {
          seenAbsenceDates.add(uniqAbsKey);
          cur.sickDays += 1;
          cur.sickHours = round2(cur.sickHours + stdDayHours);
          if (!itDatesMap.has(k)) itDatesMap.set(k, new Set());
          itDatesMap.get(k)!.add(dateIso);
        }
      } else if (isMarriageLeaveShift({ id: e.shiftTypeId, code: '', name: '' })) {
        if (!seenAbsenceDates.has(uniqAbsKey)) {
          seenAbsenceDates.add(uniqAbsKey);
          cur.marriageDays += 1;
          cur.marriageHours = round2(cur.marriageHours + stdDayHours);
          if (!matDatesMap.has(k)) matDatesMap.set(k, new Set());
          matDatesMap.get(k)!.add(dateIso);
        }
      } else if (compH > 0) {
        cur.partialCompHours = round2(cur.partialCompHours + compH);
        cur.pHours = round2(cur.pHours + compH);
      }
      map.set(k, cur);
    });

    const sortedApDates = new Map<string, string[]>();
    apDatesMap.forEach((set, mId) => {
      sortedApDates.set(
        mId,
        Array.from(set).sort((a, b) => {
          const [da, ma, ya] = a.split('/').map(Number);
          const [db, mb, yb] = b.split('/').map(Number);
          return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime();
        })
      );
    });

    const sortedVacDates = new Map<string, string[]>();
    vacDatesMap.forEach((set, key) => {
      sortedVacDates.set(key, Array.from(set).sort());
    });

    const sortedItDates = new Map<string, string[]>();
    itDatesMap.forEach((set, key) => {
      sortedItDates.set(key, Array.from(set).sort());
    });

    const sortedMatDates = new Map<string, string[]>();
    matDatesMap.forEach((set, key) => {
      sortedMatDates.set(key, Array.from(set).sort());
    });

    return {
      syncedStatsByMemberMonth: map,
      syncedApDatesByMember: sortedApDates,
      syncedVacDatesByMemberMonth: sortedVacDates,
      syncedItDatesByMemberMonth: sortedItDates,
      syncedMatDatesByMemberMonth: sortedMatDates,
      syncedPrevExtrasByMemberMonth: prevExtrasMap,
      syncedPrevDisfByMemberMonth: prevDisfMap,
    };
  }, [yearEntries, year, schedByWeekId, ws.shiftTypes, ws.teamMembers]);

  const planVacDatesByMemberMonth = useMemo(() => {
    const map = new Map<string, string[]>();
    const plansWithYear = (ws.vacationPlans || []).filter(p => Number(p.year) === year);
    const shiftMap = new Map(ws.shiftTypes.map(s => [s.id, s]));
    const membersWithPlan = new Set<string>();

    plansWithYear.forEach(plan => {
      membersWithPlan.add(plan.memberId);
      Object.entries(plan.days || {}).forEach(([iso, sId]) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number(iso.slice(0, 4)) !== year) return;
        const sh = shiftMap.get(sId);
        const code = normalizeCodeKey(sh?.code || '');
        if (sId === 'estado_vacaciones' || code === 'V' || code === 'VAC') {
          const mk = iso.slice(5, 7);
          const k = `${plan.memberId}__${mk}`;
          if (!map.has(k)) map.set(k, []);
          map.get(k)!.push(iso);
        }
      });
    });

    map.forEach((arr, key) => map.set(key, Array.from(new Set(arr)).sort()));
    return { map, membersWithPlan };
  }, [ws.vacationPlans, ws.shiftTypes, year]);

  const getLedgerForMember = (member: TeamMember, targetYear = year): AnnualHourLedger => {
    const targetId = ledgerIdFromYearMember(targetYear, member.id);
    const found = (ws.ledgers || []).find(l => l.id === targetId || (l.year === targetYear && l.memberId === member.id));
    return found || createEmptyLedger(targetYear, member, team.ownerId || '');
  };

  const getStoredExtrasCarryoverRaw = (ledger?: AnnualHourLedger): number | undefined => {
    if (!ledger || typeof ledger.hExtrasCarryover !== 'number' || !Number.isFinite(ledger.hExtrasCarryover)) {
      return undefined;
    }
    return Math.max(-1000, Math.min(2000, round2(ledger.hExtrasCarryover)));
  };

  const prevYearNetSaldoByMember = useMemo(() => {
    const result = new Map<string, number>();
    const prevYear = year - 1;
    members.forEach(m => {
      const prevId = ledgerIdFromYearMember(prevYear, m.id);
      const prevLedger = (ws.ledgers || []).find(
        l => l.id === prevId || (l.year === prevYear && l.memberId === m.id)
      );
      let prevExtrasSum = 0;
      let prevDisfSum = 0;
      MONTH_KEYS.forEach(mk => {
        const mData = prevLedger?.months?.[mk];
        const explicitExtra = mData?.hExtras;
        const syncedExtra = syncedPrevExtrasByMemberMonth.get(`${m.id}__${mk}`) || 0;
        if (typeof explicitExtra === 'number' && Number.isFinite(explicitExtra)) {
          prevExtrasSum += explicitExtra;
        } else {
          prevExtrasSum += syncedExtra;
        }
        const explicitDisf = mData?.disfrutados;
        const syncedDisf = syncedPrevDisfByMemberMonth.get(`${m.id}__${mk}`) || 0;
        if (typeof explicitDisf === 'number' && Number.isFinite(explicitDisf)) {
          prevDisfSum += explicitDisf;
        } else {
          prevDisfSum += syncedDisf;
        }
      });
      const prevCarry = getStoredExtrasCarryoverRaw(prevLedger) ?? 0;
      const prevSaldo = round2(round2(prevExtrasSum * OVERTIME_COMPENSATION_FACTOR) + prevCarry - prevDisfSum);
      result.set(m.id, prevSaldo);
    });
    return result;
  }, [members, ws.ledgers, year, syncedPrevExtrasByMemberMonth, syncedPrevDisfByMemberMonth]);

  const getResolvedExtrasCarryover = (
    ledger: AnnualHourLedger,
    memberId: string
  ): { storedRaw: number | undefined; prevSaldo: number; effective: number; isAuto: boolean } => {
    const storedRaw = getStoredExtrasCarryoverRaw(ledger);
    const prevSaldo = prevYearNetSaldoByMember.get(memberId) || 0;
    const isAuto = storedRaw === undefined && prevSaldo !== 0;
    const effective = storedRaw !== undefined ? storedRaw : prevSaldo;
    return { storedRaw, prevSaldo, effective, isAuto };
  };

  const pendingPrevYearTransfers = useMemo(() => {
    return members
      .map(m => {
        const targetId = ledgerIdFromYearMember(year, m.id);
        const found = (ws.ledgers || []).find(
          l => l.id === targetId || (l.year === year && l.memberId === m.id)
        );
        const storedRaw = getStoredExtrasCarryoverRaw(found);
        const prevSaldo = prevYearNetSaldoByMember.get(m.id) || 0;
        if (prevSaldo === 0) return null;
        if (storedRaw === prevSaldo) return null;
        // Do not nag if user explicitly saved 0 to ignore previous year
        if (storedRaw === 0) return null;
        return {
          member: m,
          ledger: found || createEmptyLedger(year, m, team.ownerId || ''),
          storedRaw,
          prevSaldo,
          isUnset: storedRaw === undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [members, ws.ledgers, year, team.ownerId, prevYearNetSaldoByMember]);

  const getEffectiveApDateText = (ledger: AnnualHourLedger, memberId: string): string => {
    if ((ledger.apDate || '').trim()) return ledger.apDate.trim();
    const dates = syncedApDatesByMember.get(memberId);
    if (!dates || dates.length === 0) return '';
    return dates.join(', ').slice(0, 40);
  };

  const mismatchedMembersCount = useMemo(() => {
    return members.filter(m => {
      const expected = getMemberContractVacationDays(m);
      const ledger = (ws.ledgers || []).find(
        l => l.id === ledgerIdFromYearMember(year, m.id) || (l.year === year && l.memberId === m.id)
      );
      const storedMemberVal = typeof m.vacationAllowance === 'number' ? m.vacationAllowance : undefined;
      const storedLedgerVal = typeof ledger?.vacacionesAllowance === 'number' ? ledger.vacacionesAllowance : undefined;
      const hasContractPatch = Boolean(getSuggestedContractUpdate(m));
      return storedMemberVal !== expected || (ledger !== undefined && storedLedgerVal !== expected) || hasContractPatch;
    }).length;
  }, [members, ws.ledgers, year]);

  const vacDiscrepancies = useMemo(() => {
    const items: Array<{
      member: TeamMember;
      monthKey: string;
      monthLabel: string;
      accValue: number;
      isManual: boolean;
      schedDates: string[];
      planDates: string[];
      extraInSched: string[];
    }> = [];
    members.forEach(m => {
      if (!planVacDatesByMemberMonth.membersWithPlan.has(m.id)) return;
      const targetId = ledgerIdFromYearMember(year, m.id);
      const ledger =
        (ws.ledgers || []).find(l => l.id === targetId || (l.year === year && l.memberId === m.id)) ||
        createEmptyLedger(year, m, team.ownerId || '');
      MONTH_KEYS.forEach((mk, idx) => {
        const key = `${m.id}__${mk}`;
        const schedDates = syncedVacDatesByMemberMonth.get(key) || [];
        const planDates = planVacDatesByMemberMonth.map.get(key) || [];
        const mData = ledger.months?.[mk];
        const explicit = mData?.vacaciones;
        const isManual = typeof explicit === 'number' && Number.isFinite(explicit);
        const accValue = isManual ? (explicit as number) : schedDates.length;
        const planSet = new Set(planDates);
        const extraInSched = schedDates.filter(d => !planSet.has(d));
        if (accValue !== planDates.length || extraInSched.length > 0) {
          items.push({
            member: m,
            monthKey: mk,
            monthLabel: SHORT_MONTH_LABELS[idx],
            accValue,
            isManual,
            schedDates,
            planDates,
            extraInSched,
          });
        }
      });
    });
    return items;
  }, [members, ws.ledgers, year, team.ownerId, planVacDatesByMemberMonth, syncedVacDatesByMemberMonth]);

  const itDiscrepancies = useMemo(() => {
    const items: Array<{
      member: TeamMember;
      monthKey: string;
      monthLabel: string;
      manualHours: number;
      syncedHours: number;
      syncedDays: number;
    }> = [];
    members.forEach(m => {
      const targetId = ledgerIdFromYearMember(year, m.id);
      const ledger = (ws.ledgers || []).find(
        l => l.id === targetId || (l.year === year && l.memberId === m.id)
      );
      if (!ledger) return;
      MONTH_KEYS.forEach((mk, idx) => {
        const explicit = ledger.months?.[mk]?.bajasHoras;
        if (typeof explicit !== 'number' || !Number.isFinite(explicit)) return;
        const st = syncedStatsByMemberMonth.get(`${m.id}__${mk}`);
        const syncedHours = st ? round2(st.sickHours) : 0;
        const syncedDays = st ? st.sickDays : 0;
        if (round2(explicit) !== syncedHours) {
          items.push({
            member: m,
            monthKey: mk,
            monthLabel: SHORT_MONTH_LABELS[idx],
            manualHours: round2(explicit),
            syncedHours,
            syncedDays,
          });
        }
      });
    });
    return items;
  }, [members, ws.ledgers, year, syncedStatsByMemberMonth]);

  const itHolidaysByMember = useMemo(() => {
    const result = new Map<string, HolidayItem[]>();
    members.forEach(m => {
      const hitSet = new Set<string>();
      MONTH_KEYS.forEach(mk => {
        const dates = syncedItDatesByMemberMonth.get(`${m.id}__${mk}`) || [];
        dates.forEach(iso => {
          if (holidayMap.has(iso)) hitSet.add(iso);
        });
      });
      if (hitSet.size > 0) {
        const list = Array.from(hitSet)
          .sort()
          .map(iso => holidayMap.get(iso)!)
          .filter(Boolean);
        result.set(m.id, list);
      }
    });
    return result;
  }, [members, syncedItDatesByMemberMonth, holidayMap]);

  const itHolidaySummaryList = useMemo(() => {
    return members
      .map(m => {
        const list = itHolidaysByMember.get(m.id);
        if (!list || list.length === 0) return null;
        const ledger = (ws.ledgers || []).find(
          l => l.id === ledgerIdFromYearMember(year, m.id) || (l.year === year && l.memberId === m.id)
        );
        const base = resolveMemberVacationAllowance(m, ledger?.vacacionesAllowance);
        return { member: m, holidays: list, base, adjusted: round2(base - list.length) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [members, itHolidaysByMember, ws.ledgers, year]);

  const getEffectiveCellNumber = (
    ledger: AnnualHourLedger,
    memberId: string,
    mKey: string,
    concept: AccountingConceptKey
  ): { value: number; isSynced: boolean; isManual: boolean } => {
    const mData = ledger.months?.[mKey];
    const explicit = mData?.[concept];
    const synced = syncedStatsByMemberMonth.get(`${memberId}__${mKey}`);
    if (typeof explicit === 'number' && Number.isFinite(explicit)) {
      return { value: explicit, isSynced: false, isManual: true };
    }
    if (concept === 'hExtras' && synced && synced.extraHours > 0) {
      return { value: round2(synced.extraHours), isSynced: true, isManual: false };
    }
    if (concept === 'disfrutados' && synced && synced.pHours > 0) {
      return { value: round2(synced.pHours), isSynced: true, isManual: false };
    }
    if (concept === 'bajasHoras' && synced && synced.sickHours > 0) {
      return { value: round2(synced.sickHours), isSynced: true, isManual: false };
    }
    if (concept === 'formacion' && synced && synced.trainingHours > 0) {
      return { value: round2(synced.trainingHours), isSynced: true, isManual: false };
    }
    if (concept === 'ccooHoras' && synced && synced.unionHours > 0) {
      return { value: round2(synced.unionHours), isSynced: true, isManual: false };
    }
    if (concept === 'otros' && synced && synced.marriageHours > 0) {
      return { value: round2(synced.marriageHours), isSynced: true, isManual: false };
    }
    if (concept === 'nocturnidadManual' && synced && synced.nightHours > 0) {
      return { value: round2(synced.nightHours), isSynced: true, isManual: false };
    }
    if (concept === 'vacaciones' && synced && synced.vacDays > 0) {
      return { value: synced.vacDays, isSynced: true, isManual: false };
    }
    if (concept === 'asuntosPropios' && synced && synced.apDays > 0) {
      return { value: synced.apDays, isSynced: true, isManual: false };
    }
    return { value: 0, isSynced: false, isManual: false };
  };

  const commitCellEdit = async (
    member: TeamMember,
    mKey: string,
    concept: AccountingConceptKey,
    rawValue: string
  ) => {
    setEditingCell(null);
    const ledger = getLedgerForMember(member);
    const cleaned = rawValue.trim().replace(',', '.');
    const prevMonths = { ...(ledger.months || {}) };
    const prevMonthObj: AnnualMonthHours = { ...(prevMonths[mKey] || {}) };

    if (cleaned === '') {
      if (prevMonthObj[concept] === undefined) return;
      delete prevMonthObj[concept];
    } else {
      const parsed = Number(cleaned);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) return;
      const rounded = Math.round(parsed * 100) / 100;
      if (prevMonthObj[concept] === rounded) return;
      prevMonthObj[concept] = rounded;
    }

    const hasKeys = Object.keys(prevMonthObj).length > 0;
    if (hasKeys) prevMonths[mKey] = prevMonthObj;
    else delete prevMonths[mKey];

    await onSaveLedger({
      ...ledger,
      months: prevMonths,
    });
  };

  const commitExtraHoursAndNote = async (
    member: TeamMember,
    mKey: string,
    rawValue: string,
    rawNote: string
  ) => {
    const ledger = getLedgerForMember(member);
    const prevMonths = { ...(ledger.months || {}) };
    const prevMonthObj: AnnualMonthHours = { ...(prevMonths[mKey] || {}) };
    const cleaned = rawValue.trim().replace(',', '.');

    if (cleaned === '') {
      delete prevMonthObj.hExtras;
    } else {
      const parsed = Number(cleaned);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) return;
      prevMonthObj.hExtras = Math.round(parsed * 100) / 100;
    }

    const cleanNote = rawNote.trim().slice(0, 200);
    if (cleanNote) prevMonthObj.note = cleanNote;
    else delete prevMonthObj.note;

    if (Object.keys(prevMonthObj).length > 0) prevMonths[mKey] = prevMonthObj;
    else delete prevMonths[mKey];

    await onSaveLedger({
      ...ledger,
      months: prevMonths,
    });
  };

  const saveMonthNote = async (member: TeamMember, mKey: string, note: string) => {
    const ledger = getLedgerForMember(member);
    const prevMonths = { ...(ledger.months || {}) };
    const prevMonthObj: AnnualMonthHours = { ...(prevMonths[mKey] || {}) };
    const cleanNote = note.trim().slice(0, 200);
    if (cleanNote) prevMonthObj.note = cleanNote;
    else delete prevMonthObj.note;

    if (Object.keys(prevMonthObj).length > 0) prevMonths[mKey] = prevMonthObj;
    else delete prevMonths[mKey];

    await onSaveLedger({
      ...ledger,
      months: prevMonths,
    });
  };

  const getEffectiveExtrasCarryoverValue = (ledger: AnnualHourLedger, memberId: string): number => {
    const { effective } = getResolvedExtrasCarryover(ledger, memberId);
    const draftStr = draftExtrasCarryovers[memberId];
    if (draftStr !== undefined) {
      const parsedDraft = Number(String(draftStr).replace(',', '.'));
      if (Number.isFinite(parsedDraft)) {
        return Math.max(-1000, Math.min(2000, round2(parsedDraft)));
      }
    }
    return effective;
  };

  const summaryKpis = useMemo(() => {
    let totalExtras = 0;
    let totalExtrasCarryover = 0;
    let totalDisfrutados = 0;
    let totalNoct = 0;
    members.forEach(m => {
      const ledger = getLedgerForMember(m);
      totalExtrasCarryover += getEffectiveExtrasCarryoverValue(ledger, m.id);
      MONTH_KEYS.forEach(mk => {
        totalExtras += getEffectiveCellNumber(ledger, m.id, mk, 'hExtras').value;
        totalDisfrutados += getEffectiveCellNumber(ledger, m.id, mk, 'disfrutados').value;
        totalNoct += getEffectiveCellNumber(ledger, m.id, mk, 'nocturnidadManual').value;
      });
    });
    const totalExtrasCompensadas = round2(totalExtras * OVERTIME_COMPENSATION_FACTOR);
    totalExtrasCarryover = round2(totalExtrasCarryover);
    return {
      totalExtras: round2(totalExtras),
      totalExtrasCarryover,
      totalExtrasCompensadas,
      totalDisfrutados: round2(totalDisfrutados),
      saldoNeto: round2(totalExtrasCompensadas + totalExtrasCarryover - totalDisfrutados),
      totalNoct: round2(totalNoct),
    };
  }, [members, ws.ledgers, syncedStatsByMemberMonth, year, draftExtrasCarryovers, prevYearNetSaldoByMember]);

  const currentYearTransfersToNext = useMemo(() => {
    const nextYear = year + 1;
    return members
      .map(m => {
        const ledger = getLedgerForMember(m);
        const hExt = MONTH_KEYS.reduce(
          (a, mk) => a + getEffectiveCellNumber(ledger, m.id, mk, 'hExtras').value,
          0
        );
        const disf = MONTH_KEYS.reduce(
          (a, mk) => a + getEffectiveCellNumber(ledger, m.id, mk, 'disfrutados').value,
          0
        );
        const heCarry = getResolvedExtrasCarryover(ledger, m.id).effective;
        const net = round2(round2(hExt * OVERTIME_COMPENSATION_FACTOR) + heCarry - disf);
        if (net === 0) return null;
        const nextLedger = getLedgerForMember(m, nextYear);
        const nextStored = getStoredExtrasCarryoverRaw(nextLedger);
        if (nextStored === net) return null;
        return {
          member: m,
          nextLedger,
          net,
          nextYear,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [members, ws.ledgers, syncedStatsByMemberMonth, year, prevYearNetSaldoByMember]);

  const buildPdfPayload = () =>
    visibleMembers.map(member => {
      const ledger = getLedgerForMember(member);
      const sumByKey = (concept: AccountingConceptKey) =>
        MONTH_KEYS.reduce((acc, mk) => acc + getEffectiveCellNumber(ledger, member.id, mk, concept).value, 0);

      const hExtSum = sumByKey('hExtras');
      const hExtComp = round2(hExtSum * OVERTIME_COMPENSATION_FACTOR);
      const hExtCarry = getResolvedExtrasCarryover(ledger, member.id).effective;
      const disfSum = sumByKey('disfrutados');
      const net = round2(hExtComp + hExtCarry - disfSum);
      const carryLabel =
        hExtCarry !== 0 ? ` (${hExtCarry > 0 ? '+' : ''}${formatNum(hExtCarry)} ant.)` : '';

      const monthNotesSummary = MONTH_KEYS.map((mk, idx) => {
        const mn = (ledger.months?.[mk]?.note || '').trim();
        return mn ? `${SHORT_MONTH_LABELS[idx]}: ${mn}` : '';
      })
        .filter(Boolean)
        .join(' | ');
      const fullObs = [(ledger.observations || '').trim(), monthNotesSummary].filter(Boolean).join(' · ');

      return {
        memberName: member.name,
        employeeNumber: member.employeeNumber || '',
        apDate: getEffectiveApDateText(ledger, member.id),
        observations: fullObs,
        rows: CONCEPT_ROWS.map(c => {
          const sum = sumByKey(c.key);
          let extra = '';
          if (c.key === 'hExtras') {
            extra = `×1,75 = ${formatNum(hExtComp)} h`;
          } else if (c.key === 'disfrutados') {
            extra = `Quedan ${formatNum(net)} h${carryLabel}`;
          } else if (c.hasAllowance === 'fuerzasMayorAllowance') {
            const fmBolsa = ledger.fuerzasMayorAllowance ?? 32;
            extra = `${formatNum(round2(fmBolsa - sum))} / ${formatNum(fmBolsa)}`;
          } else if (c.hasAllowance === 'vacacionesAllowance') {
            const baseBolsa = resolveMemberVacationAllowance(member, ledger.vacacionesAllowance);
            const carry = Number.isFinite(Number(ledger.vacacionesCarryover))
              ? Number(ledger.vacacionesCarryover)
              : 0;
            const itHolList = itHolidaysByMember.get(member.id) || [];
            const itHolCount = itHolList.length;
            const effBolsa = round2(baseBolsa + carry - itHolCount);
            const rem = round2(effBolsa - sum);
            const notes: string[] = [];
            if (carry !== 0) notes.push(`${carry > 0 ? '+' : ''}${formatNum(carry)} ant.`);
            if (itHolCount > 0) notes.push(`-${itHolCount} fest.IT`);
            const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
            extra = `${formatNum(rem)} / ${formatNum(effBolsa)}${suffix}`;
          } else if (c.hasAllowance === 'apAllowance') {
            extra = `${formatNum(round2(DEFAULT_AP_DAYS - sum))} / ${DEFAULT_AP_DAYS}`;
          } else if (c.isItRow) {
            const itDays = MONTH_KEYS.reduce(
              (acc, mk) => acc + (syncedStatsByMemberMonth.get(`${member.id}__${mk}`)?.sickDays || 0),
              0
            );
            extra = itDays > 0 ? `${itDays} d IT` : '';
          } else if (c.isOtrosRow) {
            const matDays = MONTH_KEYS.reduce(
              (acc, mk) => acc + (syncedStatsByMemberMonth.get(`${member.id}__${mk}`)?.marriageDays || 0),
              0
            );
            extra = matDays > 0 ? `${matDays} d MAT` : '';
          }
          return {
            label: c.label,
            months: MONTH_KEYS.map(mk => {
              const { value } = getEffectiveCellNumber(ledger, member.id, mk, c.key);
              return value > 0 ? formatNum(value) : '';
            }),
            sum: formatNum(sum),
            extra,
          };
        }),
        netBalance: `${formatNum(net)} h`,
        netFormula:
          hExtCarry !== 0
            ? `(H.E.×1,75)${hExtCarry > 0 ? '+' : ''}${formatNum(hExtCarry)}ant.-Disf.`
            : '(H.Extras×1,75)-Disf.',
      };
    });

  const handleExportCsv = () => {
    const lines: string[] = [];
    visibleMembers.forEach(member => {
      const ledger = getLedgerForMember(member);
      const hExt = MONTH_KEYS.reduce((a, mk) => a + getEffectiveCellNumber(ledger, member.id, mk, 'hExtras').value, 0);
      const hExtComp = round2(hExt * OVERTIME_COMPENSATION_FACTOR);
      const hExtCarry = getResolvedExtrasCarryover(ledger, member.id).effective;
      const disf = MONTH_KEYS.reduce((a, mk) => a + getEffectiveCellNumber(ledger, member.id, mk, 'disfrutados').value, 0);
      const net = round2(hExtComp + hExtCarry - disf);
      const apDateText = getEffectiveApDateText(ledger, member.id);
      const carryLabel =
        hExtCarry !== 0 ? ` (${hExtCarry > 0 ? '+' : ''}${formatNum(hExtCarry)} ant.)` : '';

      lines.push(`"${member.name}";"Año ${year}";${SHORT_MONTH_LABELS.join(';')};SUMA;SUMA / BOLSA;A.P.`);
      CONCEPT_ROWS.forEach((c, rIdx) => {
        const vals = MONTH_KEYS.map(mk => {
          const { value } = getEffectiveCellNumber(ledger, member.id, mk, c.key);
          return value > 0 ? formatNum(value) : '';
        });
        const sum = MONTH_KEYS.reduce(
          (acc, mk) => acc + getEffectiveCellNumber(ledger, member.id, mk, c.key).value,
          0
        );
        let extra = '';
        if (c.key === 'hExtras') {
          extra = `x1,75 = ${formatNum(hExtComp)} h`;
        } else if (c.key === 'disfrutados') {
          extra = `Quedan ${formatNum(net)} h${carryLabel}`;
        } else if (c.hasAllowance === 'fuerzasMayorAllowance') {
          const fmBolsa = ledger.fuerzasMayorAllowance ?? 32;
          extra = `${formatNum(round2(fmBolsa - sum))} / ${formatNum(fmBolsa)}`;
        } else if (c.hasAllowance === 'vacacionesAllowance') {
          const baseBolsa = resolveMemberVacationAllowance(member, ledger.vacacionesAllowance);
          const carry = Number.isFinite(Number(ledger.vacacionesCarryover))
            ? Number(ledger.vacacionesCarryover)
            : 0;
          const itHolList = itHolidaysByMember.get(member.id) || [];
          const itHolCount = itHolList.length;
          const effBolsa = round2(baseBolsa + carry - itHolCount);
          const rem = round2(effBolsa - sum);
          const notes: string[] = [];
          if (carry !== 0) notes.push(`${carry > 0 ? '+' : ''}${formatNum(carry)} ant.`);
          if (itHolCount > 0) {
            notes.push(
              `-${itHolCount} fest. IT: ${itHolList.map(h => `${h.date.slice(8, 10)}/${h.date.slice(5, 7)}`).join(', ')}`
            );
          }
          const suffix = notes.length > 0 ? ` (${notes.join(' · ')})` : '';
          extra = `${formatNum(rem)} / ${formatNum(effBolsa)}${suffix}`;
        } else if (c.hasAllowance === 'apAllowance') {
          extra = `${formatNum(round2(DEFAULT_AP_DAYS - sum))} / ${DEFAULT_AP_DAYS}`;
        } else if (c.isItRow) {
          const itDays = MONTH_KEYS.reduce(
            (acc, mk) => acc + (syncedStatsByMemberMonth.get(`${member.id}__${mk}`)?.sickDays || 0),
            0
          );
          extra = itDays > 0 ? `${itDays} d IT` : '';
        } else if (c.isOtrosRow) {
          const matDays = MONTH_KEYS.reduce(
            (acc, mk) => acc + (syncedStatsByMemberMonth.get(`${member.id}__${mk}`)?.marriageDays || 0),
            0
          );
          extra = matDays > 0 ? `${matDays} d MAT` : '';
        }
        lines.push([`"${c.label}"`, '', ...vals, formatNum(sum), `"${extra}"`, rIdx === 0 ? apDateText : ''].join(';'));
      });
      const totalLabel =
        hExtCarry !== 0
          ? `TOTAL SALDO (H.Extras x1,75 ${hExtCarry > 0 ? '+' : '-'} ${formatNum(Math.abs(hExtCarry))} ant. - Disfrutados)`
          : 'TOTAL SALDO (H.Extras x1,75 - Disfrutados)';
      lines.push(`"${totalLabel}";;;;;;;;;;;;;"${formatNum(net)} h";"(1h = 1,75h)";`);
      const csvMonthNotes = MONTH_KEYS.map((mk, idx) => {
        const mn = (ledger.months?.[mk]?.note || '').trim();
        return mn ? `${SHORT_MONTH_LABELS[idx]}: ${mn}` : '';
      })
        .filter(Boolean)
        .join(' | ');
      const csvObs = [(ledger.observations || '').trim(), csvMonthNotes].filter(Boolean).join(' · ');
      if (csvObs) {
        lines.push(`"OBSERVACIONES";"${csvObs.replace(/"/g, '""')}"`);
      }
      lines.push('');
    });
    const blob = new Blob([`\ufeff${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contabilidad-horas-${team.name.toLowerCase().replace(/\s+/g, '-')}-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-4">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-hotel-brand text-[12px] tracking-wide text-[#946800]">
            <span className="text-[#006356]">Hotel Hacienda del Mar</span> · Meliá Collection · Documento Contable Anual
          </div>
          <h2 className="text-base font-bold text-slate-900">
            {team.name} · Registro anual de horas {year}
          </h2>
          <p className="text-xs text-slate-500">
            Sincronización automática desde el cuadrante: H.Extra (×1,75), Disfrutados (permiso P y recuperaciones parciales), Vacaciones (V: 30 jefe / 50 fijo / 42 FD), AP (1 día aparte), Bajas (IT), Formación (C), CC.OO. (LS), Otros (MAT: permiso de matrimonio, sin descontar H.E.) y Nocturnidad.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 border border-[#d8e1de] rounded-lg p-1 bg-[#edf3f1]">
            {[year - 1, year, year + 1].map(y => (
              <button
                key={y}
                type="button"
                onClick={() => onChangeYear(y)}
                className={`px-2.5 py-1 rounded font-mono-tabular font-semibold cursor-pointer ${
                  y === year ? 'bg-[#006356] text-white' : 'text-slate-700 hover:bg-white'
                }`}
              >
                {y}
              </button>
            ))}
          </div>

          <select
            value={selectedMemberId}
            onChange={e => setSelectedMemberId(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 font-medium"
          >
            <option value="all">Toda la plantilla ({members.length})</option>
            {members.map(m => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowHolidaysModal(true)}
            className="px-3 py-1.5 font-medium border border-[#006356]/35 bg-[#edf3f1] text-[#004d43] rounded-lg hover:bg-[#dce8e4] cursor-pointer"
            title="Ver o ajustar los festivos oficiales utilizados para descontar de vacaciones los festivos en IT"
          >
            Festivos {year} ({holidaysState.holidays.length})
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Exportar CSV / Excel
          </button>
          <button
            type="button"
            onClick={() =>
              exportAccountingPdf({
                team,
                year,
                ledgers: buildPdfPayload(),
              })
            }
            className="px-3.5 py-1.5 font-semibold bg-[#006356] text-white rounded-lg hover:bg-[#004d43] cursor-pointer"
          >
            Imprimir Contable (PDF A4)
          </button>
        </div>
      </div>

      {pendingPrevYearTransfers.length > 0 && (
        <div className="bg-[#edf3f1] border border-[#006356]/35 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-[#004d43]">
            <strong>Saldo H.E. pendiente de {year - 1} aplicado en {year}:</strong>{' '}
            {pendingPrevYearTransfers
              .slice(0, 8)
              .map(
                t =>
                  `${t.member.name.split(' ')[0]} ${t.prevSaldo > 0 ? '+' : ''}${formatNum(t.prevSaldo)} h`
              )
              .join(' · ')}
            {pendingPrevYearTransfers.length > 8
              ? ` · +${pendingPrevYearTransfers.length - 8} más`
              : ''}
            <span className="block text-[11px] text-slate-600 mt-0.5">
              {pendingPrevYearTransfers.some(t => !t.isUnset)
                ? `El saldo de ${year - 1} cambió respecto al valor guardado en ${year}. Ya se muestra actualizado o puedes fijarlo en la base de datos.`
                : `Ya aparece puesto automáticamente en el casillero H.E. ${year - 1} (h) de cada trabajador.`}
            </span>
          </div>
          {!readOnly && (
            <button
              type="button"
              disabled={savingCarryovers}
              onClick={async () => {
                setSavingCarryovers(true);
                try {
                  for (const item of pendingPrevYearTransfers) {
                    await onSaveLedger({
                      ...item.ledger,
                      hExtrasCarryover: item.prevSaldo,
                    });
                  }
                } finally {
                  setSavingCarryovers(false);
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold disabled:opacity-50 cursor-pointer shrink-0"
            >
              {savingCarryovers ? 'Guardando...' : `Fijar saldos de ${year - 1} en ${year}`}
            </button>
          )}
        </div>
      )}

      {!readOnly && currentYearTransfersToNext.length > 0 && (
        <div className="bg-white border border-[#d8e1de] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-700">
            <strong className="text-[#006356]">Cierre {year}:</strong>{' '}
            {currentYearTransfersToNext.length}{' '}
            {currentYearTransfersToNext.length === 1 ? 'trabajador tiene' : 'trabajadores tienen'} saldo pendiente de H.E. para pasar al casillero de <strong>{year + 1}</strong>.
            {pushedNextYearNotice && (
              <span className="ml-2 text-emerald-700 font-semibold">{pushedNextYearNotice}</span>
            )}
          </div>
          <button
            type="button"
            disabled={savingCarryovers}
            onClick={async () => {
              setSavingCarryovers(true);
              setPushedNextYearNotice(null);
              try {
                for (const item of currentYearTransfersToNext) {
                  await onSaveLedger({
                    ...item.nextLedger,
                    hExtrasCarryover: item.net,
                  });
                }
                setPushedNextYearNotice(`Guardado en ${year + 1} ✓`);
              } finally {
                setSavingCarryovers(false);
              }
            }}
            className="px-3 py-1.5 rounded-lg border border-[#006356] text-[#006356] hover:bg-[#edf3f1] font-semibold disabled:opacity-50 cursor-pointer shrink-0"
          >
            {savingCarryovers ? 'Pasando...' : `Pasar saldos a ${year + 1}`}
          </button>
        </div>
      )}

      {!readOnly && onSyncContractAllowances && mismatchedMembersCount > 0 && (
        <div className="bg-[#fef9e7] border border-[#c59316]/50 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-[#7c5800]">
            <strong>Bolsas o contratos desactualizados en la base de datos:</strong> {mismatchedMembersCount}{' '}
            {mismatchedMembersCount === 1 ? 'trabajador tiene' : 'trabajadores tienen'} datos pendientes de guardar. La vista ya aplica{' '}
            <strong>30 vac. + 1 AP</strong> (jefe SSTT), <strong>50 vac. + 1 AP</strong> (fijos), <strong>42 vac. + 1 AP</strong> (fijos discontinuos) y los contratos de Frederic y Kevin.
          </div>
          <button
            type="button"
            disabled={syncingAllowances}
            onClick={async () => {
              setSyncingAllowances(true);
              try {
                await onSyncContractAllowances();
              } finally {
                setSyncingAllowances(false);
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-[#c59316] hover:bg-[#946800] text-white font-semibold disabled:opacity-50 cursor-pointer shrink-0"
          >
            {syncingAllowances ? 'Guardando...' : 'Guardar bolsas (30 / 50 / 42)'}
          </button>
        </div>
      )}

      {vacDiscrepancies.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-amber-950">
              Diferencias entre Contabilidad (cuadrante / ajuste manual) y el Plan de Vacaciones ({year}):
            </div>
            {!readOnly && onRemoveExtraVacFromSchedules && (
              <div className="flex items-center gap-1.5">
                {vacDiscrepancies.some(d => d.isManual) && (
                  <button
                    type="button"
                    disabled={cleaningVac}
                    onClick={async () => {
                      setCleaningVac(true);
                      try {
                        for (const d of vacDiscrepancies.filter(x => x.isManual)) {
                          const ledger = getLedgerForMember(d.member);
                          const nextMonths = { ...(ledger.months || {}) };
                          if (nextMonths[d.monthKey]) {
                            const nextObj = { ...nextMonths[d.monthKey] };
                            delete nextObj.vacaciones;
                            if (Object.keys(nextObj).length > 0) nextMonths[d.monthKey] = nextObj;
                            else delete nextMonths[d.monthKey];
                            await onSaveLedger({ ...ledger, months: nextMonths });
                          }
                        }
                      } finally {
                        setCleaningVac(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg border border-amber-400 bg-white text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                  >
                    Quitar ajustes manuales
                  </button>
                )}
                {vacDiscrepancies.some(d => d.extraInSched.length > 0) &&
                  (confirmCleanVac ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={cleaningVac}
                        onClick={async () => {
                          setCleaningVac(true);
                          try {
                            const byMember = new Map<string, Set<string>>();
                            vacDiscrepancies.forEach(d => {
                              if (d.extraInSched.length === 0) return;
                              if (!byMember.has(d.member.id)) byMember.set(d.member.id, new Set());
                              d.extraInSched.forEach(iso => byMember.get(d.member.id)!.add(iso));
                            });
                            await onRemoveExtraVacFromSchedules(
                              Array.from(byMember.entries()).map(([memberId, set]) => ({
                                memberId,
                                dates: Array.from(set).sort(),
                              }))
                            );
                          } finally {
                            setCleaningVac(false);
                            setConfirmCleanVac(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                      >
                        {cleaningVac ? 'Quitando...' : 'Sí, quitar V sobrantes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCleanVac(false)}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-600 cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCleanVac(true)}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                    >
                      Quitar V extra del cuadrante
                    </button>
                  ))}
              </div>
            )}
          </div>
          <ul className="space-y-1 text-[11px] text-amber-900">
            {vacDiscrepancies.slice(0, 8).map(d => {
              const extraDaysTxt = d.extraInSched.map(iso => Number(iso.slice(8, 10))).join(', ');
              return (
                <li key={`${d.member.id}_${d.monthKey}`}>
                  <strong>{d.member.name}</strong> · {d.monthLabel} {year}: Contabilidad{' '}
                  <strong>{formatNum(d.accValue)} d</strong>
                  {d.isManual ? ' (valor manual)' : ''} vs Plan Vacaciones{' '}
                  <strong>{d.planDates.length} d</strong>
                  {d.extraInSched.length > 0 ? ` — días V sobrantes en cuadrante: ${extraDaysTxt}` : ''}
                </li>
              );
            })}
            {vacDiscrepancies.length > 8 && (
              <li>...y {vacDiscrepancies.length - 8} diferencia(s) más.</li>
            )}
          </ul>
        </div>
      )}

      {itDiscrepancies.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-amber-950">
              Diferencias en Bajas (IT) entre valores manuales de Contabilidad y el cuadrante ({year}):
            </div>
            {!readOnly && (
              <button
                type="button"
                disabled={cleaningIt}
                onClick={async () => {
                  setCleaningIt(true);
                  try {
                    const byMember = new Map<string, string[]>();
                    itDiscrepancies.forEach(d => {
                      const arr = byMember.get(d.member.id) || [];
                      arr.push(d.monthKey);
                      byMember.set(d.member.id, arr);
                    });
                    for (const [mId, monthKeys] of byMember.entries()) {
                      const member = members.find(x => x.id === mId);
                      if (!member) continue;
                      const ledger = getLedgerForMember(member);
                      const nextMonths = { ...(ledger.months || {}) };
                      let changed = false;
                      monthKeys.forEach(mk => {
                        if (nextMonths[mk] && nextMonths[mk].bajasHoras !== undefined) {
                          const nextObj = { ...nextMonths[mk] };
                          delete nextObj.bajasHoras;
                          if (Object.keys(nextObj).length > 0) nextMonths[mk] = nextObj;
                          else delete nextMonths[mk];
                          changed = true;
                        }
                      });
                      if (changed) {
                        await onSaveLedger({ ...ledger, months: nextMonths });
                      }
                    }
                  } finally {
                    setCleaningIt(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {cleaningIt ? 'Ajustando...' : 'Ajustar Bajas (IT) al cuadrante'}
              </button>
            )}
          </div>
          <ul className="space-y-1 text-[11px] text-amber-900">
            {itDiscrepancies.slice(0, 8).map(d => (
              <li key={`it_${d.member.id}_${d.monthKey}`}>
                <strong>{d.member.name}</strong> · {d.monthLabel} {year}: Manual{' '}
                <strong>{formatNum(d.manualHours)} h</strong> vs Cuadrante IT{' '}
                <strong>{formatNum(d.syncedHours)} h</strong> ({d.syncedDays} d IT)
              </li>
            ))}
            {itDiscrepancies.length > 8 && (
              <li>...y {itDiscrepancies.length - 8} diferencia(s) más.</li>
            )}
          </ul>
        </div>
      )}

      {itHolidaySummaryList.length > 0 && (
        <div className="bg-[#edf3f1] border border-[#006356]/30 rounded-xl px-4 py-3 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-[#004d43]">
              Recálculo automático de vacaciones por festivos en baja IT ({year}):
            </div>
            <button
              type="button"
              onClick={() => setShowHolidaysModal(true)}
              className="text-[11px] font-semibold text-[#006356] underline hover:text-[#004d43] cursor-pointer"
            >
              Revisar festivos ({holidaysState.holidays.length})
            </button>
          </div>
          <ul className="space-y-0.5 text-[11px] text-slate-700">
            {itHolidaySummaryList.map(item => (
              <li key={`ithol_${item.member.id}`}>
                <strong>{item.member.name}</strong>:{' '}
                <strong className="text-rose-700">−{item.holidays.length} d</strong> por{' '}
                {item.holidays
                  .map(h => `${h.date.slice(8, 10)}/${h.date.slice(5, 7)} (${h.name})`)
                  .join(', ')}{' '}
                · Bolsa base {formatNum(item.base)} →{' '}
                <strong className="text-[#004d43]">{formatNum(item.adjusted)} d</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">H.Extras ({year}) · Factor 1 = 1,75</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">
            {formatNum(summaryKpis.totalExtras)} h
          </div>
          <div className="text-[11px] font-semibold text-[#006356] mt-0.5">
            Compensación (×1,75): {formatNum(summaryKpis.totalExtrasCompensadas)} h
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Total Disfrutados</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">
            {formatNum(summaryKpis.totalDisfrutados)} h
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Descontadas de la bolsa 1,75×
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Saldo pendiente por disfrutar</div>
          <div
            className={`text-xl font-bold font-mono-tabular mt-0.5 ${
              summaryKpis.saldoNeto >= 0 ? 'text-[#006356]' : 'text-rose-700'
            }`}
          >
            {formatNum(summaryKpis.saldoNeto)} h
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {summaryKpis.totalExtrasCarryover !== 0
              ? `(H.E. × 1,75) ${summaryKpis.totalExtrasCarryover > 0 ? '+' : '−'} ${formatNum(Math.abs(summaryKpis.totalExtrasCarryover))} h (${year - 1}) − Disf.`
              : '(H.Extras × 1,75) − Disfrutados'}
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Nocturnidad anual</div>
          <div className="text-xl font-bold font-mono-tabular text-[#004d43] mt-0.5">
            {loadingYearEntries ? 'Calculando...' : `${formatNum(summaryKpis.totalNoct)} h`}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Sincronizada desde cuadrantes
          </div>
        </div>
      </div>

      {visibleMembers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          No hay personas activas en este equipo para mostrar en el registro contable.
        </div>
      ) : (
        <div className="space-y-5">
          {visibleMembers.map((member, mIdx) => {
            const ledger = getLedgerForMember(member);
            const contractLabel = getMemberContractLabel(member);
            const autoApDate = getEffectiveApDateText(ledger, member.id);
            const apVal = draftApDates[member.id] ?? autoApDate ?? '';
            const fmAllowance = draftAllowances[`${member.id}_fm`] ?? ledger.fuerzasMayorAllowance ?? 32;
            const vacAllowance =
              draftAllowances[`${member.id}_vac`] ??
              resolveMemberVacationAllowance(member, ledger.vacacionesAllowance);
            const storedCarry = Number.isFinite(Number(ledger.vacacionesCarryover))
              ? Number(ledger.vacacionesCarryover)
              : 0;
            const carryDraftStr = draftCarryovers[member.id];
            const parsedCarryDraft =
              carryDraftStr !== undefined
                ? Number(String(carryDraftStr).replace(',', '.'))
                : storedCarry;
            const vacCarryover = Number.isFinite(parsedCarryDraft)
              ? Math.max(-365, Math.min(365, round2(parsedCarryDraft)))
              : storedCarry;
            const memberItHolidays = itHolidaysByMember.get(member.id) || [];
            const itHolidayDeduction = memberItHolidays.length;
            const effectiveVacAllowance = round2(vacAllowance + vacCarryover - itHolidayDeduction);
            const vacEnjoyedSum = MONTH_KEYS.reduce(
              (acc, mk) => acc + getEffectiveCellNumber(ledger, member.id, mk, 'vacaciones').value,
              0
            );
            const vacRemaining = round2(effectiveVacAllowance - vacEnjoyedSum);
            const obsVal = draftObservations[member.id] ?? ledger.observations ?? '';

            const hExtrasSum = MONTH_KEYS.reduce(
              (acc, mk) => acc + getEffectiveCellNumber(ledger, member.id, mk, 'hExtras').value,
              0
            );
            const hExtrasCompensadas = round2(hExtrasSum * OVERTIME_COMPENSATION_FACTOR);
            const extrasCarryMeta = getResolvedExtrasCarryover(ledger, member.id);
            const extrasCarryDraftStr = draftExtrasCarryovers[member.id];
            const parsedExtrasCarryDraft =
              extrasCarryDraftStr !== undefined
                ? Number(String(extrasCarryDraftStr).replace(',', '.'))
                : extrasCarryMeta.effective;
            const hExtrasCarryover = Number.isFinite(parsedExtrasCarryDraft)
              ? Math.max(-1000, Math.min(2000, round2(parsedExtrasCarryDraft)))
              : extrasCarryMeta.effective;
            const disfrutadosSum = MONTH_KEYS.reduce(
              (acc, mk) => acc + getEffectiveCellNumber(ledger, member.id, mk, 'disfrutados').value,
              0
            );
            const netSaldo = round2(hExtrasCompensadas + hExtrasCarryover - disfrutadosSum);

            return (
              <div key={member.id} className="space-y-1.5">
              <ZoomableGridWrapper minWidth={1020}>
                <table className="w-full min-w-[1020px] border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#006356] text-white">
                      <th className="px-3 py-2 text-center font-mono-tabular border-r border-[#027868] w-10">
                        {mIdx + 1}
                      </th>
                      <th
                        colSpan={16}
                        className="px-3 py-2 text-left font-bold uppercase tracking-wide"
                      >
                        {member.name}
                        {member.employeeNumber ? (
                          <span className="ml-2 text-emerald-100/85 font-mono-tabular font-normal">
                            · Nº {member.employeeNumber}
                          </span>
                        ) : null}
                        <span className="ml-2 text-[10px] font-normal normal-case tracking-normal text-[#f4d26a]">
                          · {contractLabel} ({vacAllowance} vac. + {DEFAULT_AP_DAYS} AP)
                        </span>
                      </th>
                    </tr>
                    <tr className="bg-[#edf3f1] border-b border-[#b9ccc7] text-[11px] font-semibold text-slate-800">
                      <th className="px-3 py-1.5 text-left border-r border-[#b9ccc7] w-36 bg-white">
                        FECHAS
                      </th>
                      <th className="px-2 py-1.5 text-center border-r border-[#b9ccc7] bg-[#7c9c96] text-white font-mono-tabular w-14">
                        {year}
                      </th>
                      {SHORT_MONTH_LABELS.map((mLabel, mIndex) => {
                        const mKey = MONTH_KEYS[mIndex];
                        const hasNote = Boolean(ledger.months?.[mKey]?.note);
                        return (
                          <th
                            key={mKey}
                            className="px-1.5 py-1.5 text-center border-r border-[#b9ccc7] bg-white min-w-[48px] relative"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (readOnly && !hasNote) return;
                                setEditingNoteModal({
                                  member,
                                  monthKey: mKey,
                                  note: ledger.months?.[mKey]?.note || '',
                                });
                              }}
                              title={
                                readOnly
                                  ? hasNote
                                    ? `Nota: ${ledger.months?.[mKey]?.note}`
                                    : mLabel
                                  : hasNote
                                  ? `Nota: ${ledger.months?.[mKey]?.note}`
                                  : 'Añadir nota de mes'
                              }
                              className={readOnly && !hasNote ? '' : 'hover:text-[#006356] cursor-pointer'}
                            >
                              {mLabel}
                            </button>
                            {hasNote && (
                              <span
                                className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-t-rose-600 border-l-[6px] border-l-transparent"
                                aria-hidden="true"
                              />
                            )}
                          </th>
                        );
                      })}
                      <th className="px-2 py-1.5 text-center border-r border-[#b9ccc7] bg-white font-bold w-16">
                        SUMA
                      </th>
                      <th className="px-2 py-1.5 text-center border-r border-[#b9ccc7] bg-white font-bold w-24">
                        SUMA
                      </th>
                      <th className="px-2 py-1.5 text-center bg-white w-24">A.P.</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200">
                    {CONCEPT_ROWS.map((concept, rIdx) => {
                      const rowSum = MONTH_KEYS.reduce(
                        (acc, mk) => acc + getEffectiveCellNumber(ledger, member.id, mk, concept.key).value,
                        0
                      );

                      return (
                        <tr key={concept.key} className="hover:bg-[#f6f8f7]">
                          <td className="px-3 py-1.5 font-medium text-slate-900 border-r border-slate-200 bg-white">
                            {concept.label}
                          </td>
                          <td className="px-2 py-1.5 bg-[#7c9c96]/85 border-r border-[#65847e]" />
                          {MONTH_KEYS.map(mKey => {
                            const { value, isSynced, isManual } = getEffectiveCellNumber(
                              ledger,
                              member.id,
                              mKey,
                              concept.key
                            );
                            const isEditing =
                              editingCell?.memberId === member.id &&
                              editingCell.monthKey === mKey &&
                              editingCell.concept === concept.key;

                            const vacKey = `${member.id}__${mKey}`;
                            const vacSchedDates = concept.isVacRow ? syncedVacDatesByMemberMonth.get(vacKey) || [] : [];
                            const vacPlanDates = concept.isVacRow ? planVacDatesByMemberMonth.map.get(vacKey) || [] : [];
                            const hasVacPlanForMember = concept.isVacRow && planVacDatesByMemberMonth.membersWithPlan.has(member.id);
                            const isVacMismatch =
                              concept.isVacRow && hasVacPlanForMember && value !== vacPlanDates.length;
                            const itSchedDates = concept.isItRow ? syncedItDatesByMemberMonth.get(vacKey) || [] : [];
                            const itStats = concept.isItRow ? syncedStatsByMemberMonth.get(vacKey) : undefined;
                            const itSyncedHours = itStats ? round2(itStats.sickHours) : 0;
                            const isItMismatch =
                              concept.isItRow && !isSynced && round2(value) !== itSyncedHours;
                            const matSchedDates = concept.isOtrosRow ? syncedMatDatesByMemberMonth.get(vacKey) || [] : [];
                            const matStats = concept.isOtrosRow ? syncedStatsByMemberMonth.get(vacKey) : undefined;
                            const matSyncedHours = matStats ? round2(matStats.marriageHours) : 0;
                            const monthNoteText = (ledger.months?.[mKey]?.note || '').trim();
                            const extraStats = concept.isExtraRow ? syncedStatsByMemberMonth.get(vacKey) : undefined;
                            const extraCuadranteNotes = extraStats
                              ? [...extraStats.extraNotes]
                                  .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
                                  .map(n => n.text)
                              : [];
                            const hasExtraComment =
                              concept.isExtraRow && (Boolean(monthNoteText) || extraCuadranteNotes.length > 0);

                            return (
                              <td
                                key={mKey}
                                onClick={() => {
                                  if (concept.isExtraRow) {
                                    if (readOnly && !hasExtraComment && value === 0 && !isManual) return;
                                    setEditingExtraModal({
                                      member,
                                      monthKey: mKey,
                                      value: isManual ? String(value) : '',
                                      note: ledger.months?.[mKey]?.note || '',
                                      syncedHours: extraStats ? round2(extraStats.extraHours) : 0,
                                      cuadranteNotes: extraCuadranteNotes,
                                    });
                                    return;
                                  }
                                  if (readOnly) return;
                                  if (!isEditing) {
                                    setEditingCell({
                                      memberId: member.id,
                                      monthKey: mKey,
                                      concept: concept.key,
                                      value: isManual || value > 0 ? String(value) : '',
                                    });
                                  }
                                }}
                                title={
                                  concept.isVacRow
                                    ? (() => {
                                        const parts: string[] = [];
                                        if (!isSynced && value > 0) parts.push(`Valor manual: ${formatNum(value)} d (borra la celda para volver a automático)`);
                                        if (vacSchedDates.length > 0) {
                                          parts.push(`Cuadrante (${vacSchedDates.length} d): días ${vacSchedDates.map(iso => Number(iso.slice(8, 10))).join(', ')}`);
                                        }
                                        if (hasVacPlanForMember) {
                                          parts.push(
                                            vacPlanDates.length > 0
                                              ? `Plan Vacaciones (${vacPlanDates.length} d): días ${vacPlanDates.map(iso => Number(iso.slice(8, 10))).join(', ')}`
                                              : 'Plan Vacaciones: 0 d'
                                          );
                                        }
                                        if (parts.length === 0) parts.push('Días de vacaciones (V) tomados — sin incluir AP ni P (clic para editar)');
                                        return parts.join(' · ');
                                      })()
                                    : concept.isExtraRow
                                    ? (() => {
                                        const parts: string[] = [];
                                        if (isManual || value > 0) {
                                          parts.push(
                                            `${formatNum(value)} h × 1,75 = ${formatNum(round2(value * OVERTIME_COMPENSATION_FACTOR))} h${
                                              isSynced ? ' (cuadrante)' : ' (manual)'
                                            }`
                                          );
                                        }
                                        if (monthNoteText) parts.push(`Motivo: ${monthNoteText}`);
                                        if (extraCuadranteNotes.length > 0) {
                                          parts.push(`Cuadrante: ${extraCuadranteNotes.join('; ')}`);
                                        }
                                        if (!readOnly) parts.push('Clic para editar horas (o 0 / vacío para auto) y motivo');
                                        return parts.join(' · ') || 'Horas extra (clic para añadir horas y motivo)';
                                      })()
                                    : readOnly
                                    ? ''
                                    : concept.isNightRow && isSynced
                                    ? 'Calculado desde el cuadrante (clic para editar manualmente o poner 0; deja vacío para volver a auto)'
                                    : concept.key === 'disfrutados'
                                    ? (() => {
                                        const st = syncedStatsByMemberMonth.get(`${member.id}__${mKey}`);
                                        const parts: string[] = [];
                                        if (isManual) parts.push(`Valor manual: ${formatNum(value)} h (deja vacío para volver a automático)`);
                                        if (st && st.pDays > 0) parts.push(`${st.pDays} día(s) P completo`);
                                        if (st && st.partialCompHours > 0) parts.push(`${formatNum(st.partialCompHours)} h parciales P`);
                                        if (st && st.pHours > 0) parts.push(`Cuadrante: ${formatNum(st.pHours)} h`);
                                        return parts.length > 0
                                          ? `${parts.join(' · ')} (clic para editar o poner 0; vacío = auto)`
                                          : 'Horas disfrutadas por compensación de H.E. (clic para editar)';
                                      })()
                                    : concept.isItRow
                                    ? (() => {
                                        const parts: string[] = [];
                                        if (isManual) {
                                          parts.push(`Valor manual: ${formatNum(value)} h (deja vacío para volver a IT del cuadrante)`);
                                        }
                                        if (itSchedDates.length > 0) {
                                          const daysTxt = itSchedDates.map(iso => Number(iso.slice(8, 10))).join(', ');
                                          parts.push(`Cuadrante IT (${itSchedDates.length} d = ${formatNum(itSyncedHours)} h): días ${daysTxt}`);
                                        } else if (parts.length === 0) {
                                          parts.push('Horas de baja médica (IT) según el cuadrante — excluye BE (clic para editar)');
                                        }
                                        return parts.join(' · ');
                                      })()
                                    : concept.key === 'formacion' && isSynced
                                    ? 'Calculado desde días de curso (C) del cuadrante (clic para ajustar o poner 0; vacío = auto)'
                                    : concept.key === 'ccooHoras' && isSynced
                                    ? 'Calculado desde días de Liberado Sindical (LS) del cuadrante (clic para ajustar o poner 0; vacío = auto)'
                                    : concept.isOtrosRow
                                    ? (() => {
                                        const parts: string[] = [];
                                        if (isManual) {
                                          parts.push(`Valor manual: ${formatNum(value)} h (deja vacío para volver a automático)`);
                                        }
                                        if (matSchedDates.length > 0) {
                                          const daysTxt = matSchedDates.map(iso => Number(iso.slice(8, 10))).join(', ');
                                          parts.push(`Permiso de matrimonio MAT (${matSchedDates.length} d = ${formatNum(matSyncedHours)} h): días ${daysTxt} — no descuenta de H.E. ni vacaciones`);
                                        } else if (parts.length === 0) {
                                          parts.push('Otros permisos retribuidos (ej. MAT: permiso de matrimonio, sin descontar H.E.) · clic para editar');
                                        }
                                        return parts.join(' · ');
                                      })()
                                    : concept.isApRow && isSynced
                                    ? 'Día(s) de asuntos propios (AP) según el cuadrante — no incluye P (comp. H.E.) ni vacaciones (clic para ajustar o poner 0; vacío = auto)'
                                    : isManual
                                    ? `Valor manual: ${formatNum(value)} (deja vacío para volver a automático)`
                                    : 'Clic para editar (número o 0; deja vacío para automático)'
                                }
                                className={`relative px-1 py-1 text-center font-mono-tabular border-r border-slate-200 ${
                                  readOnly && !(concept.isExtraRow && hasExtraComment) ? '' : 'cursor-pointer hover:bg-[#edf3f1]'
                                } ${
                                  isVacMismatch || isItMismatch
                                    ? 'bg-amber-100/80 text-amber-950 ring-1 ring-inset ring-amber-400'
                                    : concept.isOtrosRow && isSynced
                                    ? 'bg-amber-50 text-amber-900'
                                    : concept.isExtraRow && isSynced
                                    ? 'bg-[#fef9e7] text-[#7c5800]'
                                    : (concept.isApRow || concept.key === 'disfrutados') && isSynced
                                    ? 'bg-rose-50 text-rose-800'
                                    : (concept.isNightRow || concept.isVacRow || concept.key === 'bajasHoras' || concept.key === 'formacion' || concept.key === 'ccooHoras') && isSynced
                                    ? 'bg-[#edf3f1]/70 text-[#004d43]'
                                    : ''
                                }`}
                              >
                                {hasExtraComment ? (
                                  <span
                                    className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-t-[#c59316] border-l-[6px] border-l-transparent"
                                    aria-hidden="true"
                                  />
                                ) : isManual && !isVacMismatch && !isItMismatch ? (
                                  <span
                                    className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#006356]/60"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                {isEditing ? (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    autoFocus
                                    value={editingCell.value}
                                    onFocus={e => e.target.select()}
                                    onChange={e =>
                                      setEditingCell(prev =>
                                        prev ? { ...prev, value: e.target.value } : prev
                                      )
                                    }
                                    onBlur={() =>
                                      commitCellEdit(member, mKey, concept.key, editingCell.value)
                                    }
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') {
                                        commitCellEdit(member, mKey, concept.key, editingCell.value);
                                      } else if (e.key === 'Escape') {
                                        setEditingCell(null);
                                      }
                                    }}
                                    placeholder={isSynced ? String(value) : ''}
                                    className="w-11 text-center rounded border border-[#006356] bg-white px-0.5 py-0.5 text-xs font-mono-tabular"
                                  />
                                ) : value > 0 ? (
                                  <span className="font-semibold">{formatNum(value)}</span>
                                ) : isManual ? (
                                  <span className="font-semibold text-amber-800">0</span>
                                ) : (
                                  <span className="text-slate-200">·</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-2 py-1.5 text-center font-mono-tabular font-bold text-slate-800 border-r border-slate-200 bg-slate-50">
                            {formatNum(rowSum)}
                          </td>
                          <td className="px-2 py-1 text-center font-mono-tabular border-r border-slate-200 bg-slate-50/60">
                            {concept.key === 'hExtras' ? (
                              <span className="font-bold text-[#006356]" title="1 hora extra = 1,75 h compensadas">
                                = {formatNum(hExtrasCompensadas)} h
                              </span>
                            ) : concept.key === 'disfrutados' ? (
                              <div className="flex flex-col items-center justify-center leading-tight">
                                <span
                                  className={`font-semibold ${
                                    netSaldo >= 0 ? 'text-[#004d43]' : 'text-rose-700'
                                  }`}
                                  title={
                                    hExtrasCarryover !== 0
                                      ? `Saldo = ${formatNum(hExtrasCompensadas)} (H.E.×1,75) ${hExtrasCarryover > 0 ? '+' : '−'} ${formatNum(Math.abs(hExtrasCarryover))} (${year - 1}) − ${formatNum(disfrutadosSum)} disfrutadas`
                                      : 'Saldo restante tras descontar disfrutados de H.Extras × 1,75'
                                  }
                                >
                                  Quedan {formatNum(netSaldo)} h
                                </span>
                                {hExtrasCarryover !== 0 && (
                                  <span
                                    className={`text-[9.5px] font-semibold mt-0.5 ${
                                      hExtrasCarryover > 0 ? 'text-emerald-700' : 'text-rose-700'
                                    }`}
                                  >
                                    {hExtrasCarryover > 0 ? `+${formatNum(hExtrasCarryover)}` : formatNum(hExtrasCarryover)} h ant.
                                  </span>
                                )}
                              </div>
                            ) : concept.hasAllowance === 'fuerzasMayorAllowance' ? (
                              <div className="flex items-center justify-center gap-1">
                                <span className="font-semibold text-slate-800">
                                  {formatNum(Math.max(0, fmAllowance - rowSum))}/
                                </span>
                                {readOnly ? (
                                  <span className="text-[11px] text-slate-600">{fmAllowance}</span>
                                ) : (
                                  <input
                                    type="number"
                                    min={0}
                                    max={500}
                                    value={fmAllowance}
                                    onChange={e =>
                                      setDraftAllowances(prev => ({
                                        ...prev,
                                        [`${member.id}_fm`]: Number(e.target.value),
                                      }))
                                    }
                                    onBlur={e =>
                                      onSaveLedger({
                                        ...ledger,
                                        fuerzasMayorAllowance: Math.max(0, Math.min(500, Number(e.target.value || 0))),
                                      })
                                    }
                                    className="w-10 text-center rounded border border-slate-200 bg-white px-0.5 py-0.5 text-[11px]"
                                  />
                                )}
                              </div>
                            ) : concept.hasAllowance === 'vacacionesAllowance' ? (
                              <div className="flex flex-col items-center justify-center leading-tight">
                                <div className="flex items-center justify-center gap-0.5">
                                  <span
                                    className={`font-bold ${
                                      vacRemaining < 0 ? 'text-rose-700' : 'text-emerald-800'
                                    }`}
                                    title={
                                      vacRemaining < 0
                                        ? `Exceso de ${formatNum(Math.abs(vacRemaining))} día(s) sobre la bolsa efectiva de ${formatNum(effectiveVacAllowance)}`
                                        : `Restan ${formatNum(vacRemaining)} de ${formatNum(effectiveVacAllowance)} días efectivos`
                                    }
                                  >
                                    {formatNum(vacRemaining)}/
                                  </span>
                                  {readOnly ? (
                                    <span className="text-[11px] text-slate-600">
                                      {formatNum(effectiveVacAllowance)}
                                    </span>
                                  ) : (
                                    <input
                                      type="number"
                                      min={0}
                                      max={365}
                                      title={`Bolsa legal anual de ${year} (el arrastre de ${year - 1} se ajusta debajo)`}
                                      value={vacAllowance}
                                      onChange={e =>
                                        setDraftAllowances(prev => ({
                                          ...prev,
                                          [`${member.id}_vac`]: Number(e.target.value),
                                        }))
                                      }
                                      onBlur={e =>
                                        onSaveLedger({
                                          ...ledger,
                                          vacacionesAllowance: Math.max(0, Math.min(365, Number(e.target.value || 0))),
                                        })
                                      }
                                      className="w-10 text-center rounded border border-slate-200 bg-white px-0.5 py-0.5 text-[11px]"
                                    />
                                  )}
                                </div>
                                {(vacCarryover !== 0 || itHolidayDeduction > 0) && (
                                  <span
                                    className={`text-[9.5px] font-semibold mt-0.5 text-center ${
                                      itHolidayDeduction > 0 || vacCarryover < 0
                                        ? 'text-rose-700'
                                        : 'text-emerald-700'
                                    }`}
                                    title={[
                                      `Bolsa efectiva ${formatNum(effectiveVacAllowance)} = ${formatNum(vacAllowance)}`,
                                      vacCarryover !== 0
                                        ? `${vacCarryover > 0 ? '+' : '−'} ${formatNum(Math.abs(vacCarryover))} ant.`
                                        : '',
                                      itHolidayDeduction > 0
                                        ? `− ${itHolidayDeduction} fest. en IT (${memberItHolidays
                                            .map(h => `${h.date.slice(8, 10)}/${h.date.slice(5, 7)} ${h.name}`)
                                            .join(', ')})`
                                        : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' ')}
                                  >
                                    {[
                                      vacCarryover !== 0
                                        ? `${vacCarryover > 0 ? '+' : ''}${formatNum(vacCarryover)} ant.`
                                        : '',
                                      itHolidayDeduction > 0 ? `−${itHolidayDeduction} fest.IT` : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}{' '}
                                    (={formatNum(effectiveVacAllowance)})
                                  </span>
                                )}
                              </div>
                            ) : concept.hasAllowance === 'apAllowance' ? (
                              <span
                                className={`font-semibold ${
                                  rowSum > DEFAULT_AP_DAYS ? 'text-rose-700' : 'text-rose-800'
                                }`}
                                title={`Asuntos propios independientes de las vacaciones (${DEFAULT_AP_DAYS} día anual)`}
                              >
                                {formatNum(round2(DEFAULT_AP_DAYS - rowSum))} / {DEFAULT_AP_DAYS}
                              </span>
                            ) : concept.isItRow ? (
                              (() => {
                                const itDaysSum = MONTH_KEYS.reduce(
                                  (acc, mk) => acc + (syncedStatsByMemberMonth.get(`${member.id}__${mk}`)?.sickDays || 0),
                                  0
                                );
                                return itDaysSum > 0 ? (
                                  <span
                                    className="font-semibold text-[#004d43]"
                                    title={`Total de días con turno IT en el cuadrante de ${year}`}
                                  >
                                    {itDaysSum} d IT
                                  </span>
                                ) : (
                                  ''
                                );
                              })()
                            ) : concept.isOtrosRow ? (
                              (() => {
                                const matDaysSum = MONTH_KEYS.reduce(
                                  (acc, mk) => acc + (syncedStatsByMemberMonth.get(`${member.id}__${mk}`)?.marriageDays || 0),
                                  0
                                );
                                return matDaysSum > 0 ? (
                                  <span
                                    className="font-semibold text-amber-800"
                                    title={`Total de días con permiso de matrimonio (MAT) en el cuadrante de ${year} — no descuenta de H.E.`}
                                  >
                                    {matDaysSum} d MAT
                                  </span>
                                ) : (
                                  ''
                                );
                              })()
                            ) : (
                              ''
                            )}
                          </td>
                          {rIdx === 0 && (
                            <td
                              rowSpan={CONCEPT_ROWS.length}
                              className="px-2 py-2 text-center align-middle bg-white border-l border-slate-200"
                            >
                              {readOnly ? (
                                <span className="text-[11px] font-mono-tabular text-slate-600">
                                  {apVal || '—'}
                                </span>
                              ) : (
                                <input
                                  type="text"
                                  maxLength={40}
                                  value={apVal}
                                  placeholder="dd/mm/aaaa"
                                  onChange={e =>
                                    setDraftApDates(prev => ({ ...prev, [member.id]: e.target.value }))
                                  }
                                  onBlur={e => {
                                    const nextVal = e.target.value.trim().slice(0, 40);
                                    if (nextVal !== (ledger.apDate || '')) {
                                      onSaveLedger({ ...ledger, apDate: nextVal });
                                    }
                                  }}
                                  className="w-20 text-center rounded border border-slate-200 px-1 py-1 text-[11px] font-mono-tabular"
                                />
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>

                  <tfoot>
                    <tr className="border-t-2 border-slate-300 font-bold text-slate-900">
                      <td colSpan={14} className="px-3 py-2 text-right border-r border-slate-300 bg-white">
                        TOTAL SALDO COMPENSADO
                      </td>
                      <td
                        className={`px-2 py-2 text-center font-mono-tabular border-r border-[#65847e] text-white ${
                          netSaldo >= 0 ? 'bg-[#7c9c96]' : 'bg-rose-700'
                        }`}
                      >
                        {formatNum(netSaldo)} h
                      </td>
                      <td colSpan={2} className="px-2 py-2 text-center text-[11px] font-normal text-slate-700 bg-[#edf3f1]">
                        {hExtrasCarryover !== 0
                          ? `(H.E.×1,75) ${hExtrasCarryover > 0 ? '+' : '−'} ${formatNum(Math.abs(hExtrasCarryover))} ant. − Disf. (${formatNum(hExtrasCompensadas)} ${hExtrasCarryover > 0 ? '+' : '−'} ${formatNum(Math.abs(hExtrasCarryover))} − ${formatNum(disfrutadosSum)})`
                          : `(H.Extras × 1,75) − Disfrutados (${formatNum(hExtrasCompensadas)} − ${formatNum(disfrutadosSum)})`}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </ZoomableGridWrapper>
              <div className="bg-[#f6f8f7] border border-[#d8e1de] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <div className="flex items-center gap-2 shrink-0">
                  <label
                    htmlFor={`he-carry-${member.id}`}
                    className="font-semibold text-[#006356] whitespace-nowrap"
                    title={`Horas extras ya compensadas pendientes de disfrutar de ${year - 1} (se suman directamente al saldo de ${year} sin volver a multiplicar ×1,75). Usa negativo si se disfrutó de más.`}
                  >
                    H.E. {year - 1} (h):
                  </label>
                  {readOnly ? (
                    <span
                      className={`font-mono-tabular font-bold px-2 py-0.5 rounded border ${
                        hExtrasCarryover > 0
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : hExtrasCarryover < 0
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {hExtrasCarryover > 0 ? `+${formatNum(hExtrasCarryover)}` : formatNum(hExtrasCarryover)} h
                    </span>
                  ) : (
                    <input
                      id={`he-carry-${member.id}`}
                      type="text"
                      inputMode="decimal"
                      value={extrasCarryDraftStr !== undefined ? extrasCarryDraftStr : String(extrasCarryMeta.effective)}
                      onChange={e =>
                        setDraftExtrasCarryovers(prev => ({
                          ...prev,
                          [member.id]: e.target.value,
                        }))
                      }
                      onBlur={e => {
                        if (draftExtrasCarryovers[member.id] === undefined) return;
                        const raw = e.target.value.trim().replace(',', '.');
                        const parsed = raw === '' || raw === '-' || raw === '+' ? 0 : Number(raw);
                        const safe = Number.isFinite(parsed)
                          ? Math.max(-1000, Math.min(2000, round2(parsed)))
                          : extrasCarryMeta.effective;
                        setDraftExtrasCarryovers(prev => {
                          const next = { ...prev };
                          delete next[member.id];
                          return next;
                        });
                        if (safe !== extrasCarryMeta.storedRaw) {
                          onSaveLedger({ ...ledger, hExtrasCarryover: safe });
                        }
                      }}
                      placeholder="0"
                      title={
                        extrasCarryMeta.isAuto
                          ? `Traído automáticamente del saldo pendiente de ${year - 1} (${extrasCarryMeta.prevSaldo > 0 ? '+' : ''}${formatNum(extrasCarryMeta.prevSaldo)} h). Edítalo si necesitas ajustarlo.`
                          : `Ej. escribe 14 si en ${year - 1} quedaron +14 h pendientes en el saldo compensado (se suman directo al contador de ${year}).`
                      }
                      className={`w-16 text-center rounded-lg border px-2 py-1 text-xs font-mono-tabular font-bold bg-white ${
                        hExtrasCarryover > 0
                          ? 'border-emerald-300 text-emerald-800'
                          : hExtrasCarryover < 0
                          ? 'border-rose-300 text-rose-700'
                          : 'border-slate-300 text-slate-700'
                      }`}
                    />
                  )}
                  {extrasCarryMeta.isAuto && extrasCarryDraftStr === undefined && (
                    <span
                      className="text-[10px] font-semibold text-[#006356] bg-[#edf3f1] border border-[#006356]/25 rounded px-1.5 py-0.5 whitespace-nowrap"
                      title={`Traído automáticamente del cierre de ${year - 1}`}
                    >
                      auto
                    </span>
                  )}
                  {!readOnly &&
                    extrasCarryMeta.prevSaldo !== 0 &&
                    extrasCarryMeta.storedRaw !== undefined &&
                    extrasCarryMeta.storedRaw !== extrasCarryMeta.prevSaldo && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveLedger({
                            ...ledger,
                            hExtrasCarryover: extrasCarryMeta.prevSaldo,
                          })
                        }
                        title={`Usar saldo real de ${year - 1}: ${extrasCarryMeta.prevSaldo > 0 ? '+' : ''}${formatNum(extrasCarryMeta.prevSaldo)} h`}
                        className="text-[10px] font-semibold text-[#006356] underline hover:text-[#004d43] whitespace-nowrap cursor-pointer"
                      >
                        Usar {extrasCarryMeta.prevSaldo > 0 ? '+' : ''}
                        {formatNum(extrasCarryMeta.prevSaldo)} h
                      </button>
                    )}
                  <span className="text-[11px] text-slate-600 whitespace-nowrap">
                    Saldo:{' '}
                    <strong className={`font-mono-tabular ${netSaldo < 0 ? 'text-rose-700' : 'text-[#004d43]'}`}>
                      {formatNum(netSaldo)} h
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label
                    htmlFor={`carry-${member.id}`}
                    className="font-semibold text-[#004d43] whitespace-nowrap"
                    title={`Usa positivo (+4) si le quedaron días pendientes de ${year - 1}, o negativo (-2) si disfrutó días de más en ${year - 1}`}
                  >
                    Vac. {year - 1} (d):
                  </label>
                  {readOnly ? (
                    <span
                      className={`font-mono-tabular font-bold px-2 py-0.5 rounded border ${
                        vacCarryover > 0
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : vacCarryover < 0
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {vacCarryover > 0 ? `+${formatNum(vacCarryover)}` : formatNum(vacCarryover)} d
                    </span>
                  ) : (
                    <input
                      id={`carry-${member.id}`}
                      type="text"
                      inputMode="decimal"
                      value={carryDraftStr !== undefined ? carryDraftStr : String(storedCarry)}
                      onChange={e =>
                        setDraftCarryovers(prev => ({
                          ...prev,
                          [member.id]: e.target.value,
                        }))
                      }
                      onBlur={e => {
                        const raw = e.target.value.trim().replace(',', '.');
                        const parsed = raw === '' || raw === '-' || raw === '+' ? 0 : Number(raw);
                        const safe = Number.isFinite(parsed)
                          ? Math.max(-365, Math.min(365, round2(parsed)))
                          : storedCarry;
                        setDraftCarryovers(prev => {
                          const next = { ...prev };
                          delete next[member.id];
                          return next;
                        });
                        if (safe !== storedCarry) {
                          onSaveLedger({ ...ledger, vacacionesCarryover: safe });
                        }
                      }}
                      placeholder="0"
                      title={`Positivo (+4) = pendientes de ${year - 1}. Negativo (-2) = gastó de más en ${year - 1}.`}
                      className={`w-16 text-center rounded-lg border px-2 py-1 text-xs font-mono-tabular font-bold bg-white ${
                        vacCarryover > 0
                          ? 'border-emerald-300 text-emerald-800'
                          : vacCarryover < 0
                          ? 'border-rose-300 text-rose-700'
                          : 'border-slate-300 text-slate-700'
                      }`}
                    />
                  )}
                  <span className="text-[11px] text-slate-600 whitespace-nowrap">
                    Bolsa {year}: <strong className="font-mono-tabular">{formatNum(effectiveVacAllowance)} d</strong>
                    {itHolidayDeduction > 0 && (
                      <span
                        className="ml-1 text-[10px] font-semibold text-rose-700"
                        title={`Festivos en baja IT: ${memberItHolidays
                          .map(h => `${h.date.slice(8, 10)}/${h.date.slice(5, 7)} ${h.name}`)
                          .join(', ')}`}
                      >
                        (−{itHolidayDeduction} fest. IT)
                      </span>
                    )}
                    {' · '}
                    {vacRemaining < 0 ? (
                      <strong className="text-rose-700 font-mono-tabular">
                        Exceso {formatNum(vacRemaining)} d
                      </strong>
                    ) : (
                      <strong className="text-emerald-800 font-mono-tabular">
                        Restan {formatNum(vacRemaining)} d
                      </strong>
                    )}
                  </span>
                </div>

                <div className="flex-1 min-w-[240px] flex items-center gap-2">
                  <label
                    htmlFor={`obs-${member.id}`}
                    className="font-semibold text-slate-700 whitespace-nowrap"
                  >
                    Observaciones:
                  </label>
                  {readOnly ? (
                    <span className="text-slate-600 text-[11px] truncate">
                      {obsVal || '—'}
                    </span>
                  ) : (
                    <input
                      id={`obs-${member.id}`}
                      type="text"
                      maxLength={1000}
                      value={obsVal}
                      placeholder={`Ej. +4 días pendientes de ${year - 1} / -2 días compensados por exceso...`}
                      onChange={e =>
                        setDraftObservations(prev => ({
                          ...prev,
                          [member.id]: e.target.value,
                        }))
                      }
                      onBlur={e => {
                        const nextObs = e.target.value.trim().slice(0, 1000);
                        if (nextObs !== (ledger.observations || '').trim()) {
                          onSaveLedger({ ...ledger, observations: nextObs });
                        }
                      }}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 placeholder:text-slate-400"
                    />
                  )}
                </div>
              </div>
              </div>
            );
          })}
        </div>
      )}

      {editingExtraModal && (() => {
        const cleanedNum = Number(editingExtraModal.value.trim().replace(',', '.'));
        const hasManual = editingExtraModal.value.trim() !== '' && Number.isFinite(cleanedNum) && cleanedNum >= 0;
        const previewHours = hasManual ? round2(cleanedNum) : editingExtraModal.syncedHours;
        const previewComp = round2(previewHours * OVERTIME_COMPENSATION_FACTOR);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={() => setEditingExtraModal(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3.5 text-xs"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Horas extras · {SHORT_MONTH_LABELS[Number(editingExtraModal.monthKey) - 1]} {year}
                  </h3>
                  <p className="text-[11px] text-slate-500">{editingExtraModal.member.name}</p>
                </div>
                {previewHours > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-[#fef9e7] border border-[#c59316]/50 text-[#7c5800] font-mono-tabular font-bold shrink-0">
                    {formatNum(previewHours)} h → {formatNum(previewComp)} h
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-700" htmlFor="extra-modal-hours">
                  Horas extras del mes
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="extra-modal-hours"
                    type="text"
                    inputMode="decimal"
                    readOnly={readOnly}
                    autoFocus={!readOnly}
                    value={editingExtraModal.value}
                    onChange={e =>
                      setEditingExtraModal(prev => (prev ? { ...prev, value: e.target.value } : prev))
                    }
                    placeholder={
                      editingExtraModal.syncedHours > 0
                        ? `Auto cuadrante: ${formatNum(editingExtraModal.syncedHours)} h`
                        : '0'
                    }
                    className="w-36 rounded-lg border border-[#c59316]/60 bg-white px-3 py-1.5 text-xs font-mono-tabular font-bold text-slate-900"
                  />
                  {!readOnly && editingExtraModal.value.trim() !== '' && editingExtraModal.syncedHours > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingExtraModal(prev => (prev ? { ...prev, value: '' } : prev))
                      }
                      className="text-[11px] font-semibold text-[#006356] underline cursor-pointer"
                    >
                      Volver a auto ({formatNum(editingExtraModal.syncedHours)} h)
                    </button>
                  )}
                </div>
                  <p className="text-[10.5px] text-slate-500">
                    {editingExtraModal.syncedHours > 0 ? (
                      <>
                        Suma automática desde el cuadrante: <strong>{formatNum(editingExtraModal.syncedHours)} h</strong>. Escribe otro número (o <strong>0</strong>) para corregirlo manualmente, o déjalo vacío para volver al cálculo automático.
                      </>
                    ) : (
                      <>Escribe las horas extras del mes (o <strong>0</strong>) y el motivo.</>
                    )}
                  </p>
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-700" htmlFor="extra-modal-note">
                  Comentario / motivo de la hora extra
                </label>
                <textarea
                  id="extra-modal-note"
                  rows={3}
                  maxLength={200}
                  readOnly={readOnly}
                  value={editingExtraModal.note}
                  onChange={e =>
                    setEditingExtraModal(prev => (prev ? { ...prev, note: e.target.value } : prev))
                  }
                  placeholder={readOnly ? 'Sin comentario' : 'Ej. Avería bomba piscina día 14 (+2h), cobertura evento...'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800"
                />
                <div className="text-[10px] text-slate-400 text-right">
                  {editingExtraModal.note.length}/200
                </div>
              </div>

              {editingExtraModal.cuadranteNotes.length > 0 && (
                <div className="bg-[#fef9e7] border border-[#c59316]/35 rounded-lg p-2.5 space-y-1">
                  <div className="text-[10.5px] font-bold text-[#7c5800]">
                    Anotaciones de H.E. en el cuadrante ({editingExtraModal.cuadranteNotes.length}):
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-slate-700">
                    {editingExtraModal.cuadranteNotes.map((txt, idx) => (
                      <li key={idx}>• {txt}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingExtraModal(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
                >
                  {readOnly ? 'Cerrar' : 'Cancelar'}
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={async () => {
                      await commitExtraHoursAndNote(
                        editingExtraModal.member,
                        editingExtraModal.monthKey,
                        editingExtraModal.value,
                        editingExtraModal.note
                      );
                      setEditingExtraModal(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer"
                  >
                    Guardar horas y motivo
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {editingNoteModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setEditingNoteModal(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-sm p-5 space-y-3 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-slate-900">
              Nota de {SHORT_MONTH_LABELS[Number(editingNoteModal.monthKey) - 1]} {year} · {editingNoteModal.member.name}
            </h3>
            <textarea
              rows={3}
              maxLength={200}
              readOnly={readOnly}
              value={editingNoteModal.note}
              onChange={e =>
                setEditingNoteModal(prev => (prev ? { ...prev, note: e.target.value } : prev))
              }
              placeholder={readOnly ? 'Sin nota' : 'Ej. Guardia fin de semana + compensación...'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNoteModal(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
              >
                {readOnly ? 'Cerrar' : 'Cancelar'}
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={async () => {
                    await saveMonthNote(
                      editingNoteModal.member,
                      editingNoteModal.monthKey,
                      editingNoteModal.note
                    );
                    setEditingNoteModal(null);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer"
                >
                  Guardar nota
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showHolidaysModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setShowHolidaysModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-lg p-5 space-y-3 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Festivos oficiales {year} · Estepona (Málaga)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Cada festivo de esta lista en el que un trabajador esté de baja <strong>IT</strong> se descuenta automáticamente de su bolsa anual de vacaciones.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHolidaysModal(false)}
                className="text-slate-400 hover:text-slate-700 text-base leading-none px-1 cursor-pointer"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {holidaysState.holidays.length === 0 ? (
                <div className="p-4 text-center text-slate-400">
                  No hay festivos configurados para {year}.
                </div>
              ) : (
                holidaysState.holidays.map(h => (
                  <div key={h.date} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-tabular font-bold text-[#006356] bg-[#edf3f1] px-2 py-0.5 rounded shrink-0">
                        {h.date.slice(8, 10)}/{h.date.slice(5, 7)}
                      </span>
                      <span className="text-slate-800 truncate">{h.name}</span>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = holidaysState.holidays.filter(x => x.date !== h.date);
                          saveHolidaysForTeamYear(team.id, year, next);
                          setHolidaysState({ holidays: next, isCustom: true });
                        }}
                        className="text-[11px] text-rose-600 hover:text-rose-800 font-semibold px-1.5 py-0.5 cursor-pointer shrink-0"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-end gap-2 pt-1">
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] font-semibold text-slate-600" htmlFor="new-hol-date">
                    Fecha
                  </label>
                  <input
                    id="new-hol-date"
                    type="date"
                    min={`${year}-01-01`}
                    max={`${year}-12-31`}
                    value={newHolidayDate}
                    onChange={e => setNewHolidayDate(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-mono-tabular"
                  />
                </div>
                <div className="flex-1 min-w-[140px] flex flex-col gap-0.5">
                  <label className="text-[10px] font-semibold text-slate-600" htmlFor="new-hol-name">
                    Nombre del festivo
                  </label>
                  <input
                    id="new-hol-name"
                    type="text"
                    maxLength={80}
                    value={newHolidayName}
                    onChange={e => setNewHolidayName(e.target.value)}
                    placeholder="Ej. Festivo local"
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={!newHolidayDate || Number(newHolidayDate.slice(0, 4)) !== year}
                  onClick={() => {
                    if (!newHolidayDate || Number(newHolidayDate.slice(0, 4)) !== year) return;
                    const merged = [
                      ...holidaysState.holidays.filter(h => h.date !== newHolidayDate),
                      {
                        date: newHolidayDate,
                        name: newHolidayName.trim() || 'Festivo',
                        local: true,
                      },
                    ].sort((a, b) => a.date.localeCompare(b.date));
                    saveHolidaysForTeamYear(team.id, year, merged);
                    setHolidaysState({ holidays: merged, isCustom: true });
                    setNewHolidayDate('');
                    setNewHolidayName('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Añadir
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              {!readOnly && holidaysState.isCustom ? (
                <button
                  type="button"
                  onClick={() => {
                    const restored = resetHolidaysForTeamYear(team.id, year);
                    setHolidaysState({ holidays: restored, isCustom: false });
                  }}
                  className="text-[11px] font-semibold text-[#006356] hover:underline cursor-pointer"
                >
                  Restaurar oficiales Estepona ({year})
                </button>
              ) : (
                <span className="text-[10.5px] text-slate-400">
                  Calendario oficial Estepona / Andalucía (BOJA)
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowHolidaysModal(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
