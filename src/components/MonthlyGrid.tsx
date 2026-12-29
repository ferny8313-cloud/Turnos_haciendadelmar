import React, { useEffect, useRef, useState } from 'react';
import { MonthPickerState, ScheduleEntry, ShiftType, Team, TeamMember, TeamWorkspace } from '../types';
import {
  applyOverrides,
  COMMON_ROLE_SUGGESTIONS,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getMemberFteWeight,
  getShiftVisualStyle,
  isAbsenceShift,
  isApShift,
  isLeaderMember,
  isPiscinaShift,
  isPiscineroMember,
  MONTHS,
  MonthWeekRow,
  normalizeCodeKey,
  parseIsoDate,
  resolveMemberVacationAllowance,
  sortTeamMembers,
} from '../utils/dateAndShift';
import { RoleBadge } from './RoleBadge';
import { ZoomableGridWrapper } from './ZoomableGridWrapper';

interface MonthlyGridProps {
  team: Team;
  teamIndex: number;
  ws: TeamWorkspace;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  teamMonthEntries: Record<string, ScheduleEntry[]>;
  roleFilter: string;
  sortMode: boolean;
  selectedMonthShift: { teamId: string; shiftTypeId: string } | null;
  onChangeRoleFilter: (role: string) => void;
  onToggleSortMode: () => void;
  onMoveMemberOrder: (memberId: string, delta: number, onlyActive: boolean) => void;
  onOpenRenameTeam: () => void;
  onOpenTeamStats: () => void;
  onOpenClearModal: () => void;
  onOpenWeek: (weekStart: string) => void;
  onQuickAddMember: (name: string, role: string) => void;
  onSelectMonthShift: (shiftTypeId: string | null) => void;
  onSetMemberDayInWeek: (
    weekStart: string,
    weekLabel: string,
    dayIndex: number,
    shiftTypeId: string,
    member: TeamMember
  ) => void;
  onDeleteEntryFromWeek: (weekId: string, entryId: string) => void;
  onOpenMonthPicker: (picker: MonthPickerState) => void;
  onOpenMemberStats: (memberId: string) => void;
  onLoadJanuary2027: () => Promise<void> | void;
  onOpenPlanMonth: () => void;
  onOpenImportExcel: () => void;
  onOpenAssignMemberMonth: (memberId?: string) => void;
  onOpenShareMember?: (memberId: string) => void;
  readOnly?: boolean;
}

