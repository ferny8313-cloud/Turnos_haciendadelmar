import React, { useState } from 'react';
import { MonthPickerState, ScheduleEntry, ShiftType, Team, TeamWorkspace } from '../types';
import {
  applyOverrides,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  isPiscineroMember,
  isTardeShiftMissingNight,
  MONTHS,
  MonthWeekRow,
  parseIsoDate,
  sortTeamMembers,
} from '../utils/dateAndShift';
import { exportNightControlExcel } from '../utils/nightExcelExport';
import { exportNightControlPdf } from '../utils/pdfExport';
import { ZoomableGridWrapper } from './ZoomableGridWrapper';

interface NightControlTabProps {
  team: Team;
  ws: TeamWorkspace;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  teamMonthEntries: Record<string, ScheduleEntry[]>;
  onStepMonth: (delta: number) => void;
  onResetCurrentMonth: () => void;
  onEnableTardeNightHours: () => Promise<void> | void;
  onRepairPoolShifts?: () => Promise<void> | void;
  onOpenMonthPicker: (picker: MonthPickerState) => void;
  readOnly?: boolean;
  canViewEmployeeNumbers?: boolean;
}

export const NightControlTab: React.FC<NightControlTabProps> = ({
  team,
  ws,
  monthLabel,
  monthRows,
  teamMonthEntries,
  onStepMonth,
  onResetCurrentMonth,
  onEnableTardeNightHours,
  onRepairPoolShifts,
  onOpenMonthPicker,
  readOnly = false,
  canViewEmployeeNumbers = true,
}) => {
  const [enablingNight, setEnablingNight] = useState(false);
  const [repairingPool, setRepairingPool] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  const activeMembers = sortTeamMembers(ws.teamMembers.filter(m => m.active));
  const baseActiveShifts = ws.shiftTypes.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const missingTardeNight = baseActiveShifts.some(isTardeShiftMissingNight);

  const calendarDays: Array<{
    weekStart: string;
    weekId: string;
    weekLabel: string;
    dayIndex: number;
    dayNumber: number;
    iso: string;
    shortDay: string;
    fullDay: string;
    monthShort: string;
    isWeekend: boolean;
    shiftMap: Map<string, ShiftType>;
  }> = [];

  monthRows.forEach(row => {
    const sched = ws.schedules.find(s => s.id === row.weekId);
    const wShifts = applyOverrides(baseActiveShifts, sched?.shiftOverrides);
    const wShiftMap = new Map(wShifts.map(s => [s.id, s]));
    row.dates.forEach(d => {
      if (!d.inMonth) return;
      const mShort = MONTHS[parseIsoDate(d.iso).getMonth()] || '';
      calendarDays.push({
        weekStart: row.weekStart,
        weekId: row.weekId,
        weekLabel: row.label,
        dayIndex: d.dayIndex,
        dayNumber: d.dayNumber,
        iso: d.iso,
        shortDay: DAYS[d.dayIndex].short.slice(0, 2),
        fullDay: DAYS[d.dayIndex].full,
        monthShort: mShort,
        isWeekend: d.dayIndex === 5 || d.dayIndex === 6,
        shiftMap: wShiftMap,
      });
    });
  });

  const matrixRows = activeMembers.map(member => {
    const dayHours = calendarDays.map(d => {
      const wEntries = teamMonthEntries[d.weekId] || [];
      const cellEntries = wEntries.filter(e => e.memberId === member.id && e.dayIndex === d.dayIndex);
      return cellEntries.reduce((acc, e) => acc + computeShiftNightHours(d.shiftMap.get(e.shiftTypeId), member), 0);
    });
    const totalMonthHours = Math.round(dayHours.reduce((a, b) => a + b, 0) * 100) / 100;
    return {
      member,
      dayHours,
      totalMonthHours,
    };
  });

  const misassignedPoolCount = activeMembers.reduce((sum, member) => {
    if (isPiscineroMember(member)) return sum;
    return (
      sum +
      calendarDays.reduce((dAcc, d) => {
        const wEntries = teamMonthEntries[d.weekId] || [];
        return (
          dAcc +
          wEntries.filter(
            e =>
              e.memberId === member.id &&
              e.dayIndex === d.dayIndex &&
              (e.shiftTypeId === 'turno_piscina_t' ||
                e.shiftTypeId === 'turno_piscina_m' ||
                e.shiftTypeId === 'turno_piscina_mt')
          ).length
        );
      }, 0)
    );
  }, 0);

  const dailyTotals = calendarDays.map((_, dIdx) =>
    Math.round(matrixRows.reduce((acc, r) => acc + (r.dayHours[dIdx] || 0), 0) * 100) / 100
  );
  const grandTotal = Math.round(matrixRows.reduce((acc, r) => acc + r.totalMonthHours, 0) * 100) / 100;

  const handleExportStyledExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    try {
      await exportNightControlExcel({
        team,
        monthLabel,
        days: calendarDays,
        rows: matrixRows,
        dailyTotals,
        grandTotal,
        teamMonthEntries,
      });
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-hotel-brand text-[12px] tracking-wide text-[#946800]">
            <span className="text-[#006356]">Hotel Hacienda del Mar</span> · Meliá Collection · Control de Horas Nocturnas (22:00 – 06:00)
          </div>
          <h2 className="text-base font-bold text-[#004d43]">
            {team.name} · Del 01 al {String(calendarDays.length).padStart(2, '0')} de {monthLabel}
          </h2>
          <p className="text-xs text-slate-500">
            Cálculo automático según cuadrante: turno de tarde hasta las 00:00 suma 2 h/día y noche 6 h/día.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => onStepMonth(-1)}
            className="px-3 py-1.5 font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Mes anterior
          </button>
          <span className="font-semibold text-slate-900 px-1.5 whitespace-nowrap">{monthLabel}</span>
          <button
            type="button"
            onClick={() => onStepMonth(1)}
            className="px-3 py-1.5 font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Mes siguiente
          </button>
          <button
            type="button"
            onClick={onResetCurrentMonth}
            className="px-2.5 py-1.5 font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Mes actual
          </button>
          <button
            type="button"
            disabled={exportingExcel}
            onClick={handleExportStyledExcel}
            className="px-3 py-1.5 font-semibold border border-[#d6b358] bg-[#fef9e7] text-[#7a5400] rounded-lg hover:bg-[#fdf2cc] disabled:opacity-50 cursor-pointer"
            title="Descarga un Excel con el diseño corporativo de Nocturnidad + Cuadrante completo"
          >
            {exportingExcel ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
          </button>
          <button
            type="button"
            onClick={() =>
              exportNightControlPdf({
                team,
                monthLabel,
                days: calendarDays,
                rows: matrixRows.map(r => ({
                  name: r.member.name,
                  employeeNumber: canViewEmployeeNumbers ? r.member.employeeNumber || '' : '',
                  totalMonthHours: r.totalMonthHours,
                  dayHours: r.dayHours,
                })),
                dailyTotals,
                grandTotal,
              })
            }
            className="px-3.5 py-1.5 font-semibold bg-[#006356] text-white rounded-lg hover:bg-[#004d43] cursor-pointer"
          >
            Imprimir Nocturnidad (PDF A4)
          </button>
        </div>
      </div>

      {!readOnly && missingTardeNight && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <span>
            Tu turno de Tarde (16:00–00:00) aún no tiene activado el cómputo de 2 h nocturnas diarias (tramo 22:00–00:00).
          </span>
          <button
            type="button"
            disabled={enablingNight}
            onClick={async () => {
              setEnablingNight(true);
              try {
                await onEnableTardeNightHours();
              } finally {
                setEnablingNight(false);
              }
            }}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {enablingNight ? 'Activando...' : 'Activar 2 h nocturnas en Tarde'}
          </button>
        </div>
      )}

      {!readOnly && misassignedPoolCount > 0 && onRepairPoolShifts && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <span>
            Se detectaron <strong>{misassignedPoolCount}</strong> turno(s) de técnicos SSTT guardados por error con código de Piscina (p. ej. T 13:00–21:00). Ya se contabilizan las 2 h nocturnas (16:00–00:00) y puedes corregir los registros en la base de datos.
          </span>
          <button
            type="button"
            disabled={repairingPool}
            onClick={async () => {
              setRepairingPool(true);
              try {
                await onRepairPoolShifts();
              } finally {
                setRepairingPool(false);
              }
            }}
            className="px-3.5 py-1.5 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {repairingPool ? 'Corrigiendo...' : 'Corregir turnos SSTT en este mes'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Total departamento mes</div>
          <div className="text-xl font-bold font-mono-tabular text-[#006356] mt-0.5">
            {formatHoursLabel(grandTotal)}
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Personas con nocturnidad</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">
            {matrixRows.filter(r => r.totalMonthHours > 0).length} / {matrixRows.length}
          </div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Tramo horario nocturno</div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">22:00 – 06:00</div>
        </div>
        <div className="bg-white border border-[#d8e1de] rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Turno Tarde (16–00h)</div>
          <div className="text-xl font-bold font-mono-tabular text-[#004d43] mt-0.5">2 h / día</div>
        </div>
      </div>

      <ZoomableGridWrapper minWidth={1120}>
        <table className="w-full min-w-[1120px] border-collapse">
          <thead>
            <tr className="bg-[#006356] text-white text-[11px] font-bold">
              <th className="sticky left-0 z-20 bg-[#006356] text-left px-3 py-2.5 border-r border-[#004d43] min-w-[190px]">
                NOMBRE
              </th>
              {canViewEmployeeNumbers && (
                <th className="px-2.5 py-2.5 text-center border-r border-[#004d43] min-w-[92px]">
                  Nº EMPLEADO
                </th>
              )}
              <th className="px-2.5 py-2.5 text-center border-r border-[#004d43] min-w-[68px]">
                T.MES
              </th>
              {calendarDays.map(d => (
                <th
                  key={d.iso}
                  title={`${d.fullDay} ${d.dayNumber} ${d.monthShort}`}
                  className={`px-1 py-2 text-center border-r border-[#004d43] min-w-[28px] ${
                    d.isWeekend ? 'bg-[#004d43] text-[#f4d26a]' : ''
                  }`}
                >
                  <div className="text-[9px] font-normal opacity-85">{d.shortDay}</div>
                  <div className="font-mono-tabular">{d.dayNumber}</div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200 text-xs">
            {matrixRows.length === 0 ? (
              <tr>
                <td
                  colSpan={calendarDays.length + (canViewEmployeeNumbers ? 3 : 2)}
                  className="px-4 py-8 text-center text-slate-500"
                >
                  No hay personas activas en este equipo.
                </td>
              </tr>
            ) : (
              matrixRows.map(({ member, dayHours, totalMonthHours }) => (
                <tr key={member.id} className="hover:bg-slate-50/70">
                  <td className="sticky left-0 z-10 bg-slate-100 px-3 py-2 font-semibold text-slate-900 border-r border-slate-200 truncate">
                    {member.name}
                  </td>
                  {canViewEmployeeNumbers && (
                    <td className="px-2.5 py-2 text-center font-mono-tabular text-slate-700 border-r border-slate-200">
                      {member.employeeNumber || '—'}
                    </td>
                  )}
                  <td
                    className={`px-2.5 py-2 text-center font-mono-tabular font-bold border-r border-slate-200 ${
                      totalMonthHours > 0 ? 'bg-[#edf3f1] text-[#004d43]' : 'bg-slate-50 text-slate-400'
                    }`}
                  >
                    {totalMonthHours}
                  </td>
                  {calendarDays.map((d, dIdx) => {
                    const hrs = dayHours[dIdx] || 0;
                    return (
                      <td
                        key={`${member.id}-${d.iso}`}
                        onClick={() => {
                          if (readOnly) return;
                          onOpenMonthPicker({
                            teamId: team.id,
                            memberId: member.id,
                            weekStart: d.weekStart,
                            weekId: d.weekId,
                            weekLabel: d.weekLabel,
                            dayIndex: d.dayIndex,
                            dayNumber: d.dayNumber,
                            fullDay: d.fullDay,
                            monthShort: d.monthShort,
                          });
                        }}
                        title={
                          readOnly
                            ? `${member.name} · ${d.fullDay} ${d.dayNumber}: ${hrs} h nocturnas`
                            : `${member.name} · ${d.fullDay} ${d.dayNumber}: ${hrs} h nocturnas (clic para editar turno)`
                        }
                        className={`px-1 py-2 text-center font-mono-tabular border-r border-slate-200 ${
                          readOnly ? '' : 'cursor-pointer hover:bg-[#edf3f1]/80'
                        } ${d.isWeekend ? 'bg-slate-50/60' : ''} ${
                          hrs > 0 ? 'font-bold text-slate-900 bg-[#edf3f1]/60' : 'text-slate-300'
                        }`}
                      >
                        {hrs > 0 ? hrs : ''}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>

          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-[#edf3f1] text-xs font-bold text-slate-900">
              <td className="sticky left-0 z-10 bg-[#edf3f1] px-3 py-2 border-r border-slate-200">
                TOTAL HORAS NOCTURNAS
              </td>
              {canViewEmployeeNumbers && <td className="px-2.5 py-2 border-r border-slate-200" />}
              <td className="px-2.5 py-2 text-center font-mono-tabular text-[#004d43] border-r border-slate-200">
                {grandTotal}
              </td>
              {dailyTotals.map((tot, idx) => (
                <td
                  key={calendarDays[idx]?.iso || idx}
                  className="px-1 py-2 text-center font-mono-tabular border-r border-slate-200"
                >
                  {tot > 0 ? tot : <span className="text-slate-300 font-normal">0</span>}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </ZoomableGridWrapper>
    </section>
  );
};
