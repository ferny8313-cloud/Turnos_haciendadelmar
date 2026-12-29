import React, { useState } from 'react';
import {
  ScheduleEntry,
  ShiftType,
  StatsModalState,
  StatsPeriod,
  Team,
  TeamWorkspace,
} from '../types';
import {
  addDays,
  applyOverrides,
  computeShiftDurationHours,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getShiftVisualStyle,
  isAbsenceShift,
  MONTHS,
  MonthWeekRow,
  parseIsoDate,
  sortTeamMembers,
} from '../utils/dateAndShift';

interface StatsModalProps {
  modal: StatsModalState;
  team: Team;
  ws: TeamWorkspace;
  weekStart: string;
  weekId: string;
  weekLabel: string;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  monthEntries: Record<string, ScheduleEntry[]>;
  allEntries: ScheduleEntry[];
  onChangePeriod: (period: StatsPeriod) => void;
  onSelectMember: (memberId: string) => void;
  onOpenShareMember?: (memberId: string, period: 'mes' | 'semana') => void;
  onClose: () => void;
}

export const StatsModal: React.FC<StatsModalProps> = ({
  modal,
  team,
  ws,
  weekStart,
  weekId,
  weekLabel,
  monthLabel,
  monthRows,
  monthEntries,
  allEntries,
  onChangePeriod,
  onSelectMember,
  onOpenShareMember,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const members = sortTeamMembers(ws.teamMembers);
  const member = members.find(m => m.id === modal.memberId) || members[0];
  const baseShifts = [...ws.shiftTypes].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const schedByWeekId = new Map(ws.schedules.map(s => [s.id, s]));

  const relevantEntries: Array<ScheduleEntry & { resolvedWeekStart: string }> = [];
  if (modal.period === 'semana') {
    ws.entries
      .filter(e => !member || e.memberId === member.id)
      .forEach(e => relevantEntries.push({ ...e, resolvedWeekStart: weekStart }));
  } else if (modal.period === 'mes') {
    monthRows.forEach(row => {
      const list = monthEntries[row.weekId] || [];
      list
        .filter(e => !member || e.memberId === member.id)
        .forEach(e => relevantEntries.push({ ...e, resolvedWeekStart: row.weekStart }));
    });
  } else {
    allEntries
      .filter(e => !member || e.memberId === member.id)
      .forEach(e => {
        const wsFromSched = schedByWeekId.get(e.weekId)?.weekStart;
        const wsFromId = e.weekId.startsWith('sem_')
          ? e.weekId.slice(4).replace(/_/g, '-')
          : weekStart;
        relevantEntries.push({ ...e, resolvedWeekStart: wsFromSched || wsFromId });
      });
  }

  let workedCount = 0;
  let totalWorkHours = 0;
  let totalNightHours = 0;
  let restAndHolidayCount = 0;
  let leaveCount = 0;

  interface BreakdownItem {
    shift: ShiftType;
    count: number;
    hours: number;
    nightHours: number;
    dates: Array<{ iso: string; label: string }>;
  }
  const byShift = new Map<string, BreakdownItem>();

  relevantEntries.forEach(e => {
    const sched = schedByWeekId.get(e.weekId || weekId);
    const effShifts = applyOverrides(baseShifts, sched?.shiftOverrides);
    const shift =
      effShifts.find(s => s.id === e.shiftTypeId) ||
      baseShifts.find(s => s.id === e.shiftTypeId);
    if (!shift) return;

    const abs = isAbsenceShift(shift);
    const dur = abs ? 0 : computeShiftDurationHours(shift.startTime, shift.endTime);
    const night = computeShiftNightHours(shift, member);

    if (!abs) {
      workedCount += 1;
      totalWorkHours += dur;
      totalNightHours += night;
    } else if (
      shift.id === 'estado_libre' ||
      shift.id === 'estado_festivo' ||
      shift.code === 'L' ||
      shift.code === 'D' ||
      shift.code === 'F'
    ) {
      restAndHolidayCount += 1;
    } else {
      leaveCount += 1;
    }

    const iso = addDays(e.resolvedWeekStart, Number(e.dayIndex || 0));
    const dt = parseIsoDate(iso);
    const dateLabel = `${DAYS[e.dayIndex]?.short || ''} ${dt.getDate()} ${MONTHS[dt.getMonth()] || ''}`.trim();

    const prev = byShift.get(shift.id) || {
      shift,
      count: 0,
      hours: 0,
      nightHours: 0,
      dates: [],
    };
    prev.count += 1;
    prev.hours += dur;
    prev.nightHours += night;
    prev.dates.push({ iso, label: dateLabel });
    byShift.set(shift.id, prev);
  });

  const breakdownRows = Array.from(byShift.values()).sort(
    (a, b) => (a.shift.sortOrder || 0) - (b.shift.sortOrder || 0)
  );
  breakdownRows.forEach(r => r.dates.sort((a, b) => a.iso.localeCompare(b.iso)));

  const periodTitle =
    modal.period === 'semana'
      ? `Semana ${weekLabel}`
      : modal.period === 'mes'
      ? `Mes ${monthLabel}`
      : 'Todo el historial guardado';

  const handleCopySummary = async () => {
    if (!member) return;
    const lines = [
      `Conteo de turnos — ${member.name}${member.role ? ` (${member.role})` : ''} · ${team.name}`,
      `Periodo: ${periodTitle}`,
      `Turnos trabajados: ${workedCount} (${formatHoursLabel(totalWorkHours)})`,
      `Horas nocturnas: ${formatHoursLabel(totalNightHours)}`,
      `Días libres / festivos: ${restAndHolidayCount}`,
      `Vacaciones / baja / AP: ${leaveCount}`,
      '',
      ...breakdownRows.map(
        r =>
          `- ${r.shift.code} (${r.shift.name}): ${r.count} día(s)` +
          (r.hours > 0 ? ` · ${formatHoursLabel(r.hours)}` : '') +
          (r.nightHours > 0 ? ` · ${formatHoursLabel(r.nightHours)} noct.` : '') +
          ` -> ${r.dates.map(d => d.label).join(', ')}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#d8e1de] rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#d8e1de] bg-[#edf3f1]/60 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#004d43]">
              Conteo por persona · {team.name}
            </h3>
            <p className="text-xs text-slate-600">{periodTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(
                [
                  { id: 'semana', label: 'Semana actual' },
                  { id: 'mes', label: 'Mes completo' },
                  { id: 'todo', label: 'Todo el historial' },
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangePeriod(tab.id)}
                  className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                    modal.period === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {members.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={member?.id || ''}
                  onChange={e => onSelectMember(e.target.value)}
                  className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white font-medium text-slate-800"
                >
                  {members.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.role ? ` (${m.role})` : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {copied ? '¡Copiado!' : 'Copiar resumen'}
                </button>
                {onOpenShareMember && member && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenShareMember(
                        member.id,
                        modal.period === 'semana' ? 'semana' : 'mes'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-xs font-semibold text-white cursor-pointer"
                  >
                    Compartir turno
                  </button>
                )}
              </div>
            )}
          </div>

          {members.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {members.map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMember(m.id)}
                  className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
                    m.id === member?.id
                      ? 'bg-[#006356] text-white border-[#006356]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {m.name}
                </button>
              ))}
            </div>
          )}

          {modal.loading ? (
            <div className="py-10 text-center text-xs text-slate-500">Cargando historial completo...</div>
          ) : !member ? (
            <div className="py-10 text-center text-xs text-slate-500">No hay personas en este equipo.</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Turnos trabajados</div>
                  <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">{workedCount}</div>
                  <div className="text-[11px] font-mono-tabular text-slate-500">
                    {formatHoursLabel(totalWorkHours)}
                  </div>
                </div>

                <div className="rounded-xl border border-[#006356]/30 bg-[#edf3f1] p-3">
                  <div className="text-[11px] text-[#004d43] font-medium">Horas nocturnas</div>
                  <div className="text-xl font-bold font-mono-tabular text-[#006356] mt-0.5">
                    {formatHoursLabel(totalNightHours)}
                  </div>
                  <div className="text-[11px] text-[#004d43]/80">Acumulado periodo</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Libres / festivos</div>
                  <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">
                    {restAndHolidayCount}
                  </div>
                  <div className="text-[11px] text-slate-500">Códigos L, D y F</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500 font-medium">Vacaciones / baja / AP</div>
                  <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">{leaveCount}</div>
                  <div className="text-[11px] text-slate-500">Ausencias marcadas</div>
                </div>
              </div>

              {breakdownRows.length === 0 ? (
                <div className="rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                  Sin turnos ni códigos asignados para {member.name} en este periodo.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="text-left px-3 py-2.5 font-semibold">Código / Turno</th>
                        <th className="text-center px-3 py-2.5 font-semibold">Días</th>
                        <th className="text-center px-3 py-2.5 font-semibold">Horas</th>
                        <th className="text-left px-3 py-2.5 font-semibold">Fechas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {breakdownRows.map(row => {
                        const vis = getShiftVisualStyle(row.shift);
                        return (
                          <tr key={row.shift.id}>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className="px-1.5 py-0.5 rounded border font-mono-tabular font-bold text-[11px]"
                                  style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                                >
                                  {row.shift.code}
                                </span>
                                <span className="font-medium text-slate-800">{row.shift.name}</span>
                              </span>
                            </td>
                          <td className="px-3 py-2.5 text-center font-mono-tabular font-bold text-slate-900">
                            {row.count}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono-tabular text-slate-600">
                            {row.hours > 0 ? formatHoursLabel(row.hours) : '—'}
                            {row.nightHours > 0 && (
                              <span className="block text-[10px] text-[#006356]">
                                ({formatHoursLabel(row.nightHours)} noct.)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {row.dates.map((d, i) => (
                                <span
                                  key={`${d.iso}-${i}`}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-tabular text-[11px]"
                                >
                                  {d.label}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