export const MonthlyGrid: React.FC<MonthlyGridProps> = ({
  team,
  teamIndex,
  ws,
  monthLabel,
  monthRows,
  teamMonthEntries,
  roleFilter,
  sortMode,
  selectedMonthShift,
  onChangeRoleFilter,
  onToggleSortMode,
  onMoveMemberOrder,
  onOpenRenameTeam,
  onOpenTeamStats,
  onOpenClearModal,
  onOpenWeek,
  onQuickAddMember,
  onSelectMonthShift,
  onSetMemberDayInWeek,
  onDeleteEntryFromWeek,
  onOpenMonthPicker,
  onOpenMemberStats,
  onLoadJanuary2027,
  onOpenPlanMonth,
  onOpenImportExcel,
  onOpenAssignMemberMonth,
  onOpenShareMember,
  readOnly = false,
}) => {
  const [qName, setQName] = useState('');
  const [qRole, setQRole] = useState('');
  const [showSsttSummary, setShowSsttSummary] = useState(true);
  const [loadingJan2027, setLoadingJan2027] = useState(false);
  const [mobileView, setMobileView] = useState<'day' | 'person' | 'table'>('day');
  const [mobileDayIso, setMobileDayIso] = useState('');
  const [mobilePersonId, setMobilePersonId] = useState('');
  const mobileDayStripRef = useRef<HTMLDivElement>(null);

  const activeMembers = sortTeamMembers(ws.teamMembers.filter(m => m.active));
  const distinctRoles = Array.from(
    new Set(activeMembers.map(m => String(m.role || '').trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'es'));
  const hasUnassignedRole = activeMembers.some(m => !String(m.role || '').trim());
  const ssttMembersCount = activeMembers.filter(m => !isPiscineroMember(m)).length;
  const piscinaMembersCount = activeMembers.filter(m => isPiscineroMember(m)).length;
  const hasBothGroups = ssttMembersCount > 0 && piscinaMembersCount > 0;

  const filteredMembers = activeMembers.filter(m => {
    if (roleFilter === 'all') return true;
    if (roleFilter === '__sstt__') return !isPiscineroMember(m);
    if (roleFilter === '__piscina__') return isPiscineroMember(m);
    if (roleFilter === '__none__') return !String(m.role || '').trim();
    return String(m.role || '').trim() === roleFilter;
  });

  const activeFilterLabel =
    roleFilter === '__sstt__'
      ? 'Solo SSTT'
      : roleFilter === '__piscina__'
      ? 'Solo Piscina'
      : roleFilter === '__none__'
      ? 'Sin cargo'
      : roleFilter;
  const roleSuggestions = Array.from(
    new Set([...COMMON_ROLE_SUGGESTIONS, ...ws.teamMembers.map(m => String(m.role || '').trim()).filter(Boolean)])
  );

  const baseActiveShifts = ws.shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const monthWorkShifts = baseActiveShifts.filter(s => !isAbsenceShift(s));
  const monthAbsenceShifts = baseActiveShifts.filter(s => isAbsenceShift(s));
  const monthShiftSelId = selectedMonthShift?.teamId === team.id ? selectedMonthShift.shiftTypeId : null;

  const monthDays: Array<{
    weekStart: string;
    weekId: string;
    weekLabel: string;
    dayIndex: number;
    dayNumber: number;
    iso: string;
    shortDay: string;
    fullDay: string;
    monthShort: string;
    inMonth: boolean;
    isWeekend: boolean;
    isWeekStartBoundary: boolean;
    shiftMap: Map<string, ShiftType>;
  }> = [];

  monthRows.forEach(row => {
    const sched = ws.schedules.find(s => s.id === row.weekId);
    const wShifts = applyOverrides(baseActiveShifts, sched?.shiftOverrides);
    const wShiftMap = new Map(wShifts.map(s => [s.id, s]));
    row.dates.forEach(d => {
      const mShort = MONTHS[parseIsoDate(d.iso).getMonth()] || '';
      monthDays.push({
        weekStart: row.weekStart,
        weekId: row.weekId,
        weekLabel: row.label,
        dayIndex: d.dayIndex,
        dayNumber: d.dayNumber,
        iso: d.iso,
        shortDay: DAYS[d.dayIndex].short.slice(0, 2),
        fullDay: DAYS[d.dayIndex].full,
        monthShort: mShort,
        inMonth: d.inMonth,
        isWeekend: d.dayIndex === 5 || d.dayIndex === 6,
        isWeekStartBoundary: d.dayIndex === 0 && monthDays.length > 0,
        shiftMap: wShiftMap,
      });
    });
  });

  const inMonthDaysList = monthDays.filter(d => d.inMonth);
  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (inMonthDaysList.length === 0) return;
    setMobileDayIso(prev => {
      if (prev && inMonthDaysList.some(d => d.iso === prev)) return prev;
      if (inMonthDaysList.some(d => d.iso === todayIso)) return todayIso;
      return inMonthDaysList[0].iso;
    });
  }, [monthLabel, inMonthDaysList.length]);

  useEffect(() => {
    if (filteredMembers.length === 0) return;
    setMobilePersonId(prev =>
      prev && filteredMembers.some(m => m.id === prev) ? prev : filteredMembers[0].id
    );
  }, [filteredMembers]);

  useEffect(() => {
    if (!mobileDayIso || !mobileDayStripRef.current) return;
    const el = mobileDayStripRef.current.querySelector(`[data-mday-iso="${mobileDayIso}"]`) as HTMLElement | null;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [mobileDayIso, mobileView]);

  const activeMobileDay = inMonthDaysList.find(d => d.iso === mobileDayIso) || inMonthDaysList[0];
  const activeMobileDayIdx = activeMobileDay ? inMonthDaysList.findIndex(d => d.iso === activeMobileDay.iso) : -1;
  const activeMobilePerson = filteredMembers.find(m => m.id === mobilePersonId) || filteredMembers[0];

  const memberById = new Map(activeMembers.map(m => [m.id, m]));

  const totalGrossFte = Math.round(activeMembers.reduce((acc, m) => acc + getMemberFteWeight(m), 0) * 100) / 100;
  const hasReducedMember = activeMembers.some(m => getMemberFteWeight(m) < 1);
  const reducedMembersTooltip = activeMembers
    .filter(m => getMemberFteWeight(m) < 1)
    .map(m => `${m.name} (${String(getMemberFteWeight(m)).replace('.', ',')} · 32 h/sem)`)
    .join(', ');

  const formatHeadcount = (n: number) => {
    const rounded = Math.round(Number(n || 0) * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
  };

  const computeDailyKpis = (d: (typeof monthDays)[number]) => {
    const wEntries = (teamMonthEntries[d.weekId] || []).filter(e => e.dayIndex === d.dayIndex);
    let bajaMedica = 0;
    let descanso = 0;
    let liberados = 0;
    let vacaciones = 0;
    let salidaFdOrErteFte = 0;
    let responsables = 0;
    let manana = 0;
    let guardiaManana = 0;
    let tarde = 0;
    let piscinaManana = 0;
    let piscinaTarde = 0;
    let activeWorkers = 0;

    wEntries.forEach(e => {
      const sh = d.shiftMap.get(e.shiftTypeId);
      const member = memberById.get(e.memberId);
      if (!sh || !member) return;
      const code = normalizeCodeKey(sh.code);

      if (isAbsenceShift(sh)) {
        if (code === 'IT' || code === 'ENF' || code === 'BE' || sh.id === 'estado_enfermo') bajaMedica += 1;
        else if (code === 'D' || code === 'L' || sh.id === 'estado_libre') descanso += 1;
        else if (code === 'LS') liberados += 1;
        else if (code === 'V' || code === 'VAC' || sh.id === 'estado_vacaciones') vacaciones += 1;
        else if (code === 'SFD' || code === 'SDF' || code === 'ERT') {
          salidaFdOrErteFte += getMemberFteWeight(member);
        }
        return;
      }

      if (isPiscineroMember(member) || isPiscinaShift(sh)) {
        if (code === 'MT' || code === 'T' || sh.id === 'turno_piscina_mt' || sh.id === 'turno_piscina_t') {
          piscinaTarde += 1;
        } else {
          piscinaManana += 1;
        }
        return;
      }

      const roleNorm = String(member.role || '').toLowerCase();
      if (roleNorm.includes('responsable') || roleNorm.includes('encargad')) {
        responsables += 1;
        return;
      }

      activeWorkers += 1;
      if (code === 'G' || code === 'M81' || code === 'M82') guardiaManana += 1;
      else if (code === 'T' || code === 'T81' || code === 'T82') tarde += 1;
      else if (code === 'M') manana += 1;
    });

    const plantillaBruta = Math.max(0, Math.round((totalGrossFte - salidaFdOrErteFte) * 100) / 100);
    return {
      bajaMedica,
      descanso,
      liberados,
      vacaciones,
      responsables,
      manana,
      guardiaManana,
      tarde,
      piscinaManana,
      piscinaTarde,
      plantillaBruta,
      activeWorkers,
    };
  };

  const dailyKpis = monthDays.map(computeDailyKpis);
  const inMonthIndices = monthDays.map((d, idx) => (d.inMonth ? idx : -1)).filter(idx => idx >= 0);
  const avgBruta = inMonthIndices.length
    ? (inMonthIndices.reduce((acc, idx) => acc + dailyKpis[idx].plantillaBruta, 0) / inMonthIndices.length)
        .toFixed(1)
        .replace('.', ',')
    : '0';
  const avgActiva = inMonthIndices.length
    ? (inMonthIndices.reduce((acc, idx) => acc + dailyKpis[idx].activeWorkers, 0) / inMonthIndices.length)
        .toFixed(1)
        .replace('.', ',')
    : '0';

  const summaryRowsConfig: Array<{
    key: keyof ReturnType<typeof computeDailyKpis>;
    label: string;
    emphasis?: boolean;
    rowTint?: string;
    highlightColor?: string;
    avgText?: string;
  }> = [
    { key: 'bajaMedica', label: 'Baja médica (IT/BE)', highlightColor: 'text-rose-700' },
    { key: 'descanso', label: 'Descanso (D/L)', highlightColor: 'text-rose-700' },
    { key: 'liberados', label: 'Liberados (LS)', highlightColor: 'text-purple-700' },
    { key: 'vacaciones', label: 'Vacaciones (V)', highlightColor: 'text-[#006356]' },
    { key: 'responsables', label: 'Responsables SSTT' },
    { key: 'manana', label: 'Turno Mañana SSTT (M)' },
    { key: 'guardiaManana', label: 'Turno de Mañana Guardia (G/M81-82)', rowTint: 'bg-[#e6eef6]' },
    { key: 'tarde', label: 'Turno de Tarde Guardia (T/T81-82)', rowTint: 'bg-[#e6eef6]' },
    { key: 'piscinaManana', label: 'Piscina Mañana (M/M6)', highlightColor: 'text-cyan-800' },
    { key: 'piscinaTarde', label: 'Piscina Tarde / MT (MT/T)', highlightColor: 'text-cyan-800' },
    { key: 'plantillaBruta', label: 'Plantilla bruta', emphasis: true, avgText: avgBruta },
    { key: 'activeWorkers', label: 'Plantilla activa SSTT', emphasis: true, avgText: avgActiva },
  ];

  const extraColsCount = showSsttSummary ? 9 : 3;

  return (
    <section className="space-y-3">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="font-hotel-brand text-[12px] tracking-wide text-[#946800]">
            <span className="text-[#006356]">Hotel Hacienda del Mar</span> · Meliá Collection · Departamento SSTT
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono-tabular text-[#6e8f89]">#{teamIndex + 1}</span>
            <h2 className="text-base font-bold text-slate-900">
              {team.name} · {monthLabel}
            </h2>
            {!readOnly && (
              <button
                type="button"
                onClick={onOpenRenameTeam}
                title="Editar nombre del equipo"
                className="px-2 py-0.5 text-[11px] border border-[#d8e1de] rounded-md text-slate-600 hover:text-[#006356] hover:bg-[#edf3f1] cursor-pointer"
              >
                Editar nombre
              </button>
            )}
            <span className="text-xs text-slate-500">
              ·{' '}
              {roleFilter === 'all'
                ? `${activeMembers.length} personas`
                : `Mostrando ${filteredMembers.length} de ${activeMembers.length} personas`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {hasBothGroups && (
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[#edf3f1] border border-[#006356]/25"
              role="group"
              aria-label="Filtrar grupo visible"
            >
              <button
                type="button"
                onClick={() => onChangeRoleFilter('all')}
                className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  roleFilter === 'all'
                    ? 'bg-[#006356] text-white shadow-xs'
                    : 'text-[#004d43] hover:bg-white/80'
                }`}
              >
                SSTT + Piscina ({activeMembers.length})
              </button>
              <button
                type="button"
                onClick={() => onChangeRoleFilter('__sstt__')}
                className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  roleFilter === '__sstt__'
                    ? 'bg-[#006356] text-white shadow-xs'
                    : 'text-[#004d43] hover:bg-white/80'
                }`}
              >
                Solo SSTT ({ssttMembersCount})
              </button>
              <button
                type="button"
                onClick={() => onChangeRoleFilter('__piscina__')}
                className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  roleFilter === '__piscina__'
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'text-sky-900 hover:bg-white/80'
                }`}
              >
                Solo Piscina ({piscinaMembersCount})
              </button>
            </div>
          )}
          {distinctRoles.length > 0 && (
            <select
              value={roleFilter}
              onChange={e => onChangeRoleFilter(e.target.value || 'all')}
              className="border border-[#d8e1de] rounded-lg px-2 py-1 text-xs bg-white text-slate-700"
            >
              <option value="all">Todos los cargos</option>
              {hasBothGroups && (
                <>
                  <option value="__sstt__">Solo SSTT ({ssttMembersCount})</option>
                  <option value="__piscina__">Solo Piscina ({piscinaMembersCount})</option>
                </>
              )}
              {distinctRoles.map(r => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              {hasUnassignedRole && <option value="__none__">Sin cargo</option>}
            </select>
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={onOpenPlanMonth}
                className="px-3 py-1 rounded-lg bg-[#006356] text-white hover:bg-[#004d43] font-semibold shadow-xs cursor-pointer"
              >
                Planificar / Copiar mes
              </button>
              <button
                type="button"
                onClick={onOpenImportExcel}
                className="px-2.5 py-1 border border-[#006356]/40 bg-[#edf3f1] text-[#004d43] rounded-lg hover:bg-[#dfebe7] font-semibold cursor-pointer"
              >
                Importar Excel
              </button>
              <button
                type="button"
                onClick={() => onOpenAssignMemberMonth()}
                title="Asignar un mismo turno o estado (baja, SFD, vacaciones...) a todo el mes de un trabajador"
                className="px-2.5 py-1 border border-[#006356]/40 bg-[#edf3f1] text-[#004d43] rounded-lg hover:bg-[#dfebe7] font-semibold cursor-pointer"
              >
                Turno mes persona
              </button>
              <button
                type="button"
                disabled={loadingJan2027}
                onClick={async () => {
                  setLoadingJan2027(true);
                  try {
                    await onLoadJanuary2027();
                  } finally {
                    setLoadingJan2027(false);
                  }
                }}
                className="px-2.5 py-1 border border-[#c59316]/50 bg-[#fef9e7] text-[#7c5800] rounded-lg hover:bg-[#fcf2ce] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {loadingJan2027 ? 'Cargando Ene 2027...' : 'Cargar Ene 2027'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowSsttSummary(v => !v)}
            className={`px-2.5 py-1 border rounded-lg font-medium cursor-pointer ${
              showSsttSummary
                ? 'border-[#006356]/40 bg-[#edf3f1] text-[#004d43]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showSsttSummary ? 'Resumen SSTT activo' : 'Ver resumen SSTT'}
          </button>
          <button
            type="button"
            onClick={onOpenTeamStats}
            className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 font-medium text-slate-700 cursor-pointer"
          >
            Conteo por persona
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={onOpenClearModal}
              className="px-2.5 py-1 border border-rose-200 bg-rose-50/70 rounded-lg hover:bg-rose-100 font-medium text-rose-700 cursor-pointer"
            >
              Vaciar mes
            </button>
          )}
        </div>
      </div>

      {roleFilter !== 'all' && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="text-amber-950 font-medium">
            Vista filtrada: solo ves <strong>«{activeFilterLabel}»</strong> ({filteredMembers.length} de {activeMembers.length} personas).
          </div>
          <button
            type="button"
            onClick={() => onChangeRoleFilter('all')}
            className="px-3.5 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-bold shadow-xs cursor-pointer shrink-0"
          >
            {hasBothGroups ? 'Ver SSTT + Piscina al completo' : 'Mostrar todo el equipo'}
          </button>
        </div>
      )}

      <div className="bg-white border border-[#d8e1de] rounded-xl px-4 py-2.5 flex items-center gap-2 overflow-x-auto text-[11px]">
        <span className="text-slate-500 font-medium whitespace-nowrap">Ir a semana:</span>
        {monthRows.map(r => (
          <button
            key={r.weekStart}
            type="button"
            onClick={() => onOpenWeek(r.weekStart)}
            className="px-2.5 py-1 rounded-md border border-[#d8e1de] bg-[#f6f8f7] hover:bg-[#edf3f1] hover:border-[#006356]/45 text-slate-700 whitespace-nowrap font-medium cursor-pointer"
          >
            {r.shortRange} ↗
          </button>
        ))}
      </div>

      <div className={readOnly ? 'hidden' : 'bg-white border border-[#d8e1de] rounded-xl p-4 space-y-3'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900">
            Diminutivos rápidos para asignar en el mes
          </div>
          <form
            onSubmit={e => {
              e.preventDefault();
              if (!qName.trim()) return;
              onQuickAddMember(qName.trim(), qRole.trim());
              setQName('');
              setQRole('');
            }}
            className="flex flex-wrap gap-1.5"
          >
            <input
              type="text"
              value={qName}
              onChange={e => setQName(e.target.value)}
              placeholder="+ Añadir persona..."
              className="w-36 rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
            />
            <input
              type="text"
              list={`cargos-dl-${team.id}`}
              value={qRole}
              onChange={e => setQRole(e.target.value)}
              placeholder="Cargo (opc.)"
              className="w-32 rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
            />
            <datalist id={`cargos-dl-${team.id}`}>
              {roleSuggestions.map(r => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <button
              type="submit"
              className="px-2.5 py-1 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white text-xs font-medium cursor-pointer"
            >
              +
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {monthWorkShifts.map(sh => {
            const isSel = monthShiftSelId === sh.id;
            const vis = getShiftVisualStyle(sh);
            return (
              <button
                key={sh.id}
                type="button"
                onClick={() => onSelectMonthShift(isSel ? null : sh.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-transform ${
                  isSel ? 'ring-2 ring-[#006356] shadow-sm scale-[1.02]' : 'hover:opacity-95'
                }`}
                style={{
                  backgroundColor: vis.bg,
                  borderColor: isSel ? '#004d43' : vis.border,
                  color: vis.text,
                }}
              >
                <span className="font-mono-tabular font-bold">
                  {sh.code}
                </span>
                <span>{sh.name}</span>
                <span className="font-mono-tabular text-[10px]" style={{ color: vis.subText }}>
                  {sh.startTime.slice(0, 2)}–{sh.endTime.slice(0, 2)}
                </span>
              </button>
            );
          })}
          {monthAbsenceShifts.map(sh => {
            const isSel = monthShiftSelId === sh.id;
            const vis = getShiftVisualStyle(sh);
            return (
              <button
                key={sh.id}
                type="button"
                onClick={() => onSelectMonthShift(isSel ? null : sh.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-transform ${
                  isSel ? 'ring-2 ring-[#006356] shadow-sm scale-[1.02]' : 'hover:opacity-95'
                }`}
                style={{
                  backgroundColor: vis.bg,
                  borderColor: isSel ? '#004d43' : vis.border,
                  color: vis.text,
                }}
              >
                <span className="font-mono-tabular font-bold">
                  {sh.code}
                </span>
                <span>{sh.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onSelectMonthShift(monthShiftSelId === '__ERASER__' ? null : '__ERASER__')}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              monthShiftSelId === '__ERASER__'
                ? 'border-rose-500 bg-rose-50 text-rose-800'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Quitar
          </button>
        </div>
      </div>

      <div className="md:hidden grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setMobileView('day')}
          className={`min-h-[38px] rounded-lg cursor-pointer ${
            mobileView === 'day' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          Por día
        </button>
        <button
          type="button"
          onClick={() => setMobileView('person')}
          className={`min-h-[38px] rounded-lg cursor-pointer ${
            mobileView === 'person' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          Persona
        </button>
        <button
          type="button"
          onClick={() => setMobileView('table')}
          className={`min-h-[38px] rounded-lg cursor-pointer ${
            mobileView === 'table' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          Tabla
        </button>
      </div>

      {mobileView === 'day' && activeMobileDay && (
        <div className="md:hidden space-y-2.5">
          <div className="bg-white border border-[#d8e1de] rounded-xl p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                disabled={activeMobileDayIdx <= 0}
                onClick={() => setMobileDayIso(inMonthDaysList[activeMobileDayIdx - 1].iso)}
                className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 bg-slate-50 font-bold disabled:opacity-35 cursor-pointer"
              >
                ‹
              </button>
              <div className="text-center">
                <div className="text-sm font-bold text-slate-900">
                  {activeMobileDay.fullDay} {activeMobileDay.dayNumber}
                </div>
                <div className="text-[11px] text-slate-500">{monthLabel}</div>
              </div>
              <button
                type="button"
                disabled={activeMobileDayIdx < 0 || activeMobileDayIdx >= inMonthDaysList.length - 1}
                onClick={() => setMobileDayIso(inMonthDaysList[activeMobileDayIdx + 1].iso)}
                className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 bg-slate-50 font-bold disabled:opacity-35 cursor-pointer"
              >
                ›
              </button>
            </div>

            <div ref={mobileDayStripRef} className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {inMonthDaysList.map(d => {
                const active = d.iso === activeMobileDay.iso;
                const isToday = d.iso === todayIso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    data-mday-iso={d.iso}
                    onClick={() => setMobileDayIso(d.iso)}
                    className={`min-w-[44px] min-h-[52px] px-1.5 py-1 rounded-xl border flex flex-col items-center justify-center shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#006356] border-[#006356] text-white'
                        : isToday
                        ? 'bg-[#edf3f1] border-[#006356]/50 text-[#004d43]'
                        : d.isWeekend
                        ? 'bg-slate-100 border-slate-200 text-slate-700'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="text-[10px] font-medium opacity-80">{d.shortDay}</span>
                    <span className="text-sm font-mono-tabular font-bold leading-tight">{d.dayNumber}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-[#d8e1de] rounded-xl divide-y divide-slate-100 overflow-hidden">
            {filteredMembers.map(member => {
              const cellEntries = (teamMonthEntries[activeMobileDay.weekId] || []).filter(
                e => e.memberId === member.id && e.dayIndex === activeMobileDay.dayIndex
              );
              const isPiscinero = isPiscineroMember(member);
              const isLeader = isLeaderMember(member);
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    if (readOnly) {
                      onOpenMemberStats(member.id);
                      return;
                    }
                    if (monthShiftSelId) {
                      if (monthShiftSelId === '__ERASER__') {
                        cellEntries.forEach(item => onDeleteEntryFromWeek(activeMobileDay.weekId, item.id));
                      } else {
                        onSetMemberDayInWeek(
                          activeMobileDay.weekStart,
                          activeMobileDay.weekLabel,
                          activeMobileDay.dayIndex,
                          monthShiftSelId,
                          member
                        );
                      }
                    } else {
                      onOpenMonthPicker({
                        teamId: team.id,
                        memberId: member.id,
                        weekStart: activeMobileDay.weekStart,
                        weekId: activeMobileDay.weekId,
                        weekLabel: activeMobileDay.weekLabel,
                        dayIndex: activeMobileDay.dayIndex,
                        dayNumber: activeMobileDay.dayNumber,
                        fullDay: activeMobileDay.fullDay,
                        monthShort: activeMobileDay.monthShort,
                      });
                    }
                  }}
                  className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left min-h-[62px] cursor-pointer ${
                    isLeader
                      ? 'bg-[#fef3c7]/75 border-l-4 border-l-[#c59316] border-y border-y-[#c59316]/50 hover:bg-[#fde68a]/65'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-sm font-bold truncate ${
                          isLeader
                            ? 'text-[#451a03]'
                            : isPiscinero
                            ? 'text-sky-800 italic'
                            : 'text-slate-900'
                        }`}
                      >
                        {member.name}
                      </span>
                    </div>
                    {member.role && (
                      <div className={`text-[11px] truncate ${isLeader ? 'text-[#78350f]' : 'text-slate-500'}`}>
                        {member.role}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {cellEntries.length === 0 ? (
                      <span className="px-3 py-2 rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
                        {readOnly ? 'Sin turno' : '+ Asignar'}
                      </span>
                    ) : (
                      cellEntries.map(e => {
                        const sh = activeMobileDay.shiftMap.get(e.shiftTypeId);
                        const vis = getShiftVisualStyle(sh);
                        const isAbs = sh ? isAbsenceShift(sh) : false;
                        const extraH = Math.max(0, Number(e.extraHours || 0));
                        const compH = Math.max(0, Number(e.compensatedHours || 0));
                        return (
                          <div key={e.id} className="flex flex-col items-end gap-0.5">
                            <div
                              className="rounded-xl border px-3 py-1.5 text-center min-w-[96px]"
                              style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                            >
                              <div className="text-sm font-bold font-mono-tabular leading-tight">
                                {sh ? sh.code : '?'}
                              </div>
                              {sh && !isAbs && (
                                <div
                                  className="text-[11px] font-mono-tabular font-medium leading-tight mt-0.5"
                                  style={{ color: vis.subText }}
                                >
                                  {sh.startTime}–{sh.endTime}
                                </div>
                              )}
                            </div>
                            {(extraH > 0 || compH > 0 || (e.note || '').trim()) && (
                              <span className="text-[10px] font-medium max-w-[160px] truncate flex items-center gap-1">
                                {extraH > 0 && (
                                  <span className="text-[#7c5800] font-semibold">
                                    +{formatHoursLabel(extraH)} ext.
                                  </span>
                                )}
                                {compH > 0 && (
                                  <span className="text-rose-700 font-semibold">
                                    −{formatHoursLabel(compH)} P
                                  </span>
                                )}
                                {(e.note || '').trim() && (
                                  <span className="text-slate-500">{(e.note || '').trim()}</span>
                                )}
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mobileView === 'person' && activeMobilePerson && (
        <div className="md:hidden space-y-2.5">
          <div className="bg-white border border-[#d8e1de] rounded-xl p-3 space-y-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-slate-500 font-medium">Ver calendario de:</span>
              <select
                value={activeMobilePerson.id}
                onChange={e => setMobilePersonId(e.target.value)}
                className="min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl bg-white text-sm font-bold text-slate-900"
              >
                {filteredMembers.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}{m.role ? ` · ${m.role}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onOpenAssignMemberMonth(activeMobilePerson.id)}
                  className="flex-1 min-w-[140px] min-h-[38px] px-3 py-1.5 rounded-lg border border-[#006356]/40 bg-[#edf3f1] text-[#004d43] text-xs font-semibold hover:bg-[#dfebe7] cursor-pointer"
                >
                  Turno / baja todo el mes
                </button>
              )}
              {onOpenShareMember && (
                <button
                  type="button"
                  onClick={() => onOpenShareMember(activeMobilePerson.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#006356] text-white text-xs font-semibold hover:bg-[#004d43] cursor-pointer"
                >
                  Compartir turno
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#d8e1de] rounded-xl p-2.5 space-y-2">
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-500">
              {DAYS.map(d => (
                <div key={d.short} className="py-1">{d.short.slice(0, 2)}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {inMonthDaysList.length > 0 &&
                Array.from({ length: inMonthDaysList[0].dayIndex }).map((_, i) => (
                  <div key={`mb-${i}`} className="min-h-[58px] rounded-lg bg-slate-50/50" />
                ))}
              {inMonthDaysList.map(d => {
                const cellEntries = (teamMonthEntries[d.weekId] || []).filter(
                  e => e.memberId === activeMobilePerson.id && e.dayIndex === d.dayIndex
                );
                const firstEntry = cellEntries[0];
                const sh = firstEntry ? d.shiftMap.get(firstEntry.shiftTypeId) : undefined;
                const vis = sh ? getShiftVisualStyle(sh) : null;
                const isToday = d.iso === todayIso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => {
                      if (readOnly) return;
                      if (monthShiftSelId) {
                        if (monthShiftSelId === '__ERASER__') {
                          cellEntries.forEach(item => onDeleteEntryFromWeek(d.weekId, item.id));
                        } else {
                          onSetMemberDayInWeek(d.weekStart, d.weekLabel, d.dayIndex, monthShiftSelId, activeMobilePerson);
                        }
                      } else {
                        onOpenMonthPicker({
                          teamId: team.id,
                          memberId: activeMobilePerson.id,
                          weekStart: d.weekStart,
                          weekId: d.weekId,
                          weekLabel: d.weekLabel,
                          dayIndex: d.dayIndex,
                          dayNumber: d.dayNumber,
                          fullDay: d.fullDay,
                          monthShort: d.monthShort,
                        });
                      }
                    }}
                    className={`min-h-[58px] rounded-lg border p-1 flex flex-col justify-between text-left cursor-pointer ${
                      isToday
                        ? 'border-[#c59316] bg-[#fef9e7]/40'
                        : d.isWeekend
                        ? 'bg-slate-50/90 border-slate-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <span className="text-[11px] font-mono-tabular font-bold text-slate-800 leading-none">
                      {d.dayNumber}
                    </span>
                    {sh && vis ? (
                      <div
                        className="w-full rounded-md border px-0.5 py-1 text-center"
                        style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                      >
                        <div className="text-[11px] font-bold font-mono-tabular leading-none">
                          {sh.code}
                        </div>
                        {!isAbsenceShift(sh) && (
                          <div
                            className="text-[8.5px] font-mono-tabular leading-tight mt-0.5 tracking-tight"
                            style={{ color: vis.subText }}
                          >
                            {sh.startTime.endsWith(':00') && sh.endTime.endsWith(':00')
                              ? `${sh.startTime.slice(0, 2)}–${sh.endTime.slice(0, 2)}`
                              : `${sh.startTime.slice(0, 5)}`}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-300 text-center py-1">—</div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className={mobileView === 'table' ? 'block' : 'hidden md:block'}>
      <ZoomableGridWrapper minWidth={showSsttSummary ? 1360 : 1120}>
        <table className={`w-full ${showSsttSummary ? 'min-w-[1360px]' : 'min-w-[1120px]'} border-collapse`}>
          <thead>
            <tr className="border-b border-[#b9ccc7] bg-[#006356] text-[11px] font-semibold text-white">
              <th className="sticky left-0 z-20 bg-[#006356] w-48 min-w-[180px] text-left px-3 py-2.5 border-r border-[#027868]">
                <div className="flex items-center justify-between gap-1">
                  <span>Persona</span>
                  {!readOnly && filteredMembers.length > 1 && (
                    <button
                      type="button"
                      onClick={onToggleSortMode}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                        sortMode
                          ? 'bg-[#c59316] text-white border-[#c59316]'
                          : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                      }`}
                    >
                      {sortMode ? 'Listo' : 'Ordenar'}
                    </button>
                  )}
                </div>
              </th>
              {monthDays.map(d => (
                <th
                  key={d.iso}
                  title={`${d.fullDay} ${d.dayNumber} ${d.monthShort}${!d.inMonth ? ' (otro mes)' : ''}`}
                  className={`px-1 py-2 text-center border-r border-[#027868] min-w-[30px] ${
                    d.isWeekStartBoundary ? 'border-l-2 border-l-[#c59316]/70' : ''
                  } ${
                    !d.inMonth
                      ? 'bg-[#004d43]/90 text-emerald-100/50'
                      : d.isWeekend
                      ? 'bg-[#004d43] text-[#f4d26a]'
                      : ''
                  }`}
                >
                  <div className="text-[10px] font-normal opacity-80">{d.shortDay}</div>
                  <div className={`font-mono-tabular font-bold ${d.inMonth ? '' : 'opacity-55'}`}>
                    {d.dayNumber}
                  </div>
                  {!d.inMonth && (
                    <div className="text-[8px] font-normal opacity-75 leading-none mt-0.5">{d.monthShort}</div>
                  )}
                </th>
              ))}
              {showSsttSummary ? (
                <>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#004d43]" title="Turnos de tarde">T</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#004d43]" title="Turnos de noche">N</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#004d43]" title="Horas nocturnas en el mes">Noct.</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#946800]" title="Horas extra anotadas en los turnos del mes (×1,75 en Contabilidad)">H.Ext.</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#7c9c96]" title="Bolsa anual de vacaciones (50 fijo / 42 fijo discontinuo · aparte 1 día AP)">Bolsa</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#7c9c96]" title="Vacaciones usadas en el mes">Vac.</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#7c9c96]" title="Vacaciones restantes">Rest.</th>
                  <th className="px-2 py-2 text-center border-r border-[#027868] bg-[#004d43]" title="Asuntos propios (AP) — aparte de P (permiso por comp. H.E.)">AP</th>
                  <th className="px-2 py-2 text-center bg-[#004d43]" title="Ausencia injustificada">AI</th>
                </>
              ) : (
                <>
                  <th className="w-14 px-2 py-2.5 text-center border-r border-[#027868] bg-[#004d43]">Trab.</th>
                  <th className="w-16 px-2 py-2.5 text-center border-r border-[#027868] bg-[#004d43]">Noct.</th>
                  <th className="w-16 px-2 py-2.5 text-center bg-[#946800]" title="Horas extra anotadas en el mes (×1,75 en Contabilidad)">H.Ext.</th>
                </>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200">
            {filteredMembers.length === 0 ? (
              <tr>
                <td colSpan={monthDays.length + 1 + extraColsCount} className="px-4 py-8 text-center text-xs text-slate-500">
                  {activeMembers.length === 0
                    ? 'No hay personas activas en este equipo. Añade un nombre arriba.'
                    : 'Ninguna persona coincide con el cargo seleccionado.'}
                </td>
              </tr>
            ) : (
              filteredMembers.map((member, mIdx) => {
                let workCount = 0;
                let nightHours = 0;
                let extraHours = 0;
                let tardeCount = 0;
                let nocheCount = 0;
                let vacCount = 0;
                let apCount = 0;
                let aiCount = 0;
                const isResponsable = isLeaderMember(member);

                const dayCells = monthDays.map(d => {
                  const wEntries = teamMonthEntries[d.weekId] || [];
                  const cellEntries = wEntries.filter(e => e.memberId === member.id && e.dayIndex === d.dayIndex);
                  if (d.inMonth) {
                    cellEntries.forEach(e => {
                      extraHours += Math.max(0, Number(e.extraHours || 0));
                      const sh = d.shiftMap.get(e.shiftTypeId);
                      if (!sh) return;
                      const code = normalizeCodeKey(sh.code);
                      if (!isAbsenceShift(sh)) {
                        workCount += 1;
                        if (code === 'T' || code === 'T81' || code === 'T82') tardeCount += 1;
                        if (code === 'N') nocheCount += 1;
                      } else {
                        if (code === 'V' || code === 'VAC' || sh.id === 'estado_vacaciones') vacCount += 1;
                        if (isApShift(sh)) apCount += 1;
                        if (code === 'AI' || sh.id === 'estado_ai') aiCount += 1;
                      }
                      nightHours += computeShiftNightHours(sh, member);
                    });
                  }

                  return (
                    <td
                      key={d.iso}
                      onClick={() => {
                        if (readOnly) return;
                        if (monthShiftSelId) {
                          if (monthShiftSelId === '__ERASER__') {
                            cellEntries.forEach(item => onDeleteEntryFromWeek(d.weekId, item.id));
                          } else {
                            onSetMemberDayInWeek(d.weekStart, d.weekLabel, d.dayIndex, monthShiftSelId, member);
                          }
                        } else {
                          onOpenMonthPicker({
                            teamId: team.id,
                            memberId: member.id,
                            weekStart: d.weekStart,
                            weekId: d.weekId,
                            weekLabel: d.weekLabel,
                            dayIndex: d.dayIndex,
                            dayNumber: d.dayNumber,
                            fullDay: d.fullDay,
                            monthShort: d.monthShort,
                          });
                        }
                      }}
                      className={`p-0.5 text-center align-middle ${
                        isResponsable ? 'border-r border-[#c59316]/30' : 'border-r border-slate-200'
                      } ${readOnly ? '' : 'cursor-pointer hover:bg-[#edf3f1]/60'} ${
                        d.isWeekStartBoundary ? 'border-l-2 border-l-[#b9ccc7]' : ''
                      } ${
                        isResponsable
                          ? !d.inMonth
                            ? 'bg-[#fde68a]/40'
                            : d.isWeekend
                            ? 'bg-[#fde68a]/50'
                            : ''
                          : !d.inMonth
                          ? 'bg-slate-100/60'
                          : d.isWeekend
                          ? 'bg-slate-50/70'
                          : ''
                      }`}
                    >
                      {cellEntries.length === 0 ? (
                        <div
                          className={`h-7 flex items-center justify-center text-[11px] ${
                            monthShiftSelId && monthShiftSelId !== '__ERASER__' ? 'text-[#006356]' : 'text-slate-300'
                          }`}
                        >
                          {monthShiftSelId && monthShiftSelId !== '__ERASER__' ? '+' : '·'}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-0.5 items-center">
                          {cellEntries.map(e => {
                            const sh = d.shiftMap.get(e.shiftTypeId);
                            const code = sh ? sh.code : '?';
                            const vis = getShiftVisualStyle(sh);
                            const extraH = Math.max(0, Number(e.extraHours || 0));
                            const compH = Math.max(0, Number(e.compensatedHours || 0));
                            const hasNote = Boolean((e.note || '').trim());
                            const cellTooltip = [
                              sh ? sh.name : '',
                              extraH > 0 ? `+${formatHoursLabel(extraH)} extra` : '',
                              compH > 0 ? `−${formatHoursLabel(compH)} P (comp. H.E.)` : '',
                              hasNote ? `Nota: ${e.note}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            return (
                              <div key={e.id} className="flex flex-col items-center w-full">
                                <div
                                  title={cellTooltip}
                                  className="inline-flex items-center justify-center gap-0.5 px-1 py-0.5 rounded border text-[10px] font-mono-tabular font-bold w-full"
                                  style={{
                                    backgroundColor: vis.bg,
                                    borderColor: vis.border,
                                    color: vis.text,
                                  }}
                                >
                                  <span className="truncate">{code}</span>
                                  <button
                                    type="button"
                                    onClick={ce => {
                                      ce.stopPropagation();
                                      onDeleteEntryFromWeek(d.weekId, e.id);
                                    }}
                                    className="opacity-60 hover:opacity-100 leading-none cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </div>
                                {extraH > 0 && (
                                  <span
                                    title={cellTooltip}
                                    className="mt-0.5 px-0.5 rounded bg-[#fef9e7] border border-[#c59316]/60 text-[#7c5800] text-[8.5px] font-mono-tabular font-bold leading-tight w-full text-center truncate"
                                  >
                                    +{formatHoursLabel(extraH).replace(' h', 'h')}
                                  </span>
                                )}
                                {compH > 0 && (
                                  <span
                                    title={cellTooltip}
                                    className="mt-0.5 px-0.5 rounded bg-rose-50 border border-rose-300 text-rose-700 text-[8.5px] font-mono-tabular font-bold leading-tight w-full text-center truncate"
                                  >
                                    −{formatHoursLabel(compH).replace(' h', 'h')} P
                                  </span>
                                )}
                                {extraH === 0 && compH === 0 && hasNote && (
                                  <span
                                    title={`Nota: ${e.note}`}
                                    className="text-[8.5px] text-[#7c5800] leading-none mt-0.5"
                                  >
                                    ✎
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                });

                const bolsaVac = resolveMemberVacationAllowance(member);
                const vacRest = Math.max(0, bolsaVac - vacCount);
                const isPiscinero = isPiscineroMember(member);
                const showPoolHeader =
                  roleFilter === 'all' &&
                  !sortMode &&
                  isPiscinero &&
                  mIdx > 0 &&
                  !isPiscineroMember(filteredMembers[mIdx - 1]);

                return (
                  <React.Fragment key={member.id}>
                    {showPoolHeader && (
                      <tr className="bg-cyan-50/75 border-t-2 border-cyan-200">
                        <td
                          colSpan={monthDays.length + 1 + extraColsCount}
                          className="sticky left-0 z-10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-900"
                        >
                          Servicio Piscina
                        </td>
                      </tr>
                    )}
                    <tr
                      className={`${
                        isResponsable
                          ? 'bg-[#fef3c7]/80 hover:bg-[#fde68a]/65 border-y-2 border-[#c59316]/75'
                          : isPiscinero
                          ? 'bg-cyan-50/15 hover:bg-[#edf3f1]/45'
                          : 'hover:bg-[#edf3f1]/45'
                      }`}
                    >
                    <td
                      className={`sticky left-0 z-10 px-3 py-2 text-left ${
                        isResponsable
                          ? 'bg-[#fef3c7] border-l-4 border-l-[#c59316] border-r border-r-[#c59316]/45'
                          : isPiscinero
                          ? 'bg-cyan-50/60 border-r border-slate-200'
                          : 'bg-[#f6f8f7] border-r border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        {sortMode && (
                          <div className="flex flex-col gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={mIdx === 0}
                              onClick={() => onMoveMemberOrder(member.id, -1, true)}
                              className="px-1 py-0.5 text-[9px] leading-none rounded border border-slate-200 bg-white hover:bg-[#edf3f1] disabled:opacity-30 cursor-pointer"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              disabled={mIdx === filteredMembers.length - 1}
                              onClick={() => onMoveMemberOrder(member.id, 1, true)}
                              className="px-1 py-0.5 text-[9px] leading-none rounded border border-slate-200 bg-white hover:bg-[#edf3f1] disabled:opacity-30 cursor-pointer"
                            >
                              ▼
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenMemberStats(member.id)}
                          className="min-w-0 flex-1 text-left group cursor-pointer"
                        >
                          <div
                            className={`text-xs font-semibold group-hover:text-[#006356] truncate ${
                              isResponsable
                                ? 'text-[#451a03] font-bold'
                                : isPiscinero
                                ? 'text-sky-800 italic'
                                : 'text-slate-900'
                            }`}
                          >
                            {member.name}
                          </div>
                          {member.role ? (
                            <div className="mt-0.5">
                              <RoleBadge role={member.role} />
                            </div>
                          ) : (
                            <div className="text-[10px] text-[#006356]/80">Ver conteo</div>
                          )}
                        </button>
                        {!sortMode && (!readOnly || onOpenShareMember) && (
                          <div className="shrink-0 flex items-center gap-1">
                            {onOpenShareMember && (
                              <button
                                type="button"
                                onClick={() => onOpenShareMember(member.id)}
                                title={`Compartir turno de ${member.name} (WhatsApp, PDF o enlace)`}
                                aria-label={`Compartir turno de ${member.name}`}
                                className="p-1 rounded border border-[#006356]/25 bg-white/85 hover:bg-[#006356] hover:text-white text-[#006356] transition-colors cursor-pointer"
                              >
                                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <circle cx="18" cy="5" r="3" />
                                  <circle cx="6" cy="12" r="3" />
                                  <circle cx="18" cy="19" r="3" />
                                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                                </svg>
                              </button>
                            )}
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => onOpenAssignMemberMonth(member.id)}
                                title={`Asignar turno o estado a todo el mes de ${member.name}`}
                                className="px-1.5 py-0.5 rounded border border-[#006356]/30 bg-white/80 hover:bg-[#006356] hover:text-white text-[9.5px] font-semibold text-[#006356] transition-colors cursor-pointer"
                              >
                                Mes
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    {dayCells}
                    {showSsttSummary ? (
                      <>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] font-semibold text-sky-700 border-r border-slate-200 bg-sky-50/20">
                          {tardeCount}
                        </td>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] font-semibold text-[#004d43] border-r border-slate-200 bg-[#edf3f1]/50">
                          {nocheCount}
                        </td>
                        <td
                          className={`px-1.5 py-2 text-center font-mono-tabular text-[11px] font-bold border-r border-slate-200 bg-[#edf3f1]/80 ${
                            nightHours > 0 ? 'text-[#004d43]' : 'text-slate-300'
                          }`}
                        >
                          {nightHours > 0 ? formatHoursLabel(nightHours) : '0'}
                        </td>
                        <td
                          className={`px-1.5 py-2 text-center font-mono-tabular text-[11px] font-bold border-r border-slate-200 bg-[#fef9e7]/80 ${
                            extraHours > 0 ? 'text-[#7c5800]' : 'text-slate-300'
                          }`}
                        >
                          {extraHours > 0 ? `+${formatHoursLabel(extraHours)}` : '0'}
                        </td>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] text-slate-700 border-r border-slate-200">
                          {bolsaVac}
                        </td>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] font-semibold text-[#006356] border-r border-slate-200">
                          {vacCount}
                        </td>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] font-bold text-[#004d43] border-r border-slate-200">
                          {vacRest}
                        </td>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] text-purple-700 border-r border-slate-200">
                          {apCount}
                        </td>
                        <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] text-rose-700">
                          {aiCount}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 py-2 text-center font-mono-tabular text-xs font-semibold text-slate-700 border-r border-slate-200">
                          {workCount}
                        </td>
                        <td
                          className={`px-2 py-2 text-center font-mono-tabular text-[11px] font-semibold border-r border-slate-200 ${
                            nightHours > 0 ? 'text-[#006356]' : 'text-slate-300'
                          }`}
                        >
                          {nightHours > 0 ? formatHoursLabel(nightHours) : '—'}
                        </td>
                        <td
                          className={`px-2 py-2 text-center font-mono-tabular text-[11px] font-bold bg-[#fef9e7]/70 ${
                            extraHours > 0 ? 'text-[#7c5800]' : 'text-slate-300'
                          }`}
                        >
                          {extraHours > 0 ? `+${formatHoursLabel(extraHours)}` : '—'}
                        </td>
                      </>
                    )}
                    </tr>
                  </React.Fragment>
                );
              })
            )}
          </tbody>

          <tfoot>
            {showSsttSummary ? (
              summaryRowsConfig.map((rowCfg, rIdx) => (
                <tr
                  key={rowCfg.key}
                  className={`${
                    rIdx === 0 ? 'border-t-2 border-[#7c9c96]' : 'border-t border-slate-200'
                  } ${
                    rowCfg.emphasis
                      ? 'bg-[#edf3f1] font-bold'
                      : rowCfg.rowTint || 'bg-slate-50/70'
                  } text-[10px] text-slate-700`}
                >
                  <td
                    title={rowCfg.key === 'plantillaBruta' && hasReducedMember ? `Reducción de jornada aplicada: ${reducedMembersTooltip}` : undefined}
                    className={`sticky left-0 z-10 px-3 py-1.5 border-r border-slate-200 whitespace-nowrap ${
                      rowCfg.emphasis
                        ? 'bg-[#edf3f1] font-bold text-[#004d43]'
                        : `${rowCfg.rowTint || 'bg-slate-50'} font-semibold`
                    } ${rowCfg.highlightColor || ''}`}
                  >
                    {rowCfg.label}
                  </td>
                  {monthDays.map((d, dIdx) => {
                    const val = dailyKpis[dIdx][rowCfg.key];
                    return (
                      <td
                        key={`${rowCfg.key}-${d.iso}`}
                        className={`px-1 py-1.5 border-r border-slate-200 text-center font-mono-tabular ${
                          d.isWeekStartBoundary ? 'border-l-2 border-l-[#b9ccc7]' : ''
                        } ${!d.inMonth ? 'opacity-50' : ''} ${rowCfg.highlightColor || ''}`}
                      >
                        {val > 0 ? formatHeadcount(val) : <span className="text-slate-300">0</span>}
                      </td>
                    );
                  })}
                  <td
                    colSpan={extraColsCount}
                    className="px-2 py-1.5 text-left font-mono-tabular text-[10px] text-[#004d43] font-semibold"
                  >
                    {rowCfg.avgText ? (
                      <span>
                        Media mes: {rowCfg.avgText}
                        {rowCfg.key === 'plantillaBruta' && hasReducedMember && (
                          <span className="ml-1.5 font-normal text-[9px] text-slate-500">
                            (incl. red. 20% → 0,8)
                          </span>
                        )}
                      </span>
                    ) : (
                      ''
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr className="border-t border-slate-200 bg-slate-50 text-[10px] text-slate-600">
                <td className="sticky left-0 z-10 bg-slate-50 px-3 py-2 font-semibold border-r border-slate-200">
                  Trabajando
                </td>
                {monthDays.map((d, dIdx) => {
                  const count = dailyKpis[dIdx].activeWorkers;
                  return (
                    <td
                      key={d.iso}
                      className={`px-1 py-2 border-r border-slate-200 text-center font-mono-tabular font-semibold ${
                        d.isWeekStartBoundary ? 'border-l-2 border-l-slate-300' : ''
                      }`}
                    >
                      {count > 0 ? count : <span className="text-slate-300">0</span>}
                    </td>
                  );
                })}
                <td className="px-2 py-2 border-r border-slate-200" />
                <td className="px-2 py-2 border-r border-slate-200" />
                <td className="px-2 py-2" />
              </tr>
            )}
          </tfoot>
        </table>
      </ZoomableGridWrapper>
      </div>
    </section>
  );
};
