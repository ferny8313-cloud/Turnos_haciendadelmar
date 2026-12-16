import React from 'react';
import { Team, TeamWorkspace } from '../types';

interface HistoryTabProps {
  team: Team;
  ws: TeamWorkspace;
  currentWeekId: string;
  onOpenWeek: (weekStart: string) => void;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({
  team,
  ws,
  currentWeekId,
  onOpenWeek,
}) => {
  const sorted = [...ws.schedules].sort((a, b) =>
    String(b.weekStart || '').localeCompare(String(a.weekStart || ''))
  );

  return (
    <section className="space-y-4">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4">
        <h2 className="text-base font-bold text-slate-900">Historial de semanas · {team.name}</h2>
        <p className="text-xs text-slate-500">
          Semanas guardadas con cuadrante, instrucciones de rotación o ajustes horarios propios.
        </p>
      </div>

      {sorted.length === 0 ? (
        <div className="bg-white border border-[#d8e1de] rounded-xl p-10 text-center text-xs text-slate-500">
          Aún no hay semanas guardadas en este equipo. Asigna un turno o organiza el cuadrante para crear la primera.
        </div>
      ) : (
        <div className="bg-white border border-[#d8e1de] rounded-xl divide-y divide-slate-200 overflow-hidden">
          {sorted.map(sched => {
            const isCurrent = sched.id === currentWeekId;
            return (
              <div
                key={sched.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#f6f8f7]"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{sched.label || sched.weekStart}</span>
                    <span className="font-mono-tabular text-xs text-slate-400">{sched.weekStart}</span>
                    {isCurrent && (
                      <span className="text-xs font-semibold text-[#006356]">· Semana abierta</span>
                    )}
                  </div>
                  {sched.summary && (
                    <p className="text-xs text-slate-600 line-clamp-2">{sched.summary}</p>
                  )}
                  {sched.instructions && (
                    <p className="text-xs text-slate-400 line-clamp-1">Criterios: {sched.instructions}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenWeek(sched.weekStart)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#d8e1de] bg-white text-slate-700 hover:bg-[#edf3f1] hover:border-[#006356]/45 hover:text-[#004d43] cursor-pointer shrink-0"
                >
                  Abrir semana
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
