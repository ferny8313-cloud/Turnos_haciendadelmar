import React from 'react';
import { AppTab, ScheduleScope, Team, ViewMode } from '../types';
import { addDays, getMondayIso, MonthWeekRow } from '../utils/dateAndShift';

interface ScheduleToolbarProps {
  tab: AppTab;
  scope: ScheduleScope;
  weekStart: string;
  weekLabel: string;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  teams: Team[];
  activeTeam: Team | undefined;
  viewMode: ViewMode;
  onChangeScope: (scope: ScheduleScope) => void;
  onSelectWeek: (mondayIso: string) => void;
  onStepMonth: (delta: number) => void;
  onResetCurrentMonth: () => void;
  onOpenStats: () => void;
  onExportPdf: () => void;
  onOpenPlanMonth?: () => void;
  onSelectTeam: (teamId: string) => void;
  onOpenRenameTeam: (team: Team) => void;
  onOpenNewTeam: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  readOnly?: boolean;
  isTechnicianOnly?: boolean;
  myShiftsMode?: boolean;
  onToggleMyShiftsMode?: () => void;
  onOpenSwap?: () => void;
  onOpenBalance?: () => void;
  publishStatus?: 'published' | 'partial' | 'draft';
  onTogglePublish?: () => void;
}

export const ScheduleToolbar: React.FC<ScheduleToolbarProps> = ({
  tab,
  scope,
  weekStart,
  weekLabel,
  monthLabel,
  monthRows,
  teams,
  activeTeam,
  viewMode,
  onChangeScope,
  onSelectWeek,
  onStepMonth,
  onResetCurrentMonth,
  onOpenStats,
  onExportPdf,
  onOpenPlanMonth,
  onSelectTeam,
  onOpenRenameTeam,
  onOpenNewTeam,
  onChangeViewMode,
  readOnly = false,
  isTechnicianOnly = false,
  myShiftsMode = false,
  onToggleMyShiftsMode,
  onOpenSwap,
  onOpenBalance,
  publishStatus,
  onTogglePublish,
}) => {
  const currentMonday = getMondayIso();

  return (
    <div className="bg-white border border-[#d8e1de] rounded-xl p-3 sm:p-4 space-y-3 mb-4 sm:mb-5">
      {tab === 'cuadrante' && (
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 border border-slate-200 rounded-lg p-1 bg-slate-100 text-xs font-medium">
              <button
                type="button"
                onClick={() => onChangeScope('semana')}
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded whitespace-nowrap cursor-pointer ${
                  scope === 'semana' ? 'bg-white font-semibold text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Semana
              </button>
              <button
                type="button"
                onClick={() => onChangeScope('mes')}
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded whitespace-nowrap cursor-pointer ${
                  scope === 'mes' ? 'bg-white font-semibold text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Mes completo
              </button>
            </div>

            {scope === 'semana' ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center justify-between gap-1.5 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => onSelectWeek(addDays(weekStart, -7))}
                    className="min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    ‹ Ant.
                  </button>
                  <span className="text-sm font-semibold text-slate-900 px-1 text-center truncate">
                    {weekLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectWeek(addDays(weekStart, 7))}
                    className="min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    Sig. ›
                  </button>
                </div>
                <input
                  type="date"
                  value={weekStart}
                  onChange={e => {
                    if (e.target.value) {
                      onSelectWeek(getMondayIso(new Date(`${e.target.value}T12:00:00`)));
                    }
                  }}
                  className="hidden sm:block border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono-tabular"
                />
                <div className="flex items-center gap-1 border border-slate-200 rounded-lg p-1 bg-slate-50 text-[11px] overflow-x-auto max-w-full">
                  {[
                    { offset: 0, label: 'Hoy' },
                    { offset: 7, label: '+1 sem' },
                    { offset: 14, label: '+2 sem' },
                    { offset: 21, label: '+3 sem' },
                  ].map(item => (
                    <button
                      key={item.offset}
                      type="button"
                      onClick={() => onSelectWeek(addDays(currentMonday, item.offset))}
                      className={`px-2.5 py-1 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                        weekStart === addDays(currentMonday, item.offset)
                          ? 'bg-white font-semibold text-[#006356]'
                          : 'text-slate-600'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onStepMonth(-1)}
                  className="min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  ‹ Ant.
                </button>
                <span className="text-sm font-semibold text-slate-900 px-1 text-center truncate">
                  {monthLabel}
                </span>
                <button
                  type="button"
                  onClick={() => onStepMonth(1)}
                  className="min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  Sig. ›
                </button>
                <button
                  type="button"
                  onClick={onResetCurrentMonth}
                  className="hidden sm:inline-block px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  Mes actual
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 sm:pb-0 sm:flex-wrap">
            {publishStatus && (
              <span
                className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                  publishStatus === 'published'
                    ? 'text-emerald-700'
                    : publishStatus === 'partial'
                    ? 'text-amber-700'
                    : 'text-slate-500'
                }`}
              >
                {publishStatus === 'published'
                  ? 'Publicado'
                  : publishStatus === 'partial'
                  ? 'Parcial'
                  : 'Borrador'}
              </span>
            )}
            {!readOnly && onTogglePublish && (
              <button
                type="button"
                onClick={onTogglePublish}
                className="min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-semibold border border-[#006356]/30 bg-white text-[#006356] rounded-lg hover:bg-[#edf3f1] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {publishStatus === 'published'
                  ? scope === 'mes'
                    ? 'Mes a borrador'
                    : 'Semana a borrador'
                  : scope === 'mes'
                  ? 'Publicar mes'
                  : 'Publicar semana'}
              </button>
            )}
            {onToggleMyShiftsMode && (
              <button
                type="button"
                onClick={onToggleMyShiftsMode}
                className={`min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-semibold border rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  myShiftsMode
                    ? 'border-[#006356] bg-[#006356] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {myShiftsMode ? 'Ver equipo' : 'Mis turnos'}
              </button>
            )}
            {!isTechnicianOnly && (
              <button
                type="button"
                onClick={onOpenStats}
                className="min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Conteo por persona
              </button>
            )}
            {!isTechnicianOnly && onOpenBalance && (
              <button
                type="button"
                onClick={onOpenBalance}
                className="min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Balance
              </button>
            )}
            {!readOnly && onOpenSwap && (
              <button
                type="button"
                onClick={onOpenSwap}
                className="min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-medium border border-[#d6b358] bg-[#fef9e7] text-[#7a5400] rounded-lg hover:bg-[#fdf2cc] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Intercambiar
              </button>
            )}
            {!readOnly && onOpenPlanMonth && (
              <button
                type="button"
                onClick={onOpenPlanMonth}
                className="min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold border border-[#006356]/35 bg-[#edf3f1] text-[#004d43] rounded-lg hover:bg-[#dfebe7] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Planificar mes y reglas
              </button>
            )}
            <button
              type="button"
              onClick={onExportPdf}
              className="min-h-[38px] sm:min-h-0 px-4 py-2 text-xs font-medium bg-[#006356] text-white rounded-lg hover:bg-[#004d43] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {scope === 'mes' ? 'Imprimir mes (PDF)' : 'Imprimir semana (PDF)'}
            </button>
          </div>
        </div>
      )}

      {scope === 'semana' && tab === 'cuadrante' && (
        <div className="border-t border-slate-100 pt-2.5 flex items-center gap-2 overflow-x-auto text-[11px]">
          <span className="text-slate-500 font-medium whitespace-nowrap">Semanas de {monthLabel}:</span>
          {monthRows.map(r => (
            <button
              key={r.weekStart}
              type="button"
              onClick={() => onSelectWeek(r.weekStart)}
              className={`px-2.5 py-1 rounded border whitespace-nowrap cursor-pointer ${
                r.weekStart === weekStart
                  ? 'border-[#006356] bg-[#edf3f1] text-[#004d43] font-semibold'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {r.shortRange}
            </button>
          ))}
        </div>
      )}

      <div className={`${tab === 'cuadrante' ? 'border-t border-slate-100 pt-3' : ''} flex flex-wrap items-center justify-between gap-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Equipos:</span>
          {teams.map(t => {
            const isActive = t.id === activeTeam?.id;
            return (
              <div
                key={t.id}
                className={`inline-flex items-center rounded-lg border overflow-hidden ${
                  isActive
                    ? 'bg-[#edf3f1] border-[#006356]/45 text-[#004d43]'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTeam(t.id)}
                  className={`px-3 py-1.5 text-xs whitespace-nowrap cursor-pointer ${isActive ? 'font-semibold' : ''}`}
                >
                  {t.name}
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => onOpenRenameTeam(t)}
                    title="Editar nombre del equipo"
                    className={`px-2 py-1.5 text-[11px] text-slate-400 hover:text-[#006356] border-l cursor-pointer ${
                      isActive ? 'border-[#006356]/25' : 'border-slate-200'
                    }`}
                  >
                    Editar
                  </button>
                )}
              </div>
            );
          })}
          {!readOnly && (
            <button
              type="button"
              onClick={onOpenNewTeam}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-dashed border-[#006356]/45 text-[#006356] hover:bg-[#edf3f1] whitespace-nowrap cursor-pointer"
            >
              + Nuevo equipo
            </button>
          )}
        </div>

        {teams.length > 1 && tab === 'cuadrante' && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => onChangeViewMode('all')}
              className={`px-3 py-1 rounded whitespace-nowrap cursor-pointer font-semibold transition-colors ${
                viewMode === 'all'
                  ? 'bg-[#006356] text-white shadow-xs'
                  : 'bg-amber-100 text-amber-950 border border-amber-300 hover:bg-amber-200'
              }`}
            >
              Ver todo ({teams.length} equipos)
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('single')}
              className={`px-2.5 py-1 rounded whitespace-nowrap cursor-pointer ${
                viewMode === 'single' ? 'bg-white font-semibold text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Solo {activeTeam?.name || ''}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
