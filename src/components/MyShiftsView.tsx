import React, { useMemo } from 'react';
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
}) => {
  const activeMembers = useMemo(
    () => sortTeamMembers(ws.teamMembers.filter(m => m.active)),
    [ws.teamMembers]
  );

  const effectiveId = lockedMemberId || selectedMemberId || activeMembers[0]?.id || '';
  const member = activeMembers.find(m => m.id === effectiveId) || activeMembers[0];

  const shiftMap = useMemo(() => new Map(ws.shiftTypes.map(s => [s.id, s])), [ws.shiftTypes]);
  const schedMap = useMemo(() => new Map(ws.schedules.map(s => [s.id, s])), [ws.schedules]);

  const monthPrefix = useMemo(() => {
    const mid = monthRows[Math.floor(monthRows.length / 2)] || monthRows[0];
    return mid ? addDays(mid.weekStart, 3).slice(0, 7) : '';
  }, [monthRows]);

  const monthDays = useMemo(() => {
    const items: Array<{
      iso: string;
      dayNum: number;
      dayShort: string;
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

  const leadingBlanks = useMemo(() => {
    if (monthDays.length === 0) return 0;
    return monthDays[0].dayIndex;
  }, [monthDays]);

  const upcoming7 = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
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
      return { iso, dIdx, weekId: wId, isPublished, entry, dayShort: DAYS[dIdx].short };
    });
  }, [schedMap, teamMonthEntries, member, hideDraftWeeks]);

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
        night += computeShiftNightHours(sh);
      }
    });
    return { worked, rest, vac, night, extra };
  }, [monthDays, shiftMap]);

  if (!member) {
    return (
      <div className="bg-white border border-[#d8e1de] rounded-xl p-8 text-center text-xs text-slate-500">
        No hay personal activo para mostrar en este equipo.
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="bg-white border border-[#d8e1de] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#006356]">
            Mis turnos · {team.name}
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">{member.name}</h2>
          <p className="text-xs text-slate-500">
            {member.role || 'Equipo'} · {monthLabel}
          </p>
        </div>

        {!lockedMemberId && activeMembers.length > 1 && (
          <label className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">Ver persona:</span>
            <select
              value={member.id}
              onChange={e => onSelectMemberId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-medium"
            >
              {activeMembers.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase text-slate-500">Días trab.</div>
          <div className="text-lg font-bold font-mono-tabular text-[#006356]">{totals.worked}</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase text-slate-500">Descansos</div>
          <div className="text-lg font-bold font-mono-tabular text-slate-800">{totals.rest}</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase text-slate-500">Vac / Aus</div>
          <div className="text-lg font-bold font-mono-tabular text-amber-700">{totals.vac}</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3">
          <div className="text-[10px] font-semibold uppercase text-slate-500">Nocturnas</div>
          <div className="text-lg font-bold font-mono-tabular text-slate-800">
            {formatHoursLabel(totals.night)}
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-semibold uppercase text-slate-500">H. Extra</div>
          <div className="text-lg font-bold font-mono-tabular text-[#7c5800]">
            {totals.extra > 0 ? formatHoursLabel(totals.extra) : '0 h'}
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#d8e1de] rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Calendario de {monthLabel}</h3>
          {hideDraftWeeks && (
            <span className="text-[11px] text-slate-500">Solo se muestran semanas publicadas</span>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold text-slate-500">
          {DAYS.map(d => (
            <div key={d.short} className="py-1">
              {d.short}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: leadingBlanks }).map((_, i) => (
            <div key={`blank-${i}`} className="min-h-[68px] rounded-xl bg-slate-50/50" />
          ))}
          {monthDays.map(item => {
            const sched = schedMap.get(item.weekId);
            const rawShift = item.entry ? shiftMap.get(item.entry.shiftTypeId) : undefined;
            const sh = rawShift ? applyOverrides([rawShift], sched?.shiftOverrides)[0] : undefined;
            const vis = sh ? getShiftVisualStyle(sh) : null;
            const hiddenDraft = hideDraftWeeks && !item.isPublished;

            return (
              <div
                key={item.iso}
                className={`min-h-[72px] rounded-xl border p-1.5 flex flex-col justify-between ${
                  item.isWeekend ? 'bg-slate-50/90 border-slate-200' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono-tabular font-bold text-slate-700">
                    {item.dayNum}
                  </span>
                  {item.entry?.extraHours ? (
                    <span className="text-[9px] font-bold text-[#7c5800] bg-[#fef9e7] px-1 rounded">
                      +{item.entry.extraHours}h
                    </span>
                  ) : null}
                </div>

                {hiddenDraft ? (
                  <div className="text-[9px] text-slate-400 text-center py-1">Pend.</div>
                ) : sh && vis ? (
                  <div
                    className="rounded-lg border px-1 py-1 text-center"
                    style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                  >
                    <div className="text-[11px] font-bold leading-tight">{sh.code}</div>
                    {!isAbsenceShift(sh) && (
                      <div className="text-[9px] opacity-85 font-mono-tabular leading-tight mt-0.5 hidden sm:block">
                        {sh.startTime}–{sh.endTime}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-300 text-center py-1">—</div>
                )}

                {item.entry?.note && !hiddenDraft && (
                  <div
                    className="text-[9px] text-slate-500 truncate mt-0.5"
                    title={item.entry.note}
                  >
                    {item.entry.note}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {upcoming7.some(u => u.entry) && (
        <div className="bg-white border border-[#d8e1de] rounded-2xl p-4 sm:p-5 space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900">Próximos 7 días</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {upcoming7.map(u => {
              const sched = schedMap.get(u.weekId);
              const rawShift = u.entry ? shiftMap.get(u.entry.shiftTypeId) : undefined;
              const sh = rawShift ? applyOverrides([rawShift], sched?.shiftOverrides)[0] : undefined;
              const vis = sh ? getShiftVisualStyle(sh) : null;
              return (
                <div
                  key={u.iso}
                  className="rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-800">{u.dayShort}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-500">{u.iso}</div>
                  </div>
                  {sh && vis ? (
                    <div
                      className="rounded-lg border px-2 py-1 text-right"
                      style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                    >
                      <div className="font-bold text-xs">{sh.code}</div>
                      {!isAbsenceShift(sh) && (
                        <div className="text-[10px] opacity-85 font-mono-tabular">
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
