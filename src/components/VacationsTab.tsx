import React, { useMemo, useRef, useState } from 'react';
import { AnnualVacationPlan, ShiftType, Team, TeamMember, TeamWorkspace } from '../types';
import {
  DEFAULT_AP_DAYS,
  getShiftVisualStyle,
  isAbsenceShift,
  isApShift,
  isItShift,
  MONTHS,
  normalizeCodeKey,
  resolveMemberVacationAllowance,
  sortTeamMembers,
} from '../utils/dateAndShift';
import { loadHolidaysForTeamYear } from '../utils/holidays';
import {
  downloadCombinedVacationExcel,
  downloadVacationExcelTemplate,
  ParsedExcelWorkbookResult,
  parseVacationExcelFile,
} from '../utils/vacationExcelParser';

interface VacationsTabProps {
  team: Team;
  ws: TeamWorkspace;
  year: number;
  onChangeYear: (year: number) => void;
  onSaveVacationPlans: (params: {
    year: number;
    replaceYear: boolean;
    applyToSchedules: boolean;
    sourceFileName: string;
    memberDays: Array<{ memberId: string; memberName: string; days: Record<string, string> }>;
  }) => Promise<void>;
  onUpdateMemberPlanDays: (params: {
    year: number;
    member: TeamMember;
    days: Record<string, string>;
    sourceFileName?: string;
    applyToSchedules?: boolean;
  }) => Promise<void>;
  onClearYearPlans: (year: number) => Promise<void>;
  readOnly?: boolean;
}

interface RangeGroup {
  shiftTypeId: string;
  shiftCode: string;
  shiftName: string;
  startIso: string;
  endIso: string;
  daysCount: number;
  dates: string[];
}

function addIsoDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function remapDaysToYear(days: Record<string, string>, targetYear: number): Record<string, string> {
  const out: Record<string, string> = {};
  Object.entries(days).forEach(([iso, shiftId]) => {
    const m = Number(iso.slice(5, 7));
    const d = Number(iso.slice(8, 10));
    if (!Number.isInteger(m) || !Number.isInteger(d)) return;
    const dt = new Date(targetYear, m - 1, d);
    if (dt.getFullYear() === targetYear && dt.getMonth() === m - 1 && dt.getDate() === d) {
      const nextIso = `${targetYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      out[nextIso] = shiftId;
    }
  });
  return out;
}

function groupMemberDaysIntoRanges(
  days: Record<string, string>,
  shiftMap: Map<string, ShiftType>,
  yearFilter?: number
): RangeGroup[] {
  const sortedDates = Object.keys(days)
    .filter(iso => (!yearFilter ? true : Number(iso.slice(0, 4)) === yearFilter))
    .sort();
  if (sortedDates.length === 0) return [];

  const groups: RangeGroup[] = [];
  for (const iso of sortedDates) {
    const sId = days[iso];
    const sh = shiftMap.get(sId);
    const code = sh?.code || 'V';
    const name = sh?.name || 'Vacaciones';
    const last = groups[groups.length - 1];
    if (last && last.shiftTypeId === sId && addIsoDays(last.endIso, 1) === iso) {
      last.endIso = iso;
      last.daysCount += 1;
      last.dates.push(iso);
    } else {
      groups.push({
        shiftTypeId: sId,
        shiftCode: code,
        shiftName: name,
        startIso: iso,
        endIso: iso,
        daysCount: 1,
        dates: [iso],
      });
    }
  }
  return groups;
}

function formatShortIsoRange(startIso: string, endIso: string): string {
  const [, sm, sd] = startIso.split('-').map(Number);
  const [, em, ed] = endIso.split('-').map(Number);
  if (startIso === endIso) return `${sd} ${MONTHS[sm - 1]}`;
  if (sm === em) return `${sd}–${ed} ${MONTHS[sm - 1]}`;
  return `${sd} ${MONTHS[sm - 1]}–${ed} ${MONTHS[em - 1]}`;
}

export const VacationsTab: React.FC<VacationsTabProps> = ({
  team,
  ws,
  year,
  onChangeYear,
  onSaveVacationPlans,
  onUpdateMemberPlanDays,
  onClearYearPlans,
  readOnly = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [draftParse, setDraftParse] = useState<ParsedExcelWorkbookResult | null>(null);
  const [draftMappings, setDraftMappings] = useState<Record<string, string>>({});
  const [replaceYear, setReplaceYear] = useState(true);
  const [applyToSchedules, setApplyToSchedules] = useState(true);
  const [remapAllToSelectedYear, setRemapAllToSelectedYear] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showFormatGuide, setShowFormatGuide] = useState(false);

  const activeMembers = useMemo(() => sortTeamMembers(ws.teamMembers.filter(m => m.active)), [ws.teamMembers]);
  const shiftMap = useMemo(() => new Map(ws.shiftTypes.map(s => [s.id, s])), [ws.shiftTypes]);
  const absenceOptions = useMemo(
    () =>
      ws.shiftTypes
        .filter(s => s.active && isAbsenceShift(s) && s.id !== 'estado_libre')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [ws.shiftTypes]
  );

  const defaultVacId =
    absenceOptions.find(s => s.id === 'estado_vacaciones' || normalizeCodeKey(s.code) === 'V')?.id ||
    absenceOptions[0]?.id ||
    'estado_vacaciones';

  const [manualMemberId, setManualMemberId] = useState<string>(activeMembers[0]?.id || '');
  const [manualShiftId, setManualShiftId] = useState<string>(defaultVacId);
  const [manualStart, setManualStart] = useState<string>(`${year}-07-01`);
  const [manualEnd, setManualEnd] = useState<string>(`${year}-07-15`);
  const [manualBusy, setManualBusy] = useState(false);
  const [exportingCombined, setExportingCombined] = useState(false);
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);

  const plansForYear = useMemo(() => {
    const map = new Map<string, AnnualVacationPlan>();
    (ws.vacationPlans || [])
      .filter(p => Number(p.year) === year)
      .forEach(p => map.set(p.memberId, p));
    return map;
  }, [ws.vacationPlans, year]);

  const totalSavedDaysInYear = useMemo(() => {
    let total = 0;
    plansForYear.forEach(p => {
      total += Object.keys(p.days || {}).filter(d => Number(d.slice(0, 4)) === year).length;
    });
    return total;
  }, [plansForYear, year]);

  const latestSourceName = useMemo(() => {
    for (const p of plansForYear.values()) {
      if (p.sourceFileName) return p.sourceFileName;
    }
    return '';
  }, [plansForYear]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusBanner(null);
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseVacationExcelFile(
        buf,
        file.name,
        ws.teamMembers,
        ws.shiftTypes,
        year,
        defaultVacId
      );
      const maxParsedYear =
        parsed.yearsFound.length > 0
          ? Math.max(...parsed.yearsFound.map(y => y.year))
          : parsed.detectedYear;
      if (maxParsedYear > year) {
        onChangeYear(maxParsedYear);
      }
      const initialMap: Record<string, string> = {};
      parsed.rows.forEach(r => {
        if (r.matchedMemberId) initialMap[r.rawKey] = r.matchedMemberId;
      });
      setRemapAllToSelectedYear(true);
      setDraftMappings(initialMap);
      setDraftParse(parsed);
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: `No se pudo leer el Excel: ${(err as Error).message || 'formato no compatible.'}`,
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!draftParse || savingDraft) return;
    setSavingDraft(true);
    setStatusBanner(null);
    try {
      const mergedByMember = new Map<string, { memberId: string; memberName: string; days: Record<string, string> }>();
      const memberMap = new Map(ws.teamMembers.map(m => [m.id, m]));

      draftParse.rows.forEach(row => {
        const targetId = draftMappings[row.rawKey] || '';
        const member = memberMap.get(targetId);
        if (!member) return;
        if (!mergedByMember.has(member.id)) {
          mergedByMember.set(member.id, {
            memberId: member.id,
            memberName: member.name,
            days: {},
          });
        }
        const bucket = mergedByMember.get(member.id)!;
        const sourceDays = remapAllToSelectedYear ? remapDaysToYear(row.days, year) : row.days;
        Object.entries(sourceDays).forEach(([iso, shiftId]) => {
          if (Number(iso.slice(0, 4)) === year) {
            bucket.days[iso] = shiftId;
          }
        });
      });

      const list = Array.from(mergedByMember.values()).filter(x => Object.keys(x.days).length > 0);
      if (list.length === 0) {
        setStatusBanner({
          type: 'err',
          text: 'Asigna al menos una fila del Excel a una persona del equipo antes de guardar.',
        });
        setSavingDraft(false);
        return;
      }

      await onSaveVacationPlans({
        year,
        replaceYear,
        applyToSchedules,
        sourceFileName: draftParse.fileName,
        memberDays: list,
      });

      const totalSaved = list.reduce((acc, x) => acc + Object.keys(x.days).length, 0);
      setDraftParse(null);
      setStatusBanner({
        type: 'ok',
        text: `Plan anual ${year} guardado (${list.length} personas, ${totalSaved} días). A partir de ahora todos los turnos generados respetarán estas vacaciones.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: (err as Error).message || 'No se pudo guardar el plan anual.',
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleAddManualRange = async (e: React.FormEvent) => {
    e.preventDefault();
    const member = activeMembers.find(m => m.id === manualMemberId) || activeMembers[0];
    if (!member || !manualStart || !manualEnd || manualBusy) return;
    const lo = manualStart <= manualEnd ? manualStart : manualEnd;
    const hi = manualStart <= manualEnd ? manualEnd : manualStart;

    setManualBusy(true);
    setStatusBanner(null);
    try {
      const existingDays = { ...(plansForYear.get(member.id)?.days || {}) };
      let cur = lo;
      let guard = 0;
      let added = 0;
      while (cur <= hi && guard < 366) {
        if (Number(cur.slice(0, 4)) === year) {
          existingDays[cur] = manualShiftId || defaultVacId;
          added += 1;
        }
        cur = addIsoDays(cur, 1);
        guard += 1;
      }
      if (added === 0) {
        setStatusBanner({
          type: 'err',
          text: `Las fechas seleccionadas no corresponden al año ${year}.`,
        });
        return;
      }
      await onUpdateMemberPlanDays({
        year,
        member,
        days: existingDays,
        sourceFileName: plansForYear.get(member.id)?.sourceFileName || 'Edición manual',
        applyToSchedules: true,
      });
      setStatusBanner({
        type: 'ok',
        text: `Añadido tramo a ${member.name} (${added} días) y actualizado para futuras generaciones de turnos.`,
      });
    } catch (err) {
      setStatusBanner({ type: 'err', text: (err as Error).message || 'Error guardando tramo.' });
    } finally {
      setManualBusy(false);
    }
  };

  const handleRemoveMemberRange = async (member: TeamMember, datesToRemove: string[]) => {
    const plan = plansForYear.get(member.id);
    if (!plan) return;
    const nextDays = { ...(plan.days || {}) };
    datesToRemove.forEach(d => delete nextDays[d]);
    await onUpdateMemberPlanDays({
      year,
      member,
      days: nextDays,
      sourceFileName: plan.sourceFileName,
      applyToSchedules: false,
    });
  };

  return (
    <section className="space-y-4">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-hotel-brand text-[12px] tracking-wide text-[#946800]">
            <span className="text-[#006356]">Hotel Hacienda del Mar</span> · Meliá Collection · Plan Anual de Ausencias
          </div>
          <h2 className="text-base font-bold text-slate-900">
            Vacaciones anuales ({year}) · {team.name}
          </h2>
          <p className="text-xs text-slate-500">
            Cuelga tu Excel anual de vacaciones. Cada vez que generes turnos (semana o mes), la web bloqueará y respetará automáticamente estas ausencias.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={year}
            onChange={e => {
              const y = Number(e.target.value);
              onChangeYear(y);
              setManualStart(`${y}-07-01`);
              setManualEnd(`${y}-07-15`);
            }}
            className="border border-[#d8e1de] rounded-lg px-2.5 py-2 text-xs font-semibold bg-white text-slate-800"
          >
            {[2025, 2026, 2027, 2028].map(y => (
              <option key={y} value={y}>
                Año {y}
              </option>
            ))}
          </select>

          {!readOnly && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.xlsm,.csv"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-semibold bg-[#006356] text-white rounded-lg hover:bg-[#004d43] shadow-xs cursor-pointer"
              >
                Subir Excel de vacaciones (.xlsx)
              </button>

              <button
                type="button"
                onClick={() => downloadVacationExcelTemplate(year, ws.teamMembers)}
                className="px-3 py-2 text-xs font-medium border border-[#d8e1de] bg-[#f6f8f7] text-slate-700 rounded-lg hover:bg-[#edf3f1] cursor-pointer"
              >
                Descargar plantilla Excel
              </button>
            </>
          )}

          <button
            type="button"
            disabled={exportingCombined}
            onClick={async () => {
              setExportingCombined(true);
              try {
                const holDates = loadHolidaysForTeamYear(team.id, year).holidays.map(h => h.date);
                await downloadCombinedVacationExcel(
                  year,
                  ws.teamMembers,
                  ws.shiftTypes,
                  plansForYear,
                  holDates
                );
              } catch (err) {
                setStatusBanner({
                  type: 'err',
                  text: (err as Error).message || 'No se pudo exportar el Excel de vacaciones.',
                });
              } finally {
                setExportingCombined(false);
              }
            }}
            className="px-3 py-2 text-xs font-semibold border border-[#d6b358] bg-[#fef9e7] text-[#7a5400] rounded-lg hover:bg-[#fdf2cc] disabled:opacity-50 cursor-pointer"
            title="Descarga el Excel con tu modelo (hojas SSTT, Jefes SSTT y PISCINEROS mes a mes, colores, festivos y Resumen anual)"
          >
            {exportingCombined ? 'Generando Excel...' : 'Exportar Excel modelo (.xlsx)'}
          </button>

          {!readOnly && (
            <button
              type="button"
              onClick={() => setShowFormatGuide(prev => !prev)}
              className={`px-3 py-2 text-xs font-medium border rounded-lg cursor-pointer ${
                showFormatGuide
                  ? 'border-[#006356] bg-[#edf3f1] text-[#004d43]'
                  : 'border-[#d8e1de] bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {showFormatGuide ? 'Ocultar guía Excel' : '¿Cómo preparar el Excel?'}
            </button>
          )}

          {!readOnly && totalSavedDaysInYear > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-3 py-2 text-xs font-medium border border-rose-200 bg-rose-50/70 text-rose-700 rounded-lg hover:bg-rose-100 cursor-pointer"
            >
              Vaciar año {year}
            </button>
          )}
          {!readOnly && confirmClear && (
            <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1 text-xs">
              <span className="text-rose-800 font-medium">¿Borrar plan {year}?</span>
              <button
                type="button"
                onClick={async () => {
                  await onClearYearPlans(year);
                  setConfirmClear(false);
                  setStatusBanner({ type: 'ok', text: `Se ha vaciado el plan anual de ${year}.` });
                }}
                className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold cursor-pointer"
              >
                Sí
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer"
              >
                No
              </button>
            </div>
          )}
        </div>
      </div>

      {statusBanner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            statusBanner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {statusBanner.text}
        </div>
      )}

      {(showFormatGuide || (draftParse && draftParse.totalDaysParsed === 0)) && (
        <div className="bg-[#f6f8f7] border border-[#d8e1de] rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-[#004d43]">
              Guía rápida: cómo montar tu Excel para que se lea al 100%
            </h3>
            <span className="text-[11px] text-slate-500">
              Tip: si usas colores en las celdas, escribe también <strong>V</strong> o <strong>X</strong> dentro
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
              <div className="font-bold text-slate-800">Opción A · Tabla por tramos (la más fácil)</div>
              <p className="text-[11px] text-slate-600">
                Una fila por cada período de vacaciones. Columnas recomendadas:
              </p>
              <div className="text-[10px] font-mono bg-slate-50 border border-slate-200 rounded p-2 text-slate-700">
                Nombre | Inicio | Fin | Código
                <br />
                Juan Galán | 12/01/{year} | 18/01/{year} | V
                <br />
                Miguel Acevedo | 01/07/{year} | 15/07/{year} | V
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
              <div className="font-bold text-slate-800">Opción B · Cuadrante calendario (días en columnas)</div>
              <p className="text-[11px] text-slate-600">
                12 hojas por mes (<em>Enero</em>, <em>Febrero</em>…) o varios meses en una hoja con días (<code>01/01/{year}</code> o <code>1..31</code> y el nombre del mes arriba/izquierda).
              </p>
              <div className="text-[10px] font-mono bg-slate-50 border border-slate-200 rounded p-2 text-slate-700">
                Nombre | 1 | 2 | 3 | 4 | 5 ...
                <br />
                Juan Galán | | | V | V | V ...
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
              <div className="font-bold text-slate-800">Opción C · Resumen 12 meses (1 fila por persona)</div>
              <p className="text-[11px] text-slate-600">
                Una columna por mes (<em>Ene, Feb, Mar…</em>) indicando los días o tramos dentro de cada mes:
              </p>
              <div className="text-[10px] font-mono bg-slate-50 border border-slate-200 rounded p-2 text-slate-700">
                Nombre | Ene | Jul | Ago
                <br />
                Juan Galán | 12-18 | | 1-15
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 pt-1">
            <span className="font-semibold text-slate-800">Códigos reconocidos:</span>
            <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 font-semibold">V / VAC / X = Vacaciones</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-semibold">IT = Baja médica</span>
            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 font-semibold">P = Permiso comp. H.E.</span>
            <span className="px-1.5 py-0.5 rounded bg-pink-100 text-pink-900 font-semibold">AP = Asuntos propios</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-semibold">SDF / SFD = Salida F.D.</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-semibold">BE = Baja empresa</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-semibold">ERT = ERTE</span>
          </div>
        </div>
      )}

      {draftParse && (
        <div className="bg-white border-2 border-[#006356] rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#004d43]">
                Vista previa del Excel: {draftParse.fileName}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Formato detectado:{' '}
                <strong>
                  {draftParse.detectedFormat === 'ranges'
                    ? 'Tabla de tramos (Inicio/Fin)'
                    : draftParse.detectedFormat === 'mixed'
                    ? 'Mixto'
                    : 'Matriz calendario anual'}
                </strong>{' '}
                · Hojas leídas: {draftParse.sheetsRead.join(', ') || 'ninguna'} ·{' '}
                <strong>{draftParse.totalDaysParsed}</strong> días detectados
                {draftParse.yearsFound.length > 0 && (
                  <>
                    {' · Años: '}
                    <strong>
                      {draftParse.yearsFound.map(y => `${y.year} (${y.days}d)`).join(', ')}
                    </strong>
                  </>
                )}
              </p>
              {draftParse.yearsFound.some(y => y.year !== year) && (
                <p className="text-[11px] text-[#004d43] bg-[#edf3f1] border border-[#b3d4cc] rounded px-2.5 py-1 mt-1.5">
                  Detectadas hojas con otro año ({draftParse.yearsFound.filter(y => y.year !== year).map(y => y.year).join(', ')}). Con la opción inferior activada se asignarán todas directamente al año <strong>{year}</strong>.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setDraftParse(null)}
              className="px-3 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
          </div>

          {draftParse.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
              {draftParse.warnings.map((w, idx) => (
                <div key={idx}>• {w}</div>
              ))}
            </div>
          )}

          {draftParse.rows.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#edf3f1] border-b border-[#d8e1de] text-[#004d43]">
                    <th className="py-2 px-3 font-semibold">Nombre en Excel</th>
                    <th className="py-2 px-3 font-semibold">Persona asignada en TurnosPro</th>
                    <th className="py-2 px-3 font-semibold">Tramos / días detectados</th>
                  </tr>
                </thead>
                <tbody>
                  {draftParse.rows.map(row => {
                    const mappedId = draftMappings[row.rawKey] || '';
                    const effectiveDays = remapAllToSelectedYear ? remapDaysToYear(row.days, year) : row.days;
                    const ranges = groupMemberDaysIntoRanges(effectiveDays, shiftMap, year);
                    return (
                      <tr key={row.rawKey} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                          {row.rawName}
                          {row.rawEmpNo && (
                            <span className="ml-1.5 text-[10px] text-slate-400">#{row.rawEmpNo}</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={mappedId}
                            onChange={e =>
                              setDraftMappings(prev => ({ ...prev, [row.rawKey]: e.target.value }))
                            }
                            className={`rounded-lg border px-2.5 py-1 text-xs w-full max-w-[240px] ${
                              mappedId
                                ? 'border-emerald-300 bg-emerald-50/40 text-slate-900'
                                : 'border-amber-300 bg-amber-50 text-amber-900'
                            }`}
                          >
                            <option value="">-- Ignorar esta fila --</option>
                            {activeMembers.map(m => (
                              <option key={m.id} value={m.id}>
                                {m.name} {m.employeeNumber ? `(#${m.employeeNumber})` : ''}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1">
                            {ranges.map((rg, rIdx) => {
                              const vis = getShiftVisualStyle(shiftMap.get(rg.shiftTypeId));
                              return (
                                <span
                                  key={rIdx}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px]"
                                >
                                  <span
                                    className="px-1 rounded font-bold text-[10px]"
                                    style={{ backgroundColor: vis.bg, color: vis.text }}
                                  >
                                    {rg.shiftCode}
                                  </span>
                                  <span>{formatShortIsoRange(rg.startIso, rg.endIso)}</span>
                                  <span className="text-slate-400">({rg.daysCount}d)</span>
                                </span>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceYear}
                  onChange={e => setReplaceYear(e.target.checked)}
                  className="rounded border-slate-300 text-[#006356]"
                />
                <span>Reemplazar plan previo de {year}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToSchedules}
                  onChange={e => setApplyToSchedules(e.target.checked)}
                  className="rounded border-slate-300 text-[#006356]"
                />
                <span>Pintar también estas ausencias en los cuadrantes semanales/mensuales</span>
              </label>
              {draftParse.yearsFound.some(y => y.year !== year) && (
                <label className="flex items-center gap-2 cursor-pointer font-medium text-[#004d43]">
                  <input
                    type="checkbox"
                    checked={remapAllToSelectedYear}
                    onChange={e => setRemapAllToSelectedYear(e.target.checked)}
                    className="rounded border-slate-300 text-[#006356]"
                  />
                  <span>Pasar todas las fechas al año {year}</span>
                </label>
              )}
            </div>

            <button
              type="button"
              disabled={savingDraft || draftParse.rows.length === 0}
              onClick={handleConfirmImport}
              className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
            >
              {savingDraft ? 'Guardando...' : `Guardar plan anual ${year}`}
            </button>
          </div>
        </div>
      )}

      {!readOnly && activeMembers.length > 0 && (
        <form
          onSubmit={handleAddManualRange}
          className="bg-white border border-[#d8e1de] rounded-xl px-5 py-3.5 flex flex-wrap items-end gap-2.5 text-xs"
        >
          <div className="mr-2">
            <div className="font-bold text-slate-800">Añadir o ajustar un tramo manual ({year})</div>
            <div className="text-[11px] text-slate-500">Se guarda en el plan anual y en los cuadrantes</div>
          </div>
          <div>
            <label className="block text-[10px] text-slate-500 mb-0.5">Persona</label>
            <select
              value={manualMemberId}
              onChange={e => setManualMemberId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              {activeMembers.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-500 mb-0.5">Tipo</label>
            <select
              value={manualShiftId}
              onChange={e => setManualShiftId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              {absenceOptions.map(s => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-500 mb-0.5">Desde</label>
            <input
              type="date"
              value={manualStart}
              onChange={e => setManualStart(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-500 mb-0.5">Hasta</label>
            <input
              type="date"
              value={manualEnd}
              onChange={e => setManualEnd(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={manualBusy}
            className="px-3.5 py-1.5 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
          >
            {manualBusy ? 'Guardando...' : '+ Añadir tramo'}
          </button>
        </form>
      )}

      <div className="bg-white border border-[#d8e1de] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#d8e1de] bg-[#edf3f1]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-[#004d43]">
            Resumen anual guardado ({year}) · {totalSavedDaysInYear} días planificados
          </div>
          {latestSourceName && (
            <span className="text-[11px] text-slate-600">
              Origen actual: <strong>{latestSourceName}</strong>
            </span>
          )}
        </div>

        {activeMembers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Añade primero el personal del equipo para cargar y visualizar sus vacaciones anuales.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#f6f8f7] border-b border-[#d8e1de] text-slate-700">
                  <th className="py-2 px-3 text-left font-bold min-w-[170px] sticky left-0 bg-[#f6f8f7] z-10 border-r border-slate-200">
                    Persona
                  </th>
                  <th className="py-2 px-2 text-center font-bold border-r border-slate-200 whitespace-nowrap">
                    Vac. Plan
                  </th>
                  {MONTHS.map((mLabel, mIdx) => (
                    <th key={mIdx} className="py-2 px-1.5 text-center font-semibold min-w-[84px] border-r border-slate-100">
                      {mLabel}
                    </th>
                  ))}
                  <th className="py-2 px-2 text-center font-semibold">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {activeMembers.map(member => {
                  const plan = plansForYear.get(member.id);
                  const daysMap = plan?.days || {};
                  const allRanges = groupMemberDaysIntoRanges(daysMap, shiftMap, year);
                  const vacDaysCount = Object.entries(daysMap).filter(([iso, sId]) => {
                    if (Number(iso.slice(0, 4)) !== year) return false;
                    const sh = shiftMap.get(sId);
                    const code = normalizeCodeKey(sh?.code || '');
                    return sId === 'estado_vacaciones' || code === 'V' || code === 'VAC';
                  }).length;
                  const apDaysCount = Object.entries(daysMap).filter(([iso, sId]) => {
                    if (Number(iso.slice(0, 4)) !== year) return false;
                    const sh = shiftMap.get(sId);
                    return isApShift({ id: sId, code: sh?.code || '', name: sh?.name || '' });
                  }).length;
                  const baseAllowance = resolveMemberVacationAllowance(member);
                  const teamHolidays = loadHolidaysForTeamYear(team.id, year).holidays;
                  const holidaySet = new Set(teamHolidays.map(h => h.date));
                  const itHolidays = Object.entries(daysMap).filter(([iso, sId]) => {
                    if (Number(iso.slice(0, 4)) !== year || !holidaySet.has(iso)) return false;
                    const sh = shiftMap.get(sId);
                    return isItShift({ id: sId, code: sh?.code || '', name: sh?.name || '' });
                  });
                  const allowance = Math.max(0, baseAllowance - itHolidays.length);
                  const isExpanded = expandedMemberId === member.id;

                  return (
                    <React.Fragment key={member.id}>
                      <tr className="border-b border-slate-100 hover:bg-slate-50/70">
                        <td className="py-2 px-3 sticky left-0 bg-white z-10 border-r border-slate-200 font-semibold text-slate-900">
                          <div>{member.name}</div>
                          {member.role && <div className="text-[10px] font-normal text-slate-400">{member.role}</div>}
                        </td>
                        <td className="py-2 px-2 text-center border-r border-slate-200 font-mono-tabular whitespace-nowrap">
                          <div>
                            <span className="font-bold text-[#004d43]">{vacDaysCount}</span>
                            <span className="text-slate-400">/{allowance}</span>
                          </div>
                          {itHolidays.length > 0 && (
                            <div
                              className="text-[9.5px] font-bold text-rose-700 leading-tight mt-0.5"
                              title={`Descontados ${itHolidays.length} festivo(s) en baja IT (${itHolidays
                                .map(([iso]) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`)
                                .sort()
                                .join(', ')}) de la bolsa base de ${baseAllowance} d`}
                            >
                              −{itHolidays.length} fest. IT
                            </div>
                          )}
                          {apDaysCount > 0 && (
                            <div
                              className="text-[9.5px] font-bold text-rose-700 leading-tight mt-0.5"
                              title={`Asuntos propios independientes de las vacaciones (${DEFAULT_AP_DAYS} día anual)`}
                            >
                              AP: {apDaysCount}/{DEFAULT_AP_DAYS}
                            </div>
                          )}
                        </td>
                        {MONTHS.map((_, mIdx) => {
                          const monthPrefix = `${year}-${String(mIdx + 1).padStart(2, '0')}-`;
                          const monthOnlyDays: Record<string, string> = {};
                          Object.entries(daysMap).forEach(([iso, sId]) => {
                            if (iso.startsWith(monthPrefix)) monthOnlyDays[iso] = sId;
                          });
                          const mRanges = groupMemberDaysIntoRanges(monthOnlyDays, shiftMap);
                          return (
                            <td key={mIdx} className="py-1.5 px-1 border-r border-slate-100 align-top">
                              <div className="flex flex-col gap-0.5">
                                {mRanges.map((rg, rIdx) => {
                                  const vis = getShiftVisualStyle(shiftMap.get(rg.shiftTypeId));
                                  const d1 = Number(rg.startIso.slice(8, 10));
                                  const d2 = Number(rg.endIso.slice(8, 10));
                                  return (
                                    <span
                                      key={rIdx}
                                      title={`${rg.shiftName}: del ${d1} al ${d2} (${rg.daysCount} días)`}
                                      className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold text-center whitespace-nowrap"
                                      style={{ backgroundColor: vis.bg, color: vis.text }}
                                    >
                                      {d1 === d2 ? `${d1}` : `${d1}-${d2}`} {rg.shiftCode}
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          {allRanges.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setExpandedMemberId(isExpanded ? null : member.id)}
                              className="px-2 py-0.5 rounded border border-slate-200 text-[10px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {isExpanded ? 'Ocultar' : `${allRanges.length} tramos`}
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && allRanges.length > 0 && (
                        <tr className="bg-[#f6f8f7] border-b border-slate-200">
                          <td colSpan={15} className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-2">
                              {allRanges.map((rg, idx) => {
                                const vis = getShiftVisualStyle(shiftMap.get(rg.shiftTypeId));
                                return (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px]"
                                  >
                                    <span
                                      className="px-1.5 py-0.5 rounded font-bold text-[10px]"
                                      style={{ backgroundColor: vis.bg, color: vis.text }}
                                    >
                                      {rg.shiftCode}
                                    </span>
                                    <span className="font-medium text-slate-800">
                                      {formatShortIsoRange(rg.startIso, rg.endIso)}
                                    </span>
                                    <span className="text-slate-400">({rg.daysCount}d)</span>
                                    {!readOnly && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveMemberRange(member, rg.dates)}
                                        className="ml-1 text-slate-400 hover:text-rose-600 font-bold cursor-pointer"
                                        title="Quitar este tramo del plan anual"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
