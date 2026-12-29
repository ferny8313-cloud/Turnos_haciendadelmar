import React, { useMemo, useRef, useState } from 'react';
import { ShiftType, Team, TeamMember } from '../types';
import { FULL_MONTHS, getShiftVisualStyle } from '../utils/dateAndShift';
import {
  downloadScheduleExcelTemplate,
  findBestInitialSheet,
  LoadedScheduleWorkbook,
  loadScheduleWorkbook,
  ParsedScheduleSheetResult,
  parseScheduleSheet,
} from '../utils/scheduleExcelParser';

export interface ExcelScheduleImportPayload {
  year: number;
  month0: number;
  fileName: string;
  label?: string;
  mode: 'replace_days' | 'merge';
  datesIncluded: string[];
  rows: Array<{
    rawName: string;
    action: 'match' | 'create' | 'skip';
    memberId: string | null;
    entries: Array<{ iso: string; shiftTypeId: string }>;
  }>;
}

const ALL_SHEETS_VALUE = '__ALL_SHEETS__';

function normalizeMemberMergeKey(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

interface ImportExcelScheduleModalProps {
  team: Team;
  members: TeamMember[];
  shiftTypes: ShiftType[];
  defaultYear: number;
  defaultMonth0: number;
  onImport: (payload: ExcelScheduleImportPayload) => Promise<void>;
  onClose: () => void;
}

export const ImportExcelScheduleModal: React.FC<ImportExcelScheduleModalProps> = ({
  team,
  members,
  shiftTypes,
  defaultYear,
  defaultMonth0,
  onImport,
  onClose,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<LoadedScheduleWorkbook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [targetYear, setTargetYear] = useState(defaultYear);
  const [targetMonth0, setTargetMonth0] = useState(defaultMonth0);
  const [parsed, setParsed] = useState<ParsedScheduleSheetResult | null>(null);
  const [loadedSheetsMeta, setLoadedSheetsMeta] = useState<
    Array<{ sheetName: string; label: string; days: number; rows: number }>
  >([]);
  const [memberMapping, setMemberMapping] = useState<Record<string, string>>({}); // rowKey -> memberId | '__CREATE__' | '__SKIP__'
  const [codeMapping, setCodeMapping] = useState<Record<string, string>>({}); // rawCode -> shiftTypeId | '__SKIP__'
  const [importMode, setImportMode] = useState<'replace_days' | 'merge'>('replace_days');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const isAllSheets = selectedSheet === ALL_SHEETS_VALUE;

  const activeShifts = useMemo(
    () => shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [shiftTypes]
  );
  const shiftMap = useMemo(() => new Map(shiftTypes.map(s => [s.id, s])), [shiftTypes]);
  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => Number(b.active) - Number(a.active) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [members]
  );

  const applyParse = (
    wb: LoadedScheduleWorkbook,
    sheetName: string,
    overrideYear?: number,
    overrideMonth0?: number
  ) => {
    setErrorMsg(null);
    if (sheetName === ALL_SHEETS_VALUE) {
      const mergedDayMap = new Map<string, ParsedScheduleSheetResult['dayColumns'][number]>();
      const mergedCodeSet = new Set<string>();
      const mergedCodeToShiftId: Record<string, string> = {};
      const mergedRowsMap = new Map<string, ParsedScheduleSheetResult['rows'][number]>();
      const sheetMetaList: Array<{ sheetName: string; label: string; days: number; rows: number }> = [];
      const skippedSheets: string[] = [];
      const warnings: string[] = [];
      let firstYear: number | undefined;
      let firstMonth0: number | undefined;
      const rankConf = (c: 'exact' | 'fuzzy' | 'none') => (c === 'exact' ? 2 : c === 'fuzzy' ? 1 : 0);

      wb.sheetNames.forEach(sName => {
        try {
          const sRes = parseScheduleSheet({
            workbook: wb.workbook,
            sheetName: sName,
            fallbackYear: overrideYear ?? defaultYear,
            fallbackMonth0: defaultMonth0,
            members,
            shiftTypes,
            overrideYear,
          });
          if (sRes.rows.length === 0 || sRes.dayColumns.length === 0) {
            skippedSheets.push(sName);
            return;
          }
          if (firstYear === undefined) firstYear = sRes.detectedYear;
          if (firstMonth0 === undefined) firstMonth0 = sRes.detectedMonth0;
          sheetMetaList.push({
            sheetName: sName,
            label: `${FULL_MONTHS[sRes.detectedMonth0]} ${sRes.detectedYear}`,
            days: sRes.dayColumns.length,
            rows: sRes.rows.length,
          });
          sRes.dayColumns.forEach(dc => {
            mergedDayMap.set(dc.iso, dc);
          });
          sRes.uniqueCodes.forEach(code => {
            mergedCodeSet.add(code);
            if (!mergedCodeToShiftId[code] && sRes.codeToShiftId[code]) {
              mergedCodeToShiftId[code] = sRes.codeToShiftId[code];
            }
          });
          sRes.rows.forEach(r => {
            const mergeKey = r.matchedMemberId
              ? `id::${r.matchedMemberId}`
              : `name::${normalizeMemberMergeKey(r.rawName)}`;
            const existing = mergedRowsMap.get(mergeKey);
            if (!existing) {
              mergedRowsMap.set(mergeKey, {
                ...r,
                rowKey: `all_${mergeKey}`,
                cellsByIso: { ...r.cellsByIso },
              });
            } else {
              Object.assign(existing.cellsByIso, r.cellsByIso);
              existing.nonEmptyCount = Object.keys(existing.cellsByIso).length;
              if (rankConf(r.confidence) > rankConf(existing.confidence) && r.matchedMemberId) {
                existing.matchedMemberId = r.matchedMemberId;
                existing.confidence = r.confidence;
              }
            }
          });
        } catch {
          skippedSheets.push(sName);
        }
      });

      const mergedDays = Array.from(mergedDayMap.values()).sort((a, b) => a.iso.localeCompare(b.iso));
      const mergedRows = Array.from(mergedRowsMap.values());
      const mergedCodes = Array.from(mergedCodeSet).sort();

      if (sheetMetaList.length > 0) {
        warnings.push(
          `Se han combinado ${sheetMetaList.length} hoja(s): ${sheetMetaList
            .map(m => `${m.sheetName} (${m.label})`)
            .join(', ')}.`
        );
      }
      if (skippedSheets.length > 0) {
        warnings.push(`Omitidas sin cuadrante válido: ${skippedSheets.join(', ')}.`);
      }

      const combinedRes: ParsedScheduleSheetResult = {
        sheetName: ALL_SHEETS_VALUE,
        detectedYear: overrideYear ?? firstYear ?? defaultYear,
        detectedMonth0: firstMonth0 ?? defaultMonth0,
        detectedFromHeader: sheetMetaList.length > 0,
        headerRowIndex: -1,
        nameColIndex: -1,
        dayColumns: mergedDays,
        rows: mergedRows,
        uniqueCodes: mergedCodes,
        codeToShiftId: mergedCodeToShiftId,
        warnings,
      };

      setLoadedSheetsMeta(sheetMetaList);
      setParsed(combinedRes);
      setTargetYear(combinedRes.detectedYear);
      setTargetMonth0(combinedRes.detectedMonth0);

      const nextMemberMap: Record<string, string> = {};
      combinedRes.rows.forEach(r => {
        nextMemberMap[r.rowKey] = r.matchedMemberId || '__SKIP__';
      });
      setMemberMapping(nextMemberMap);

      const nextCodeMap: Record<string, string> = {};
      combinedRes.uniqueCodes.forEach(code => {
        nextCodeMap[code] = combinedRes.codeToShiftId[code] || '__SKIP__';
      });
      setCodeMapping(nextCodeMap);
      return;
    }

    const res = parseScheduleSheet({
      workbook: wb.workbook,
      sheetName,
      fallbackYear: defaultYear,
      fallbackMonth0: defaultMonth0,
      members,
      shiftTypes,
      overrideYear,
      overrideMonth0,
    });
    setLoadedSheetsMeta([]);
    setParsed(res);
    setTargetYear(res.detectedYear);
    setTargetMonth0(res.detectedMonth0);

    const nextMemberMap: Record<string, string> = {};
    res.rows.forEach(r => {
      nextMemberMap[r.rowKey] = r.matchedMemberId || '__SKIP__';
    });
    setMemberMapping(nextMemberMap);

    const nextCodeMap: Record<string, string> = {};
    res.uniqueCodes.forEach(code => {
      nextCodeMap[code] = res.codeToShiftId[code] || '__SKIP__';
    });
    setCodeMapping(nextCodeMap);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const wb = await loadScheduleWorkbook(file);
      const bestSheet = findBestInitialSheet(
        wb.workbook,
        wb.sheetNames,
        defaultYear,
        defaultMonth0,
        members,
        shiftTypes
      );
      setLoaded(wb);
      setSelectedSheet(bestSheet);
      applyParse(wb, bestSheet);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo leer el archivo Excel.');
      setLoaded(null);
      setParsed(null);
    }
  };

  const summary = useMemo(() => {
    if (!parsed) return { peopleCount: 0, newPeopleCount: 0, entriesCount: 0, unmappedCodes: [] as string[] };
    let peopleCount = 0;
    let newPeopleCount = 0;
    let entriesCount = 0;
    parsed.rows.forEach(r => {
      const target = memberMapping[r.rowKey] || '__SKIP__';
      if (target === '__SKIP__') return;
      peopleCount += 1;
      if (target === '__CREATE__') newPeopleCount += 1;
      Object.values(r.cellsByIso).forEach(code => {
        const sId = codeMapping[code];
        if (sId && sId !== '__SKIP__') entriesCount += 1;
      });
    });
    const unmappedCodes = parsed.uniqueCodes.filter(c => !codeMapping[c] || codeMapping[c] === '__SKIP__');
    return { peopleCount, newPeopleCount, entriesCount, unmappedCodes };
  }, [parsed, memberMapping, codeMapping]);

  const handleConfirm = async () => {
    if (!loaded || !parsed || summary.entriesCount === 0) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      const datesIncluded = parsed.dayColumns.map(d => d.iso);
      const rowsPayload: ExcelScheduleImportPayload['rows'] = parsed.rows.map(r => {
        const mVal = memberMapping[r.rowKey] || '__SKIP__';
        const action: 'match' | 'create' | 'skip' =
          mVal === '__SKIP__' ? 'skip' : mVal === '__CREATE__' ? 'create' : 'match';
        const entries: Array<{ iso: string; shiftTypeId: string }> = [];
        if (action !== 'skip') {
          Object.entries(r.cellsByIso).forEach(([iso, code]) => {
            const sId = codeMapping[code];
            if (sId && sId !== '__SKIP__') {
              entries.push({ iso, shiftTypeId: sId });
            }
          });
        }
        return {
          rawName: r.rawName,
          action,
          memberId: action === 'match' ? mVal : null,
          entries,
        };
      });

      const sortedDates = [...datesIncluded].sort();
      const firstIso = sortedDates[0];
      const payloadYear = firstIso ? Number(firstIso.slice(0, 4)) : targetYear;
      const payloadMonth0 = firstIso ? Number(firstIso.slice(5, 7)) - 1 : targetMonth0;
      const payloadLabel =
        isAllSheets && loadedSheetsMeta.length > 0
          ? `${loadedSheetsMeta.length} hojas (${loadedSheetsMeta[0].label}–${loadedSheetsMeta[loadedSheetsMeta.length - 1].label})`
          : undefined;

      await onImport({
        year: payloadYear,
        month0: payloadMonth0,
        fileName: loaded.fileName,
        ...(payloadLabel ? { label: payloadLabel } : {}),
        mode: importMode,
        datesIncluded: sortedDates,
        rows: rowsPayload,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error importando el cuadrante.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-4xl bg-white sm:rounded-2xl rounded-t-2xl border border-[#d8e1de] shadow-xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#f3cf6b]">
              Importar cuadrante desde Excel
            </div>
            <h2 className="text-base font-bold truncate">
              {team.name} · Cargar archivo .xlsx / .xls / .csv
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/85 hover:text-white text-xs font-semibold px-3 py-1.5 rounded-lg border border-white/25 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          <div className="rounded-xl bg-[#edf3f1] border border-[#006356]/20 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[#004d43] leading-relaxed flex-1 min-w-[220px]">
              Sube un Excel con los técnicos en filas y los días del mes (1–31 o fechas) en columnas. Podrás revisar y ajustar personas o códigos antes de guardar.
            </div>
            <button
              type="button"
              onClick={() =>
                downloadScheduleExcelTemplate({
                  team,
                  year: targetYear,
                  month0: targetMonth0,
                  members,
                  shiftTypes,
                })
              }
              className="min-h-[38px] px-3.5 py-2 rounded-lg border border-[#006356]/40 bg-white text-[#006356] font-semibold hover:bg-[#f6f8f7] whitespace-nowrap cursor-pointer"
            >
              Descargar plantilla Excel
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer"
            >
              {loaded ? 'Cambiar archivo Excel' : 'Seleccionar archivo Excel'}
            </button>
            {loaded && (
              <span className="text-xs font-medium text-slate-700 truncate max-w-[300px]">
                {loaded.fileName}
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
              {errorMsg}
            </div>
          )}

          {loaded && parsed && (
            <div className="space-y-4">
              {loaded.sheetNames.length > 1 && !isAllSheets && (
                <div className="rounded-xl border border-[#006356]/30 bg-[#edf3f1] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#004d43]">
                    Este archivo tiene <strong>{loaded.sheetNames.length} hojas</strong>. Puedes importarlas todas de una vez.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSheet(ALL_SHEETS_VALUE);
                      applyParse(loaded, ALL_SHEETS_VALUE);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer shrink-0"
                  >
                    Añadir todas las hojas ({loaded.sheetNames.length})
                  </button>
                </div>
              )}

              <div className="grid sm:grid-cols-4 gap-2.5 border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Hoja</span>
                  <select
                    value={selectedSheet}
                    onChange={e => {
                      const nextSheet = e.target.value;
                      setSelectedSheet(nextSheet);
                      applyParse(loaded, nextSheet);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  >
                    {loaded.sheetNames.length > 1 && (
                      <option value={ALL_SHEETS_VALUE}>
                        ★ Todas las hojas ({loaded.sheetNames.length})
                      </option>
                    )}
                    {loaded.sheetNames.map(s => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Mes</span>
                  {isAllSheets ? (
                    <div className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-500 truncate">
                      Auto ({loadedSheetsMeta.length} hojas)
                    </div>
                  ) : (
                    <select
                      value={targetMonth0}
                      onChange={e => {
                        const m = Number(e.target.value);
                        setTargetMonth0(m);
                        applyParse(loaded, selectedSheet, targetYear, m);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                    >
                      {FULL_MONTHS.map((label, idx) => (
                        <option key={label} value={idx}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">
                    {isAllSheets ? 'Año (todas)' : 'Año'}
                  </span>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    value={targetYear}
                    onChange={e => {
                      const y = Number(e.target.value);
                      if (y >= 2020 && y <= 2100) {
                        setTargetYear(y);
                        applyParse(
                          loaded,
                          selectedSheet,
                          y,
                          isAllSheets ? undefined : targetMonth0
                        );
                      }
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono-tabular font-semibold"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Modo de carga</span>
                  <select
                    value={importMode}
                    onChange={e => setImportMode(e.target.value as 'replace_days' | 'merge')}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  >
                    <option value="replace_days">Reemplazar días del Excel</option>
                    <option value="merge">Añadir sin borrar otros</option>
                  </select>
                </label>
              </div>

              {parsed.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
                  {parsed.warnings.map((w, i) => (
                    <div key={i}>{w}</div>
                  ))}
                </div>
              )}

              {parsed.uniqueCodes.length > 0 && (
                <div className="space-y-2 border border-slate-200 rounded-xl p-3.5">
                  <div className="font-bold text-slate-900">
                    Códigos detectados ({parsed.uniqueCodes.length})
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {parsed.uniqueCodes.map(code => {
                      const mappedId = codeMapping[code] || '__SKIP__';
                      const mappedShift = mappedId !== '__SKIP__' ? shiftMap.get(mappedId) : undefined;
                      const vis = mappedShift ? getShiftVisualStyle(mappedShift) : null;
                      return (
                        <div
                          key={code}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 bg-white"
                        >
                          <span
                            className="px-2 py-1 rounded border text-[11px] font-mono-tabular font-bold min-w-[44px] text-center shrink-0"
                            style={
                              vis
                                ? { backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }
                                : { backgroundColor: '#f1f5f9', borderColor: '#cbd5e1', color: '#475569' }
                            }
                          >
                            {code}
                          </span>
                          <select
                            value={mappedId}
                            onChange={e =>
                              setCodeMapping(prev => ({ ...prev, [code]: e.target.value }))
                            }
                            className="flex-1 min-w-0 px-2 py-1.5 rounded border border-slate-300 bg-white text-[11px]"
                          >
                            <option value="__SKIP__">Ignorar</option>
                            {activeShifts.map(sh => (
                              <option key={sh.id} value={sh.id}>
                                {sh.code} · {sh.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {parsed.rows.length > 0 && (
                <div className="space-y-2 border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      Personas detectadas ({parsed.rows.length}) · {parsed.dayColumns.length} días
                    </span>
                    <span className="text-[11px] text-slate-600">
                      {summary.entriesCount} turnos listos para cargar
                      {summary.newPeopleCount > 0 ? ` · ${summary.newPeopleCount} persona(s) nueva(s)` : ''}
                      {(() => {
                        const skipped = parsed.rows.filter(
                          r => (memberMapping[r.rowKey] || '__SKIP__') === '__SKIP__'
                        ).length;
                        return skipped > 0
                          ? ` · ${skipped} omitida(s) (no se añaden a tu plantilla)`
                          : '';
                      })()}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                    {parsed.rows.map(r => {
                      const val = memberMapping[r.rowKey] || '__SKIP__';
                      return (
                        <div
                          key={r.rowKey}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 truncate">{r.rawName}</div>
                            <div className="text-[11px] text-slate-500">
                              {r.nonEmptyCount} días con turno
                              {r.confidence === 'exact'
                                ? ' · Coincidencia exacta'
                                : r.confidence === 'fuzzy'
                                ? ' · Coincidencia sugerida'
                                : ' · No está en tu plantilla (omitida)'}
                            </div>
                          </div>
                          <select
                            value={val}
                            onChange={e =>
                              setMemberMapping(prev => ({ ...prev, [r.rowKey]: e.target.value }))
                            }
                            className="w-full sm:w-64 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                          >
                            <option value="__SKIP__">Omitir (no añadir a la plantilla)</option>
                            <option value="__CREATE__">+ Crear persona nueva ({r.rawName})</option>
                            {sortedMembers.map(m => (
                              <option key={m.id} value={m.id}>
                                {m.name}{m.role ? ` · ${m.role}` : ''}{!m.active ? ' (inactivo)' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-500">
            {parsed
              ? isAllSheets
                ? `Se cargarán ${summary.entriesCount} turnos de ${summary.peopleCount} persona(s) repartidos en ${loadedSheetsMeta.length} hoja(s).`
                : `Se cargarán ${summary.entriesCount} turnos de ${summary.peopleCount} persona(s) en ${FULL_MONTHS[targetMonth0]} ${targetYear}.`
              : 'Sube un archivo o descarga la plantilla para empezar.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!parsed || summary.entriesCount === 0 || importing}
              onClick={handleConfirm}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-[#006356] text-white text-xs font-semibold hover:bg-[#004d43] disabled:opacity-45 cursor-pointer"
            >
              {importing ? 'Importando...' : `Importar ${summary.entriesCount || ''} turnos`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
