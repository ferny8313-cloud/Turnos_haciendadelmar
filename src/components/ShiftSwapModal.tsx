import React, { useMemo, useState } from 'react';
import { ScheduleEntry, Team, TeamMember, TeamWorkspace } from '../types';
import {
  addDays,
  DAYS,
  formatWeekLabel,
  getMondayIso,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscinaShift,
  isPiscineroMember,
  parseIsoDate,
  sortTeamMembers,
  weekIdFromMonday,
} from '../utils/dateAndShift';

interface ShiftSwapModalProps {
  team: Team;
  ws: TeamWorkspace;
  defaultDateIso: string;
  monthEntries: Record<string, ScheduleEntry[]>;
  onReadWeeks: (weekIds: string[]) => Promise<Record<string, ScheduleEntry[]>>;
  onConfirmSwap: (params: {
    memberA: TeamMember;
    memberB: TeamMember;
    dates: string[];
    existingByWeek: Record<string, ScheduleEntry[]>;
    summaryText: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const ShiftSwapModal: React.FC<ShiftSwapModalProps> = ({
  team,
  ws,
  defaultDateIso,
  monthEntries,
  onReadWeeks,
  onConfirmSwap,
  onClose,
}) => {
  const activeMembers = useMemo(
    () => sortTeamMembers(ws.teamMembers.filter(m => m.active)),
    [ws.teamMembers]
  );
  const shiftMap = useMemo(() => new Map(ws.shiftTypes.map(s => [s.id, s])), [ws.shiftTypes]);

  const [dateIso, setDateIso] = useState(defaultDateIso);
  const [swapMode, setSwapMode] = useState<'day' | 'sat_fri'>('day');
  const [memberAId, setMemberAId] = useState(activeMembers[0]?.id || '');
  const [memberBId, setMemberBId] = useState(activeMembers[1]?.id || '');
  const [loadedEntries, setLoadedEntries] = useState<Record<string, ScheduleEntry[]>>(monthEntries);
  const [loadingWeeks, setLoadingWeeks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const targetDates = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return [];
    if (swapMode === 'day') return [dateIso];
    const dt = parseIsoDate(dateIso);
    const dow = dt.getDay(); // 0=Dom .. 6=Sáb
    const offsetToPrevSat = dow === 6 ? 0 : -(dow + 1);
    const satIso = addDays(dateIso, offsetToPrevSat);
    return Array.from({ length: 7 }, (_, i) => addDays(satIso, i));
  }, [dateIso, swapMode]);

  const neededWeekIds = useMemo(() => {
    const set = new Set<string>();
    targetDates.forEach(iso => {
      const dt = parseIsoDate(iso);
      set.add(weekIdFromMonday(getMondayIso(dt)));
      // Also check nearby days for warnings
      set.add(weekIdFromMonday(getMondayIso(parseIsoDate(addDays(iso, -1)))));
      set.add(weekIdFromMonday(getMondayIso(parseIsoDate(addDays(iso, 3)))));
    });
    return Array.from(set);
  }, [targetDates]);

  const ensureLoaded = async (datesToCheck: string[]) => {
    const wIds = Array.from(
      new Set(
        datesToCheck.flatMap(iso => [
          weekIdFromMonday(getMondayIso(parseIsoDate(iso))),
          weekIdFromMonday(getMondayIso(parseIsoDate(addDays(iso, -1)))),
          weekIdFromMonday(getMondayIso(parseIsoDate(addDays(iso, 3)))),
        ])
      )
    ).filter(id => !(id in loadedEntries));
    if (wIds.length === 0) return loadedEntries;
    setLoadingWeeks(true);
    try {
      const extra = await onReadWeeks(wIds);
      const merged = { ...loadedEntries, ...extra };
      setLoadedEntries(merged);
      return merged;
    } finally {
      setLoadingWeeks(false);
    }
  };

  const getEntryAt = (
    source: Record<string, ScheduleEntry[]>,
    memberId: string,
    iso: string
  ): ScheduleEntry | undefined => {
    const dt = parseIsoDate(iso);
    const wId = weekIdFromMonday(getMondayIso(dt));
    const dayIndex = (dt.getDay() + 6) % 7;
    return (source[wId] || []).find(e => e.memberId === memberId && e.dayIndex === dayIndex);
  };

  const memberA = activeMembers.find(m => m.id === memberAId);
  const memberB = activeMembers.find(m => m.id === memberBId);

  const isSpecialBlockShift = (entry?: ScheduleEntry) => {
    if (!entry) return false;
    const sh = shiftMap.get(entry.shiftTypeId);
    if (!sh) return false;
    const code = String(sh.code || '').toUpperCase().replace(/\s+/g, '');
    return code === 'T' || code === 'M81' || code === 'M82' || code.includes('TARDE');
  };

  const isVacShift = (entry?: ScheduleEntry) => {
    if (!entry) return false;
    const sh = shiftMap.get(entry.shiftTypeId);
    return sh ? isAbsenceShift(sh) : false;
  };

  const warnings = useMemo(() => {
    const list: string[] = [];
    if (!memberA || !memberB || memberA.id === memberB.id) return list;

    const aPisc = isPiscineroMember(memberA);
    const bPisc = isPiscineroMember(memberB);
    if (aPisc !== bPisc) {
      list.push(
        `Estás intercambiando un técnico de ${aPisc ? 'Piscina' : 'SSTT'} con uno de ${
          bPisc ? 'Piscina' : 'SSTT'
        }. Verifica que ambos puedan cubrir esos turnos.`
      );
    }

    targetDates.forEach(iso => {
      const eA = getEntryAt(loadedEntries, memberA.id, iso);
      const eB = getEntryAt(loadedEntries, memberB.id, iso);
      const shA = eA ? shiftMap.get(eA.shiftTypeId) : undefined;
      const shB = eB ? shiftMap.get(eB.shiftTypeId) : undefined;

      if (isVacShift(eA) || isVacShift(eB)) {
        list.push(
          `El ${iso} incluye una ausencia/vacaciones (${shA?.code || 'Libre'} / ${
            shB?.code || 'Libre'
          }). Revisa si realmente deseas sobrescribirla.`
        );
      }

      if (aPisc !== bPisc) {
        if ((shA && isPiscinaShift(shA)) || (shB && isPiscinaShift(shB))) {
          // Already covered by group warning
        }
      }

      // Check 7-day block continuity for single-day swaps
      if (swapMode === 'day') {
        const prevIso = addDays(iso, -1);
        const nextIso = addDays(iso, 1);
        const prevA = getEntryAt(loadedEntries, memberA.id, prevIso);
        const nextA = getEntryAt(loadedEntries, memberA.id, nextIso);
        const prevB = getEntryAt(loadedEntries, memberB.id, prevIso);
        const nextB = getEntryAt(loadedEntries, memberB.id, nextIso);
        if (
          (isSpecialBlockShift(eA) && (isSpecialBlockShift(prevA) || isSpecialBlockShift(nextA))) ||
          (isSpecialBlockShift(eB) && (isSpecialBlockShift(prevB) || isSpecialBlockShift(nextB)))
        ) {
          list.push(
            `El ${iso} forma parte de un bloque continuo (T / M81 / M82). Al cambiar solo 1 día se rompe la regla de 7 días seguidos (sábado–viernes).`
          );
        }
      }

      // Check pre-vacation weekend rest rule
      const dt = parseIsoDate(iso);
      const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;
      if (isWeekend) {
        const upcomingDays = [1, 2, 3].map(d => addDays(iso, d));
        const aHasUpcomingVac = upcomingDays.some(u => isVacShift(getEntryAt(loadedEntries, memberA.id, u)));
        const bHasUpcomingVac = upcomingDays.some(u => isVacShift(getEntryAt(loadedEntries, memberB.id, u)));
        const bIsWork = shB && !isAbsenceShift(shB) && !String(shB.code).toUpperCase().startsWith('D');
        const aIsWork = shA && !isAbsenceShift(shA) && !String(shA.code).toUpperCase().startsWith('D');
        if (aHasUpcomingVac && bIsWork) {
          list.push(
            `${memberA.name} inicia vacaciones en los próximos días: asignarle trabajo el fin de semana (${iso}) rompe el descanso previo.`
          );
        }
        if (bHasUpcomingVac && aIsWork) {
          list.push(
            `${memberB.name} inicia vacaciones en los próximos días: asignarle trabajo el fin de semana (${iso}) rompe el descanso previo.`
          );
        }
      }
    });

    return Array.from(new Set(list));
  }, [memberA, memberB, targetDates, loadedEntries, swapMode, shiftMap]);

  const handleConfirm = async () => {
    if (!memberA || !memberB || memberA.id === memberB.id) {
      setErrorMsg('Selecciona dos personas distintas.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const merged = await ensureLoaded(targetDates);
      const rangeText =
        swapMode === 'day'
          ? dateIso
          : `${targetDates[0]} → ${targetDates[targetDates.length - 1]}`;
      const summaryText = `Intercambio ${swapMode === 'day' ? 'de turno' : 'de bloque S→V'} entre ${memberA.name} y ${memberB.name} (${rangeText})`;
      await onConfirmSwap({
        memberA,
        memberB,
        dates: targetDates,
        existingByWeek: merged,
        summaryText,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo completar el intercambio.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-white rounded-2xl border border-[#d8e1de] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-bold leading-tight">Intercambio rápido de turnos · {team.name}</h3>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              Cambia un día suelto o un bloque completo de 7 días (sábado–viernes) con revisión automática de reglas.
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

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">Fecha de referencia</span>
              <input
                type="date"
                value={dateIso}
                onChange={e => {
                  const val = e.target.value;
                  setDateIso(val);
                  if (val) {
                    const nextDates =
                      swapMode === 'day'
                        ? [val]
                        : (() => {
                            const dt = parseIsoDate(val);
                            const off = dt.getDay() === 6 ? 0 : -(dt.getDay() + 1);
                            const s = addDays(val, off);
                            return Array.from({ length: 7 }, (_, i) => addDays(s, i));
                          })();
                    ensureLoaded(nextDates).catch(() => {});
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-tabular text-xs"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-600 block">Alcance</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setSwapMode('day')}
                  className={`py-1.5 rounded font-medium cursor-pointer ${
                    swapMode === 'day' ? 'bg-white text-[#006356] font-semibold' : 'text-slate-600'
                  }`}
                >
                  Solo 1 día
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSwapMode('sat_fri');
                    if (dateIso) {
                      const dt = parseIsoDate(dateIso);
                      const off = dt.getDay() === 6 ? 0 : -(dt.getDay() + 1);
                      const s = addDays(dateIso, off);
                      ensureLoaded(Array.from({ length: 7 }, (_, i) => addDays(s, i))).catch(() => {});
                    }
                  }}
                  className={`py-1.5 rounded font-medium cursor-pointer ${
                    swapMode === 'sat_fri' ? 'bg-white text-[#006356] font-semibold' : 'text-slate-600'
                  }`}
                >
                  Bloque Sáb→Vie
                </button>
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">Técnico A</span>
              <select
                value={memberAId}
                onChange={e => setMemberAId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {activeMembers.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role || 'Equipo'})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">Técnico B</span>
              <select
                value={memberBId}
                onChange={e => setMemberBId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {activeMembers.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role || 'Equipo'})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {memberA && memberB && memberA.id !== memberB.id && targetDates.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2 text-[11px] font-bold text-slate-700 flex items-center justify-between">
                <span>Vista previa del intercambio</span>
                {loadingWeeks && <span className="text-[#006356] font-normal">Cargando semanas...</span>}
              </div>
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-white border-b border-slate-200 text-slate-500">
                    <th className="text-left px-3 py-1.5 font-semibold">Fecha</th>
                    <th className="text-center px-2 py-1.5 font-semibold">{memberA.name}</th>
                    <th className="text-center px-1 py-1.5 font-semibold">⇄</th>
                    <th className="text-center px-2 py-1.5 font-semibold">{memberB.name}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {targetDates.map(iso => {
                    const dt = parseIsoDate(iso);
                    const dName = DAYS[(dt.getDay() + 6) % 7].short;
                    const eA = getEntryAt(loadedEntries, memberA.id, iso);
                    const eB = getEntryAt(loadedEntries, memberB.id, iso);
                    const shA = eA ? shiftMap.get(eA.shiftTypeId) : undefined;
                    const shB = eB ? shiftMap.get(eB.shiftTypeId) : undefined;
                    const visA = shA ? getShiftVisualStyle(shA) : null;
                    const visB = shB ? getShiftVisualStyle(shB) : null;
                    return (
                      <tr key={iso} className="hover:bg-slate-50/70">
                        <td className="px-3 py-1.5 font-mono-tabular text-slate-700">
                          {dName} {iso}
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          {shA && visA ? (
                            <span
                              className="inline-block px-2 py-0.5 rounded border font-bold text-[10px]"
                              style={{ backgroundColor: visA.bg, borderColor: visA.border, color: visA.text }}
                            >
                              {shA.code}
                            </span>
                          ) : (
                            <span className="text-slate-400">Libre</span>
                          )}
                        </td>
                        <td className="text-center text-slate-400">→</td>
                        <td className="px-2 py-1.5 text-center">
                          {shB && visB ? (
                            <span
                              className="inline-block px-2 py-0.5 rounded border font-bold text-[10px]"
                              style={{ backgroundColor: visB.bg, borderColor: visB.border, color: visB.text }}
                            >
                              {shB.code}
                            </span>
                          ) : (
                            <span className="text-slate-400">Libre</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5 text-amber-900">
              <div className="font-bold text-[11px]">Avisos de reglas ({warnings.length})</div>
              <ul className="list-disc pl-4 space-y-1 text-[11px]">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-400">
              {neededWeekIds.length > 0 ? formatWeekLabel(getMondayIso(parseIsoDate(targetDates[0] || defaultDateIso))) : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving || loadingWeeks || !memberA || !memberB || memberA.id === memberB.id}
                onClick={handleConfirm}
                className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Intercambiando...' : 'Confirmar intercambio'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
