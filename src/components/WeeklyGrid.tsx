import React, { useEffect, useRef, useState } from 'react';
import {
  AiTeamState,
  AppTab,
  PlanTargetGroup,
  RotationOptions,
  ScheduleEntry,
  ShiftType,
  Team,
  TeamMember,
  TeamWorkspace,
} from '../types';
import {
  addDays,
  applyOverrides,
  COMMON_ROLE_SUGGESTIONS,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getShiftVisualStyle,
  isAbsenceShift,
  isLeaderMember,
  isPiscineroMember,
  sortTeamMembers,
} from '../utils/dateAndShift';
import { AiAssistantPanel } from './AiAssistantPanel';
import { RoleBadge } from './RoleBadge';
import { ZoomableGridWrapper } from './ZoomableGridWrapper';

interface WeeklyGridProps {
  team: Team;
  teamIndex: number;
  ws: TeamWorkspace;
  weekStart: string;
  weekId: string;
  weekLabel: string;
  roleFilter: string;
  sortMode: boolean;
  selectedShift: { teamId: string; shiftTypeId: string } | null;
  selectedEntry: { teamId: string; entryId: string } | null;
  aiState: AiTeamState;
  onChangeRoleFilter: (role: string) => void;
  onToggleSortMode: () => void;
  onMoveMemberOrder: (memberId: string, delta: number, onlyActive: boolean) => void;
  onOpenRenameTeam: () => void;
  onOpenTeamStats: () => void;
  onOffsetWeekHours: (delta: number) => void;
  onGoToTab: (tab: AppTab) => void;
  onOpenClearModal: (scope: 'semana' | 'mes') => void;
  onSelectShiftPalette: (shiftTypeId: string | null) => void;
  onSelectEntry: (entryId: string | null) => void;
  onSetMemberDayShift: (dayIndex: number, shiftTypeId: string, member: TeamMember) => void;
  onMoveEntry: (entryId: string, targetDayIndex: number, targetShiftId: string, targetMember: TeamMember) => void;
  onDeleteEntry: (entryId: string) => void;
  onOpenCellPicker: (memberId: string, dayIndex: number) => void;
  onOpenMemberStats: (memberId: string) => void;
  onQuickAddMember: (name: string, role: string) => void;
  onQuickAddShift: (params: { name: string; code: string; color: string; isAbsence: boolean; hasNightHours: boolean }) => void;
  onUpdateAiState: (patch: Partial<AiTeamState>) => void;
  onUpdateRotation: (patch: Partial<RotationOptions>) => void;
  onAskCriteria: () => void;
  onSendChat: () => void;
  onOpenWeeksModal: (targetGroup: PlanTargetGroup) => void;
  onGenerateLocalRules: (targetGroup: PlanTargetGroup) => void;
  onOpenPlanMonth?: (initialGroup?: PlanTargetGroup) => void;
  onOpenShareMember?: (memberId: string) => void;
  readOnly?: boolean;
}

