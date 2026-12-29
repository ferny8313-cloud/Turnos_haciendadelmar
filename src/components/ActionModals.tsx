import React, { useState } from 'react';
import {
  CellPickerState,
  ClearModalState,
  GroupRuleProfile,
  MemberModalState,
  MonthPickerState,
  PiscinaSeason,
  PlanTargetGroup,
  RotationMode,
  RotationOptions,
  ScheduleEntry,
  ShiftModalState,
  ShiftType,
  Team,
  TeamMember,
  TeamModalState,
  TeamWorkspace,
} from '../types';
import { SsttRotationPreview } from './SsttRotationPreview';
import { PiscinaLowSeasonPreview } from './PiscinaLowSeasonPreview';
import {
  addDays,
  applyOverrides,
  COMMON_ROLE_SUGGESTIONS,
  computeNightOverlapHours,
  DAYS,
  DEFAULT_ROTATION_OPTIONS,
  formatWeekLabel,
  FULL_MONTHS,
  getAllowedShiftsForMember,
  getMemberFteWeight,
  getShiftVisualStyle,
  isAbsenceShift,
  isPermisoRetribuidoShift,
  isPiscineroMember,
  normalizeTimeInput,
  resolveGroupRules,
  resolveMemberVacationAllowance,
} from '../utils/dateAndShift';

function parseExtraHoursInput(raw: string): number {
  const num = Number(String(raw || '').trim().replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(Math.min(24, num) * 100) / 100;
}

const ShiftExtrasBox: React.FC<{
  extraHoursText: string;
  onChangeExtraHoursText: (v: string) => void;
  compHoursText: string;
  onChangeCompHoursText: (v: string) => void;
  defaultCompDayHours: number;
  noteText: string;
  onChangeNoteText: (v: string) => void;
  currentShift?: ShiftType;
  hasExistingEntry: boolean;
  onSaveExisting: () => void;
  onClearExtras: () => void;
}> = ({
  extraHoursText,
  onChangeExtraHoursText,
  compHoursText,
  onChangeCompHoursText,
  defaultCompDayHours,
  noteText,
  onChangeNoteText,
  currentShift,
  hasExistingEntry,
  onSaveExisting,
  onClearExtras,
}) => {
  const parsed = parseExtraHoursInput(extraHoursText);
  const compHours = Math.round(parsed * 1.75 * 100) / 100;
  const parsedComp = parseExtraHoursInput(compHoursText);
  const isCurrentP = isPermisoRetribuidoShift(currentShift);
  const presets = [0.5, 1, 1.5, 2, 3, 4];
  const compPresets = [1, 2, 3, 4, 6];

  return (
    <div className="rounded-xl border border-[#c59316]/45 bg-[#fef9e7]/70 p-3.5 space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-[#7c5800]">
              Horas extra en este turno
            </div>
            <div className="text-[10px] text-slate-600">
              Suma a Contabilidad (1 h = 1,75 h compensadas)
            </div>
          </div>
          {parsed > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-[#c59316] text-white font-mono-tabular text-[11px] font-bold shrink-0">
              +{String(parsed).replace('.', ',')}h → {String(compHours).replace('.', ',')}h
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map(val => {
            const active = parsed === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => onChangeExtraHoursText(active ? '' : String(val))}
                className={`px-2 py-1 rounded-md border text-[11px] font-mono-tabular font-semibold cursor-pointer ${
                  active
                    ? 'bg-[#c59316] text-white border-[#c59316]'
                    : 'bg-white text-[#7c5800] border-[#c59316]/35 hover:bg-[#fcf2ce]'
                }`}
              >
                +{String(val).replace('.', ',')}h
              </button>
            );
          })}
          <div className="flex items-center gap-1 ml-auto">
            <input
              type="text"
              inputMode="decimal"
              value={extraHoursText}
              onChange={e => onChangeExtraHoursText(e.target.value)}
              placeholder="0"
              aria-label="Horas extra en este día"
              className="w-16 rounded-md border border-[#c59316]/50 bg-white px-2 py-1 text-xs text-center font-mono-tabular font-bold text-slate-900"
            />
            <span className="text-[11px] font-semibold text-slate-600">h extra</span>
          </div>
        </div>
      </div>

      <div className="pt-2.5 border-t border-[#c59316]/25 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-rose-800">
              Permiso parcial por comp. H.E. (P)
            </div>
            <div className="text-[10px] text-slate-600">
              {isCurrentP
                ? `Vacío = jornada completa (${String(defaultCompDayHours).replace('.', ',')} h). Descuenta de Disfrutados.`
                : 'Descuenta de Disfrutados en Contabilidad (ej. trabaja 4 h y recupera 4 h)'}
            </div>
          </div>
          {parsedComp > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-mono-tabular text-[11px] font-bold shrink-0">
              −{String(parsedComp).replace('.', ',')}h P
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {compPresets.map(val => {
            const active = parsedComp === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => onChangeCompHoursText(active ? '' : String(val))}
                className={`px-2 py-1 rounded-md border text-[11px] font-mono-tabular font-semibold cursor-pointer ${
                  active
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-rose-800 border-rose-300 hover:bg-rose-50'
                }`}
              >
                −{val}h
              </button>
            );
          })}
          <div className="flex items-center gap-1 ml-auto">
            <input
              type="text"
              inputMode="decimal"
              value={compHoursText}
              onChange={e => onChangeCompHoursText(e.target.value)}
              placeholder={isCurrentP ? String(defaultCompDayHours).replace('.', ',') : '0'}
              aria-label="Horas de permiso compensado en este día"
              className="w-16 rounded-md border border-rose-300 bg-white px-2 py-1 text-xs text-center font-mono-tabular font-bold text-slate-900"
            />
            <span className="text-[11px] font-semibold text-rose-800">h P</span>
          </div>
        </div>
      </div>

      <div>
        <input
          type="text"
          maxLength={300}
          value={noteText}
          onChange={e => onChangeNoteText(e.target.value)}
          placeholder="Comentario opcional (ej.: 4h turno + 4h P comp. H.E., avería...)"
          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
        />
      </div>

      {hasExistingEntry ? (
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={onSaveExisting}
            className="flex-1 py-2 px-3 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white text-xs font-semibold cursor-pointer"
          >
            Guardar {currentShift ? `(${currentShift.code}) ` : ''}horas / nota
          </button>
          {(parsed > 0 || parsedComp > 0 || noteText.trim().length > 0) && (
            <button
              type="button"
              onClick={onClearExtras}
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-[11px] font-medium cursor-pointer"
            >
              Limpiar
            </button>
          )}
        </div>
      ) : (
        <div className="text-[11px] text-[#7c5800]">
          Pulsa abajo el turno del día (ej. M, T o P) para guardarlo con estas horas.
        </div>
      )}
    </div>
  );
};

