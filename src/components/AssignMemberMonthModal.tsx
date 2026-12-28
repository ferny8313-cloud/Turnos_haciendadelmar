import React, { useMemo, useState } from 'react';
import { Team, TeamMember, TeamWorkspace } from '../types';
import {
  getAllowedShiftsForMember,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscineroMember,
  MonthWeekRow,
  sortTeamMembers,
} from '../utils/dateAndShift';

export interface AssignMemberMonthParams {
  memberId: string;
  shiftTypeId: string;
  fromDay: number;
  toDay: number;
  onlyEmpty: boolean;
  note: string;
}

export interface AssignMemberMonthResult {
  updatedDays: number;
  skippedDays: number;
}

interface AssignMemberMonthModalProps {
  team: Team;
  ws: TeamWorkspace;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  initialMemberId?: string;
  initialShiftId?: string;
  onApply: (params: AssignMemberMonthParams) => Promise<AssignMemberMonthResult>;
  onClose: () => void;
}

export const AssignMemberMonthModal: React.FC<AssignMemberMonthModalProps> = ({
  team,
  ws,
  monthLabel,
  monthRows,
  initialMemberId,
  initialShiftId,
  onApply,
  onClose,
}) => {
  const activeMembers = useMemo(
    () => sortTeamMembers(ws.teamMembers.filter(m => m.active)),
    [ws.teamMembers]
  );

  const inMonthDayNumbers = useMemo(() => {
    const nums: number[] = [];
    monthRows.forEach(r => {
      r.dates.forEach(d => {
        if (d.inMonth) nums.push(d.dayNumber);
      });
    });
    return nums.sort((a, b) => a - b);
  }, [monthRows]);

  const minDay = inMonthDayNumbers[0] || 1;
  const maxDay = inMonthDayNumbers[inMonthDayNumbers.length - 1] || 31;

  const activeShifts = useMemo(
    () => ws.shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [ws.shiftTypes]
  );
  const absShifts = useMemo(() => activeShifts.filter(s => isAbsenceShift(s)), [activeShifts]);
  const workShifts = useMemo(() => activeShifts.filter(s => !isAbsenceShift(s)), [activeShifts]);

  const defaultMemberId = useMemo(() => {
    if (initialMemberId && activeMembers.some(m => m.id === initialMemberId)) {
      return initialMemberId;
    }
    return activeMembers[0]?.id || '';
  }, [initialMemberId, activeMembers]);

  const [memberId, setMemberId] = useState<string>(defaultMemberId);
  const [shiftTypeId, setShiftTypeId] = useState<string>(() => {
    if (initialShiftId && activeShifts.some(s => s.id === initialShiftId)) {
      return initialShiftId;
    }
    const baja = absShifts.find(s => s.id === 'estado_enfermo' || s.code.toUpperCase() === 'IT' || s.code.toUpperCase() === 'BE');
    return baja?.id || absShifts[0]?.id || activeShifts[0]?.id || '';
  });
  const [rangeMode, setRangeMode] = useState<'full' | 'range'>('full');
  const [fromDay, setFromDay] = useState<number>(minDay);
  const [toDay, setToDay] = useState<number>(maxDay);
  const [onlyEmpty, setOnlyEmpty] = useState<boolean>(false);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const selectedMember: TeamMember | undefined = activeMembers.find(m => m.id === memberId);
  const selectedShift = shiftTypeId === '__CLEAR__' ? null : activeShifts.find(s => s.id === shiftTypeId);

  const effectiveFrom = rangeMode === 'full' ? minDay : Math.max(minDay, Math.min(maxDay, fromDay));
  const effectiveTo = rangeMode === 'full' ? maxDay : Math.max(effectiveFrom, Math.min(maxDay, toDay));
  const targetDaysCount = inMonthDayNumbers.filter(d => d >= effectiveFrom && d <= effectiveTo).length;

  const preferredWorkShifts = selectedMember
    ? getAllowedShiftsForMember(selectedMember, workShifts)
    : workShifts;
  const preferredIdSet = new Set(preferredWorkShifts.map(s => s.id));
  const secondaryWorkShifts = workShifts.filter(s => !preferredIdSet.has(s.id));
  const isPiscinero = selectedMember ? isPiscineroMember(selectedMember) : false;

  const handleSubmit = async (overrideShiftId?: string) => {
    const finalShiftId = overrideShiftId || shiftTypeId;
    if (!selectedMember || !finalShiftId || submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await onApply({
        memberId: selectedMember.id,
        shiftTypeId: finalShiftId,
        fromDay: effectiveFrom,
        toDay: effectiveTo,
        onlyEmpty: finalShiftId === '__CLEAR__' ? false : onlyEmpty,
        note: note.trim(),
      });
      if (res.updatedDays === 0 && res.skippedDays > 0) {
        setFeedback({
          kind: 'info',
          text: `No había días vacíos en ese rango (${res.skippedDays} días ya tenían turno). Desmarca "Solo días vacíos" si quieres sobrescribirlos.`,
        });
        setSubmitting(false);
        return;
      }
      onClose();
    } catch {
      setFeedback({
        kind: 'error',
        text: 'No se pudo aplicar el turno al mes. Inténtalo de nuevo.',
      });
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={submitting ? undefined : onClose}
    >
      <div
        className="bg-white border border-[#d8e1de] rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-bold leading-tight">
              Asignar turno al mes · {monthLabel}
            </h3>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              {team.name} · Marca todo el mes o un tramo en modo manual (baja, SFD, vacaciones, etc.)
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="text-white/85 hover:text-white text-xs font-semibold px-2.5 py-1 rounded-lg hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {activeMembers.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-center">
              No hay personas activas en este equipo.
            </div>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Trabajador</span>
                <select
                  value={memberId}
                  onChange={e => {
                    setMemberId(e.target.value);
                    setConfirmClear(false);
                    setFeedback(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                >
                  {activeMembers.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.role ? ` · ${m.role}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-2">
                <div className="font-semibold text-slate-700">Ausencias / bajas / estados</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {absShifts.map(sh => {
                    const vis = getShiftVisualStyle(sh);
                    const isSel = shiftTypeId === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => {
                          setShiftTypeId(sh.id);
                          setFeedback(null);
                        }}
                        className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-left text-xs font-semibold cursor-pointer transition-all ${
                          isSel ? 'ring-2 ring-[#006356] shadow-xs scale-[1.01]' : 'hover:opacity-95'
                        }`}
                        style={{
                          backgroundColor: vis.bg,
                          borderColor: isSel ? '#004d43' : vis.border,
                          color: vis.text,
                        }}
                      >
                        <span className="font-mono-tabular font-bold shrink-0">{sh.code}</span>
                        <span className="truncate">{sh.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-slate-700">
                  {isPiscinero ? 'Turnos de Piscina' : 'Turnos de trabajo'}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {preferredWorkShifts.map(sh => {
                    const vis = getShiftVisualStyle(sh);
                    const isSel = shiftTypeId === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => {
                          setShiftTypeId(sh.id);
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-all ${
                          isSel ? 'ring-2 ring-[#006356] shadow-xs scale-[1.01]' : 'hover:opacity-95'
                        }`}
                        style={{
                          backgroundColor: vis.bg,
                          borderColor: isSel ? '#004d43' : vis.border,
                          color: vis.text,
                        }}
                      >
                        <span className="flex items-center gap-1 truncate">
                          <span className="font-mono-tabular font-bold">{sh.code}</span>
                          <span className="truncate">{sh.name}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {secondaryWorkShifts.length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400">Otros turnos</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {secondaryWorkShifts.map(sh => {
                        const vis = getShiftVisualStyle(sh);
                        const isSel = shiftTypeId === sh.id;
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            onClick={() => {
                              setShiftTypeId(sh.id);
                              setFeedback(null);
                            }}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              isSel ? 'ring-2 ring-[#006356] shadow-xs' : 'hover:opacity-95'
                            }`}
                            style={{
                              backgroundColor: vis.bg,
                              borderColor: isSel ? '#004d43' : vis.border,
                              color: vis.text,
                            }}
                          >
                            <span className="font-mono-tabular font-bold">{sh.code}</span>
                            <span className="truncate">{sh.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-700 mr-1">Días a marcar:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRangeMode('full');
                      setFeedback(null);
                    }}
                    className={`px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                      rangeMode === 'full'
                        ? 'bg-[#006356] border-[#006356] text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Todo el mes ({inMonthDayNumbers.length} días)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRangeMode('range');
                      setFeedback(null);
                    }}
                    className={`px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                      rangeMode === 'range'
                        ? 'bg-[#006356] border-[#006356] text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Rango de días
                  </button>
                </div>

                {rangeMode === 'range' && (
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5">
                      <span className="text-slate-600 font-medium">Del día</span>
                      <input
                        type="number"
                        min={minDay}
                        max={maxDay}
                        value={fromDay}
                        onChange={e => {
                          const v = Math.max(minDay, Math.min(maxDay, Number(e.target.value) || minDay));
                          setFromDay(v);
                          if (v > toDay) setToDay(v);
                        }}
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono-tabular font-bold"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span className="text-slate-600 font-medium">al día</span>
                      <input
                        type="number"
                        min={effectiveFrom}
                        max={maxDay}
                        value={toDay}
                        onChange={e => {
                          const v = Math.max(effectiveFrom, Math.min(maxDay, Number(e.target.value) || maxDay));
                          setToDay(v);
                        }}
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono-tabular font-bold"
                      />
                    </label>
                    <span className="text-slate-500 text-[11px]">({targetDaysCount} días)</span>
                  </div>
                )}

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyEmpty}
                    onChange={e => {
                      setOnlyEmpty(e.target.checked);
                      setFeedback(null);
                    }}
                    className="rounded border-slate-300 text-[#006356] focus:ring-[#006356]"
                  />
                  <span className="text-slate-700 font-medium">
                    Solo rellenar días vacíos (no sobrescribir turnos ya puestos)
                  </span>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Nota opcional (se guarda en esos días)</span>
                <input
                  type="text"
                  maxLength={300}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Ej.: Baja médica, fuera de temporada (SFD), etc."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                />
              </label>

              {feedback && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                    feedback.kind === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="pt-1 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={submitting || !selectedMember || !selectedShift || targetDaysCount === 0}
                  onClick={() => handleSubmit()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#006356] hover:bg-[#004d43] text-white text-sm font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Aplicando...'
                    : selectedMember && selectedShift
                    ? `Aplicar ${selectedShift.code} (${selectedShift.name}) a ${selectedMember.name} · ${targetDaysCount} ${
                        targetDaysCount === 1 ? 'día' : 'días'
                      }`
                    : 'Aplicar al mes'}
                </button>

                {selectedMember && (
                  confirmClear ? (
                    <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
                      <span className="text-[11px] text-rose-800 font-medium flex-1">
                        ¿Vaciar los {targetDaysCount} días de {selectedMember.name}?
                      </span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmit('__CLEAR__')}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Sí, vaciar
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setConfirmClear(false)}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-600 text-[11px] font-medium cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirmClear(true)}
                      className="w-full py-1.5 px-3 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
                    >
                      Vaciar {rangeMode === 'full' ? 'todo el mes' : `del día ${effectiveFrom} al ${effectiveTo}`} de {selectedMember.name}
                    </button>
                  )
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
