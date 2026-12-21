import React, { useState } from 'react';
import { ShiftType, Team, TeamWorkspace } from '../types';
import {
  computeShiftDurationHours,
  computeShiftNightHours,
  formatHoursLabel,
  getShiftVisualStyle,
  isAbsenceShift,
  isTardeShiftMissingNight,
} from '../utils/dateAndShift';

interface ShiftsTabProps {
  team: Team;
  ws: TeamWorkspace;
  onNewShift: () => void;
  onNewAbsence: () => void;
  onEditTime: (shiftId: string) => void;
  onEditNight: (shiftId: string) => void;
  onDeleteShift: (shiftId: string) => void;
  onEnableTardeNightHours: () => Promise<void> | void;
  onLoadSsttShifts: () => Promise<void> | void;
  readOnly?: boolean;
}

export const ShiftsTab: React.FC<ShiftsTabProps> = ({
  team,
  ws,
  onNewShift,
  onNewAbsence,
  onEditTime,
  onEditNight,
  onDeleteShift,
  onEnableTardeNightHours,
  onLoadSsttShifts,
  readOnly = false,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const sorted = [...ws.shiftTypes].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const workShifts = sorted.filter(s => !isAbsenceShift(s));
  const absenceShifts = sorted.filter(s => isAbsenceShift(s));
  const missingTardeNight = workShifts.some(isTardeShiftMissingNight);

  const renderShiftRow = (shift: ShiftType, absence: boolean) => {
    const nightH = computeShiftNightHours(shift);
    const durH = computeShiftDurationHours(shift.startTime, shift.endTime);
    const isFixedNight = shift.nightStartTime === '00:00' && shift.nightEndTime === '00:00';
    const isConfirmDel = confirmDeleteId === shift.id;

    const vis = getShiftVisualStyle(shift);

    return (
      <div
        key={shift.id}
        className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/40"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="w-11 h-9 rounded-lg border flex items-center justify-center font-mono-tabular font-bold text-xs shrink-0"
            style={{
              backgroundColor: vis.bg,
              borderColor: vis.border,
              color: vis.text,
            }}
          >
            {shift.code}
          </span>

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">{shift.name}</span>
              {!shift.active && (
                <span className="text-xs text-slate-400">(Desactivado)</span>
              )}
            </div>

            {absence ? (
              <div className="text-xs text-slate-500">Estado / ausencia sin cómputo horario</div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-tabular">
                <span>
                  {shift.startTime} – {shift.endTime} ({formatHoursLabel(durH)})
                </span>
                <span>·</span>
                <span>
                  Personal: {shift.minStaff}–{shift.maxStaff}
                </span>
                {shift.hasNightHours && (
                  <>
                    <span>·</span>
                    <span className="text-[#006356] font-semibold">
                      Nocturnidad: {formatHoursLabel(nightH)}{' '}
                      {isFixedNight
                        ? '(fijas)'
                        : `(${shift.nightStartTime || '22:00'}–${shift.nightEndTime || '06:00'})`}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
            {!absence && (
              <>
                <button
                  type="button"
                  onClick={() => onEditTime(shift.id)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  Cambiar horario
                </button>
                <button
                  type="button"
                  onClick={() => onEditNight(shift.id)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#006356]/30 bg-[#edf3f1] text-[#004d43] hover:bg-[#deebe7] font-medium cursor-pointer"
                >
                  Nocturnidad
                </button>
              </>
            )}
            {isConfirmDel ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteShift(shift.id);
                    setConfirmDeleteId(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-medium cursor-pointer"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(shift.id)}
                className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 font-medium cursor-pointer"
              >
                Eliminar
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-5">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Turnos y códigos · {team.name}</h2>
          <p className="text-xs text-slate-500">
            Configura horarios base, cobertura mínima/máxima, horas nocturnas (22:00–06:00) y códigos SSTT.
          </p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                try {
                  await onLoadSsttShifts();
                } finally {
                  setBusyAction(false);
                }
              }}
              className="px-3.5 py-2 text-xs font-medium border border-[#006356]/30 bg-[#edf3f1] text-[#004d43] rounded-lg hover:bg-[#deebe7] cursor-pointer"
            >
              Cargar códigos SSTT
            </button>
            <button
              type="button"
              onClick={onNewAbsence}
              className="px-3.5 py-2 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              + Nuevo estado / ausencia
            </button>
            <button
              type="button"
              onClick={onNewShift}
              className="px-4 py-2 text-xs font-medium bg-[#006356] text-white rounded-lg hover:bg-[#004d43] cursor-pointer"
            >
              + Nuevo turno
            </button>
          </div>
        )}
      </div>

      {!readOnly && missingTardeNight && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <span>
            Hay turnos con horario de tarde hasta las 00:00 sin cómputo automático de 2 h nocturnas (22:00–06:00).
          </span>
          <button
            type="button"
            disabled={busyAction}
            onClick={async () => {
              setBusyAction(true);
              try {
                await onEnableTardeNightHours();
              } finally {
                setBusyAction(false);
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer shrink-0"
          >
            Activar 2 h nocturnas en Tarde
          </button>
        </div>
      )}

      <div className="bg-white border border-[#d8e1de] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#d8e1de] bg-[#edf3f1] text-xs font-semibold text-[#004d43]">
          Turnos de trabajo ({workShifts.length})
        </div>
        {workShifts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No hay turnos de trabajo configurados.</div>
        ) : (
          <div className="divide-y divide-slate-200">{workShifts.map(s => renderShiftRow(s, false))}</div>
        )}
      </div>

      <div className="bg-white border border-[#d8e1de] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#d8e1de] bg-[#edf3f1] text-xs font-semibold text-[#004d43]">
          Libranzas, bajas y festivos ({absenceShifts.length})
        </div>
        {absenceShifts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No hay códigos de ausencia configurados.</div>
        ) : (
          <div className="divide-y divide-slate-200">{absenceShifts.map(s => renderShiftRow(s, true))}</div>
        )}
      </div>
    </section>
  );
};