export const WeeklyGrid: React.FC<WeeklyGridProps> = ({
  team,
  teamIndex,
  ws,
  weekStart,
  weekId,
  weekLabel,
  roleFilter,
  sortMode,
  selectedShift,
  selectedEntry,
  aiState,
  onChangeRoleFilter,
  onToggleSortMode,
  onMoveMemberOrder,
  onOpenRenameTeam,
  onOpenTeamStats,
  onOffsetWeekHours,
  onGoToTab,
  onOpenClearModal,
  onSelectShiftPalette,
  onSelectEntry,
  onSetMemberDayShift,
  onMoveEntry,
  onDeleteEntry,
  onOpenCellPicker,
  onOpenMemberStats,
  onQuickAddMember,
  onQuickAddShift,
  onUpdateAiState,
  onUpdateRotation,
  onAskCriteria,
  onSendChat,
  onOpenWeeksModal,
  onGenerateLocalRules,
  onOpenPlanMonth,
  onOpenShareMember,
  readOnly = false,
}) => {
  const [showQuickShift, setShowQuickShift] = useState(false);
  const [qsName, setQsName] = useState('');
  const [qsCode, setQsCode] = useState('');
  const [qsColor, setQsColor] = useState('#E11D48');
  const [qsAbs, setQsAbs] = useState(true);
  const [qsNight, setQsNight] = useState(false);

  const [quickMemberName, setQuickMemberName] = useState('');
  const [quickMemberRole, setQuickMemberRole] = useState('');
  const [mobileView, setMobileView] = useState<'day' | 'table'>('day');
  const [mobileDayIdx, setMobileDayIdx] = useState<number>(() => {
    const today = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < 7; i++) {
      if (addDays(weekStart, i) === today) return i;
    }
    return 0;
  });

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    let found = -1;
    for (let i = 0; i < 7; i++) {
      if (addDays(weekStart, i) === today) {
        found = i;
        break;
      }
    }
    setMobileDayIdx(prev => (found >= 0 ? found : prev >= 0 && prev <= 6 ? prev : 0));
  }, [weekStart]);

  const [hoverDropKey, setHoverDropKey] = useState<string | null>(null);
  const dragSessionRef = useRef<{
    mode: 'move' | 'place';
    payload: { entry?: ScheduleEntry; shift?: ShiftType; label: string };
    startX: number;
    startY: number;
    active: boolean;
    ghost: HTMLDivElement | null;
    hoverKey: string | null;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (dragSessionRef.current?.ghost) {
        dragSessionRef.current.ghost.remove();
      }
    };
  }, []);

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
  const sched = ws.schedules.find(s => s.id === weekId);
  const effectiveShifts = applyOverrides(baseActiveShifts, sched?.shiftOverrides);
  const workShifts = effectiveShifts.filter(s => !isAbsenceShift(s));
  const absenceShifts = effectiveShifts.filter(s => isAbsenceShift(s));
  const shiftMap = new Map(effectiveShifts.map(s => [s.id, s]));

  const prevSched = ws.schedules
    .filter(s => s.weekStart < weekStart && String(s.instructions || '').trim().length > 0)
    .sort((a, b) => String(b.weekStart).localeCompare(String(a.weekStart)))[0];

  const isTeamShiftSelected = selectedShift?.teamId === team.id;
  const activeShiftId = isTeamShiftSelected ? selectedShift?.shiftTypeId : null;

  const weekYears = new Set<number>();
  for (let d = 0; d < 7; d++) {
    weekYears.add(Number(addDays(weekStart, d).slice(0, 4)));
  }
  const hasAnnualVacationPlanForYear = (ws.vacationPlans || []).some(
    p => weekYears.has(Number(p.year)) && Object.keys(p.days || {}).length > 0
  );
  const weekVacationNotes: string[] = [];
  activeMembers.forEach(m => {
    const items: string[] = [];
    for (let d = 0; d < 7; d++) {
      const iso = addDays(weekStart, d);
      const yr = Number(iso.slice(0, 4));
      const plan = (ws.vacationPlans || []).find(p => Number(p.year) === yr && p.memberId === m.id);
      const sId = plan?.days?.[iso];
      if (!sId) continue;
      const sh = shiftMap.get(sId);
      if (sh) items.push(`${DAYS[d].short} (${sh.code})`);
    }
    if (items.length > 0) {
      weekVacationNotes.push(`${m.name}: ${items.join(', ')}`);
    }
  });

  const startPointerDrag = (
    e: React.PointerEvent,
    mode: 'move' | 'place',
    payload: { entry?: ScheduleEntry; shift?: ShiftType; label: string },
    onTap: () => void
  ) => {
    if (e.isPrimary === false) return;
    if ((e.target as HTMLElement).closest('[data-del-entry]')) return;
    if (e.pointerType !== 'mouse' && !(e.target as HTMLElement).closest('[data-drag-grip]')) return;

    const session = {
      mode,
      payload,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      ghost: null as HTMLDivElement | null,
      hoverKey: null as string | null,
    };
    dragSessionRef.current = session;

    const onMove = (me: PointerEvent) => {
      const s = dragSessionRef.current;
      if (!s) return;
      const dist = Math.hypot(me.clientX - s.startX, me.clientY - s.startY);
      if (!s.active && dist < 6) return;
      if (!s.active) {
        s.active = true;
        const g = document.createElement('div');
        g.className = 'fixed z-50 pointer-events-none px-3 py-1.5 rounded-lg bg-[#006356] text-white text-xs font-semibold shadow-lg';
        g.textContent = s.payload.label;
        document.body.appendChild(g);
        s.ghost = g;
      }
      if (s.ghost) {
        s.ghost.style.left = `${me.clientX + 12}px`;
        s.ghost.style.top = `${me.clientY - 16}px`;
      }
      const els = document.elementsFromPoint(me.clientX, me.clientY);
      const prefix = `${team.id}::`;
      let foundKey: string | null = null;
      for (const el of els) {
        const attr = el.getAttribute('data-drop-cell');
        if (attr && attr.startsWith(prefix)) {
          foundKey = attr;
          break;
        }
      }
      s.hoverKey = foundKey;
      setHoverDropKey(foundKey);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const s = dragSessionRef.current;
      dragSessionRef.current = null;
      setHoverDropKey(null);
      if (!s) return;
      if (s.ghost) s.ghost.remove();

      if (!s.active) {
        onTap();
        return;
      }
      if (s.hoverKey) {
        const [, mId, dStr] = s.hoverKey.split('::');
        const targetMember = ws.teamMembers.find(m => m.id === mId);
        if (targetMember) {
          if (s.mode === 'move' && s.payload.entry) {
            onMoveEntry(s.payload.entry.id, Number(dStr), s.payload.entry.shiftTypeId, targetMember);
          } else if (s.mode === 'place' && s.payload.shift) {
            onSetMemberDayShift(Number(dStr), s.payload.shift.id, targetMember);
          }
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <section className="space-y-3">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono-tabular text-[#6e8f89]">#{teamIndex + 1}</span>
          <h2 className="text-base font-bold text-slate-900">{team.name}</h2>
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
              className="border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white text-slate-700"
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
          <button
            type="button"
            onClick={onOpenTeamStats}
            className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 font-medium text-slate-700 cursor-pointer"
          >
            Conteo por persona
          </button>
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => onOffsetWeekHours(-1)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                -1h esta semana
              </button>
              <button
                type="button"
                onClick={() => onOffsetWeekHours(1)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                +1h esta semana
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onGoToTab('equipo')}
            className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Personal
          </button>
          <button
            type="button"
            onClick={() => onGoToTab('turnos')}
            className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Turnos
          </button>
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => onOpenClearModal('semana')}
                className="px-2.5 py-1 border border-rose-200 bg-rose-50/70 rounded-lg hover:bg-rose-100 font-medium text-rose-700 cursor-pointer"
              >
                Vaciar semana
              </button>
              <button
                type="button"
                onClick={() => onOpenClearModal('mes')}
                className="px-2.5 py-1 border border-rose-200 bg-white rounded-lg hover:bg-rose-50 font-medium text-rose-700 cursor-pointer"
              >
                Vaciar mes
              </button>
            </>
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

      {!readOnly && (
        <AiAssistantPanel
          team={team}
          weekStart={weekStart}
          weekLabel={weekLabel}
          activeMembers={activeMembers}
          currentSchedule={sched}
          prevScheduleWithInstructions={prevSched}
          aiState={aiState}
          onUpdateAiState={onUpdateAiState}
          onUpdateRotation={onUpdateRotation}
          onAskCriteria={onAskCriteria}
          onSendChat={onSendChat}
          onOpenWeeksModal={onOpenWeeksModal}
          onGenerateLocalRules={onGenerateLocalRules}
          onOpenPlanMonth={onOpenPlanMonth}
          weekVacationNotes={weekVacationNotes}
          hasAnnualVacationPlanForYear={hasAnnualVacationPlanForYear}
          onGoToVacationsTab={() => onGoToTab('vacaciones')}
        />
      )}

      <div className={readOnly ? 'grid grid-cols-1 gap-4 items-start' : 'grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start'}>
        <aside className={readOnly ? 'hidden' : 'bg-white border border-[#d8e1de] rounded-xl p-4 space-y-3 lg:sticky lg:top-4'}>
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">Diminutivos y turnos</h3>
            {isTeamShiftSelected && (
              <button
                type="button"
                onClick={() => onSelectShiftPalette(null)}
                className="text-[11px] text-[#006356] hover:underline cursor-pointer"
              >
                Soltar
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500 leading-snug">
            Elige un diminutivo y pulsa en cualquier casilla, arrástralo o toca directo una casilla.
          </p>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500">Turnos de trabajo</div>
            <div className="flex flex-wrap lg:flex-col gap-1.5">
              {workShifts.length === 0 ? (
                <p className="text-[11px] text-slate-400">Sin turnos de trabajo.</p>
              ) : (
                workShifts.map(sh => {
                  const isSel = activeShiftId === sh.id;
                  const vis = getShiftVisualStyle(sh);
                  return (
                    <div
                      key={sh.id}
                      onPointerDown={e =>
                        startPointerDrag(e, 'place', { shift: sh, label: `${sh.code} · ${sh.name}` }, () => {
                          onSelectShiftPalette(isSel ? null : sh.id);
                        })
                      }
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer lg:cursor-grab shrink-0 lg:shrink select-none transition-transform ${
                        isSel ? 'ring-2 ring-[#006356] shadow-sm scale-[1.01]' : 'hover:opacity-95'
                      }`}
                      style={{
                        backgroundColor: vis.bg,
                        borderColor: isSel ? '#004d43' : vis.border,
                        color: vis.text,
                      }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span data-drag-grip="true" className="touch-draggable px-0.5 select-none opacity-65">
                          ⋮⋮
                        </span>
                        <span className="font-mono-tabular font-bold text-[11px]">
                          {sh.code}
                        </span>
                        <span className="truncate">{sh.name}</span>
                      </span>
                      <span className="font-mono-tabular text-[10px] shrink-0" style={{ color: vis.subText }}>
                        {sh.startTime.slice(0, 2)}–{sh.endTime.slice(0, 2)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-slate-100">
            <div className="text-[11px] font-semibold text-slate-500">Libranzas, bajas y festivos</div>
            <div className="flex flex-wrap gap-1.5">
              {absenceShifts.map(sh => {
                const isSel = activeShiftId === sh.id;
                const vis = getShiftVisualStyle(sh);
                return (
                  <div
                    key={sh.id}
                    onPointerDown={e =>
                      startPointerDrag(e, 'place', { shift: sh, label: `${sh.code} · ${sh.name}` }, () => {
                        onSelectShiftPalette(isSel ? null : sh.id);
                      })
                    }
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer lg:cursor-grab select-none transition-transform ${
                      isSel ? 'ring-2 ring-[#006356] shadow-sm scale-[1.01]' : 'hover:opacity-95'
                    }`}
                    style={{
                      backgroundColor: vis.bg,
                      borderColor: isSel ? '#004d43' : vis.border,
                      color: vis.text,
                    }}
                  >
                    <span className="font-mono-tabular font-bold text-[11px]">
                      {sh.code}
                    </span>
                    <span className="text-[11px]">{sh.name}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onSelectShiftPalette(activeShiftId === '__ERASER__' ? null : '__ERASER__')}
              className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                activeShiftId === '__ERASER__'
                  ? 'border-rose-500 bg-rose-50 text-rose-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Quitar
            </button>
            <button
              type="button"
              onClick={() => setShowQuickShift(v => !v)}
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-dashed border-[#006356]/45 text-xs font-medium text-[#006356] hover:bg-[#edf3f1] cursor-pointer"
            >
              + Nuevo código
            </button>
          </div>

          {showQuickShift && (
            <form
              onSubmit={e => {
                e.preventDefault();
                if (!qsName.trim() || !qsCode.trim()) return;
                onQuickAddShift({
                  name: qsName.trim(),
                  code: qsCode.trim(),
                  color: qsColor,
                  isAbsence: qsAbs,
                  hasNightHours: !qsAbs && qsNight,
                });
                setQsName('');
                setQsCode('');
                setShowQuickShift(false);
              }}
              className="p-2.5 rounded-lg border border-[#d8e1de] bg-[#edf3f1]/60 space-y-2 text-xs"
            >
              <input
                type="text"
                required
                value={qsName}
                onChange={e => setQsName(e.target.value)}
                placeholder="Nombre (ej. Permiso)"
                className="w-full rounded border border-slate-200 px-2 py-1 text-xs bg-white"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={qsCode}
                  onChange={e => setQsCode(e.target.value.toUpperCase())}
                  placeholder="Diminutivo (PERM)"
                  className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs font-mono-tabular uppercase bg-white"
                />
                <input
                  type="color"
                  value={qsColor}
                  onChange={e => setQsColor(e.target.value)}
                  className="w-9 h-7 rounded border border-slate-200 bg-white cursor-pointer"
                />
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
                <input type="checkbox" checked={qsAbs} onChange={e => setQsAbs(e.target.checked)} />
                <span>Estado / ausencia (sin horas)</span>
              </label>
              {!qsAbs && (
                <label className="flex items-center gap-1.5 text-[11px] text-[#004d43]">
                  <input type="checkbox" checked={qsNight} onChange={e => setQsNight(e.target.checked)} />
                  <span>Con horas nocturnas (22:00–06:00)</span>
                </label>
              )}
              <div className="flex gap-1.5">
                <button type="submit" className="flex-1 py-1 bg-[#006356] hover:bg-[#004d43] text-white rounded font-medium cursor-pointer">
                  Crear
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickShift(false)}
                  className="px-2 py-1 border border-slate-200 bg-white rounded cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </form>
          )}

          <form
            onSubmit={e => {
              e.preventDefault();
              if (!quickMemberName.trim()) return;
              onQuickAddMember(quickMemberName.trim(), quickMemberRole.trim());
              setQuickMemberName('');
              setQuickMemberRole('');
            }}
            className="space-y-1.5 pt-2 border-t border-slate-100"
          >
            <input
              type="text"
              value={quickMemberName}
              onChange={e => setQuickMemberName(e.target.value)}
              placeholder="+ Añadir persona..."
              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                list={`cargos-dl-w-${team.id}`}
                value={quickMemberRole}
                onChange={e => setQuickMemberRole(e.target.value)}
                placeholder="Cargo (opcional)"
                className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <datalist id={`cargos-dl-w-${team.id}`}>
                {roleSuggestions.map(r => (
                  <option key={r} value={r} />
                ))}
              </datalist>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white text-xs font-medium cursor-pointer"
              >
                +
              </button>
            </div>
          </form>
        </aside>

        <div className="space-y-3 min-w-0">
          <div className="md:hidden grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold">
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
              onClick={() => setMobileView('table')}
              className={`min-h-[38px] rounded-lg cursor-pointer ${
                mobileView === 'table' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
              }`}
            >
              Tabla completa
            </button>
          </div>

          {mobileView === 'day' && (
            <div className="md:hidden space-y-2.5">
              <div className="bg-white border border-[#d8e1de] rounded-xl p-2 grid grid-cols-7 gap-1">
                {DAYS.map((d, i) => {
                  const dateNum = addDays(weekStart, i).slice(8);
                  const active = mobileDayIdx === i;
                  const isToday = addDays(weekStart, i) === new Date().toISOString().slice(0, 10);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setMobileDayIdx(i)}
                      className={`min-h-[50px] rounded-lg border flex flex-col items-center justify-center cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#006356] border-[#006356] text-white'
                          : isToday
                          ? 'bg-[#edf3f1] border-[#006356]/50 text-[#004d43]'
                          : i >= 5
                          ? 'bg-slate-50 border-slate-200 text-slate-700'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="text-[10px] font-medium opacity-80">{d.short.slice(0, 2)}</span>
                      <span className="text-sm font-mono-tabular font-bold leading-tight">{dateNum}</span>
                    </button>
                  );
                })}
              </div>

              <div className="bg-white border border-[#d8e1de] rounded-xl divide-y divide-slate-100 overflow-hidden">
                <div className="px-3.5 py-2.5 bg-[#006356] text-white flex items-center justify-between text-xs font-semibold">
                  <span>
                    {DAYS[mobileDayIdx]?.full} {addDays(weekStart, mobileDayIdx).slice(8)}
                  </span>
                  <span className="text-emerald-100/90 font-normal">
                    {readOnly ? 'Solo lectura' : 'Toca para editar'}
                  </span>
                </div>

                {filteredMembers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No hay personas activas para mostrar.
                  </div>
                ) : (
                  filteredMembers.map(member => {
                    const mEntries = ws.entries.filter(e => e.memberId === member.id);
                    const cellEntries = mEntries.filter(e => e.dayIndex === mobileDayIdx);
                    const workTotal = mEntries.filter(e => {
                      const s = shiftMap.get(e.shiftTypeId);
                      return s ? !isAbsenceShift(s) : true;
                    }).length;
                    const maxW = member.maxWeeklyShifts || 5;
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
                          if (isTeamShiftSelected && activeShiftId) {
                            if (activeShiftId === '__ERASER__') {
                              cellEntries.forEach(item => onDeleteEntry(item.id));
                            } else {
                              onSetMemberDayShift(mobileDayIdx, activeShiftId, member);
                            }
                            return;
                          }
                          onOpenCellPicker(member.id, mobileDayIdx);
                        }}
                        className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left min-h-[64px] cursor-pointer ${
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
                          <div className={`flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] ${isLeader ? 'text-[#78350f]' : 'text-slate-500'}`}>
                            {member.role && <span>{member.role}</span>}
                            <span className={`font-mono-tabular font-semibold ${workTotal > maxW ? 'text-rose-700' : isLeader ? 'text-[#78350f]' : 'text-slate-600'}`}>
                              · {workTotal}/{maxW} sem.
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {cellEntries.length === 0 ? (
                            <span className="px-3 py-2 rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
                              {readOnly ? 'Sin turno' : '+ Asignar'}
                            </span>
                          ) : (
                            cellEntries.map(e => {
                              const sh = shiftMap.get(e.shiftTypeId);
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
                  })
                )}

                <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-600 mr-1">Cobertura:</span>
                  {workShifts
                    .map(sh => ({
                      sh,
                      count: ws.entries.filter(e => e.dayIndex === mobileDayIdx && e.shiftTypeId === sh.id).length,
                    }))
                    .filter(x => x.count > 0)
                    .map(({ sh, count }) => {
                      const vis = getShiftVisualStyle(sh);
                      return (
                        <span
                          key={sh.id}
                          className="px-2 py-0.5 rounded border font-mono-tabular font-bold"
                          style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                        >
                          {sh.code}: {count}
                        </span>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          <div className={mobileView === 'day' ? 'hidden md:block' : 'block'}>
        <ZoomableGridWrapper minWidth={820}>
          <table className="w-full min-w-[820px] border-collapse">
            <thead>
              <tr className="border-b border-[#027868] bg-[#006356] text-xs font-semibold text-white">
                <th className="sticky left-0 z-20 bg-[#006356] w-48 text-left px-3 py-3 border-r border-[#027868]">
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
                {DAYS.map((d, i) => (
                  <th key={d.key} className="px-2 py-3 text-center border-r border-[#027868]">
                    {d.short} <span className="font-mono-tabular text-emerald-100/80">{addDays(weekStart, i).slice(8)}</span>
                  </th>
                ))}
                <th className="w-20 px-2 py-3 text-center bg-[#004d43]">Trab.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-500">
                    {activeMembers.length === 0
                      ? 'No hay personas activas en este equipo. Añade un nombre en el lateral izquierdo.'
                      : 'Ninguna persona coincide con el cargo seleccionado.'}
                  </td>
                </tr>
              ) : (
                filteredMembers.map((member, mIdx) => {
                  const mEntries = ws.entries.filter(e => e.memberId === member.id);
                  const workTotal = mEntries.filter(e => {
                    const s = shiftMap.get(e.shiftTypeId);
                    return s ? !isAbsenceShift(s) : true;
                  }).length;
                  const nightTotal = mEntries.reduce(
                    (acc, e) => acc + computeShiftNightHours(shiftMap.get(e.shiftTypeId)),
                    0
                  );
                  const extraTotal = mEntries.reduce(
                    (acc, e) => acc + Math.max(0, Number(e.extraHours || 0)),
                    0
                  );
                  const maxW = member.maxWeeklyShifts || 5;
                  const isPiscinero = isPiscineroMember(member);
                  const isResponsable = isLeaderMember(member);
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
                            colSpan={9}
                            className="sticky left-0 z-10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-900"
                          >
                            Servicio Piscina
                          </td>
                        </tr>
                      )}
                      <tr
                        className={`align-middle ${
                          isResponsable
                            ? 'bg-[#fef3c7]/80 hover:bg-[#fde68a]/65 border-y-2 border-[#c59316]/75'
                            : isPiscinero
                            ? 'bg-cyan-50/15 hover:bg-[#edf3f1]/45'
                            : 'hover:bg-[#edf3f1]/45'
                        }`}
                      >
                      <td
                        className={`sticky left-0 z-10 px-3 py-2.5 text-left ${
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
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className={`text-xs font-semibold group-hover:text-[#006356] truncate ${
                                  isResponsable
                                    ? 'text-[#451a03] font-bold'
                                    : isPiscinero
                                    ? 'text-sky-800 italic'
                                    : 'text-slate-900'
                                }`}
                              >
                                {member.name}
                              </span>
                            </div>
                            {member.role ? (
                              <div className="mt-0.5">
                                <RoleBadge role={member.role} />
                              </div>
                            ) : (
                              <div className="text-[10px] text-[#006356]/80">Ver conteo</div>
                            )}
                          </button>
                          {!sortMode && onOpenShareMember && (
                            <button
                              type="button"
                              onClick={() => onOpenShareMember(member.id)}
                              title={`Compartir turno de ${member.name} (WhatsApp, PDF o enlace)`}
                              aria-label={`Compartir turno de ${member.name}`}
                              className="shrink-0 p-1 rounded border border-[#006356]/25 bg-white/85 hover:bg-[#006356] hover:text-white text-[#006356] transition-colors cursor-pointer"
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
                        </div>
                      </td>

                      {DAYS.map((dayMeta, idx) => {
                        const cellEntries = ws.entries.filter(e => e.memberId === member.id && e.dayIndex === idx);
                        const dropKey = `${team.id}::${member.id}::${idx}`;
                        const isHover = hoverDropKey === dropKey;
                        const canTarget = selectedEntry?.teamId === team.id || isTeamShiftSelected;

                        return (
                          <td
                            key={dayMeta.key}
                            data-drop-cell={dropKey}
                            onClick={() => {
                              if (readOnly) return;
                              if (selectedEntry && selectedEntry.teamId === team.id) {
                                const eObj = ws.entries.find(e => e.id === selectedEntry.entryId);
                                if (eObj) onMoveEntry(eObj.id, idx, eObj.shiftTypeId, member);
                              } else if (isTeamShiftSelected && activeShiftId) {
                                if (activeShiftId === '__ERASER__') {
                                  cellEntries.forEach(item => onDeleteEntry(item.id));
                                } else {
                                  onSetMemberDayShift(idx, activeShiftId, member);
                                }
                              } else {
                                onOpenCellPicker(member.id, idx);
                              }
                            }}
                            className={`p-1.5 text-center align-middle ${
                              isResponsable ? 'border-r border-[#c59316]/30' : 'border-r border-slate-200'
                            } ${readOnly ? '' : 'cursor-pointer'} ${!readOnly && canTarget ? 'hover:bg-[#edf3f1]/60' : ''} ${
                              !readOnly && isHover ? 'ring-2 ring-[#006356] bg-[#edf3f1]' : ''
                            }`}
                          >
                            {cellEntries.length === 0 ? (
                              <div
                                className={`min-h-[38px] flex items-center justify-center rounded border border-dashed ${
                                  isTeamShiftSelected && activeShiftId !== '__ERASER__'
                                    ? 'border-[#006356]/45 text-[#006356] text-[10px]'
                                    : 'border-transparent text-slate-300 text-xs'
                                }`}
                              >
                                {isTeamShiftSelected && activeShiftId !== '__ERASER__' ? '+' : '—'}
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1 items-center">
                                {cellEntries.map(e => {
                                  const sh = shiftMap.get(e.shiftTypeId);
                                  const code = sh ? sh.code : '?';
                                  const vis = getShiftVisualStyle(sh);
                                  const isSelE = selectedEntry?.entryId === e.id;
                                  const extraH = Math.max(0, Number(e.extraHours || 0));
                                  const compH = Math.max(0, Number(e.compensatedHours || 0));
                                  const hasNote = Boolean((e.note || '').trim());
                                  const entryTooltip = [
                                    sh ? sh.name : '',
                                    extraH > 0 ? `+${formatHoursLabel(extraH)} extra` : '',
                                    compH > 0 ? `−${formatHoursLabel(compH)} P (comp. H.E.)` : '',
                                    hasNote ? `Nota: ${e.note}` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                  return (
                                    <div key={e.id} className="flex flex-col items-center gap-0.5 w-full max-w-[96px]">
                                      <div
                                        title={entryTooltip}
                                        onPointerDown={pe => {
                                          if (readOnly) return;
                                          startPointerDrag(
                                            pe,
                                            'move',
                                            { entry: e, label: `${code} · ${e.memberName}` },
                                            () => {
                                              onSelectShiftPalette(null);
                                              onSelectEntry(isSelE ? null : e.id);
                                            }
                                          );
                                        }}
                                        onClick={ce => {
                                          if (readOnly) return;
                                          if ((ce.target as HTMLElement).closest('[data-del-entry]')) return;
                                          ce.stopPropagation();
                                          if (isTeamShiftSelected && activeShiftId) {
                                            if (activeShiftId === '__ERASER__') {
                                              onDeleteEntry(e.id);
                                              return;
                                            }
                                            onSetMemberDayShift(e.dayIndex, activeShiftId, member);
                                            return;
                                          }
                                          onSelectShiftPalette(null);
                                          onSelectEntry(isSelE ? null : e.id);
                                        }}
                                        className={`inline-flex items-center ${readOnly ? 'justify-center' : 'justify-between'} gap-1 px-2 py-1 rounded-md border text-xs font-bold select-none w-full ${
                                          readOnly ? '' : 'cursor-pointer lg:cursor-grab'
                                        } ${!readOnly && isSelE ? 'ring-2 ring-[#006356]' : ''}`}
                                        style={{
                                          backgroundColor: vis.bg,
                                          borderColor: vis.border,
                                          color: vis.text,
                                        }}
                                      >
                                        {!readOnly && (
                                          <span data-drag-grip="true" className="touch-draggable text-[10px] opacity-60 px-0.5 select-none">
                                            ⋮
                                          </span>
                                        )}
                                        <span className="font-mono-tabular truncate">{code}</span>
                                        {!readOnly && (
                                          <button
                                            type="button"
                                            data-del-entry={e.id}
                                            onClick={de => {
                                              de.stopPropagation();
                                              onDeleteEntry(e.id);
                                            }}
                                            className="opacity-65 hover:opacity-100 text-[11px] leading-none px-0.5 cursor-pointer"
                                          >
                                            ×
                                          </button>
                                        )}
                                      </div>

                                      {!readOnly && (
                                        <button
                                          type="button"
                                          onClick={ce => {
                                            ce.stopPropagation();
                                            onOpenCellPicker(member.id, idx);
                                          }}
                                          title={
                                            extraH > 0 || compH > 0 || hasNote
                                              ? `Editar horas extra / permiso parcial / nota${hasNote ? `: ${e.note}` : ''}`
                                              : 'Añadir horas extra, permiso parcial P o nota'
                                          }
                                          className={`w-full px-1 py-0.5 rounded text-[10px] leading-tight font-mono-tabular truncate cursor-pointer transition-colors ${
                                            extraH > 0 && compH > 0
                                              ? 'bg-amber-50 border border-rose-300 text-slate-800 font-bold hover:bg-amber-100'
                                              : compH > 0
                                              ? 'bg-rose-50 border border-rose-300 text-rose-700 font-bold hover:bg-rose-100'
                                              : extraH > 0
                                              ? 'bg-[#fef9e7] border border-[#c59316]/60 text-[#7c5800] font-bold hover:bg-[#fcf2ce]'
                                              : hasNote
                                              ? 'bg-slate-100 border border-slate-300 text-slate-700 font-medium hover:bg-slate-200'
                                              : 'text-slate-400 hover:text-[#7c5800] hover:bg-[#fef9e7]'
                                          }`}
                                        >
                                          {extraH > 0 && compH > 0
                                            ? `+${formatHoursLabel(extraH).replace(' h', 'h')} / −${formatHoursLabel(compH).replace(' h', 'h')}P`
                                            : compH > 0
                                            ? `−${formatHoursLabel(compH).replace(' h', 'h')} P${hasNote ? ' ✎' : ''}`
                                            : extraH > 0
                                            ? `+${formatHoursLabel(extraH).replace(' h', 'h')} ext.${hasNote ? ' ✎' : ''}`
                                            : hasNote
                                            ? `✎ ${String(e.note).slice(0, 12)}`
                                            : '+ H.E. / P'}
                                        </button>
                                        )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      <td
                        className={`px-2 py-2.5 text-center font-mono-tabular text-xs font-semibold ${
                          workTotal > maxW
                            ? 'text-rose-700 bg-rose-50/70'
                            : isResponsable
                            ? 'text-[#78350f]'
                            : 'text-slate-700'
                        }`}
                      >
                        <div>
                          {workTotal}/{maxW}
                        </div>
                        {nightTotal > 0 && (
                          <div className="text-[10px] font-medium text-[#006356]">
                            {formatHoursLabel(nightTotal)} noct.
                          </div>
                        )}
                        {extraTotal > 0 && (
                          <div className="text-[10px] font-semibold text-[#946800]">
                            +{formatHoursLabel(extraTotal)} extra
                          </div>
                        )}
                      </td>
                      </tr>
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/80 text-[10px] text-slate-600">
                <td className="sticky left-0 z-10 bg-slate-50 px-4 py-2 font-semibold border-r border-slate-200">
                  Cobertura
                </td>
                {DAYS.map((d, idx) => {
                  const activeBadges = workShifts
                    .map(sh => ({
                      sh,
                      count: ws.entries.filter(e => e.dayIndex === idx && e.shiftTypeId === sh.id).length,
                    }))
                    .filter(x => x.count > 0);
                  return (
                    <td key={d.key} className="px-1.5 py-2 border-r border-slate-200 text-center">
                      {activeBadges.length === 0 ? (
                        <span className="text-slate-300">0</span>
                      ) : (
                        <div className="flex flex-wrap justify-center gap-1">
                          {activeBadges.map(({ sh, count }) => {
                            const vis = getShiftVisualStyle(sh);
                            return (
                              <span
                                key={sh.id}
                                className="px-1.5 py-0.5 rounded border font-mono-tabular font-semibold"
                                style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                              >
                                {sh.code}:{count}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                })}
                <td className="px-2 py-2" />
              </tr>
            </tfoot>
          </table>
        </ZoomableGridWrapper>
          </div>
        </div>
      </div>
    </section>
  );
};
