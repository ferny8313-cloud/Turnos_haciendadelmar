import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebaseClient';
import {
  PublicTechDayCell,
  PublicTechLink,
  PublicTechMonth,
  PublicTechTeamMonth,
} from '../types';
import {
  addDays,
  DAYS,
  formatHoursLabel,
  FULL_MONTHS,
  getShiftVisualStyle,
  isLeaderMember,
  parseIsoDate,
} from '../utils/dateAndShift';

interface PublicTechScheduleViewProps {
  token: string;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function formatMonthKey(monthKey: string): string {
  const parts = monthKey.split('-');
  const yr = Number(parts[0]);
  const mo = Number(parts[1]) - 1;
  if (!Number.isFinite(yr) || mo < 0 || mo > 11) return monthKey;
  return `${FULL_MONTHS[mo]} ${yr}`;
}

function formatCompactHours(start: string, end: string): string {
  const s = String(start || '').slice(0, 5);
  const e = String(end || '').slice(0, 5);
  if (s.endsWith(':00') && e.endsWith(':00')) {
    return `${s.slice(0, 2)}–${e.slice(0, 2)}`;
  }
  return `${s}–${e}`;
}

function getDefaultMonthKey(availableMonths: string[]): string {
  if (availableMonths.length === 0) return '';
  const now = new Date();
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (availableMonths.includes(currentKey)) return currentKey;
  const upcoming = availableMonths.find(m => m >= currentKey);
  return upcoming || availableMonths[availableMonths.length - 1];
}

function getCellStyle(cell: PublicTechDayCell): {
  bg: string;
  border: string;
  text: string;
  subText: string;
} {
  const upper = String(cell.c || '').trim().toUpperCase();
  const safeHex = HEX_COLOR_RE.test(cell.col) ? cell.col : '#006356';
  const normalizedCode = upper === 'DL' ? 'D' : upper;
  const upperHex = safeHex.toUpperCase();
  const isPiscinaMorning =
    normalizedCode === 'M' &&
    (upperHex === '#CFFAFE' || upperHex === '#22D3EE' || upperHex === '#06B6D4');
  const vis = getShiftVisualStyle({
    id: isPiscinaMorning ? 'turno_piscina_m' : cell.a ? 'estado_custom' : 'turno_custom',
    ownerId: '',
    name: '',
    code: normalizedCode,
    startTime: cell.s || '00:00',
    endTime: cell.e || '00:00',
    color: safeHex,
    minStaff: 0,
    maxStaff: 1,
    sortOrder: 0,
    active: true,
  });
  return { bg: vis.bg, border: vis.border, text: vis.text, subText: vis.subText };
}

function getDaysInMonthKey(monthKey: string): Array<{
  iso: string;
  dayNum: number;
  dayIndex: number;
  dayShort: string;
  dayFull: string;
  isWeekend: boolean;
}> {
  const [yStr, mStr] = monthKey.split('-');
  const yr = Number(yStr);
  const mo = Number(mStr);
  if (!Number.isFinite(yr) || !Number.isFinite(mo) || mo < 1 || mo > 12) return [];
  const total = new Date(yr, mo, 0).getDate();
  const list: Array<{
    iso: string;
    dayNum: number;
    dayIndex: number;
    dayShort: string;
    dayFull: string;
    isWeekend: boolean;
  }> = [];
  for (let d = 1; d <= total; d++) {
    const iso = `${yStr}-${mStr}-${String(d).padStart(2, '0')}`;
    const dt = parseIsoDate(iso);
    const dayIndex = (dt.getDay() + 6) % 7;
    list.push({
      iso,
      dayNum: d,
      dayIndex,
      dayShort: DAYS[dayIndex].short,
      dayFull: DAYS[dayIndex].full,
      isWeekend: dayIndex >= 5,
    });
  }
  return list;
}

export const PublicTechScheduleView: React.FC<PublicTechScheduleViewProps> = ({
  token,
}) => {
  const [linkMeta, setLinkMeta] = useState<PublicTechLink | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [monthCache, setMonthCache] = useState<Record<string, PublicTechMonth>>({});
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedDayIso, setSelectedDayIso] = useState('');
  const [viewMode, setViewMode] = useState<'day' | 'calendar' | 'grid'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'day' : 'grid'
  );
  const [loadingMonth, setLoadingMonth] = useState(false);
  const dayStripRef = useRef<HTMLDivElement>(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadMeta = useCallback(async () => {
    setLoadingMeta(true);
    setErrorMsg(null);
    try {
      const snap = await getDoc(doc(db, 'publicTechLinks', token));
      if (!snap.exists()) {
        setLinkMeta(null);
        setErrorMsg('Este enlace no está activo o ha sido desactivado. Contacta con tu responsable.');
        return;
      }
      const data = snap.data() as PublicTechLink;
      if (!data.active) {
        setLinkMeta(null);
        setErrorMsg('Este enlace está pausado temporalmente. Contacta con tu responsable.');
        return;
      }
      setLinkMeta(data);
      const months = Array.isArray(data.availableMonths) ? [...data.availableMonths].sort() : [];
      setSelectedMonth(prev => (prev && months.includes(prev) ? prev : getDefaultMonthKey(months)));
      if (data.linkedMemberId) {
        setViewMode('calendar');
        setSelectedMemberId(data.linkedMemberId);
      } else {
        setViewMode(prev => {
          if (prev === 'calendar') return 'calendar';
          return typeof window !== 'undefined' && window.innerWidth < 768 ? 'day' : 'grid';
        });
      }
      setMonthCache({});
    } catch {
      setLinkMeta(null);
      setErrorMsg('Este enlace no es válido o ha sido desactivado. Contacta con tu responsable.');
    } finally {
      setLoadingMeta(false);
    }
  }, [token]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const fetchMonthDoc = useCallback(
    async (monthKey: string) => {
      if (!monthKey || monthCache[monthKey]) return null;
      try {
        const snap = await getDoc(doc(db, 'publicTechLinks', token, 'months', monthKey));
        if (!snap.exists()) return null;
        const data = snap.data() as PublicTechMonth;
        setMonthCache(prev => ({ ...prev, [monthKey]: data }));
        return data;
      } catch {
        return null;
      }
    },
    [token, monthCache]
  );

  useEffect(() => {
    if (!linkMeta || !selectedMonth) return;
    let active = true;
    const load = async () => {
      setLoadingMonth(true);
      try {
        await fetchMonthDoc(selectedMonth);
        const endIso = addDays(todayIso, 6);
        const todayKey = todayIso.slice(0, 7);
        const endKey = endIso.slice(0, 7);
        if (linkMeta.availableMonths.includes(todayKey)) await fetchMonthDoc(todayKey);
        if (endKey !== todayKey && linkMeta.availableMonths.includes(endKey)) {
          await fetchMonthDoc(endKey);
        }
      } finally {
        if (active) setLoadingMonth(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [linkMeta, selectedMonth, fetchMonthDoc, todayIso]);

  const currentMonthDoc = selectedMonth ? monthCache[selectedMonth] : undefined;
  const teamIds = useMemo(() => {
    if (!currentMonthDoc?.teams) return [];
    return Object.keys(currentMonthDoc.teams).sort((a, b) =>
      (currentMonthDoc.teams[a].name || '').localeCompare(currentMonthDoc.teams[b].name || '', 'es')
    );
  }, [currentMonthDoc]);

  useEffect(() => {
    if (teamIds.length > 0 && (!selectedTeamId || !teamIds.includes(selectedTeamId))) {
      setSelectedTeamId(teamIds[0]);
    }
  }, [teamIds, selectedTeamId]);

  const currentTeam: PublicTechTeamMonth | undefined =
    currentMonthDoc?.teams && selectedTeamId ? currentMonthDoc.teams[selectedTeamId] : undefined;

  const isSingleLocked = Boolean(linkMeta?.linkedMemberId);

  const effectiveMember = useMemo(() => {
    if (!currentTeam?.members?.length) return undefined;
    if (linkMeta?.linkedMemberId) {
      return currentTeam.members.find(m => m.id === linkMeta.linkedMemberId) || currentTeam.members[0];
    }
    return currentTeam.members.find(m => m.id === selectedMemberId) || currentTeam.members[0];
  }, [currentTeam, linkMeta, selectedMemberId]);

  const monthDays = useMemo(() => getDaysInMonthKey(selectedMonth), [selectedMonth]);
  const leadingBlanks = monthDays.length > 0 ? monthDays[0].dayIndex : 0;

  useEffect(() => {
    if (monthDays.length === 0) return;
    setSelectedDayIso(prev => {
      if (prev && monthDays.some(d => d.iso === prev)) return prev;
      if (monthDays.some(d => d.iso === todayIso)) return todayIso;
      const firstPublished = currentTeam
        ? monthDays.find(d => currentTeam.days?.[d.iso] && Object.keys(currentTeam.days[d.iso]).length > 0)
        : undefined;
      return firstPublished?.iso || monthDays[0].iso;
    });
  }, [monthDays, todayIso, currentTeam]);

  useEffect(() => {
    if (!selectedDayIso || !dayStripRef.current) return;
    const activeBtn = dayStripRef.current.querySelector(`[data-day-iso="${selectedDayIso}"]`) as HTMLElement | null;
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [selectedDayIso, viewMode]);

  const selectedDayMeta = useMemo(
    () => monthDays.find(d => d.iso === selectedDayIso) || monthDays[0],
    [monthDays, selectedDayIso]
  );

  const selectedDayIdx = selectedDayMeta ? monthDays.findIndex(d => d.iso === selectedDayMeta.iso) : -1;

  const upcoming7 = useMemo(() => {
    if (!effectiveMember || !selectedTeamId) return [];
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDays(todayIso, i);
      const mKey = iso.slice(0, 7);
      const dt = parseIsoDate(iso);
      const dIdx = (dt.getDay() + 6) % 7;
      const cell = monthCache[mKey]?.teams?.[selectedTeamId]?.days?.[iso]?.[effectiveMember.id];
      return { iso, dayShort: DAYS[dIdx].short, dayFull: DAYS[dIdx].full, cell };
    });
  }, [effectiveMember, selectedTeamId, monthCache, todayIso]);

  const totals = useMemo(() => {
    let worked = 0;
    let rest = 0;
    let vac = 0;
    let night = 0;
    if (!currentTeam || !effectiveMember) return { worked, rest, vac, night };
    monthDays.forEach(d => {
      const cell = currentTeam.days?.[d.iso]?.[effectiveMember.id];
      if (!cell) return;
      if (cell.a) {
        const upper = cell.c.toUpperCase();
        if (upper === 'D' || upper === 'DL' || upper === 'L' || upper.includes('DESC')) rest += 1;
        else vac += 1;
      } else {
        worked += 1;
        if (cell.n) night += Number(cell.n);
      }
    });
    return { worked, rest, vac, night };
  }, [currentTeam, effectiveMember, monthDays]);

  const selectedMemberDayCell =
    effectiveMember && selectedDayMeta
      ? currentTeam?.days?.[selectedDayMeta.iso]?.[effectiveMember.id]
      : undefined;
  const selectedMemberDayVis = selectedMemberDayCell ? getCellStyle(selectedMemberDayCell) : null;

  const availableMonths = linkMeta?.availableMonths ? [...linkMeta.availableMonths].sort() : [];
  const monthIdx = availableMonths.indexOf(selectedMonth);

  if (loadingMeta) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] flex items-center justify-center p-4 text-sm font-medium text-[#006356]">
        Cargando cuadrante publicado...
      </div>
    );
  }

  if (errorMsg || !linkMeta) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#d8e1de] rounded-2xl overflow-hidden shadow-xs">
          <div className="bg-[#006356] border-b-2 border-[#c59316] px-6 py-4 text-white">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#f3cf6b]">
              Hotel Hacienda del Mar · Meliá Collection
            </div>
            <h1 className="text-lg font-bold mt-0.5">TurnosPro · Vista técnico</h1>
          </div>
          <div className="p-6 space-y-4 text-xs text-slate-700">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
              {errorMsg || 'Enlace no disponible.'}
            </div>
            <button
              type="button"
              onClick={loadMeta}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#006356] text-white font-semibold hover:bg-[#004d43] cursor-pointer"
            >
              Reintentar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-900 flex flex-col">
      <header className="bg-[#006356] border-b-2 border-[#c59316] px-3.5 sm:px-6 py-3 text-white">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#f3cf6b] truncate">
              Hotel Hacienda del Mar · Solo lectura
            </div>
            <div className="text-base sm:text-lg font-bold leading-tight mt-0.5 truncate">
              {linkMeta.label}
            </div>
          </div>
          <button
            type="button"
            onClick={loadMeta}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            Actualizar
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-2.5 sm:px-6 py-3.5 sm:py-5 space-y-3.5">
        {availableMonths.length === 0 ? (
          <div className="bg-white border border-[#d8e1de] rounded-2xl p-8 text-center text-sm text-slate-600">
            Todavía no hay semanas publicadas para consultar. Vuelve a intentarlo cuando tu responsable publique el cuadrante.
          </div>
        ) : (
          <>
            <div className="bg-white border border-[#d8e1de] rounded-2xl p-3 sm:p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={monthIdx <= 0}
                  onClick={() => setSelectedMonth(availableMonths[monthIdx - 1])}
                  className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold disabled:opacity-35 cursor-pointer hover:bg-slate-100"
                  aria-label="Mes anterior"
                >
                  ‹
                </button>
                <select
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                  className="flex-1 min-h-[42px] max-w-[260px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 text-center"
                >
                  {availableMonths.map(m => (
                    <option key={m} value={m}>
                      {formatMonthKey(m)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={monthIdx < 0 || monthIdx >= availableMonths.length - 1}
                  onClick={() => setSelectedMonth(availableMonths[monthIdx + 1])}
                  className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold disabled:opacity-35 cursor-pointer hover:bg-slate-100"
                  aria-label="Mes siguiente"
                >
                  ›
                </button>
              </div>

              {(teamIds.length > 1 || !isSingleLocked) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {teamIds.length > 1 && (
                    <select
                      value={selectedTeamId}
                      onChange={e => setSelectedTeamId(e.target.value)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold flex-1 sm:flex-none"
                    >
                      {teamIds.map(tid => (
                        <option key={tid} value={tid}>
                          {currentMonthDoc?.teams?.[tid]?.name || tid}
                        </option>
                      ))}
                    </select>
                  )}

                  {!isSingleLocked && (
                    <div className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex rounded-xl border border-slate-200 p-1 bg-slate-100 gap-1">
                      <button
                        type="button"
                        onClick={() => setViewMode('day')}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                          viewMode === 'day' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Por día
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('calendar')}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                          viewMode === 'calendar' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Persona
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                          viewMode === 'grid' ? 'bg-[#006356] text-white shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Tabla
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {loadingMonth && !currentTeam ? (
              <div className="bg-white border border-[#d8e1de] rounded-2xl p-8 text-center text-sm text-slate-500">
                Cargando {formatMonthKey(selectedMonth)}...
              </div>
            ) : !currentTeam ? (
              <div className="bg-white border border-[#d8e1de] rounded-2xl p-8 text-center text-sm text-slate-500">
                No hay turnos publicados para este mes.
              </div>
            ) : viewMode === 'day' && !isSingleLocked ? (
              <div className="space-y-3">
                <div className="bg-white border border-[#d8e1de] rounded-2xl p-2.5 sm:p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <button
                      type="button"
                      disabled={selectedDayIdx <= 0}
                      onClick={() => setSelectedDayIso(monthDays[selectedDayIdx - 1].iso)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 bg-slate-50 font-bold disabled:opacity-35 cursor-pointer"
                      aria-label="Día anterior"
                    >
                      ‹
                    </button>
                    <div className="text-center">
                      <div className="text-sm font-bold text-slate-900">
                        {selectedDayMeta
                          ? `${selectedDayMeta.dayFull} ${selectedDayMeta.dayNum}`
                          : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {currentTeam.name} · {formatMonthKey(selectedMonth)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={selectedDayIdx < 0 || selectedDayIdx >= monthDays.length - 1}
                      onClick={() => setSelectedDayIso(monthDays[selectedDayIdx + 1].iso)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 bg-slate-50 font-bold disabled:opacity-35 cursor-pointer"
                      aria-label="Día siguiente"
                    >
                      ›
                    </button>
                  </div>

                  <div
                    ref={dayStripRef}
                    className="flex items-center gap-1.5 overflow-x-auto pb-1"
                  >
                    {monthDays.map(d => {
                      const active = selectedDayMeta?.iso === d.iso;
                      const isToday = d.iso === todayIso;
                      const hasData = Boolean(
                        currentTeam.days?.[d.iso] && Object.keys(currentTeam.days[d.iso]).length > 0
                      );
                      return (
                        <button
                          key={d.iso}
                          type="button"
                          data-day-iso={d.iso}
                          onClick={() => setSelectedDayIso(d.iso)}
                          className={`min-w-[46px] min-h-[54px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#006356] border-[#006356] text-white'
                              : isToday
                              ? 'bg-[#edf3f1] border-[#006356]/50 text-[#004d43]'
                              : d.isWeekend
                              ? 'bg-slate-100 border-slate-200 text-slate-700'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <span className="text-[10px] font-medium opacity-80">{d.dayShort.slice(0, 2)}</span>
                          <span className="text-sm font-mono-tabular font-bold leading-tight">{d.dayNum}</span>
                          {!hasData && !active && (
                            <span className="text-[8px] opacity-40 leading-none">·</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white border border-[#d8e1de] rounded-2xl divide-y divide-slate-100 overflow-hidden">
                  {currentTeam.members.map(m => {
                    const cell = selectedDayMeta
                      ? currentTeam.days?.[selectedDayMeta.iso]?.[m.id]
                      : undefined;
                    const vis = cell ? getCellStyle(cell) : null;
                    const isLeader = isLeaderMember(m);
                    return (
                      <div
                        key={m.id}
                        className={`px-3.5 py-3 flex items-center justify-between gap-3 min-h-[60px] ${
                          isLeader
                            ? 'bg-[#fef3c7]/80 border-l-4 border-l-[#c59316] border-y border-y-[#c59316]/55'
                            : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`text-sm font-bold truncate ${
                                isLeader ? 'text-[#451a03]' : 'text-slate-900'
                              }`}
                            >
                              {m.name}
                            </span>
                          </div>
                          <div className={`text-[11px] truncate ${isLeader ? 'text-[#78350f]' : 'text-slate-500'}`}>
                            {m.role || 'Equipo'}
                            {cell?.nt ? ` · ${cell.nt}` : ''}
                          </div>
                        </div>

                        {cell && vis ? (
                          <div
                            className="rounded-xl border px-3 py-1.5 text-center shrink-0 min-w-[92px]"
                            style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                          >
                            <div className="text-sm font-bold leading-tight font-mono-tabular">
                              {cell.c}
                            </div>
                            {!cell.a && (
                              <div
                                className="text-[11px] font-mono-tabular font-medium leading-tight mt-0.5"
                                style={{ color: vis.subText }}
                              >
                                {cell.s}–{cell.e}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 shrink-0">Sin publicar</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : viewMode === 'calendar' || isSingleLocked ? (
              <div className="space-y-3.5">
                {effectiveMember && (
                  <div
                    className={`border rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${
                      isLeaderMember(effectiveMember)
                        ? 'bg-[#fef3c7]/65 border-[#c59316]/60 border-l-4 border-l-[#c59316]'
                        : 'bg-white border-[#d8e1de]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#006356]">
                        {currentTeam.name}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 min-w-0">
                        <h2
                          className={`text-lg font-bold truncate ${
                            isLeaderMember(effectiveMember) ? 'text-[#451a03]' : 'text-slate-900'
                          }`}
                        >
                          {effectiveMember.name}
                        </h2>
                      </div>
                      <p className={`text-xs ${isLeaderMember(effectiveMember) ? 'text-[#78350f]' : 'text-slate-500'}`}>
                        {effectiveMember.role || 'Equipo'} · {formatMonthKey(selectedMonth)}
                      </p>
                    </div>
                    {!isSingleLocked && currentTeam.members.length > 1 && (
                      <label className="w-full sm:w-auto flex flex-col sm:flex-row sm:items-center gap-1.5 text-xs">
                        <span className="text-slate-500 font-medium">Ver persona:</span>
                        <select
                          value={effectiveMember.id}
                          onChange={e => setSelectedMemberId(e.target.value)}
                          className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                        >
                          {currentTeam.members.map(m => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="bg-white border border-[#d8e1de] rounded-xl px-1.5 py-2.5">
                    <div className="text-[10px] font-semibold text-slate-500">Trab.</div>
                    <div className="text-base sm:text-lg font-bold font-mono-tabular text-[#006356]">{totals.worked}</div>
                  </div>
                  <div className="bg-white border border-[#d8e1de] rounded-xl px-1.5 py-2.5">
                    <div className="text-[10px] font-semibold text-slate-500">Libre</div>
                    <div className="text-base sm:text-lg font-bold font-mono-tabular text-slate-800">{totals.rest}</div>
                  </div>
                  <div className="bg-white border border-[#d8e1de] rounded-xl px-1.5 py-2.5">
                    <div className="text-[10px] font-semibold text-slate-500">Vac/Aus</div>
                    <div className="text-base sm:text-lg font-bold font-mono-tabular text-purple-700">{totals.vac}</div>
                  </div>
                  <div className="bg-white border border-[#d8e1de] rounded-xl px-1.5 py-2.5">
                    <div className="text-[10px] font-semibold text-slate-500">Noct.</div>
                    <div className="text-base sm:text-lg font-bold font-mono-tabular text-slate-800">
                      {formatHoursLabel(totals.night).replace(' h', 'h')}
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-[#d8e1de] rounded-2xl p-2.5 sm:p-5 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-sm font-bold text-slate-900">
                      {formatMonthKey(selectedMonth)}
                    </h3>
                    <span className="text-[11px] text-slate-500">Toca un día para ver detalle</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[10px] font-bold text-slate-500">
                    {DAYS.map(d => (
                      <div key={d.short} className="py-1">
                        {d.short.slice(0, 2)}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                    {Array.from({ length: leadingBlanks }).map((_, i) => (
                      <div key={`blank-${i}`} className="min-h-[58px] sm:min-h-[74px] rounded-lg sm:rounded-xl bg-slate-50/50" />
                    ))}
                    {monthDays.map(d => {
                      const cell = effectiveMember
                        ? currentTeam.days?.[d.iso]?.[effectiveMember.id]
                        : undefined;
                      const vis = cell ? getCellStyle(cell) : null;
                      const isSelected = selectedDayMeta?.iso === d.iso;
                      const isToday = d.iso === todayIso;
                      return (
                        <button
                          key={d.iso}
                          type="button"
                          onClick={() => setSelectedDayIso(d.iso)}
                          className={`min-h-[58px] sm:min-h-[74px] rounded-lg sm:rounded-xl border p-1 sm:p-1.5 flex flex-col justify-between text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'ring-2 ring-[#006356] border-[#006356]'
                              : isToday
                              ? 'border-[#c59316] bg-[#fef9e7]/40'
                              : d.isWeekend
                              ? 'bg-slate-50/90 border-slate-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-[11px] font-mono-tabular font-bold text-slate-800 leading-none">
                              {d.dayNum}
                            </span>
                            {cell?.nt && (
                              <span className="text-[9px] leading-none text-slate-500">·</span>
                            )}
                          </div>
                          {cell && vis ? (
                            <div
                              className="w-full rounded-md sm:rounded-lg border px-0.5 py-1 text-center"
                              style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                            >
                              <div className="text-[11px] sm:text-xs font-bold leading-none font-mono-tabular">
                                {cell.c}
                              </div>
                              {!cell.a && (
                                <div
                                  className="text-[8.5px] sm:text-[9.5px] font-mono-tabular leading-tight mt-0.5 tracking-tight"
                                  style={{ color: vis.subText }}
                                >
                                  <span className="sm:hidden">{formatCompactHours(cell.s, cell.e)}</span>
                                  <span className="hidden sm:inline">{cell.s}–{cell.e}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-300 text-center py-1">—</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedDayMeta && (
                  <div className="bg-white border border-[#d8e1de] rounded-2xl p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-slate-500">
                        Día seleccionado
                      </div>
                      <div className="text-sm font-bold text-slate-900">
                        {selectedDayMeta.dayFull} {selectedDayMeta.dayNum} de {formatMonthKey(selectedMonth)}
                      </div>
                      {selectedMemberDayCell?.n ? (
                        <div className="text-xs text-[#006356] font-medium mt-0.5">
                          Horas nocturnas: {formatHoursLabel(selectedMemberDayCell.n)}
                        </div>
                      ) : null}
                      {selectedMemberDayCell?.nt && (
                        <div className="text-xs text-slate-600 mt-1 break-words">
                          Nota: {selectedMemberDayCell.nt}
                        </div>
                      )}
                    </div>
                    {selectedMemberDayCell && selectedMemberDayVis ? (
                      <div
                        className="rounded-xl border px-3.5 py-2 text-center shrink-0 min-w-[96px]"
                        style={{
                          backgroundColor: selectedMemberDayVis.bg,
                          borderColor: selectedMemberDayVis.border,
                          color: selectedMemberDayVis.text,
                        }}
                      >
                        <div className="text-base font-bold font-mono-tabular leading-tight">
                          {selectedMemberDayCell.c}
                        </div>
                        {!selectedMemberDayCell.a ? (
                          <div
                            className="text-xs font-mono-tabular font-medium mt-0.5"
                            style={{ color: selectedMemberDayVis.subText }}
                          >
                            {selectedMemberDayCell.s}–{selectedMemberDayCell.e}
                          </div>
                        ) : (
                          <div
                            className="text-[10px] font-medium mt-0.5"
                            style={{ color: selectedMemberDayVis.subText }}
                          >
                            Ausencia / Libre
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400 shrink-0">Sin turno publicado</span>
                    )}
                  </div>
                )}

                {upcoming7.some(u => u.cell) && (
                  <div className="bg-white border border-[#d8e1de] rounded-2xl p-3.5 sm:p-5 space-y-2.5">
                    <h3 className="text-sm font-bold text-slate-900">Próximos 7 días</h3>
                    <div className="divide-y divide-slate-100 sm:divide-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:gap-2">
                      {upcoming7.map(u => {
                        const vis = u.cell ? getCellStyle(u.cell) : null;
                        return (
                          <div
                            key={u.iso}
                            className="py-2.5 sm:rounded-xl sm:border sm:border-slate-200 sm:px-3 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900">{u.dayFull}</div>
                              <div className="text-[11px] font-mono-tabular text-slate-500">{u.iso}</div>
                            </div>
                            {u.cell && vis ? (
                              <div
                                className="rounded-lg border px-2.5 py-1.5 text-center min-w-[88px]"
                                style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                              >
                                <div className="font-bold text-xs font-mono-tabular">{u.cell.c}</div>
                                {!u.cell.a && (
                                  <div
                                    className="text-[10px] font-mono-tabular"
                                    style={{ color: vis.subText }}
                                  >
                                    {u.cell.s}–{u.cell.e}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Pendiente</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-[#d8e1de] rounded-2xl overflow-hidden">
                <div className="px-3.5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    {currentTeam.name} · {formatMonthKey(selectedMonth)}
                  </h3>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">Desliza →</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="sticky left-0 z-10 bg-slate-50 px-2.5 sm:px-3 py-2 text-left font-bold text-slate-700 border-r border-slate-200 min-w-[118px] sm:min-w-[160px]">
                          Técnico
                        </th>
                        {monthDays.map(d => (
                          <th
                            key={d.iso}
                            className={`px-1 py-2 text-center font-semibold border-r border-slate-100 min-w-[40px] ${
                              d.isWeekend ? 'bg-slate-100 text-slate-700' : 'text-slate-500'
                            }`}
                          >
                            <div className="text-[9px] leading-none">{d.dayShort.slice(0, 2)}</div>
                            <div className="font-mono-tabular mt-0.5 text-[11px]">{d.dayNum}</div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {currentTeam.members.map(m => {
                        const isLeader = isLeaderMember(m);
                        return (
                        <tr
                          key={m.id}
                          className={
                            isLeader
                              ? 'bg-[#fef3c7]/80 hover:bg-[#fde68a]/65 border-y-2 border-[#c59316]/75'
                              : 'hover:bg-slate-50/50'
                          }
                        >
                          <td
                            className={`sticky left-0 z-10 px-2.5 sm:px-3 py-2 font-semibold max-w-[140px] sm:max-w-none ${
                              isLeader
                                ? 'bg-[#fef3c7] text-[#451a03] border-l-4 border-l-[#c59316] border-r border-r-[#c59316]/45'
                                : 'bg-white text-slate-900 border-r border-slate-200'
                            }`}
                          >
                            <div className={`truncate text-xs ${isLeader ? 'font-bold' : ''}`}>
                              {m.name}
                            </div>
                            {m.role && (
                              <div
                                className={`text-[10px] truncate ${
                                  isLeader ? 'font-semibold text-[#78350f]' : 'font-normal text-slate-400'
                                }`}
                              >
                                {m.role}
                              </div>
                            )}
                          </td>
                          {monthDays.map(d => {
                            const cell = currentTeam.days?.[d.iso]?.[m.id];
                            const vis = cell ? getCellStyle(cell) : null;
                            return (
                              <td
                                key={d.iso}
                                className={`p-1 text-center ${
                                  isLeader
                                    ? d.isWeekend
                                      ? 'bg-[#fde68a]/45 border-r border-[#c59316]/30'
                                      : 'border-r border-[#c59316]/30'
                                    : d.isWeekend
                                    ? 'bg-slate-50/70 border-r border-slate-100'
                                    : 'border-r border-slate-100'
                                }`}
                                title={
                                  cell
                                    ? `${m.name} · ${d.iso}: ${cell.c}${cell.a ? '' : ` (${cell.s}–${cell.e})`}${cell.nt ? ` · ${cell.nt}` : ''}`
                                    : ''
                                }
                              >
                                {cell && vis ? (
                                  <div
                                    className="rounded-md px-1 py-1.5 font-bold font-mono-tabular leading-none border text-[11px]"
                                    style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                                  >
                                    {cell.c}
                                  </div>
                                ) : (
                                  <span className="text-slate-300">·</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="px-4 py-4 text-center text-[11px] text-slate-400">
        <span>
          Última actualización:{' '}
          {linkMeta.updatedAt ? new Date(linkMeta.updatedAt).toLocaleString('es-ES') : '—'}
        </span>
      </footer>
    </div>
  );
};
