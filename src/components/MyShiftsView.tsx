import React, { useEffect, useMemo, useState } from 'react';
import { ScheduleEntry, Team, TeamWorkspace } from '../types';
import {
  addDays,
  applyOverrides,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getMondayIso,
  getShiftVisualStyle,
  isAbsenceShift,
  MonthWeekRow,
  parseIsoDate,
  sortTeamMembers,
  weekIdFromMonday,
} from '../utils/dateAndShift';

interface MyShiftsViewProps {
  team: Team;
  ws: TeamWorkspace;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  teamMonthEntries: Record<string, ScheduleEntry[]>;
  selectedMemberId: string;
  lockedMemberId?: string;
  hideDraftWeeks?: boolean;
  onSelectMemberId: (id: string) => void;
  onOpenShareMember?: (memberId: string) => void;
}

function formatCompactHours(start: string, end: string): string {
  const s = String(start || '').slice(0, 5);
  const e = String(end || '').slice(0, 5);
  if (s.endsWith(':00') && e.endsWith(':00')) {
    return `${s.slice(0, 2)}–${e.slice(0, 2)}`;
  }
  return `${s}–${e}`;
}

export const MyShiftsView: React.FC<MyShiftsViewProps> = ({
  team,
  ws,
  monthLabel,
  monthRows,
  teamMonthEntries,
  selectedMemberId,
  lockedMemberId,
  hideDraftWeeks = false,
  onSelectMemberId,
  onOpenShareMember,
}) => {
  const activeMembers = useMemo(
    () => sortTeamMembers(ws.teamMembers.filter(m => m.active)),
    [ws.teamMembers]
  );

  const effectiveId = lockedMemberId || selectedMemberId || activeMembers[0]?.id || '';
  const member = activeMembers.find(m => m.id === effectiveId) || activeMembers[0];

  const shiftMap = useMemo(() => new Map(ws.shiftTypes.map(s => [s.id, s])), [ws.shiftTypes]);
  const schedMap = useMemo(() => new Map(ws.schedules.map(s => [s.id, s])), [ws.schedules]);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [selectedDayIso, setSelectedDayIso] = useState('');

  const monthPrefix = useMemo(() => {
    const mid = monthRows[Math.floor(monthRows.length / 2)] || monthRows[0];
    return mid ? addDays(mid.weekStart, 3).slice(0, 7) : '';
  }, [monthRows]);

  const monthDays = useMemo(() => {
    const items: Array<{
      iso: string;
      dayNum: number;
      dayShort: string;
      dayFull: string;
      dayIndex: number;
      weekId: string;
      isPublished: boolean;
      entry?: ScheduleEntry;
      isWeekend: boolean;
    }> = [];

    monthRows.forEach(r => {
      const sched = schedMap.get(r.weekId);
      const isPublished = sched?.status === 'published';
      const wEntries = teamMonthEntries[r.weekId] || [];
      for (let d = 0; d < 7; d++) {
        const iso = addDays(r.weekStart, d);
        if (monthPrefix && !iso.startsWith(monthPrefix)) continue;
        const entry =
          member && (!hideDraftWeeks || isPublished)
            ? wEntries.find(e => e.memberId === member.id && e.dayIndex === d)
            : undefined;
        items.push({
          iso,
          dayNum: Number(iso.slice(8, 10)),
          dayShort: DAYS[d].short,
          dayFull: DAYS[d].full,
          dayIndex: d,
          weekId: r.weekId,
          isPublished,
          entry,
          isWeekend: d >= 5,
        });
      }
    });
    return items;
  }, [monthRows, schedMap, teamMonthEntries, monthPrefix, member, hideDraftWeeks]);

  useEffect(() => {
    if (monthDays.length === 0) return;
    setSelectedDayIso(prev => {
      if (prev && monthDays.some(d => d.iso === prev)) return prev;
      if (monthDays.some(d => d.iso === todayIso)) return todayIso;
      return monthDays[0].iso;
    });
  }, [monthDays, todayIso]);

  const selectedDayItem = useMemo(
    () => monthDays.find(d => d.iso === selectedDayIso) || monthDays[0],
    [monthDays, selectedDayIso]
  );

  const leadingBlanks = useMemo(() => {
    if (monthDays.length === 0) return 0;
    return monthDays[0].dayIndex;
  }, [monthDays]);

  const upcoming7 = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDays(todayIso, i);
      const dt = parseIsoDate(iso);
      const wId = weekIdFromMonday(getMondayIso(dt));
      const dIdx = (dt.getDay() + 6) % 7;
      const sched = schedMap.get(wId);
      const isPublished = sched?.status === 'published';
      const wEntries = teamMonthEntries[wId] || [];
      const entry =
        member && (!hideDraftWeeks || isPublished)
          ? wEntries.find(e => e.memberId === member.id && e.dayIndex === dIdx)
          : undefined;
      return { iso, dIdx, weekId: wId, isPublished, entry, dayFull: DAYS[dIdx].full };
    });
  }, [schedMap, teamMonthEntries, member, hideDraftWeeks, todayIso]);

  const totals = useMemo(() => {
    let worked = 0;
    let rest = 0;
    let vac = 0;
    let night = 0;
    let extra = 0;
    monthDays.forEach(item => {
      if (!item.entry) return;
      const sh = shiftMap.get(item.entry.shiftTypeId);
      if (!sh) return;
      if (item.entry.extraHours) extra += Number(item.entry.extraHours);
      if (isAbsenceShift(sh)) {
        const code = String(sh.code || '').toUpperCase();
        if (code === 'D' || code === 'DL' || code === 'L' || code.includes('DESCANSO')) rest += 1;
        else vac += 1;
      } else {
        worked += 1;
        night += computeShiftNightHours(sh, member);
      }
    });
    return { worked, rest, vac, night, extra };
  }, [monthDays, shiftMap]);

  if (!member) {
    return (
      <div className="bg-white border border-[#d8e1de] rounded-xl p-8 text-center text-sm text-slate-500">
        No hay personal activo para mostrar en este equipo.
      </div>
    );
  }

  const selSched = selectedDayItem ? schedMap.get(selectedDayItem.weekId) : undefined;
  const selRawShift = selectedDayItem?.entry ? shiftMap.get(selectedDayItem.entry.shiftTypeId) : undefined;
  const selShift = selRawShift ? applyOverrides([selRawShift], selSched?.shiftOverrides)[0] : undefined;
  const selVis = selShift ? getShiftVisualStyle(selShift) : null;
  const selHiddenDraft = Boolean(selectedDayItem && hideDraftWeeks && !selectedDayItem.isPublished);

  return (
    <section className="space-y-3.5">
      <div className="bg-white border border-[#d8e1de] rounded-2xl p-3.5 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#006356]">
            Mis turnos · {team.name}
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5 truncate">{member.name}</h2>
          <p className="text-xs text-slate-500">
            {member.role || 'Equipo'} · {monthLabel}
          </p>
        </div>

        <div className="w-full sm:w-auto flex flex-wrap items-end sm:items-center gap-2">
          {!lockedMemberId && activeMembers.length > 1 && (
            <label className="flex-1 sm:flex-initial flex flex-col sm:flex-row sm:items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-medium">Ver persona:</span>
              <select
                value={member.id}
                onChange={e => onSelectMemberId(e.target.value)}
                className="min-h-[42px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white font-semibold"
              >
                {activeMembers.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {onOpenShareMember && (
            <button
              type="button"
              onClick={() => onOpenShareMember(member.id)}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#006356] hover:bg-[#004d43] text-white text-xs font-semibold cursor-pointer"
            >
              Compartir turno
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5 text-center">
        <div className="bg-white border border-[#d8e1de] rounded-xl px-1 py-2.5">
          <div className="text-[10px] font-semibold text-slate-500">Trab.</div>
          <div className="text-base sm:text-lg font-bold font-mono-tabular text-[#006356]">{totals.worked}</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl px-1 py-2.5">
          <div className="text-[10px] font-semibold text-slate-500">Libre</div>
          <div className="text-base sm:text-lg font-bold font-mono-tabular text-slate-800">{totals.rest}</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl px-1 py-2.5">
          <div className="text-[10px] font-semibold text-slate-500">Vac/Aus</div>
          <div className="text-base sm:text-lg font-bold font-mono-tabular text-purple-700">{totals.vac}</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl px-1 py-2.5">
          <div className="text-[10px] font-semibold text-slate-500">Noct.</div>
          <div className="text-base sm:text-lg font-bold font-mono-tabular text-slate-800">
            {formatHoursLabel(totals.night).replace(' h', 'h')}
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl px-1 py-2.5">
          <div className="text-[10px] font-semibold text-slate-500">Extra</div>
          <div className="text-base sm:text-lg font-bold font-mono-tabular text-[#7c5800]">
            {totals.extra > 0 ? formatHoursLabel(totals.extra).replace(' h', 'h') : '0h'}
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#d8e1de] rounded-2xl p-2.5 sm:p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="text-sm font-bold text-slate-900">Calendario de {monthLabel}</h3>
          <span className="text-[11px] text-slate-500">
            {hideDraftWeeks ? 'Solo semanas publicadas · Toca un día' : 'Toca un día para ver detalle'}
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[10px] font-bold text-slate-500">
          {DAYS.map(d => (
            <div key={d.short} className="py-1">
              {d.short.slice(0, 2)}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: leadingBlanks }).map((_, i) => (
            <div key={`blank-${i}`} className="min-h-[58px] sm:min-h-[74px] rounded-lg sm:rounded-xl bg-slate-50/50" />
          ))}
          {monthDays.map(item => {
            const sched = schedMap.get(item.weekId);
            const rawShift = item.entry ? shiftMap.get(item.entry.shiftTypeId) : undefined;
            const sh = rawShift ? applyOverrides([rawShift], sched?.shiftOverrides)[0] : undefined;
            const vis = sh ? getShiftVisualStyle(sh) : null;
            const hiddenDraft = hideDraftWeeks && !item.isPublished;
            const isSelected = selectedDayItem?.iso === item.iso;
            const isToday = item.iso === todayIso;

            return (
              <button
                key={item.iso}
                type="button"
                onClick={() => setSelectedDayIso(item.iso)}
                className={`min-h-[58px] sm:min-h-[74px] rounded-lg sm:rounded-xl border p-1 sm:p-1.5 flex flex-col justify-between text-left cursor-pointer transition-colors ${
                  isSelected
                    ? 'ring-2 ring-[#006356] border-[#006356]'
                    : isToday
                    ? 'border-[#c59316] bg-[#fef9e7]/40'
                    : item.isWeekend
                    ? 'bg-slate-50/90 border-slate-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] font-mono-tabular font-bold text-slate-800 leading-none">
                    {item.dayNum}
                  </span>
                  {item.entry?.extraHours ? (
                    <span className="text-[8.5px] font-bold text-[#7c5800] leading-none">
                      +{item.entry.extraHours}h
                    </span>
                  ) : null}
                </div>

                {hiddenDraft ? (
                  <div className="text-[9px] text-slate-400 text-center py-1">Pend.</div>
                ) : sh && vis ? (
                  <div
                    className="w-full rounded-md sm:rounded-lg border px-0.5 py-1 text-center"
                    style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                  >
                    <div className="text-[11px] sm:text-xs font-bold leading-none font-mono-tabular">
                      {sh.code}
                    </div>
                    {!isAbsenceShift(sh) && (
                      <div
                        className="text-[8.5px] sm:text-[9.5px] font-mono-tabular leading-tight mt-0.5 tracking-tight"
                        style={{ color: vis.subText }}
                      >
                        <span className="sm:hidden">{formatCompactHours(sh.startTime, sh.endTime)}</span>
                        <span className="hidden sm:inline">{sh.startTime}–{sh.endTime}</span>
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

      {selectedDayItem && (
        <div className="bg-white border border-[#d8e1de] rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-slate-500">Día seleccionado</div>
            <div className="text-sm font-bold text-slate-900">
              {selectedDayItem.dayFull} {selectedDayItem.dayNum} · {monthLabel}
            </div>
            {selShift && !selHiddenDraft && (
              <div className="text-xs text-slate-600 mt-0.5">{selShift.name}</div>
            )}
            {selectedDayItem.entry?.extraHours && !selHiddenDraft ? (
              <div className="text-xs font-semibold text-[#7c5800] mt-0.5">
                +{formatHoursLabel(selectedDayItem.entry.extraHours)} extra
              </div>
            ) : null}
            {selectedDayItem.entry?.note && !selHiddenDraft && (
              <div className="text-xs text-slate-600 mt-0.5 break-words">
                Nota: {selectedDayItem.entry.note}
              </div>
            )}
          </div>
          {selHiddenDraft ? (
            <span className="text-xs text-slate-400 shrink-0">Pendiente de publicar</span>
          ) : selShift && selVis ? (
            <div
              className="rounded-xl border px-3.5 py-2 text-center shrink-0 min-w-[96px]"
              style={{ backgroundColor: selVis.bg, borderColor: selVis.border, color: selVis.text }}
            >
              <div className="text-base font-bold font-mono-tabular leading-tight">{selShift.code}</div>
              {!isAbsenceShift(selShift) && (
                <div
                  className="text-xs font-mono-tabular font-medium mt-0.5"
                  style={{ color: selVis.subText }}
                >
                  {selShift.startTime}–{selShift.endTime}
                </div>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-400 shrink-0">Sin asignar</span>
          )}
        </div>
      )}

      {upcoming7.some(u => u.entry) && (
        <div className="bg-white border border-[#d8e1de] rounded-2xl p-3.5 sm:p-5 space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900">Próximos 7 días</h3>
          <div className="divide-y divide-slate-100 sm:divide-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:gap-2">
            {upcoming7.map(u => {
              const sched = schedMap.get(u.weekId);
              const rawShift = u.entry ? shiftMap.get(u.entry.shiftTypeId) : undefined;
              const sh = rawShift ? applyOverrides([rawShift], sched?.shiftOverrides)[0] : undefined;
              const vis = sh ? getShiftVisualStyle(sh) : null;
              return (
                <div
                  key={u.iso}
                  className="py-2.5 sm:rounded-xl sm:border sm:border-slate-200 sm:px-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">{u.dayFull}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-500">{u.iso}</div>
                  </div>
                  {sh && vis ? (
                    <div
                      className="rounded-lg border px-2.5 py-1.5 text-center min-w-[88px]"
                      style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                    >
                      <div className="font-bold text-xs font-mono-tabular">{sh.code}</div>
                      {!isAbsenceShift(sh) && (
                        <div className="text-[10px] font-mono-tabular" style={{ color: vis.subText }}>
                          {sh.startTime}–{sh.endTime}
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      {hideDraftWeeks && !u.isPublished ? 'Pendiente' : 'Sin asignar'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