export const CellPickerModal: React.FC<{
  picker: CellPickerState;
  ws: TeamWorkspace;
  weekStart: string;
  weekId: string;
  onAssign: (
    shiftTypeId: string,
    member: TeamMember,
    details?: { extraHours?: number; compensatedHours?: number; note?: string }
  ) => void;
  onDeleteEntry: (entryId: string) => void;
  onClose: () => void;
}> = ({ picker, ws, weekStart, weekId, onAssign, onDeleteEntry, onClose }) => {
  const member = ws.teamMembers.find(m => m.id === picker.memberId);
  const cellEntries = ws.entries.filter(
    e => e.memberId === picker.memberId && e.dayIndex === picker.dayIndex
  );
  const firstEntry = cellEntries[0];

  const [extraHoursText, setExtraHoursText] = useState<string>(() =>
    firstEntry?.extraHours && firstEntry.extraHours > 0 ? String(firstEntry.extraHours) : ''
  );
  const [compHoursText, setCompHoursText] = useState<string>(() =>
    firstEntry?.compensatedHours && firstEntry.compensatedHours > 0 ? String(firstEntry.compensatedHours) : ''
  );
  const [noteText, setNoteText] = useState<string>(() => firstEntry?.note || '');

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
  const currentShift = firstEntry ? effShifts.find(s => s.id === firstEntry.shiftTypeId) : undefined;
  const dayMeta = DAYS[picker.dayIndex];
  const dayDate = addDays(weekStart, picker.dayIndex);
  const isPiscinero = isPiscineroMember(member);
  const defaultCompDayHours = Math.round(8 * getMemberFteWeight(member) * 100) / 100;

  const assignWithExtras = (shiftTypeId: string) => {
    onAssign(shiftTypeId, member, {
      extraHours: parseExtraHoursInput(extraHoursText),
      compensatedHours: parseExtraHoursInput(compHoursText),
      note: noteText.trim(),
    });
    onClose();
  };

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
              {isPiscinero ? 'Rotación Piscina · ' : ''}Elige un turno o anota horas extra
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
          <ShiftExtrasBox
            extraHoursText={extraHoursText}
            onChangeExtraHoursText={setExtraHoursText}
            compHoursText={compHoursText}
            onChangeCompHoursText={setCompHoursText}
            defaultCompDayHours={defaultCompDayHours}
            noteText={noteText}
            onChangeNoteText={setNoteText}
            currentShift={currentShift}
            hasExistingEntry={Boolean(firstEntry)}
            onSaveExisting={() => {
              if (!firstEntry) return;
              assignWithExtras(firstEntry.shiftTypeId);
            }}
            onClearExtras={() => {
              if (!firstEntry) return;
              onAssign(firstEntry.shiftTypeId, member, { extraHours: 0, compensatedHours: 0, note: '' });
              onClose();
            }}
          />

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
                const isCur = firstEntry?.shiftTypeId === sh.id;
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => assignWithExtras(sh.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer ${
                      isCur ? 'ring-2 ring-[#006356]' : ''
                    }`}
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
                  const isCur = firstEntry?.shiftTypeId === sh.id;
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => assignWithExtras(sh.id)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-[11px] font-semibold cursor-pointer ${
                        isCur ? 'ring-2 ring-[#006356]' : ''
                      }`}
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
                const isCur = firstEntry?.shiftTypeId === sh.id;
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => assignWithExtras(sh.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer ${
                      isCur ? 'ring-2 ring-[#006356]' : ''
                    }`}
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
  onAssign: (
    shiftTypeId: string,
    member: TeamMember,
    details?: { extraHours?: number; compensatedHours?: number; note?: string }
  ) => void;
  onDeleteEntry: (entryId: string) => void;
  onOpenAssignMonth?: (memberId: string, initialShiftId?: string) => void;
  onClose: () => void;
}> = ({ picker, ws, monthEntries, onAssign, onDeleteEntry, onOpenAssignMonth, onClose }) => {
  const member = ws.teamMembers.find(m => m.id === picker.memberId);
  const wEntries = monthEntries[picker.weekId] || [];
  const cellEntries = wEntries.filter(
    e => e.memberId === picker.memberId && e.dayIndex === picker.dayIndex
  );
  const firstEntry = cellEntries[0];

  const [extraHoursText, setExtraHoursText] = useState<string>(() =>
    firstEntry?.extraHours && firstEntry.extraHours > 0 ? String(firstEntry.extraHours) : ''
  );
  const [compHoursText, setCompHoursText] = useState<string>(() =>
    firstEntry?.compensatedHours && firstEntry.compensatedHours > 0 ? String(firstEntry.compensatedHours) : ''
  );
  const [noteText, setNoteText] = useState<string>(() => firstEntry?.note || '');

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
  const currentShift = firstEntry ? effShifts.find(s => s.id === firstEntry.shiftTypeId) : undefined;
  const isPiscinero = isPiscineroMember(member);
  const defaultCompDayHours = Math.round(8 * getMemberFteWeight(member) * 100) / 100;

  const assignWithExtras = (shiftTypeId: string) => {
    onAssign(shiftTypeId, member, {
      extraHours: parseExtraHoursInput(extraHoursText),
      compensatedHours: parseExtraHoursInput(compHoursText),
      note: noteText.trim(),
    });
    onClose();
  };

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
          <ShiftExtrasBox
            extraHoursText={extraHoursText}
            onChangeExtraHoursText={setExtraHoursText}
            compHoursText={compHoursText}
            onChangeCompHoursText={setCompHoursText}
            defaultCompDayHours={defaultCompDayHours}
            noteText={noteText}
            onChangeNoteText={setNoteText}
            currentShift={currentShift}
            hasExistingEntry={Boolean(firstEntry)}
            onSaveExisting={() => {
              if (!firstEntry) return;
              assignWithExtras(firstEntry.shiftTypeId);
            }}
            onClearExtras={() => {
              if (!firstEntry) return;
              onAssign(firstEntry.shiftTypeId, member, { extraHours: 0, compensatedHours: 0, note: '' });
              onClose();
            }}
          />

          <div className="space-y-1.5">
            {secondaryWorkShifts.length > 0 && (
              <div className="text-xs font-semibold text-slate-600">
                {isPiscinero ? 'Turnos de Piscina' : 'Turnos SSTT'}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {preferredGroupShifts.map(sh => {
                const vis = getShiftVisualStyle(sh);
                const isCur = firstEntry?.shiftTypeId === sh.id;
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => assignWithExtras(sh.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer ${
                      isCur ? 'ring-2 ring-[#006356]' : ''
                    }`}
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
                  const isCur = firstEntry?.shiftTypeId === sh.id;
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => assignWithExtras(sh.id)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-[11px] font-semibold cursor-pointer ${
                        isCur ? 'ring-2 ring-[#006356]' : ''
                      }`}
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
              const isCur = firstEntry?.shiftTypeId === sh.id;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => assignWithExtras(sh.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border hover:ring-2 hover:ring-[#006356]/40 text-xs font-semibold cursor-pointer ${
                    isCur ? 'ring-2 ring-[#006356]' : ''
                  }`}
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

          {onOpenAssignMonth && (
            <button
              type="button"
              onClick={() => {
                const shiftId = firstEntry?.shiftTypeId;
                onClose();
                onOpenAssignMonth(member.id, shiftId);
              }}
              className="w-full py-2 px-3 rounded-lg border border-[#006356]/35 bg-[#edf3f1] text-[#004d43] text-xs font-semibold hover:bg-[#dfebe7] cursor-pointer"
            >
              Aplicar un turno a todo el mes de {member.name}...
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
  targetGroup?: PlanTargetGroup;
  onSelectCount: (count: number) => void;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ team, weekStart, selectedCount, targetGroup = 'all', onSelectCount, onConfirm, onClose }) => {
  const previewWeeks = Array.from({ length: selectedCount }, (_, i) =>
    formatWeekLabel(addDays(weekStart, i * 7))
  );
  const groupLabel =
    targetGroup === 'sstt'
      ? 'Solo SSTT (Piscineros intactos)'
      : targetGroup === 'piscina'
      ? 'Solo Piscineros (SSTT intacto)'
      : 'Ambos (SSTT + Piscineros)';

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
            <p className="text-xs text-slate-500">Equipo: {team.name} · {groupLabel}</p>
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
  hasPiscineros: boolean;
  onChangeTargetGroup: (group: PlanTargetGroup) => void;
  onToggleConfirm: (val: boolean) => void;
  onConfirmClear: () => void;
  onClose: () => void;
}> = ({
  modal,
  team,
  weekLabel,
  monthLabel,
  hasPiscineros,
  onChangeTargetGroup,
  onToggleConfirm,
  onConfirmClear,
  onClose,
}) => {
  const groupLabel =
    modal.targetGroup === 'sstt'
      ? 'Solo SSTT'
      : modal.targetGroup === 'piscina'
      ? 'Solo Piscineros'
      : 'Todo el equipo';
  const groupActionHint =
    modal.targetGroup === 'sstt'
      ? ' Los turnos de Piscineros se mantendrán intactos.'
      : modal.targetGroup === 'piscina'
      ? ' Los turnos de SSTT se mantendrán intactos.'
      : '';
  const periodTitle = modal.scope === 'mes' ? 'Vaciar mes completo' : 'Vaciar semana';
  const buttonLabel = modal.clearing
    ? 'Vaciando...'
    : modal.targetGroup === 'sstt'
    ? 'Vaciar solo SSTT'
    : modal.targetGroup === 'piscina'
    ? 'Vaciar solo Piscineros'
    : 'Vaciar cuadrante';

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
              {hasPiscineros ? `${periodTitle} · ${groupLabel}` : periodTitle}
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
          {hasPiscineros && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-700">
                ¿Qué colectivo quieres vaciar?
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { id: 'sstt' as const, label: 'Solo SSTT', count: modal.countsByGroup.sstt },
                  { id: 'piscina' as const, label: 'Solo Piscineros', count: modal.countsByGroup.piscina },
                  { id: 'all' as const, label: 'Ambos', count: modal.countsByGroup.all },
                ]).map(opt => {
                  const active = modal.targetGroup === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={modal.clearing || modal.loadingCount}
                      onClick={() => onChangeTargetGroup(opt.id)}
                      className={`rounded-lg border px-2 py-2 text-center transition cursor-pointer disabled:opacity-60 ${
                        active
                          ? 'border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-400/50'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                      <div className="text-[10px] opacity-80 mt-0.5">
                        {modal.loadingCount ? '...' : `${opt.count} turnos`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-rose-900">
            {modal.loadingCount
              ? 'Contando asignaciones...'
              : `Se eliminarán ${modal.entryCount} asignación(es) de ${
                  modal.scope === 'mes' ? `días de ${monthLabel}` : 'esta semana'
                }.${groupActionHint} Las personas y tipos de turno se mantendrán intactos.`}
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
            <span>
              Confirmo que quiero vaciar {modal.targetGroup === 'all' ? 'estas asignaciones' : `las asignaciones de ${groupLabel.toLowerCase()}`}
            </span>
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
              disabled={!modal.confirmed || modal.clearing || modal.loadingCount || modal.entryCount === 0}
              onClick={onConfirmClear}
              className="px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              {buttonLabel}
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
  const [vacationAllowance, setVacationAllowance] = useState(() =>
    resolveMemberVacationAllowance(existing)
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
              <label className="block font-medium text-slate-700 mb-1" title="30 días para Jefe/Responsable SSTT, 50 para fijos y 42 para fijos discontinuos. El día de Asuntos Propios (AP) se contabiliza aparte.">
                Bolsa vac. (30 jefe / 50 fijo / 42 FD)
              </label>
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
  source?: 'cuadrante' | 'plan' | 'ambos';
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
  initialRotationOptions?: RotationOptions;
  initialTargetGroup?: PlanTargetGroup;
  onSaveRotationOptions?: (patch: Partial<RotationOptions>) => void;
  onInspectMonth: (targetYear: number, targetMonth0: number) => Promise<MonthInspectResult>;
  onExecutePlan: (params: {
    targetYear: number;
    targetMonth0: number;
    mode: 'ai' | 'local' | 'copy_prev';
    targetGroup: PlanTargetGroup;
    instructions: string;
    rotationOptionsPatch?: Partial<RotationOptions>;
    onlyEmptyDays: boolean;
    addedAbsenceRanges: MonthAbsenceRangeInput[];
    excludedAbsenceKeys?: string[];
    existingByWeek: Record<string, ScheduleEntry[]>;
    onProgress: (msg: string) => void;
  }) => Promise<MonthPlanReport>;
  onClose: () => void;
}> = ({
  team,
  ws,
  currentMonthCursor,
  initialInstructions,
  initialRotationOptions,
  initialTargetGroup,
  onSaveRotationOptions,
  onInspectMonth,
  onExecutePlan,
  onClose,
}) => {
  const baseRot = initialRotationOptions || DEFAULT_ROTATION_OPTIONS;
  const activeMembersAll = ws.teamMembers.filter(m => m.active);
  const hasBothGroupsInit =
    activeMembersAll.some(m => !isPiscineroMember(m)) && activeMembersAll.some(m => isPiscineroMember(m));

  const [chosenMonth, setChosenMonth] = useState<{ year: number; month: number }>(() => {
    const nextDt = new Date(currentMonthCursor.year, currentMonthCursor.month + 1, 1);
    return { year: nextDt.getFullYear(), month: nextDt.getMonth() };
  });

  const [targetGroup, setTargetGroup] = useState<PlanTargetGroup>(() =>
    hasBothGroupsInit ? initialTargetGroup || 'sstt' : 'all'
  );
  const [mode, setMode] = useState<'ai' | 'local' | 'copy_prev'>('local');
  const [instructions, setInstructions] = useState(initialInstructions || '');
  const [onlyEmptyDays, setOnlyEmptyDays] = useState(false);

  const [activeRuleTab, setActiveRuleTab] = useState<'sstt' | 'piscina'>(() =>
    initialTargetGroup === 'piscina' ? 'piscina' : 'sstt'
  );
  const [ssttRules, setSsttRules] = useState<GroupRuleProfile>(() =>
    resolveGroupRules(baseRot, 'sstt')
  );
  const [piscinaRules, setPiscinaRules] = useState<GroupRuleProfile>(() =>
    resolveGroupRules(baseRot, 'piscina')
  );
  const [excludeTardesIds, setExcludeTardesIds] = useState<string[]>(() =>
    Array.isArray(baseRot.excludeFromTardesMemberIds) ? [...baseRot.excludeFromTardesMemberIds] : []
  );
  const [rulesSavedFlash, setRulesSavedFlash] = useState(false);

  const [inspectLoading, setInspectLoading] = useState(false);
  const [detectedSummary, setDetectedSummary] = useState<MonthPlanDetectedAbsence[]>([]);
  const [existingByWeek, setExistingByWeek] = useState<Record<string, ScheduleEntry[]>>({});

  const activeMembers = ws.teamMembers
    .filter(m => m.active)
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const ssttMembers = activeMembers.filter(m => !isPiscineroMember(m));
  const piscinaMembers = activeMembers.filter(m => isPiscineroMember(m));

  const absenceOptions = ws.shiftTypes
    .filter(s => s.active && isAbsenceShift(s) && s.id !== 'estado_libre')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const [enableAddRange, setEnableAddRange] = useState(false);
  const [rangeMemberId, setRangeMemberId] = useState<string>('');
  const [rangeShiftId, setRangeShiftId] = useState<string>('');
  const [rangeStartDay, setRangeStartDay] = useState<number | ''>('');
  const [rangeEndDay, setRangeEndDay] = useState<number | ''>('');
  const [addedRanges, setAddedRanges] = useState<MonthAbsenceRangeInput[]>([]);
  const [excludedDetectedKeys, setExcludedDetectedKeys] = useState<string[]>([]);

  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<MonthPlanReport | null>(null);

  const activeCount = activeMembers.length;
  const chosen = chosenMonth;
  const chosenLabel = `${FULL_MONTHS[chosen.month]} ${chosen.year}`;
  const daysInChosenMonth = new Date(chosen.year, chosen.month + 1, 0).getDate();
  const prevDt = new Date(chosen.year, chosen.month - 1, 1);
  const prevOfChosenLabel = `${FULL_MONTHS[prevDt.getMonth()]} ${prevDt.getFullYear()}`;
  const currentLabel = `${FULL_MONTHS[currentMonthCursor.month]} ${currentMonthCursor.year}`;
  const nextDt = new Date(currentMonthCursor.year, currentMonthCursor.month + 1, 1);
  const nextLabel = `${FULL_MONTHS[nextDt.getMonth()]} ${nextDt.getFullYear()}`;

  const stepChosenMonth = (delta: number) => {
    setChosenMonth(prev => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  React.useEffect(() => {
    setRangeEndDay(prev => (prev === '' ? '' : Math.min(prev, daysInChosenMonth)));
    setRangeStartDay(prev => (prev === '' ? '' : Math.min(prev, daysInChosenMonth)));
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
        setExcludedDetectedKeys([]);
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
    if (!member || !sh || rangeStartDay === '' || rangeEndDay === '') return;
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
    setRangeMemberId('');
    setRangeShiftId('');
    setRangeStartDay('');
    setRangeEndDay('');
  };

  const buildRotationPatch = (): Partial<RotationOptions> => ({
    ssttRules: { ...ssttRules },
    piscinaRules: { ...piscinaRules },
    excludeFromTardesMemberIds: [...excludeTardesIds],
  });

  const handleSaveRulesOnly = () => {
    if (onSaveRotationOptions) {
      onSaveRotationOptions(buildRotationPatch());
      setRulesSavedFlash(true);
      setTimeout(() => setRulesSavedFlash(false), 2200);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeCount === 0 || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setProgressMsg('Preparando planificación mensual...');
    try {
      const rotationOptionsPatch = buildRotationPatch();
      if (onSaveRotationOptions) {
        onSaveRotationOptions(rotationOptionsPatch);
      }
      const res = await onExecutePlan({
        targetYear: chosen.year,
        targetMonth0: chosen.month,
        mode,
        targetGroup: ssttMembers.length > 0 && piscinaMembers.length > 0 ? targetGroup : 'all',
        instructions,
        rotationOptionsPatch,
        onlyEmptyDays,
        addedAbsenceRanges: addedRanges,
        excludedAbsenceKeys: excludedDetectedKeys,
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

            {ssttMembers.length > 0 && piscinaMembers.length > 0 && (
              <div className="rounded-xl border border-[#006356]/30 bg-[#f6f8f7] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block font-bold text-slate-800">
                    ¿Qué colectivo quieres generar dentro de {team.name}?
                  </label>
                  <span className="text-[11px] text-slate-500">El otro colectivo no se modifica</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'sstt' as const,
                      title: `Solo SSTT (${ssttMembers.length})`,
                      desc: 'No toca los turnos de Piscineros',
                    },
                    {
                      id: 'piscina' as const,
                      title: `Solo Piscineros (${piscinaMembers.length})`,
                      desc: 'No toca los turnos de SSTT',
                    },
                    {
                      id: 'all' as const,
                      title: `Ambos (${activeCount})`,
                      desc: 'Genera los dos por separado',
                    },
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setTargetGroup(opt.id);
                        if (opt.id === 'sstt') setActiveRuleTab('sstt');
                        if (opt.id === 'piscina') setActiveRuleTab('piscina');
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        targetGroup === opt.id
                          ? opt.id === 'piscina'
                            ? 'border-[#0e7490] bg-cyan-50 text-[#0e7490] ring-2 ring-[#0e7490]/20'
                            : 'border-[#006356] bg-[#edf3f1] text-[#004d43] ring-2 ring-[#006356]/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.title}</div>
                      <div className="text-[10.5px] opacity-80 mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block font-semibold text-slate-800">1. ¿Qué mes completo quieres configurar?</label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => stepChosenMonth(-1)}
                    className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    ◀ Ant.
                  </button>
                  <span className="px-2.5 py-1 rounded bg-[#edf3f1] border border-[#006356]/30 text-[11px] font-bold text-[#004d43]">
                    {chosenLabel}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => stepChosenMonth(1)}
                    className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Sig. ▶
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setChosenMonth({ year: nextDt.getFullYear(), month: nextDt.getMonth() })}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    chosen.year === nextDt.getFullYear() && chosen.month === nextDt.getMonth()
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
                  onClick={() => setChosenMonth({ ...currentMonthCursor })}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    chosen.year === currentMonthCursor.year && chosen.month === currentMonthCursor.month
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

              {!inspectLoading && detectedSummary.length > 0 && (() => {
                const visibleDetected = detectedSummary.filter(
                  item => !excludedDetectedKeys.includes(`${item.memberId}::${item.shiftTypeId}`)
                );
                const allKeys = detectedSummary.map(item => `${item.memberId}::${item.shiftTypeId}`);
                return (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold text-[#004d43]">
                        Ya anotadas en {chosenLabel} (pulsa × si alguna es errónea para sustituirla):
                      </div>
                      <div className="flex items-center gap-2 text-[10.5px]">
                        {visibleDetected.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setExcludedDetectedKeys(allKeys)}
                            className="text-rose-700 hover:underline font-semibold cursor-pointer"
                          >
                            Ignorar todas
                          </button>
                        )}
                        {excludedDetectedKeys.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setExcludedDetectedKeys([])}
                            className="text-[#006356] hover:underline font-semibold cursor-pointer"
                          >
                            Restaurar ({excludedDetectedKeys.length})
                          </button>
                        )}
                      </div>
                    </div>
                    {visibleDetected.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleDetected.map((item, idx) => {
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
                          const itemKey = `${item.memberId}::${item.shiftTypeId}`;
                          const srcLabel =
                            item.source === 'plan'
                              ? 'Plan anual'
                              : item.source === 'ambos'
                              ? 'Cuadrante + Plan'
                              : 'Cuadrante';
                          return (
                            <span
                              key={`${itemKey}_${idx}`}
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
                              <span className="text-[9.5px] px-1 py-0.5 rounded bg-slate-100 text-slate-500">
                                {srcLabel}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setExcludedDetectedKeys(prev => (prev.includes(itemKey) ? prev : [...prev, itemKey]))}
                                className="ml-0.5 text-slate-400 hover:text-rose-700 font-bold cursor-pointer"
                                title="Ignorar esta ausencia al generar (se sustituirá por turno)"
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-800 bg-amber-50/70 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        Se ignorarán todas las ausencias previas de {chosenLabel} al generar el mes.
                      </div>
                    )}
                  </div>
                );
              })()}

              {!inspectLoading && detectedSummary.length === 0 && (
                <div className="text-[11px] text-slate-500 italic">
                  No hay vacaciones, bajas (IT) ni SDF anotados todavía en {chosenLabel}.
                </div>
              )}

              {activeMembers.length > 0 && absenceOptions.length > 0 && (
                <div className="pt-2 border-t border-[#d8e1de]/80 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={enableAddRange}
                      onChange={e => {
                        const next = e.target.checked;
                        setEnableAddRange(next);
                        if (!next) {
                          setRangeMemberId('');
                          setRangeShiftId('');
                          setRangeStartDay('');
                          setRangeEndDay('');
                        }
                      }}
                      className="rounded border-slate-300 text-[#006356]"
                    />
                    <span className="text-[11px] font-semibold text-slate-800">
                      Añadir vacaciones o ausencia para un tramo de {chosenLabel} (opcional)
                    </span>
                  </label>

                  {!enableAddRange && addedRanges.length === 0 && (
                    <div className="text-[11px] text-slate-500 pl-5">
                      Sin tramos adicionales. Déjalo desmarcado si no quieres añadir vacaciones ni ausencias nuevas.
                    </div>
                  )}

                  {enableAddRange && (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-end pl-1">
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Persona</label>
                        <select
                          disabled={busy}
                          value={rangeMemberId}
                          onChange={e => setRangeMemberId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="">— Ninguna —</option>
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
                          <option value="">— Sin motivo —</option>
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
                          placeholder="Día"
                          onChange={e => {
                            const val = e.target.value;
                            if (val === '') {
                              setRangeStartDay('');
                            } else {
                              setRangeStartDay(Math.max(1, Math.min(daysInChosenMonth, Number(val))));
                            }
                          }}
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
                          placeholder="Día"
                          onChange={e => {
                            const val = e.target.value;
                            if (val === '') {
                              setRangeEndDay('');
                            } else {
                              setRangeEndDay(Math.max(1, Math.min(daysInChosenMonth, Number(val))));
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        />
                      </div>
                      <div className="sm:col-span-1">
                        <button
                          type="button"
                          disabled={busy || !rangeMemberId || !rangeShiftId || rangeStartDay === '' || rangeEndDay === ''}
                          onClick={handleAddRange}
                          className="w-full py-1.5 px-2 rounded-lg border border-[#006356] bg-white text-[#006356] hover:bg-[#edf3f1] disabled:opacity-40 disabled:cursor-not-allowed font-bold cursor-pointer"
                          title="Añadir tramo"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}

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

            {mode !== 'copy_prev' && (
              <div className="rounded-xl border border-[#006356]/30 bg-white overflow-hidden">
                <div className="px-3.5 py-2.5 bg-[#edf3f1] border-b border-[#d8e1de] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">
                      3. Reglas independientes por colectivo (SSTT y Piscineros)
                    </div>
                    <div className="text-[11px] text-[#004d43]">
                      Configura cómo rota y descansa cada equipo para generar todo {chosenLabel} de una sola vez.
                    </div>
                  </div>
                  {onSaveRotationOptions && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveRulesOnly}
                      className="px-2.5 py-1 rounded-lg border border-[#006356]/40 bg-white text-[11px] font-semibold text-[#004d43] hover:bg-[#dfebe7] cursor-pointer"
                    >
                      {rulesSavedFlash ? '✓ Reglas guardadas' : 'Guardar reglas'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setActiveRuleTab('sstt')}
                    className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                      activeRuleTab === 'sstt'
                        ? 'border-[#006356] bg-white text-[#004d43]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Equipo SSTT ({ssttMembers.length})
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setActiveRuleTab('piscina')}
                    className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                      activeRuleTab === 'piscina'
                        ? 'border-[#0e7490] bg-white text-[#0e7490]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Equipo Piscineros ({piscinaMembers.length})
                  </button>
                </div>

                {activeRuleTab === 'sstt' ? (
                  <div className="p-3.5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Rotación equipo SSTT
                        </label>
                        <select
                          disabled={busy}
                          value={ssttRules.rotationMode}
                          onChange={e =>
                            setSsttRules(prev => ({ ...prev, rotationMode: e.target.value as RotationMode }))
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                        >
                          <option value="sstt_sat_fri_1t">Rotación SSTT Sáb–Vie (7 días T seguidos · Finde 2M+1T)</option>
                          <option value="auto">Automático (según reglas e instrucciones)</option>
                          <option value="weekly_same_shift">Rotación semanal (mismo turno toda la semana)</option>
                          <option value="balance_mixed">Equilibrio mixto por días (reparto diario)</option>
                          <option value="fixed_shift_rotate_rest">Turnos fijos y rotar solo descansos</option>
                        </select>
                      </div>
                      <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center">
                        <span>
                          Aplica solo a técnicos y responsables SSTT ({ssttMembers.map(m => m.name.split(' ')[0]).join(', ') || 'sin personal'}).
                        </span>
                      </div>
                    </div>

                    {ssttRules.rotationMode === 'sstt_sat_fri_1t' && (
                      <SsttRotationPreview />
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {[
                        { key: 'balanceTardes' as const, label: 'Equilibrar tardes' },
                        { key: 'consecutiveRestDays' as const, label: 'Libranzas seguidas' },
                        { key: 'markRestWithFreeCode' as const, label: 'Marcar descansos (D/L)' },
                        { key: 'balanceWeekends' as const, label: 'Equilibrar fines de semana' },
                        { key: 'avoidNightToMorning' as const, label: 'Evitar Noche → Mañana' },
                        { key: 'respectConstraints' as const, label: 'Respetar restricciones ficha' },
                      ].map(opt => (
                        <label
                          key={opt.key}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 cursor-pointer text-[11px]"
                        >
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={Boolean(ssttRules[opt.key])}
                            onChange={e =>
                              setSsttRules(prev => ({ ...prev, [opt.key]: e.target.checked }))
                            }
                            className="rounded border-slate-300 text-[#006356]"
                          />
                          <span className="font-medium text-slate-800">{opt.label}</span>
                        </label>
                      ))}
                    </div>

                    {ssttMembers.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Exentos de tardes en SSTT (solo mañanas/guardias):
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {ssttMembers.map(m => {
                            const ex = excludeTardesIds.includes(m.id);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setExcludeTardesIds(prev =>
                                    prev.includes(m.id) ? prev.filter(x => x !== m.id) : [...prev, m.id]
                                  )
                                }
                                className={`px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${
                                  ex
                                    ? 'bg-amber-100 border-amber-400 text-amber-950'
                                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#006356]/40'
                                }`}
                              >
                                {ex ? 'Sin tardes: ' : ''}
                                {m.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Reglas específicas para SSTT (opcional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={600}
                        disabled={busy}
                        value={ssttRules.instructions}
                        onChange={e =>
                          setSsttRules(prev => ({ ...prev, instructions: e.target.value }))
                        }
                        placeholder="Ej.: Guardia (G) rotativa por semanas, libranzas rotativas L-M / M-X / J-V, Fernando solo mañanas..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#006356]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 space-y-3">
                    {(() => {
                      const monthIso = `${chosenMonth.year}-${String(chosenMonth.month + 1).padStart(2, '0')}-15`;
                      const autoIsLow = monthIso.endsWith('-11-15') || monthIso.endsWith('-12-15') || monthIso.endsWith('-01-15') || monthIso.endsWith('-02-15');
                      const activeSeason = piscinaRules.piscinaSeason || 'auto';
                      const effectiveLow =
                        activeSeason === 'low' ||
                        piscinaRules.rotationMode === 'piscina_low_10_4' ||
                        (activeSeason === 'auto' && autoIsLow);
                      const mainName = piscinaMembers.find(m => m.id === piscinaRules.piscinaMainMemberId)?.name;
                      const fdName = piscinaMembers.find(m => m.id === piscinaRules.piscinaFdMemberId)?.name;

                      return (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                            {([
                              { id: 'auto' as PiscinaSeason, label: 'Automática', sub: 'Nov–Feb baja · Mar–Oct alta' },
                              { id: 'low' as PiscinaSeason, label: 'Temporada baja', sub: '10M + 4D · Cobertura FD' },
                              { id: 'high' as PiscinaSeason, label: 'Temporada alta', sub: 'Rotación varios piscineros' },
                            ]).map(opt => {
                              const active = activeSeason === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setPiscinaRules(prev => ({
                                      ...prev,
                                      piscinaSeason: opt.id,
                                      rotationMode:
                                        opt.id === 'low'
                                          ? 'piscina_low_10_4'
                                          : prev.rotationMode === 'piscina_low_10_4'
                                          ? 'weekly_same_shift'
                                          : prev.rotationMode,
                                    }))
                                  }
                                  className={`rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                                    active
                                      ? 'border-[#0e7490] bg-cyan-50 text-[#0e7490] ring-1 ring-[#0e7490]/30'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                                  <div className="text-[10px] opacity-80">{opt.sub}</div>
                                </button>
                              );
                            })}
                          </div>

                          <div className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-cyan-950">
                                Regla Temporada baja (Noviembre → Febrero)
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  effectiveLow
                                    ? 'bg-cyan-100 border-cyan-300 text-cyan-900'
                                    : 'bg-slate-100 border-slate-200 text-slate-600'
                                }`}
                              >
                                {effectiveLow ? `Activa en ${chosenLabel}` : `Inactiva en ${chosenLabel} (aplicará alta)`}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Días seguidos titular (M)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  disabled={busy}
                                  value={piscinaRules.piscinaLowWorkDays ?? 10}
                                  onChange={e =>
                                    setPiscinaRules(prev => ({
                                      ...prev,
                                      piscinaLowWorkDays: Math.max(1, Math.min(20, Number(e.target.value) || 10)),
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Días cobertura FD
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={10}
                                  disabled={busy}
                                  value={piscinaRules.piscinaLowRestDays ?? 4}
                                  onChange={e =>
                                    setPiscinaRules(prev => ({
                                      ...prev,
                                      piscinaLowRestDays: Math.max(1, Math.min(10, Number(e.target.value) || 4)),
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Turno en temp. baja
                                </label>
                                <div className="w-full rounded-lg border border-cyan-200 bg-cyan-100/70 px-2 py-1 text-xs font-bold text-cyan-950">
                                  Solo Mañana (PM)
                                </div>
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Inicio ciclo (opcional)
                                </label>
                                <input
                                  type="date"
                                  disabled={busy}
                                  value={piscinaRules.piscinaCycleAnchorDate || ''}
                                  onChange={e =>
                                    setPiscinaRules(prev => ({
                                      ...prev,
                                      piscinaCycleAnchorDate: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Piscinero titular (10 días seguidos)
                                </label>
                                <select
                                  disabled={busy}
                                  value={piscinaRules.piscinaMainMemberId || ''}
                                  onChange={e =>
                                    setPiscinaRules(prev => ({ ...prev, piscinaMainMemberId: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                                >
                                  <option value="">Automático (titular disponible)</option>
                                  {piscinaMembers.map(m => (
                                    <option key={m.id} value={m.id}>
                                      {m.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Fijo discontinuo (cubre solo {piscinaRules.piscinaLowRestDays ?? 4} días)
                                </label>
                                <select
                                  disabled={busy}
                                  value={piscinaRules.piscinaFdMemberId || ''}
                                  onChange={e =>
                                    setPiscinaRules(prev => ({ ...prev, piscinaFdMemberId: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                                >
                                  <option value="">Automático (FD / cobertura)</option>
                                  {piscinaMembers.map(m => (
                                    <option key={m.id} value={m.id}>
                                      {m.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <PiscinaLowSeasonPreview
                              workDays={piscinaRules.piscinaLowWorkDays ?? 10}
                              restDays={piscinaRules.piscinaLowRestDays ?? 4}
                              coverShiftType={piscinaRules.piscinaCoverShiftType || 'manana'}
                              mainMemberName={mainName}
                              fdMemberName={fdName}
                            />
                          </div>

                          <div className="space-y-2 border-t border-slate-200 pt-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Regla Temporada alta (Marzo → Octubre)
                                </label>
                                <select
                                  disabled={busy}
                                  value={
                                    piscinaRules.rotationMode === 'piscina_low_10_4'
                                      ? 'weekly_same_shift'
                                      : piscinaRules.rotationMode
                                  }
                                  onChange={e =>
                                    setPiscinaRules(prev => ({ ...prev, rotationMode: e.target.value as RotationMode }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                                >
                                  <option value="weekly_same_shift">Rotación semanal entre turnos Piscina (M / MT / T / M6)</option>
                                  <option value="auto">Automático (según instrucciones de Piscina)</option>
                                  <option value="balance_mixed">Equilibrio mixto por días</option>
                                  <option value="fixed_shift_rotate_rest">Turnos fijos de Piscina y rotar descansos</option>
                                </select>
                              </div>
                              <div className="text-[11px] text-cyan-900 bg-cyan-50/70 border border-cyan-200 rounded-lg px-2.5 py-1.5 flex items-center">
                                <span>
                                  Piscineros ({piscinaMembers.map(m => m.name.split(' ')[0]).join(', ') || 'sin piscineros'}).
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                              {[
                                { key: 'balanceTardes' as const, label: 'Equilibrar tardes / MT' },
                                { key: 'consecutiveRestDays' as const, label: 'Libranzas seguidas' },
                                { key: 'markRestWithFreeCode' as const, label: 'Marcar descansos (D/L)' },
                                { key: 'balanceWeekends' as const, label: 'Equilibrar fines de semana' },
                                { key: 'respectConstraints' as const, label: 'Respetar restricciones ficha' },
                              ].map(opt => (
                                <label
                                  key={opt.key}
                                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 cursor-pointer text-[11px]"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={busy}
                                    checked={Boolean(piscinaRules[opt.key])}
                                    onChange={e =>
                                      setPiscinaRules(prev => ({ ...prev, [opt.key]: e.target.checked }))
                                    }
                                    className="rounded border-slate-300 text-[#0e7490]"
                                  />
                                  <span className="font-medium text-slate-800">{opt.label}</span>
                                </label>
                              ))}
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-slate-700">
                                Reglas específicas para Piscineros (opcional)
                              </label>
                              <textarea
                                rows={2}
                                maxLength={600}
                                disabled={busy}
                                value={piscinaRules.instructions}
                                onChange={e =>
                                  setPiscinaRules(prev => ({ ...prev, instructions: e.target.value }))
                                }
                                placeholder="Ej.: Rotar M, MT, T y M6 por semanas. Fines de semana cubiertos rotando entre Lasheras, Alejandro, Frederic y Kevin..."
                                className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0e7490]"
                              />
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-800">4. ¿Cómo quieres crear los turnos de {chosenLabel}?</label>
              <div className="space-y-2">
                {[
                  {
                    id: 'local' as const,
                    title: 'Generar mes completo con reglas separadas (instantáneo)',
                    desc: 'Aplica al instante las reglas de Equipo SSTT y Equipo Piscineros sobre todo el mes, respetando libranzas, rotación y vacaciones.',
                  },
                  {
                    id: 'ai' as const,
                    title: 'Generar mes completo con IA (reglas + contexto)',
                    desc: `Calcula rotaciones, guardias, tardes equilibradas y descansos semana a semana continuando desde ${prevOfChosenLabel}, informando de vacaciones o cobertura.`,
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
                  Notas generales para {chosenLabel} (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  disabled={busy}
                  value={instructions}
                  onChange={e => setInstructions(e.target.value)}
                  placeholder="Ej.: Norberto e Iván siguen de SDF todo el mes..."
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
                  ? `Copiar ${targetGroup === 'sstt' ? 'SSTT' : targetGroup === 'piscina' ? 'Piscineros' : ''} a ${chosenLabel}`
                  : targetGroup === 'sstt' && ssttMembers.length > 0 && piscinaMembers.length > 0
                  ? `Generar solo SSTT · ${chosenLabel}`
                  : targetGroup === 'piscina' && ssttMembers.length > 0 && piscinaMembers.length > 0
                  ? `Generar solo Piscineros · ${chosenLabel}`
                  : `Generar ${chosenLabel}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

