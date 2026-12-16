import React, { useState } from 'react';
import {
  CellPickerState,
  ClearModalState,
  MemberModalState,
  MonthPickerState,
  ScheduleEntry,
  ShiftModalState,
  ShiftType,
  Team,
  TeamMember,
  TeamModalState,
  TeamWorkspace,
} from '../types';
import {
  addDays,
  applyOverrides,
  COMMON_ROLE_SUGGESTIONS,
  computeNightOverlapHours,
  DAYS,
  formatWeekLabel,
  FULL_MONTHS,
  getAllowedShiftsForMember,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscineroMember,
  normalizeTimeInput,
} from '../utils/dateAndShift';

export const CellPickerModal: React.FC<{
  picker: CellPickerState;
  ws: TeamWorkspace;
  weekStart: string;
  weekId: string;
  onAssign: (shiftTypeId: string, member: TeamMember) => void;
  onDeleteEntry: (entryId: string) => void;
  onClose: () => void;
}> = ({ picker, ws, weekStart, weekId, onAssign, onDeleteEntry, onClose }) => {
  const member = ws.teamMembers.find(m => m.id === picker.memberId);
  if (!member) return null;

  const sched = ws.schedules.find(s => s.id === weekId);
  const effShifts = applyOverrides(
    ws.shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder),
    sched?.shiftOverrides
  );
  const workShifts = effShifts.filter(s => !isAbsenceShift(s));
  const preferredGroupShifts = getAllowedShiftsForMember(member, workShifts);
  const preferredIdSet = new Set(preferredGroupShifts.map(s => s.id));
  const secondaryWorkShifts = workShifts.filter(s => !preferredIdSet.has(s.id));
  const absShifts = effShifts.filter(s => isAbsenceShift(s));
  const cellEntries = ws.entries.filter(
    e => e.memberId === picker.memberId && e.dayIndex === picker.dayIndex
  );
  const dayMeta = DAYS[picker.dayIndex];
  const dayDate = addDays(weekStart, picker.dayIndex);
  const isPiscinero = isPiscineroMember(member);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {member.name} · {dayMeta?.full} {dayDate.slice(8)}
            </h3>
            <p className="text-xs text-slate-500">
              {isPiscinero ? 'Rotación Piscina · ' : ''}Elige un turno o código para asignar
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-600">
              {secondaryWorkShifts.length > 0
                ? isPiscinero
                  ? 'Turnos de Piscina'
                  : 'Turnos SSTT'
                : 'Turnos de trabajo'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {preferredGroupShifts.map(sh => {
                const vis = getShiftVisualStyle(sh);
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => {
                      onAssign(sh.id, member);
                      onClose();
                    }}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="font-mono-tabular font-bold">{sh.code}</span>
                      <span className="truncate">{sh.name}</span>
                    </span>
                    <span className="font-mono-tabular text-[10px] shrink-0" style={{ color: vis.subText }}>
                      {sh.startTime.slice(0, 2)}–{sh.endTime.slice(0, 2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {secondaryWorkShifts.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400">Otros turnos</div>
              <div className="grid grid-cols-2 gap-1.5">
                {secondaryWorkShifts.map(sh => {
                  const vis = getShiftVisualStyle(sh);
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => {
                        onAssign(sh.id, member);
                        onClose();
                      }}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-[11px] font-semibold cursor-pointer"
                      style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="font-mono-tabular font-bold">{sh.code}</span>
                        <span className="truncate">{sh.name}</span>
                      </span>
                      <span className="font-mono-tabular text-[10px] shrink-0" style={{ color: vis.subText }}>
                        {sh.startTime.slice(0, 2)}–{sh.endTime.slice(0, 2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-600">Libranzas, bajas y festivos</div>
            <div className="flex flex-wrap gap-2">
              {absShifts.map(sh => {
                const vis = getShiftVisualStyle(sh);
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => {
                      onAssign(sh.id, member);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                  >
                    <span className="font-mono-tabular font-bold">{sh.code}</span>
                    <span>{sh.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {cellEntries.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  cellEntries.forEach(e => onDeleteEntry(e.id));
                  onClose();
                }}
                className="w-full py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
              >
                Vaciar esta casilla
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const MonthPickerModal: React.FC<{
  picker: MonthPickerState;
  ws: TeamWorkspace;
  monthEntries: Record<string, ScheduleEntry[]>;
  onAssign: (shiftTypeId: string, member: TeamMember) => void;
  onDeleteEntry: (entryId: string) => void;
  onClose: () => void;
}> = ({ picker, ws, monthEntries, onAssign, onDeleteEntry, onClose }) => {
  const member = ws.teamMembers.find(m => m.id === picker.memberId);
  if (!member) return null;

  const sched = ws.schedules.find(s => s.id === picker.weekId);
  const effShifts = applyOverrides(
    ws.shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder),
    sched?.shiftOverrides
  );
  const workShifts = effShifts.filter(s => !isAbsenceShift(s));
  const preferredGroupShifts = getAllowedShiftsForMember(member, workShifts);
  const preferredIdSet = new Set(preferredGroupShifts.map(s => s.id));
  const secondaryWorkShifts = workShifts.filter(s => !preferredIdSet.has(s.id));
  const absShifts = effShifts.filter(s => isAbsenceShift(s));
  const wEntries = monthEntries[picker.weekId] || [];
  const cellEntries = wEntries.filter(
    e => e.memberId === picker.memberId && e.dayIndex === picker.dayIndex
  );
  const isPiscinero = isPiscineroMember(member);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {member.name} · {picker.fullDay} {picker.dayNumber} {picker.monthShort}
            </h3>
            <p className="text-xs text-slate-500">
              {isPiscinero ? 'Rotación Piscina · ' : ''}Semana {picker.weekLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            {secondaryWorkShifts.length > 0 && (
              <div className="text-xs font-semibold text-slate-600">
                {isPiscinero ? 'Turnos de Piscina' : 'Turnos SSTT'}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {preferredGroupShifts.map(sh => {
                const vis = getShiftVisualStyle(sh);
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => {
                      onAssign(sh.id, member);
                      onClose();
                    }}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="font-mono-tabular font-bold">{sh.code}</span>
                      <span className="truncate">{sh.name}</span>
                    </span>
                    <span className="font-mono-tabular text-[10px] shrink-0" style={{ color: vis.subText }}>
                      {sh.startTime.slice(0, 2)}–{sh.endTime.slice(0, 2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {secondaryWorkShifts.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400">Otros turnos</div>
              <div className="grid grid-cols-2 gap-1.5">
                {secondaryWorkShifts.map(sh => {
                  const vis = getShiftVisualStyle(sh);
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => {
                        onAssign(sh.id, member);
                        onClose();
                      }}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-[11px] font-semibold cursor-pointer"
                      style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="font-mono-tabular font-bold">{sh.code}</span>
                        <span className="truncate">{sh.name}</span>
                      </span>
                      <span className="font-mono-tabular text-[10px] shrink-0" style={{ color: vis.subText }}>
                        {sh.startTime.slice(0, 2)}–{sh.endTime.slice(0, 2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {absShifts.map(sh => {
              const vis = getShiftVisualStyle(sh);
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => {
                    onAssign(sh.id, member);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                >
                  <span className="font-mono-tabular font-bold">{sh.code}</span>
                  <span>{sh.name}</span>
                </button>
              );
            })}
          </div>

          {cellEntries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                cellEntries.forEach(e => onDeleteEntry(e.id));
                onClose();
              }}
              className="w-full py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
            >
              Vaciar esta casilla
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const AiWeeksModal: React.FC<{
  team: Team;
  weekStart: string;
  selectedCount: number;
  onSelectCount: (count: number) => void;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ team, weekStart, selectedCount, onSelectCount, onConfirm, onClose }) => {
  const previewWeeks = Array.from({ length: selectedCount }, (_, i) =>
    formatWeekLabel(addDays(weekStart, i * 7))
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Organizar turnos con IA</h3>
            <p className="text-xs text-slate-500">Equipo: {team.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="space-y-2">
            <label className="block font-semibold text-slate-800">
              ¿Cuántas semanas seguidas quieres organizar?
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onSelectCount(n)}
                  className={`py-2.5 rounded-lg border font-bold text-sm cursor-pointer ${
                    selectedCount === n
                      ? 'bg-[#006356] text-white border-[#006356]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {n} {n === 1 ? 'sem' : 'sems'}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
            <div className="font-semibold text-slate-700">Semanas que se generarán:</div>
            {previewWeeks.map((lbl, idx) => (
              <div key={idx} className="text-slate-600 font-mono-tabular">
                {idx + 1}. {lbl}
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] cursor-pointer"
            >
              Generar {selectedCount} {selectedCount === 1 ? 'semana' : 'semanas'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ClearScheduleModal: React.FC<{
  modal: ClearModalState;
  team: Team;
  weekLabel: string;
  monthLabel: string;
  onToggleConfirm: (val: boolean) => void;
  onConfirmClear: () => void;
  onClose: () => void;
}> = ({ modal, team, weekLabel, monthLabel, onToggleConfirm, onConfirmClear, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-rose-700">
              {modal.scope === 'mes' ? 'Vaciar mes completo' : 'Vaciar semana'}
            </h3>
            <p className="text-xs text-slate-500">
              {team.name} · {modal.scope === 'mes' ? monthLabel : weekLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-rose-900">
            {modal.loadingCount
              ? 'Contando asignaciones...'
              : `Se eliminarán ${modal.entryCount} asignación(es) de este periodo. Las personas y tipos de turno se mantendrán intactos.`}
          </div>

          {modal.errorMsg && (
            <div className="rounded-lg border border-rose-300 bg-rose-100 px-3 py-2 text-rose-900">
              {modal.errorMsg}
            </div>
          )}

          <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={modal.confirmed}
              onChange={e => onToggleConfirm(e.target.checked)}
              className="rounded border-slate-300 text-rose-600"
            />
            <span>Confirmo que quiero vaciar estas asignaciones</span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!modal.confirmed || modal.clearing || modal.loadingCount}
              onClick={onConfirmClear}
              className="px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              {modal.clearing ? 'Vaciando...' : 'Vaciar cuadrante'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const MemberModal: React.FC<{
  modal: MemberModalState;
  team: Team;
  ws: TeamWorkspace;
  onSave: (memberData: Omit<TeamMember, 'id'> & { id?: string }) => void;
  onClose: () => void;
}> = ({ modal, team, ws, onSave, onClose }) => {
  const existing = modal.memberId ? ws.teamMembers.find(m => m.id === modal.memberId) : null;
  const workShifts = ws.shiftTypes.filter(s => s.active && !isAbsenceShift(s));
  const roleSuggestions = Array.from(
    new Set([...COMMON_ROLE_SUGGESTIONS, ...ws.teamMembers.map(m => String(m.role || '').trim()).filter(Boolean)])
  );

  const [name, setName] = useState(existing?.name || '');
  const [role, setRole] = useState(existing?.role || '');
  const [employeeNumber, setEmployeeNumber] = useState(existing?.employeeNumber || '');
  const [vacationAllowance, setVacationAllowance] = useState(
    typeof existing?.vacationAllowance === 'number' ? existing.vacationAllowance : 30
  );
  const [maxWeeklyShifts, setMaxWeeklyShifts] = useState(existing?.maxWeeklyShifts || 5);
  const [active, setActive] = useState(existing ? existing.active !== false : true);
  const [allowedShiftIds, setAllowedShiftIds] = useState<string[]>(existing?.allowedShiftIds || []);
  const [preferredShiftIds, setPreferredShiftIds] = useState<string[]>(existing?.preferredShiftIds || []);
  const [unavailableDays, setUnavailableDays] = useState<string[]>(existing?.unavailableDays || []);
  const [notes, setNotes] = useState(existing?.notes || '');

  const toggleArr = (list: string[], val: string, setter: (v: string[]) => void) => {
    setter(list.includes(val) ? list.filter(x => x !== val) : [...list, val]);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {existing ? `Editar persona · ${existing.name}` : `Nueva persona · ${team.name}`}
            </h3>
            <p className="text-xs text-slate-500">Define ficha, nº empleado, bolsa vacaciones y disponibilidad</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            if (!name.trim()) return;
            onSave({
              id: existing?.id,
              name: name.trim(),
              role: role.trim(),
              employeeNumber: employeeNumber.trim().slice(0, 24),
              vacationAllowance: Math.max(0, Math.min(365, Number(vacationAllowance || 0))),
              maxWeeklyShifts: Math.max(1, Math.min(7, Number(maxWeeklyShifts || 5))),
              active,
              allowedShiftIds,
              preferredShiftIds,
              unavailableDays,
              notes: notes.trim(),
              sortOrder: existing?.sortOrder,
            });
            onClose();
          }}
          className="p-5 space-y-4 overflow-y-auto text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Ej. Laura García"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cargo o puesto</label>
              <input
                type="text"
                list="member-role-dl"
                value={role}
                onChange={e => setRole(e.target.value)}
                placeholder="Ej. Responsable SSTT"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
              <datalist id="member-role-dl">
                {roleSuggestions.map(r => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nº Empleado</label>
              <input
                type="text"
                maxLength={24}
                value={employeeNumber}
                onChange={e => setEmployeeNumber(e.target.value)}
                placeholder="Ej. 219860"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Bolsa vacaciones (días)</label>
              <input
                type="number"
                min={0}
                max={365}
                value={vacationAllowance}
                onChange={e => setVacationAllowance(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Máx. turnos/sem</label>
              <input
                type="number"
                min={1}
                max={7}
                value={maxWeeklyShifts}
                onChange={e => setMaxWeeklyShifts(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 py-1 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={e => setActive(e.target.checked)}
              className="rounded border-slate-300 text-[#006356]"
            />
            <span className="font-medium text-slate-800">Persona activa en el cuadrante</span>
          </label>

          {workShifts.length > 0 && (
            <div className="space-y-1.5">
              <label className="block font-medium text-slate-700">
                Turnos permitidos (vacío = todos permitidos)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {workShifts.map(sh => {
                  const sel = allowedShiftIds.includes(sh.id);
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => toggleArr(allowedShiftIds, sh.id, setAllowedShiftIds)}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        sel ? 'border-[#006356] bg-[#edf3f1] text-[#004d43]' : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {sh.code} · {sh.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {workShifts.length > 0 && (
            <div className="space-y-1.5">
              <label className="block font-medium text-slate-700">Turnos preferidos</label>
              <div className="flex flex-wrap gap-1.5">
                {workShifts.map(sh => {
                  const sel = preferredShiftIds.includes(sh.id);
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => toggleArr(preferredShiftIds, sh.id, setPreferredShiftIds)}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        sel ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {sh.code} · {sh.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block font-medium text-slate-700">Días no disponibles (siempre libre)</label>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map(d => {
                const sel = unavailableDays.includes(d.key);
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => toggleArr(unavailableDays, d.key, setUnavailableDays)}
                    className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${
                      sel ? 'border-rose-500 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Notas / observaciones</label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Ej. No hace tardes los viernes..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] cursor-pointer"
            >
              Guardar persona
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const ShiftModal: React.FC<{
  modal: ShiftModalState;
  ws: TeamWorkspace;
  onCreateShift: (data: Omit<ShiftType, 'id' | 'sortOrder' | 'active'>) => void;
  onUpdateShift: (shiftId: string, patch: Partial<ShiftType>) => void;
  onClose: () => void;
}> = ({ modal, ws, onCreateShift, onUpdateShift, onClose }) => {
  const existing = modal.shiftId ? ws.shiftTypes.find(s => s.id === modal.shiftId) : undefined;
  const isAbs = modal.mode === 'new_absence';
  const isTime = modal.mode === 'edit_time';
  const isNight = modal.mode === 'edit_night';

  const [name, setName] = useState(existing?.name || '');
  const [code, setCode] = useState(existing?.code || '');
  const [startTime, setStartTime] = useState(existing?.startTime || '09:00');
  const [endTime, setEndTime] = useState(existing?.endTime || '17:00');
  const [color, setColor] = useState(existing?.color || (isAbs ? '#E11D48' : '#2563EB'));
  const [minStaff, setMinStaff] = useState(existing?.minStaff ?? 1);
  const [maxStaff, setMaxStaff] = useState(existing?.maxStaff ?? 3);

  const initialFixedNight = existing?.nightStartTime === '00:00' && existing?.nightEndTime === '00:00';
  const [hasNightHours, setHasNightHours] = useState(Boolean(existing?.hasNightHours));
  const [nightMode, setNightMode] = useState<'window' | 'fixed'>(initialFixedNight ? 'fixed' : 'window');
  const [nightStartTime, setNightStartTime] = useState(
    !initialFixedNight && existing?.nightStartTime ? existing.nightStartTime : '22:00'
  );
  const [nightEndTime, setNightEndTime] = useState(
    !initialFixedNight && existing?.nightEndTime ? existing.nightEndTime : '06:00'
  );
  const [fixedNightHours, setFixedNightHours] = useState(existing?.nightHours ?? 6);

  const previewOverlap = computeNightOverlapHours(
    normalizeTimeInput(startTime, '00:00'),
    normalizeTimeInput(endTime, '08:00'),
    normalizeTimeInput(nightStartTime, '22:00'),
    normalizeTimeInput(nightEndTime, '06:00')
  );

  const title =
    modal.mode === 'new_absence'
      ? 'Nuevo estado o ausencia'
      : modal.mode === 'edit_time'
      ? `Cambiar horario · ${existing?.name || ''}`
      : modal.mode === 'edit_night'
      ? `Nocturnidad · ${existing?.name || ''}`
      : 'Nuevo turno de trabajo';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            if (isTime && existing) {
              onUpdateShift(existing.id, {
                startTime: normalizeTimeInput(startTime, existing.startTime),
                endTime: normalizeTimeInput(endTime, existing.endTime),
                minStaff: Math.max(0, Number(minStaff || 0)),
                maxStaff: Math.max(1, Number(maxStaff || 1)),
              });
              onClose();
              return;
            }
            if (isNight && existing) {
              if (!hasNightHours) {
                onUpdateShift(existing.id, {
                  hasNightHours: false,
                  nightStartTime: '00:00',
                  nightEndTime: '00:00',
                  nightHours: 0,
                });
              } else if (nightMode === 'fixed') {
                onUpdateShift(existing.id, {
                  hasNightHours: true,
                  nightStartTime: '00:00',
                  nightEndTime: '00:00',
                  nightHours: Math.max(0, Math.min(24, Number(fixedNightHours || 0))),
                });
              } else {
                const ns = normalizeTimeInput(nightStartTime, '22:00');
                const ne = normalizeTimeInput(nightEndTime, '06:00');
                onUpdateShift(existing.id, {
                  hasNightHours: true,
                  nightStartTime: ns,
                  nightEndTime: ne,
                  nightHours: computeNightOverlapHours(existing.startTime, existing.endTime, ns, ne),
                });
              }
              onClose();
              return;
            }

            if (!name.trim() || !code.trim()) return;
            if (isAbs) {
              onCreateShift({
                name: name.trim(),
                code: code.trim().toUpperCase().slice(0, 8),
                startTime: '00:00',
                endTime: '00:00',
                color,
                minStaff: 0,
                maxStaff: 50,
                hasNightHours: false,
                nightStartTime: '00:00',
                nightEndTime: '00:00',
                nightHours: 0,
              });
            } else {
              const sT = normalizeTimeInput(startTime, '09:00');
              const eT = normalizeTimeInput(endTime, '17:00');
              const ns = hasNightHours && nightMode === 'window' ? normalizeTimeInput(nightStartTime, '22:00') : '00:00';
              const ne = hasNightHours && nightMode === 'window' ? normalizeTimeInput(nightEndTime, '06:00') : '00:00';
              const nh = !hasNightHours
                ? 0
                : nightMode === 'fixed'
                ? Math.max(0, Math.min(24, Number(fixedNightHours || 0)))
                : computeNightOverlapHours(sT, eT, ns, ne);
              onCreateShift({
                name: name.trim(),
                code: code.trim().toUpperCase().slice(0, 8),
                startTime: sT,
                endTime: eT,
                color,
                minStaff: Math.max(0, Number(minStaff || 0)),
                maxStaff: Math.max(1, Number(maxStaff || 1)),
                hasNightHours,
                nightStartTime: ns,
                nightEndTime: ne,
                nightHours: nh,
              });
            }
            onClose();
          }}
          className="p-5 space-y-4 text-xs"
        >
          {!isTime && !isNight && (
            <div className="grid grid-cols-[1fr_100px_52px] gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={isAbs ? 'Ej. Permiso retribuido' : 'Ej. Refuerzo mañana'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Diminutivo *</label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={code}
                  onChange={e => setCode(e.target.value.toUpperCase())}
                  placeholder={isAbs ? 'PERM' : 'REF'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular uppercase"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Color</label>
                <input
                  type="color"
                  value={color}
                  onChange={e => setColor(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-200 cursor-pointer"
                />
              </div>
            </div>
          )}

          {(!isAbs && !isNight) && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Hora inicio</label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={e => setStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Hora fin</label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={e => setEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mín. personas</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={minStaff}
                    onChange={e => setMinStaff(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Máx. personas</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={maxStaff}
                    onChange={e => setMaxStaff(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono-tabular"
                  />
                </div>
              </div>
            </>
          )}

          {(!isAbs && !isTime) && (
            <div className="rounded-xl border border-[#d8e1de] bg-[#edf3f1]/60 p-3.5 space-y-3">
              <label className="flex items-center gap-2 font-semibold text-[#004d43] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasNightHours}
                  onChange={e => setHasNightHours(e.target.checked)}
                  className="rounded border-slate-300 text-[#006356]"
                />
                <span>Este turno computa horas nocturnas</span>
              </label>

              {hasNightHours && (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setNightMode('window')}
                      className={`flex-1 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        nightMode === 'window'
                          ? 'bg-[#006356] text-white border-[#006356]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      Tramo horario
                    </button>
                    <button
                      type="button"
                      onClick={() => setNightMode('fixed')}
                      className={`flex-1 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        nightMode === 'fixed'
                          ? 'bg-[#006356] text-white border-[#006356]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      Horas fijas
                    </button>
                  </div>

                  {nightMode === 'window' ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Inicio nocturno</label>
                          <input
                            type="time"
                            value={nightStartTime}
                            onChange={e => setNightStartTime(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Fin nocturno</label>
                          <input
                            type="time"
                            value={nightEndTime}
                            onChange={e => setNightEndTime(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono-tabular"
                          />
                        </div>
                      </div>
                      <div className="text-[11px] text-[#004d43]">
                        Cómputo automático con {startTime}–{endTime}:{' '}
                        <strong className="font-mono-tabular">{previewOverlap} h</strong>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Horas nocturnas fijas por turno</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={24}
                        value={fixedNightHours}
                        onChange={e => setFixedNightHours(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono-tabular"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] cursor-pointer"
            >
              Guardar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const TeamModal: React.FC<{
  modal: TeamModalState;
  onSave: (name: string) => void;
  onClose: () => void;
}> = ({ modal, onSave, onClose }) => {
  const [name, setName] = useState(modal.initialName || '');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-sm overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {modal.mode === 'create' ? 'Nuevo equipo' : 'Editar nombre del equipo'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            if (!name.trim()) return;
            onSave(name.trim());
            onClose();
          }}
          className="p-5 space-y-4 text-xs"
        >
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre del equipo</label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Ej. Recepción, Almacén, Cocina..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] cursor-pointer"
            >
              {modal.mode === 'create' ? 'Crear equipo' : 'Guardar nombre'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface MonthAbsenceRangeInput {
  id: string;
  memberId: string;
  memberName: string;
  shiftTypeId: string;
  shiftCode: string;
  shiftName: string;
  startDay: number;
  endDay: number;
}

export interface MonthPlanDetectedAbsence {
  memberId: string;
  memberName: string;
  shiftTypeId: string;
  shiftCode: string;
  shiftName: string;
  daysText: string;
  daysCount: number;
}

export interface MonthInspectResult {
  detectedSummary: MonthPlanDetectedAbsence[];
  existingByWeek: Record<string, ScheduleEntry[]>;
}

export interface MonthPlanReport {
  targetLabel: string;
  summary: string;
  vacationReport: string[];
  warnings: string[];
}

export const MonthPlanModal: React.FC<{
  team: Team;
  ws: TeamWorkspace;
  currentMonthCursor: { year: number; month: number };
  initialInstructions: string;
  onInspectMonth: (targetYear: number, targetMonth0: number) => Promise<MonthInspectResult>;
  onExecutePlan: (params: {
    targetYear: number;
    targetMonth0: number;
    mode: 'ai' | 'local' | 'copy_prev';
    instructions: string;
    onlyEmptyDays: boolean;
    addedAbsenceRanges: MonthAbsenceRangeInput[];
    existingByWeek: Record<string, ScheduleEntry[]>;
    onProgress: (msg: string) => void;
  }) => Promise<MonthPlanReport>;
  onClose: () => void;
}> = ({
  team,
  ws,
  currentMonthCursor,
  initialInstructions,
  onInspectMonth,
  onExecutePlan,
  onClose,
}) => {
  const nextDt = new Date(currentMonthCursor.year, currentMonthCursor.month + 1, 1);
  const nextMonthCursor = { year: nextDt.getFullYear(), month: nextDt.getMonth() };

  const currentLabel = `${FULL_MONTHS[currentMonthCursor.month]} ${currentMonthCursor.year}`;
  const nextLabel = `${FULL_MONTHS[nextMonthCursor.month]} ${nextMonthCursor.year}`;

  const [targetChoice, setTargetChoice] = useState<'next' | 'current'>('next');
  const [mode, setMode] = useState<'ai' | 'local' | 'copy_prev'>('ai');
  const [instructions, setInstructions] = useState(initialInstructions || '');
  const [onlyEmptyDays, setOnlyEmptyDays] = useState(false);

  const [inspectLoading, setInspectLoading] = useState(false);
  const [detectedSummary, setDetectedSummary] = useState<MonthPlanDetectedAbsence[]>([]);
  const [existingByWeek, setExistingByWeek] = useState<Record<string, ScheduleEntry[]>>({});

  const activeMembers = ws.teamMembers
    .filter(m => m.active)
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const absenceOptions = ws.shiftTypes
    .filter(s => s.active && isAbsenceShift(s) && s.id !== 'estado_libre')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const defaultAbsId =
    absenceOptions.find(s => s.id === 'estado_vacaciones' || s.code.toUpperCase() === 'V')?.id ||
    absenceOptions[0]?.id ||
    '';

  const [rangeMemberId, setRangeMemberId] = useState<string>(activeMembers[0]?.id || '');
  const [rangeShiftId, setRangeShiftId] = useState<string>(defaultAbsId);
  const [rangeStartDay, setRangeStartDay] = useState<number>(1);
  const [rangeEndDay, setRangeEndDay] = useState<number>(7);
  const [addedRanges, setAddedRanges] = useState<MonthAbsenceRangeInput[]>([]);

  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<MonthPlanReport | null>(null);

  const activeCount = activeMembers.length;
  const chosen = targetChoice === 'next' ? nextMonthCursor : currentMonthCursor;
  const chosenLabel = targetChoice === 'next' ? nextLabel : currentLabel;
  const daysInChosenMonth = new Date(chosen.year, chosen.month + 1, 0).getDate();
  const prevDt = new Date(chosen.year, chosen.month - 1, 1);
  const prevOfChosenLabel = `${FULL_MONTHS[prevDt.getMonth()]} ${prevDt.getFullYear()}`;

  React.useEffect(() => {
    setRangeEndDay(prev => Math.min(prev, daysInChosenMonth));
    setRangeStartDay(prev => Math.min(prev, daysInChosenMonth));
    setAddedRanges(prev =>
      prev.map(r => ({
        ...r,
        startDay: Math.min(r.startDay, daysInChosenMonth),
        endDay: Math.min(r.endDay, daysInChosenMonth),
      }))
    );
  }, [daysInChosenMonth]);

  React.useEffect(() => {
    let cancelled = false;
    setInspectLoading(true);
    onInspectMonth(chosen.year, chosen.month)
      .then(res => {
        if (cancelled) return;
        setDetectedSummary(res.detectedSummary || []);
        setExistingByWeek(res.existingByWeek || {});
      })
      .catch(() => {
        if (cancelled) return;
        setDetectedSummary([]);
        setExistingByWeek({});
      })
      .finally(() => {
        if (!cancelled) setInspectLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chosen.year, chosen.month, onInspectMonth]);

  const handleAddRange = () => {
    const member = activeMembers.find(m => m.id === rangeMemberId);
    const sh = absenceOptions.find(s => s.id === rangeShiftId);
    if (!member || !sh) return;
    const lo = Math.max(1, Math.min(daysInChosenMonth, Math.min(rangeStartDay, rangeEndDay)));
    const hi = Math.max(1, Math.min(daysInChosenMonth, Math.max(rangeStartDay, rangeEndDay)));
    setAddedRanges(prev => [
      ...prev,
      {
        id: `${member.id}_${sh.id}_${lo}_${hi}_${Date.now().toString(36)}`,
        memberId: member.id,
        memberName: member.name,
        shiftTypeId: sh.id,
        shiftCode: sh.code,
        shiftName: sh.name,
        startDay: lo,
        endDay: hi,
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeCount === 0 || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setProgressMsg('Preparando planificación mensual...');
    try {
      const res = await onExecutePlan({
        targetYear: chosen.year,
        targetMonth0: chosen.month,
        mode,
        instructions,
        onlyEmptyDays,
        addedAbsenceRanges: addedRanges,
        existingByWeek,
        onProgress: msg => setProgressMsg(msg),
      });
      setReport(res);
      setBusy(false);
      setProgressMsg(null);
    } catch (err) {
      setErrorMsg((err as Error).message || 'No se pudo completar la planificación del mes.');
      setBusy(false);
      setProgressMsg(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="bg-white border border-[#d8e1de] rounded-2xl shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#d8e1de] bg-[#edf3f1]/60 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#004d43]">
              {report ? `Mes generado · ${report.targetLabel}` : `Planificar mes completo · ${team.name}`}
            </h3>
            <p className="text-xs text-slate-600">
              {report
                ? 'Resumen de cobertura, reglas aplicadas y tramos de vacaciones/ausencias.'
                : 'Genera todas las semanas de un mes respetando vacaciones, bajas y ausencias en ese tramo.'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 disabled:opacity-50 cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>

        {report ? (
          <div className="p-5 space-y-4 overflow-y-auto text-xs">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-950">
              <div className="font-bold text-sm text-emerald-900">
                Cuadrante de {report.targetLabel} guardado correctamente
              </div>
              <p className="mt-1 text-xs leading-relaxed">{report.summary}</p>
            </div>

            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] p-3.5 space-y-2">
              <div className="font-bold text-slate-800">
                Vacaciones y ausencias en {report.targetLabel}
              </div>
              {report.vacationReport.length > 0 ? (
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  {report.vacationReport.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-500">
                  No hubo vacaciones, bajas ni ausencias especiales registradas en este mes.
                </p>
              )}
            </div>

            <div
              className={`rounded-xl border p-3.5 space-y-2 ${
                report.warnings.length > 0
                  ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <div className="font-bold">
                {report.warnings.length > 0
                  ? `Avisos de cobertura y mínimos (${report.warnings.length})`
                  : 'Cobertura de turnos'}
              </div>
              {report.warnings.length > 0 ? (
                <ul className="space-y-1 list-disc pl-4 text-[11px] leading-snug max-h-48 overflow-y-auto">
                  {report.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-emerald-800 font-medium">
                  Todas las semanas cumplen con la cobertura mínima configurada.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] cursor-pointer"
              >
                Ver cuadrante de {report.targetLabel}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto text-xs">
            {activeCount === 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                Añade primero personal activo en el equipo para poder generar turnos.
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-800">1. ¿Qué mes quieres preparar?</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTargetChoice('next')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    targetChoice === 'next'
                      ? 'border-[#006356] bg-[#edf3f1] text-[#004d43] ring-2 ring-[#006356]/25'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">Próximo mes</div>
                  <div className="text-sm font-bold mt-0.5">{nextLabel}</div>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTargetChoice('current')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    targetChoice === 'current'
                      ? 'border-[#006356] bg-[#edf3f1] text-[#004d43] ring-2 ring-[#006356]/25'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">Mes visible</div>
                  <div className="text-sm font-bold mt-0.5">{currentLabel}</div>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-800">
                    2. Vacaciones y ausencias en {chosenLabel}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Se respetan automáticamente y el generador adapta descansos, rotaciones y avisa si afecta cobertura.
                  </div>
                </div>
                {inspectLoading && <span className="text-[11px] text-[#006356] font-medium">Comprobando mes...</span>}
              </div>

              {!inspectLoading && detectedSummary.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[#004d43]">
                    Ya anotadas en el cuadrante de {chosenLabel}:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedSummary.map((item, idx) => {
                      const sh = ws.shiftTypes.find(s => s.id === item.shiftTypeId);
                      const fallbackShift: ShiftType = {
                        id: item.shiftTypeId,
                        name: item.shiftName,
                        code: item.shiftCode,
                        startTime: '00:00',
                        endTime: '00:00',
                        color: '#9333EA',
                        minStaff: 0,
                        maxStaff: 50,
                        sortOrder: 0,
                        active: true,
                      };
                      const vis = getShiftVisualStyle(sh || fallbackShift);
                      return (
                        <span
                          key={`${item.memberId}_${item.shiftTypeId}_${idx}`}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-800"
                        >
                          <span
                            className="px-1.5 py-0.5 rounded font-bold text-[10px]"
                            style={{ backgroundColor: vis.bg, color: vis.text }}
                          >
                            {item.shiftCode}
                          </span>
                          <span className="font-semibold">{item.memberName}</span>
                          <span className="text-slate-500">días {item.daysText}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {!inspectLoading && detectedSummary.length === 0 && (
                <div className="text-[11px] text-slate-500 italic">
                  No hay vacaciones, bajas (IT) ni SDF anotados todavía en {chosenLabel}.
                </div>
              )}

              {activeMembers.length > 0 && absenceOptions.length > 0 && (
                <div className="pt-2 border-t border-[#d8e1de]/80 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Añadir vacaciones o ausencia para un tramo de {chosenLabel}:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-end">
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] text-slate-500 mb-0.5">Persona</label>
                      <select
                        disabled={busy}
                        value={rangeMemberId}
                        onChange={e => setRangeMemberId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      >
                        {activeMembers.map(m => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] text-slate-500 mb-0.5">Motivo</label>
                      <select
                        disabled={busy}
                        value={rangeShiftId}
                        onChange={e => setRangeShiftId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      >
                        {absenceOptions.map(s => (
                          <option key={s.id} value={s.id}>
                            {s.code} · {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-slate-500 mb-0.5">Del día</label>
                      <input
                        type="number"
                        min={1}
                        max={daysInChosenMonth}
                        disabled={busy}
                        value={rangeStartDay}
                        onChange={e => setRangeStartDay(Math.max(1, Math.min(daysInChosenMonth, Number(e.target.value || 1))))}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-slate-500 mb-0.5">Al día</label>
                      <input
                        type="number"
                        min={1}
                        max={daysInChosenMonth}
                        disabled={busy}
                        value={rangeEndDay}
                        onChange={e => setRangeEndDay(Math.max(1, Math.min(daysInChosenMonth, Number(e.target.value || 1))))}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleAddRange}
                        className="w-full py-1.5 px-2 rounded-lg border border-[#006356] bg-white text-[#006356] hover:bg-[#edf3f1] font-bold cursor-pointer"
                        title="Añadir tramo"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {addedRanges.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {addedRanges.map(r => (
                        <span
                          key={r.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-purple-200 bg-purple-50 text-purple-900 text-[11px] font-medium"
                        >
                          <strong>{r.shiftCode}</strong> {r.memberName} (días {r.startDay === r.endDay ? r.startDay : `${r.startDay}–${r.endDay}`})
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setAddedRanges(prev => prev.filter(x => x.id !== r.id))}
                            className="text-purple-700 hover:text-rose-700 font-bold ml-1 cursor-pointer"
                            title="Quitar tramo"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-800">3. ¿Cómo quieres crear los turnos de {chosenLabel}?</label>
              <div className="space-y-2">
                {[
                  {
                    id: 'ai' as const,
                    title: 'Generar todo el mes con IA (reglas + contexto)',
                    desc: `Calcula rotaciones, guardias, tardes equilibradas y descansos semana a semana continuando desde ${prevOfChosenLabel}, informando de vacaciones o falta de cobertura.`,
                  },
                  {
                    id: 'local' as const,
                    title: 'Generar todo el mes con reglas locales automáticas',
                    desc: 'Genera al instante todo el mes aplicando tus reglas fijas, descansos seguidos, límites y vacaciones/ausencias bloqueadas.',
                  },
                  {
                    id: 'copy_prev' as const,
                    title: `Copiar patrón desde ${prevOfChosenLabel}`,
                    desc: `Replica los turnos de ${prevOfChosenLabel} alineando cada día de la semana (lunes con lunes, finde con finde) respetando las ausencias.`,
                  },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    onClick={() => setMode(opt.id)}
                    className={`w-full p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      mode === opt.id
                        ? 'border-[#006356] bg-[#edf3f1]/80 text-slate-900 ring-2 ring-[#006356]/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold text-xs text-[#004d43]">{opt.title}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {mode !== 'copy_prev' && (
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-800">
                  Instrucciones adicionales para {chosenLabel} (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  disabled={busy}
                  value={instructions}
                  onChange={e => setInstructions(e.target.value)}
                  placeholder="Ej.: Mantener rotación semanal de tardes, libranzas seguidas. Norberto e Iván siguen de SDF..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#006356]"
                />
              </div>
            )}

            <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                disabled={busy}
                checked={onlyEmptyDays}
                onChange={e => setOnlyEmptyDays(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#006356]"
              />
              <span className="leading-snug">
                <strong className="block text-slate-900">Mantener también otros turnos ya anotados en {chosenLabel}</strong>
                <span className="text-[11px] text-slate-500">
                  Las vacaciones, bajas y ausencias ya detectadas o añadidas arriba siempre se mantienen; marca esto si tampoco quieres sobrescribir turnos de trabajo previos.
                </span>
              </span>
            </label>

            {progressMsg && (
              <div className="rounded-lg border border-[#006356]/30 bg-[#edf3f1] px-3.5 py-2.5 text-[#004d43] font-medium">
                {progressMsg}
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                {errorMsg}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium disabled:opacity-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || activeCount === 0}
                className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
              >
                {busy
                  ? 'Procesando...'
                  : mode === 'copy_prev'
                  ? `Copiar a ${chosenLabel}`
                  : `Generar ${chosenLabel}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

