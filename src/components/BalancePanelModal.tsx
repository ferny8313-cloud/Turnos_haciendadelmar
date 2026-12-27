import React, { useMemo } from 'react';
import { ScheduleEntry, Team, TeamWorkspace } from '../types';
import {
  addDays,
  computeShiftNightHours,
  isAbsenceShift,
  isPiscineroMember,
  MonthWeekRow,
  normalizeCodeKey,
  sortTeamMembers,
} from '../utils/dateAndShift';

interface BalancePanelModalProps {
  team: Team;
  ws: TeamWorkspace;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  teamMonthEntries: Record<string, ScheduleEntry[]>;
  onClose: () => void;
}

interface MemberBalanceRow {
  id: string;
  name: string;
  role: string;
  workedDays: number;
  tCount: number;
  m81Count: number;
  m82Count: number;
  mCount: number;
  pmCount: number;
  ptCount: number;
  weekendDays: number;
  restDays: number;
  vacDays: number;
  nightHours: number;
  extraHours: number;
}

export const BalancePanelModal: React.FC<BalancePanelModalProps> = ({
  team,
  ws,
  monthLabel,
  monthRows,
  teamMonthEntries,
  onClose,
}) => {
  const shiftMap = useMemo(() => new Map(ws.shiftTypes.map(s => [s.id, s])), [ws.shiftTypes]);

  const monthPrefix = useMemo(() => {
    const mid = monthRows[Math.floor(monthRows.length / 2)] || monthRows[0];
    if (!mid) return '';
    return addDays(mid.weekStart, 3).slice(0, 7);
  }, [monthRows]);

  const { ssttRows, piscinaRows } = useMemo(() => {
    const active = sortTeamMembers(ws.teamMembers.filter(m => m.active));
    const rowsByMember = new Map<string, MemberBalanceRow>();

    active.forEach(m => {
      rowsByMember.set(m.id, {
        id: m.id,
        name: m.name,
        role: m.role || '',
        workedDays: 0,
        tCount: 0,
        m81Count: 0,
        m82Count: 0,
        mCount: 0,
        pmCount: 0,
        ptCount: 0,
        weekendDays: 0,
        restDays: 0,
        vacDays: 0,
        nightHours: 0,
        extraHours: 0,
      });
    });

    monthRows.forEach(r => {
      const list = teamMonthEntries[r.weekId] || [];
      list.forEach(e => {
        const iso = addDays(r.weekStart, Number(e.dayIndex));
        if (monthPrefix && !iso.startsWith(monthPrefix)) return;
        const row = rowsByMember.get(e.memberId);
        if (!row) return;
        const sh = shiftMap.get(e.shiftTypeId);
        if (!sh) return;
        const code = normalizeCodeKey(sh.code || '');
        const isWknd = Number(e.dayIndex) >= 5;

        if (e.extraHours && e.extraHours > 0) {
          row.extraHours += Number(e.extraHours);
        }

        if (isAbsenceShift(sh)) {
          if (code === 'D' || code === 'DL' || code === 'L' || code === 'LIBRE' || code.includes('DESCANSO')) {
            row.restDays += 1;
          } else {
            row.vacDays += 1;
          }
          return;
        }

        row.workedDays += 1;
        if (isWknd) row.weekendDays += 1;
        const member = active.find(m => m.id === e.memberId);
        row.nightHours += computeShiftNightHours(sh, member);

        if (code === 'M81') row.m81Count += 1;
        else if (code === 'M82') row.m82Count += 1;
        else if (code === 'T' || code === 'T81' || code === 'T82' || code.includes('TARDE')) row.tCount += 1;
        else if (code === 'PM') row.pmCount += 1;
        else if (code === 'PT') row.ptCount += 1;
        else row.mCount += 1;
      });
    });

    const sstt: MemberBalanceRow[] = [];
    const piscina: MemberBalanceRow[] = [];
    active.forEach(m => {
      const r = rowsByMember.get(m.id)!;
      if (isPiscineroMember(m)) piscina.push(r);
      else sstt.push(r);
    });
    return { ssttRows: sstt, piscinaRows: piscina };
  }, [ws.teamMembers, monthRows, teamMonthEntries, monthPrefix, shiftMap]);

  const avg = (list: MemberBalanceRow[], key: keyof MemberBalanceRow) => {
    if (list.length === 0) return 0;
    const sum = list.reduce((acc, r) => acc + Number(r[key] || 0), 0);
    return Math.round((sum / list.length) * 10) / 10;
  };

  const fmtCellClass = (val: number, mean: number, highBad = true) => {
    if (mean <= 0) return 'text-slate-600';
    const diff = val - mean;
    if (highBad && diff >= 2) return 'bg-amber-50 text-amber-900 font-bold';
    if (highBad && diff <= -2) return 'bg-slate-50 text-slate-500';
    return 'text-slate-800';
  };

  const ssttAvgT = avg(ssttRows, 'tCount');
  const ssttAvgM81 = avg(ssttRows, 'm81Count');
  const ssttAvgM82 = avg(ssttRows, 'm82Count');
  const ssttAvgWknd = avg(ssttRows, 'weekendDays');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-4xl bg-white rounded-2xl border border-[#d8e1de] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-bold leading-tight">
              Balance de equidad · {team.name} · {monthLabel}
            </h3>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              Comparativa de carga mensual por persona (en ámbar: +2 días o más sobre la media del equipo).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white text-sm font-semibold px-2 py-1 rounded hover:bg-white/10 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          <div className="space-y-2">
            <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
              Equipo SSTT ({ssttRows.length})
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-[#edf3f1] text-[#004d43] text-[11px] font-bold">
                    <th className="text-left px-3 py-2">Técnico</th>
                    <th className="text-center px-2 py-2">Trab.</th>
                    <th className="text-center px-2 py-2">M</th>
                    <th className="text-center px-2 py-2">T</th>
                    <th className="text-center px-2 py-2">M81</th>
                    <th className="text-center px-2 py-2">M82</th>
                    <th className="text-center px-2 py-2">Sáb/Dom</th>
                    <th className="text-center px-2 py-2">Noct (h)</th>
                    <th className="text-center px-2 py-2">Extra (h)</th>
                    <th className="text-center px-2 py-2">D</th>
                    <th className="text-center px-2 py-2">Vac/Aus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-tabular">
                  {ssttRows.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-sans font-semibold text-slate-900 whitespace-nowrap">
                        {r.name}
                      </td>
                      <td className="px-2 py-2 text-center font-bold">{r.workedDays}</td>
                      <td className="px-2 py-2 text-center">{r.mCount}</td>
                      <td className={`px-2 py-2 text-center ${fmtCellClass(r.tCount, ssttAvgT)}`}>
                        {r.tCount}
                      </td>
                      <td className={`px-2 py-2 text-center ${fmtCellClass(r.m81Count, ssttAvgM81)}`}>
                        {r.m81Count}
                      </td>
                      <td className={`px-2 py-2 text-center ${fmtCellClass(r.m82Count, ssttAvgM82)}`}>
                        {r.m82Count}
                      </td>
                      <td className={`px-2 py-2 text-center ${fmtCellClass(r.weekendDays, ssttAvgWknd)}`}>
                        {r.weekendDays}
                      </td>
                      <td className="px-2 py-2 text-center">{Math.round(r.nightHours * 10) / 10}</td>
                      <td className="px-2 py-2 text-center text-[#7c5800] font-semibold">
                        {r.extraHours > 0 ? Math.round(r.extraHours * 10) / 10 : '—'}
                      </td>
                      <td className="px-2 py-2 text-center text-slate-600">{r.restDays}</td>
                      <td className="px-2 py-2 text-center text-slate-600">{r.vacDays || '—'}</td>
                    </tr>
                  ))}
                  {ssttRows.length > 0 && (
                    <tr className="bg-slate-50 font-bold text-slate-700 border-t border-slate-200">
                      <td className="px-3 py-2 font-sans">Media SSTT</td>
                      <td className="px-2 py-2 text-center">{avg(ssttRows, 'workedDays')}</td>
                      <td className="px-2 py-2 text-center">{avg(ssttRows, 'mCount')}</td>
                      <td className="px-2 py-2 text-center">{ssttAvgT}</td>
                      <td className="px-2 py-2 text-center">{ssttAvgM81}</td>
                      <td className="px-2 py-2 text-center">{ssttAvgM82}</td>
                      <td className="px-2 py-2 text-center">{ssttAvgWknd}</td>
                      <td className="px-2 py-2 text-center">{avg(ssttRows, 'nightHours')}</td>
                      <td className="px-2 py-2 text-center">{avg(ssttRows, 'extraHours')}</td>
                      <td className="px-2 py-2 text-center">{avg(ssttRows, 'restDays')}</td>
                      <td className="px-2 py-2 text-center">{avg(ssttRows, 'vacDays')}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {piscinaRows.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                Piscina ({piscinaRows.length})
              </h4>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full border-collapse min-w-[560px]">
                  <thead>
                    <tr className="bg-[#edf3f1] text-[#004d43] text-[11px] font-bold">
                      <th className="text-left px-3 py-2">Piscinero</th>
                      <th className="text-center px-2 py-2">Trab.</th>
                      <th className="text-center px-2 py-2">PM</th>
                      <th className="text-center px-2 py-2">PT</th>
                      <th className="text-center px-2 py-2">Sáb/Dom</th>
                      <th className="text-center px-2 py-2">Extra (h)</th>
                      <th className="text-center px-2 py-2">D</th>
                      <th className="text-center px-2 py-2">Vac/Aus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-tabular">
                    {piscinaRows.map(r => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-sans font-semibold text-slate-900 whitespace-nowrap">
                          {r.name}
                        </td>
                        <td className="px-2 py-2 text-center font-bold">{r.workedDays}</td>
                        <td className="px-2 py-2 text-center">{r.pmCount + r.mCount}</td>
                        <td className="px-2 py-2 text-center">{r.ptCount + r.tCount}</td>
                        <td className="px-2 py-2 text-center">{r.weekendDays}</td>
                        <td className="px-2 py-2 text-center text-[#7c5800] font-semibold">
                          {r.extraHours > 0 ? Math.round(r.extraHours * 10) / 10 : '—'}
                        </td>
                        <td className="px-2 py-2 text-center text-slate-600">{r.restDays}</td>
                        <td className="px-2 py-2 text-center text-slate-600">{r.vacDays || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
