import React from 'react';
import { Team, TeamWorkspace } from '../types';

interface HistoryTabProps {
  team: Team;
  ws: TeamWorkspace;
  currentWeekId: string;
  onOpenWeek: (weekStart: string) => void;
}

const ACTION_LABELS: Record<string, string> = {
  edit: 'Edición',
  swap: 'Intercambio',
  publish: 'Publicado',
  unpublish: 'Borrador',
  clear: 'Vaciado',
  plan: 'Planificación',
  restore: 'Restauración',
};

export const HistoryTab: React.FC<HistoryTabProps> = ({
  team,
  ws,
  currentWeekId,
  onOpenWeek,
}) => {
  const sorted = [...ws.schedules].sort((a, b) =>
    String(b.weekStart || '').localeCompare(String(a.weekStart || ''))
  );
  const recentChanges = [...(ws.changes || [])].sort((a, b) =>
    String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
  );

  return (
    <section className="space-y-5">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4">
        <h2 className="text-base font-bold text-slate-900">Historial de semanas · {team.name}</h2>
        <p className="text-xs text-slate-500">
          Estado de publicación (Borrador / Publicado), semanas guardadas y registro de últimos cambios.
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
            const isPub = sched.status === 'published';
            return (
              <div
                key={sched.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#f6f8f7]"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{sched.label || sched.weekStart}</span>
                    <span className="font-mono-tabular text-xs text-slate-400">{sched.weekStart}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        isPub
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {isPub ? 'Publicado' : 'Borrador'}
                    </span>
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

      <div className="bg-white border border-[#d8e1de] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
            Registro de últimos cambios ({recentChanges.length})
          </h3>
        </div>
        {recentChanges.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Los intercambios, publicaciones y cambios importantes aparecerán aquí automáticamente.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {recentChanges.map(ch => (
              <div key={ch.id} className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <span className="inline-block px-1.5 py-0.5 mr-2 rounded bg-[#edf3f1] text-[#004d43] text-[10px] font-semibold">
                    {ACTION_LABELS[ch.action] || ch.action}
                  </span>
                  <span className="text-slate-800">{ch.summary}</span>
                  {ch.weekLabel && (
                    <span className="text-slate-400 ml-1.5">· {ch.weekLabel}</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 font-mono-tabular whitespace-nowrap">
                  {ch.timestamp.replace('T', ' ').slice(0, 16)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
