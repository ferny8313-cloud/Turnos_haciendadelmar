import ExcelJS from 'exceljs';
import { ScheduleEntry, ShiftType, Team, TeamMember } from '../types';
import {
  classifyShiftPeriod,
  computeShiftNightHours,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscineroMember,
  normalizeCodeKey,
} from './dateAndShift';

export interface NightExcelDay {
  dayNumber: number;
  weekId: string;
  dayIndex: number;
  iso: string;
  shortDay: string; // e.g. 'Lu', 'Ma', 'Sá', 'Do'
  isWeekend: boolean;
  shiftMap: Map<string, ShiftType>;
}

export interface NightExcelMemberRow {
  member: TeamMember;
  dayHours: number[];
  totalMonthHours: number;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const MED_TEAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: 'FF006356' } },
  left: { style: 'thin', color: { argb: 'FF006356' } },
  bottom: { style: 'medium', color: { argb: 'FF006356' } },
  right: { style: 'thin', color: { argb: 'FF006356' } },
};

function colLetter(col1: number): string {
  let n = col1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function oneLetterDay(dayIndex: number): string {
  return ['L', 'M', 'X', 'J', 'V', 'S', 'D'][dayIndex] || '';
}

function formatDmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function rgbHexToArgb(hex: string): string {
  const clean = String(hex || '').replace('#', '').toUpperCase();
  return clean.length === 6 ? `FF${clean}` : 'FFFFFFFF';
}

export async function exportNightControlExcel(params: {
  team: Team;
  monthLabel: string;
  days: NightExcelDay[];
  rows: NightExcelMemberRow[];
  dailyTotals: number[];
  grandTotal: number;
  teamMonthEntries: Record<string, ScheduleEntry[]>;
}) {
  const { team, monthLabel, days, rows, dailyTotals, grandTotal, teamMonthEntries } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TurnosPro · Hotel Hacienda del Mar';
  wb.created = new Date();

  const dCount = Math.max(1, days.length);
  const firstIso = days[0]?.iso || '';
  const lastIso = days[days.length - 1]?.iso || '';
  const rangeLabel = firstIso && lastIso ? `Del ${formatDmy(firstIso)} a ${formatDmy(lastIso)}` : monthLabel;

  // =========================================================================
  // SHEET 1: CONTROL DE NOCTURNIDAD (parecido exacto a la vista de la app)
  // =========================================================================
  const wsNight = wb.addWorksheet('Nocturnidad', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 6 }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 },
    },
  });

  const lastNightCol = 3 + dCount;
  const lastNightLetter = colLetter(lastNightCol);

  // Row 1: Corporate title bar
  wsNight.getRow(1).height = 22;
  wsNight.mergeCells('A1:C1');
  const cDept = wsNight.getCell('A1');
  cDept.value = `DEPARTAMENTO: ${team.name.toUpperCase()}`;
  cDept.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF006356' } };
  cDept.alignment = { vertical: 'middle', horizontal: 'left' };

  wsNight.mergeCells(`D1:${lastNightLetter}1`);
  const cBrand = wsNight.getCell('D1');
  cBrand.value = 'CONTROL DE HORAS NOCTURNAS · HOTEL HACIENDA DEL MAR MELIÁ COLLECTION';
  cBrand.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF946800' } };
  cBrand.alignment = { vertical: 'middle', horizontal: 'center' };

  // Row 2: Period + Month badge
  wsNight.getRow(2).height = 20;
  wsNight.mergeCells('A2:C2');
  const cPeriod = wsNight.getCell('A2');
  cPeriod.value = rangeLabel;
  cPeriod.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  cPeriod.alignment = { vertical: 'middle', horizontal: 'left' };

  wsNight.mergeCells(`D2:${lastNightLetter}2`);
  const cMonthBanner = wsNight.getCell('D2');
  cMonthBanner.value = monthLabel.toUpperCase();
  cMonthBanner.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF004D43' } };
  cMonthBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF3F1' } };
  cMonthBanner.border = THIN_BORDER;
  cMonthBanner.alignment = { vertical: 'middle', horizontal: 'center' };

  // Row 3: Rule info strip
  wsNight.getRow(3).height = 17;
  wsNight.mergeCells(`A3:${lastNightLetter}3`);
  const cRule = wsNight.getCell('A3');
  cRule.value = `Tramo nocturno: 22:00 – 06:00  ·  Turno Tarde (16:00–00:00): 2 h/día  ·  Noche: 6 h/día  ·  Total mes: ${grandTotal} h`;
  cRule.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  cRule.alignment = { vertical: 'middle', horizontal: 'left' };

  wsNight.getRow(4).height = 6;

  // Row 5 & Row 6: Double header (Weekday letters + Day numbers)
  wsNight.getRow(5).height = 16;
  wsNight.getRow(6).height = 18;

  wsNight.mergeCells('A5:A6');
  wsNight.mergeCells('B5:B6');
  wsNight.mergeCells('C5:C6');

  const staticHeaders = [
    { addr: 'A5', label: 'NOMBRE Y APELLIDOS', align: 'left' as const },
    { addr: 'B5', label: 'Nº EMPLEADO', align: 'center' as const },
    { addr: 'C5', label: 'T. MES (h)', align: 'center' as const },
  ];
  staticHeaders.forEach(({ addr, label, align }) => {
    const cell = wsNight.getCell(addr);
    cell.value = label;
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF006356' } };
    cell.alignment = { vertical: 'middle', horizontal: align, wrapText: true };
  });
  ['A5', 'B5', 'C5', 'A6', 'B6', 'C6'].forEach(addr => {
    wsNight.getCell(addr).border = {
      top: { style: 'thin', color: { argb: 'FF004D43' } },
      left: { style: 'thin', color: { argb: 'FF004D43' } },
      bottom: { style: 'thin', color: { argb: 'FF004D43' } },
      right: { style: 'thin', color: { argb: 'FF004D43' } },
    };
  });

  days.forEach((d, idx) => {
    const colIdx = 4 + idx;
    const cWk = wsNight.getCell(5, colIdx);
    const cNum = wsNight.getCell(6, colIdx);

    cWk.value = oneLetterDay(d.dayIndex);
    cNum.value = d.dayNumber;

    const bgArgb = d.isWeekend ? 'FF004D43' : 'FF006356';
    const txtArgb = d.isWeekend ? 'FFF4D26A' : 'FFFFFFFF';

    [cWk, cNum].forEach(c => {
      c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: txtArgb } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.border = {
        top: { style: 'thin', color: { argb: 'FF004D43' } },
        left: { style: 'thin', color: { argb: 'FF004D43' } },
        bottom: { style: 'thin', color: { argb: 'FF004D43' } },
        right: { style: 'thin', color: { argb: 'FF004D43' } },
      };
    });
  });

  // Employee rows (starting row 7)
  const firstDataRow = 7;
  const firstDayColLetter = colLetter(4);
  const lastDayColLetter = colLetter(3 + dCount);

  rows.forEach((r, rIdx) => {
    const rowNum = firstDataRow + rIdx;
    const rowObj = wsNight.getRow(rowNum);
    rowObj.height = 19;

    const cName = wsNight.getCell(rowNum, 1);
    cName.value = r.member.name;
    cName.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    cName.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    cName.alignment = { vertical: 'middle', horizontal: 'left' };
    cName.border = THIN_BORDER;

    const cEmp = wsNight.getCell(rowNum, 2);
    cEmp.value = r.member.employeeNumber || '—';
    cEmp.font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };
    cEmp.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    cEmp.alignment = { vertical: 'middle', horizontal: 'center' };
    cEmp.border = THIN_BORDER;

    const cTot = wsNight.getCell(rowNum, 3);
    cTot.value = {
      formula: `SUM(${firstDayColLetter}${rowNum}:${lastDayColLetter}${rowNum})`,
      result: r.totalMonthHours,
    };
    cTot.numFmt = '0.##';
    cTot.font = {
      name: 'Calibri',
      size: 9.5,
      bold: true,
      color: { argb: r.totalMonthHours > 0 ? 'FF004D43' : 'FF94A3B8' },
    };
    cTot.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: r.totalMonthHours > 0 ? 'FFEDF3F1' : 'FFF8FAFC' },
    };
    cTot.alignment = { vertical: 'middle', horizontal: 'center' };
    cTot.border = THIN_BORDER;

    days.forEach((d, dIdx) => {
      const hrs = r.dayHours[dIdx] || 0;
      const cDay = wsNight.getCell(rowNum, 4 + dIdx);
      cDay.value = hrs > 0 ? hrs : null;
      if (hrs > 0) cDay.numFmt = '0.##';
      cDay.font = {
        name: 'Calibri',
        size: 9.5,
        bold: hrs > 0,
        color: { argb: hrs > 0 ? 'FF004D43' : 'FF94A3B8' },
      };
      cDay.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: hrs > 0 ? 'FFEDF3F1' : d.isWeekend ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      cDay.alignment = { vertical: 'middle', horizontal: 'center' };
      cDay.border = THIN_BORDER;
    });
  });

  // Footer totals row
  const lastDataRow = Math.max(firstDataRow, firstDataRow + rows.length - 1);
  const totRowNum = firstDataRow + rows.length;
  wsNight.getRow(totRowNum).height = 20;

  wsNight.mergeCells(`A${totRowNum}:B${totRowNum}`);
  const cTotLabel = wsNight.getCell(`A${totRowNum}`);
  cTotLabel.value = 'TOTAL HORAS NOCTURNAS';
  cTotLabel.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF004D43' } };
  cTotLabel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF3F1' } };
  cTotLabel.alignment = { vertical: 'middle', horizontal: 'left' };
  wsNight.getCell(`A${totRowNum}`).border = MED_TEAL_BORDER;
  wsNight.getCell(`B${totRowNum}`).border = MED_TEAL_BORDER;

  const cGrand = wsNight.getCell(totRowNum, 3);
  cGrand.value =
    rows.length > 0
      ? { formula: `SUM(C${firstDataRow}:C${lastDataRow})`, result: grandTotal }
      : 0;
  cGrand.numFmt = '0.##';
  cGrand.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF004D43' } };
  cGrand.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF3F1' } };
  cGrand.alignment = { vertical: 'middle', horizontal: 'center' };
  cGrand.border = MED_TEAL_BORDER;

  days.forEach((_, dIdx) => {
    const colIdx = 4 + dIdx;
    const colL = colLetter(colIdx);
    const tot = dailyTotals[dIdx] || 0;
    const cell = wsNight.getCell(totRowNum, colIdx);
    cell.value =
      rows.length > 0
        ? { formula: `SUM(${colL}${firstDataRow}:${colL}${lastDataRow})`, result: tot }
        : 0;
    cell.numFmt = '0.##';
    cell.font = {
      name: 'Calibri',
      size: 9,
      bold: true,
      color: { argb: tot > 0 ? 'FF004D43' : 'FF94A3B8' },
    };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF3F1' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = MED_TEAL_BORDER;
  });

  // Column widths for Nocturnidad sheet
  wsNight.getColumn(1).width = 25;
  wsNight.getColumn(2).width = 13;
  wsNight.getColumn(3).width = 10;
  for (let i = 0; i < dCount; i++) {
    wsNight.getColumn(4 + i).width = 4.2;
  }

  // =========================================================================
  // SHEET 2: CUADRANTE Y RESUMEN (estilo corporativo Hacienda del Mar)
  // =========================================================================
  const wsGrid = wb.addWorksheet('Cuadrante_Corporativo', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 5 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 },
    },
  });

  // Columns: A = Nombre | B..(1+dCount) = days | +T | +N | +NOCTURNIDAD | +VACACIONES | +AP | +IT/SDF
  const extraColsStart = 2 + dCount;
  const lastGridCol = extraColsStart + 5;
  const lastGridLetter = colLetter(lastGridCol);

  wsGrid.getRow(1).height = 20;
  wsGrid.getCell('A1').value = `DEPARTAMENTO: ${team.name.toUpperCase()}`;
  wsGrid.getCell('A1').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF006356' } };
  wsGrid.mergeCells(`B1:${lastGridLetter}1`);
  const cGBrand = wsGrid.getCell('B1');
  cGBrand.value = 'HORARIOS HOTEL HACIENDA DEL MAR MELIÁ COLLECTION';
  cGBrand.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFC59316' } };
  cGBrand.alignment = { vertical: 'middle', horizontal: 'center' };

  wsGrid.getRow(2).height = 18;
  wsGrid.getCell('A2').value = rangeLabel;
  wsGrid.getCell('A2').font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF0F172A' } };
  wsGrid.mergeCells(`B2:${colLetter(1 + dCount)}2`);
  const cGMonth = wsGrid.getCell('B2');
  cGMonth.value = monthLabel.toUpperCase();
  cGMonth.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
  cGMonth.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1D5DB' } };
  cGMonth.alignment = { vertical: 'middle', horizontal: 'center' };
  cGMonth.border = THIN_BORDER;

  wsGrid.getRow(3).height = 5;

  // Row 4: Day numbers | Row 5: Weekday letters
  wsGrid.getRow(4).height = 16;
  wsGrid.getRow(5).height = 16;

  wsGrid.mergeCells('A4:A5');
  const cGNameHdr = wsGrid.getCell('A4');
  cGNameHdr.value = 'Nombre y Apellidos';
  cGNameHdr.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
  cGNameHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF006356' } };
  cGNameHdr.alignment = { vertical: 'middle', horizontal: 'left' };
  wsGrid.getCell('A4').border = THIN_BORDER;
  wsGrid.getCell('A5').border = THIN_BORDER;

  days.forEach((d, idx) => {
    const colIdx = 2 + idx;
    const cNum = wsGrid.getCell(4, colIdx);
    const cWk = wsGrid.getCell(5, colIdx);
    cNum.value = d.dayNumber;
    cWk.value = oneLetterDay(d.dayIndex);

    cNum.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cNum.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: d.isWeekend ? 'FF004D43' : 'FF006356' } };
    cNum.alignment = { vertical: 'middle', horizontal: 'center' };
    cNum.border = THIN_BORDER;

    cWk.font = {
      name: 'Calibri',
      size: 8.5,
      bold: true,
      color: { argb: d.isWeekend ? 'FFDC2626' : 'FF0F172A' },
    };
    cWk.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: d.isWeekend ? 'FFFEE2E2' : 'FFF8FAFC' } };
    cWk.alignment = { vertical: 'middle', horizontal: 'center' };
    cWk.border = THIN_BORDER;
  });

  const rightHeaders = ['T', 'N', 'NOCTURNIDAD', 'VAC.', 'AP', 'IT/SDF'];
  rightHeaders.forEach((lbl, idx) => {
    const colIdx = extraColsStart + idx;
    wsGrid.mergeCells(4, colIdx, 5, colIdx);
    const c = wsGrid.getCell(4, colIdx);
    c.value = lbl;
    c.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: lbl === 'NOCTURNIDAD' ? 'FF004D43' : 'FF006356' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    wsGrid.getCell(4, colIdx).border = THIN_BORDER;
    wsGrid.getCell(5, colIdx).border = THIN_BORDER;
  });

  rows.forEach((r, rIdx) => {
    const rowNum = 6 + rIdx;
    wsGrid.getRow(rowNum).height = 17;

    const cName = wsGrid.getCell(rowNum, 1);
    cName.value = r.member.name.toUpperCase();
    cName.font = {
      name: 'Calibri',
      size: 9,
      bold: true,
      italic: isPiscineroMember(r.member),
      color: { argb: isPiscineroMember(r.member) ? 'FF0369A1' : 'FF0F172A' },
    };
    cName.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    cName.alignment = { vertical: 'middle', horizontal: 'left' };
    cName.border = THIN_BORDER;

    let tardeCount = 0;
    let nocheCount = 0;
    let vacCount = 0;
    let apCount = 0;
    let itSdfCount = 0;

    days.forEach((d, dIdx) => {
      const wEntries = teamMonthEntries[d.weekId] || [];
      const cellEntries = wEntries.filter(e => e.memberId === r.member.id && e.dayIndex === d.dayIndex);
      const firstShift = cellEntries.length > 0 ? d.shiftMap.get(cellEntries[0].shiftTypeId) : undefined;
      const codeText = cellEntries
        .map(e => d.shiftMap.get(e.shiftTypeId)?.code || '')
        .filter(Boolean)
        .join('/');

      cellEntries.forEach(e => {
        const sh = d.shiftMap.get(e.shiftTypeId);
        if (!sh) return;
        const period = classifyShiftPeriod(sh);
        const code = normalizeCodeKey(sh.code);
        if (period === 'tarde') tardeCount += 1;
        else if (period === 'noche') nocheCount += 1;
        if (sh.id === 'estado_vacaciones' || code === 'V' || code === 'VAC') vacCount += 1;
        else if (sh.id === 'estado_asuntos' || code === 'P' || code === 'AP') apCount += 1;
        else if (
          sh.id === 'estado_enfermo' ||
          sh.id === 'estado_sfd' ||
          sh.id === 'estado_be' ||
          sh.id === 'estado_ert' ||
          code === 'IT' ||
          code === 'SDF' ||
          code === 'SFD' ||
          code === 'BE' ||
          code === 'ERT'
        ) {
          itSdfCount += 1;
        }
      });

      const cell = wsGrid.getCell(rowNum, 2 + dIdx);
      cell.value = codeText || null;
      if (firstShift) {
        const vis = getShiftVisualStyle(firstShift);
        cell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: rgbHexToArgb(vis.text) } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rgbHexToArgb(vis.bg) } };
      } else {
        cell.font = { name: 'Calibri', size: 8.5, color: { argb: 'FF94A3B8' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: d.isWeekend ? 'FFF8FAFC' : 'FFFFFFFF' } };
      }
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });

    const summaryVals = [tardeCount, nocheCount, r.totalMonthHours, vacCount, apCount, itSdfCount];
    summaryVals.forEach((val, idx) => {
      const c = wsGrid.getCell(rowNum, extraColsStart + idx);
      c.value = val;
      c.numFmt = '0.##';
      const isNoct = idx === 2;
      c.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: isNoct && val > 0 ? 'FF004D43' : 'FF0F172A' },
      };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isNoct && val > 0 ? 'FFEDF3F1' : 'FFFFFFFF' },
      };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.border = THIN_BORDER;
    });
  });

  // Coverage bottom summary rows (matching corporate sheet)
  const covStartRow = 6 + rows.length;
  const covDefs: Array<{ label: string; bg: string; txt: string; match: (sh: ShiftType) => boolean }> = [
    {
      label: 'BAJA IT / SDF',
      bg: 'FFF1F5F9',
      txt: 'FFDC2626',
      match: sh => ['IT', 'SDF', 'SFD', 'BE', 'ERT'].includes(normalizeCodeKey(sh.code)),
    },
    {
      label: 'DESCANSO',
      bg: 'FFFFFFFF',
      txt: 'FFDC2626',
      match: sh => sh.id === 'estado_libre' || ['D', 'L'].includes(normalizeCodeKey(sh.code)),
    },
    {
      label: 'VACACIONES',
      bg: 'FFFAF5FF',
      txt: 'FF7E22CE',
      match: sh => sh.id === 'estado_vacaciones' || ['V', 'VAC'].includes(normalizeCodeKey(sh.code)),
    },
    {
      label: 'PLANTILLA ACTIVA (TRABAJANDO)',
      bg: 'FFEDF3F1',
      txt: 'FF004D43',
      match: sh => !isAbsenceShift(sh),
    },
  ];

  covDefs.forEach((def, cIdx) => {
    const rNum = covStartRow + cIdx;
    wsGrid.getRow(rNum).height = 16;
    const cLbl = wsGrid.getCell(rNum, 1);
    cLbl.value = def.label;
    cLbl.font = { name: 'Calibri', size: 8.5, bold: true, italic: true, color: { argb: def.txt } };
    cLbl.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
    cLbl.alignment = { vertical: 'middle', horizontal: 'left' };
    cLbl.border = THIN_BORDER;

    days.forEach((d, dIdx) => {
      const wEntries = teamMonthEntries[d.weekId] || [];
      let count = 0;
      rows.forEach(r => {
        const list = wEntries.filter(e => e.memberId === r.member.id && e.dayIndex === d.dayIndex);
        if (list.some(e => {
          const sh = d.shiftMap.get(e.shiftTypeId);
          return sh ? def.match(sh) : false;
        })) {
          count += 1;
        }
      });
      const cell = wsGrid.getCell(rNum, 2 + dIdx);
      cell.value = count;
      cell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: def.txt } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });

    for (let k = 0; k < 6; k++) {
      const c = wsGrid.getCell(rNum, extraColsStart + k);
      if (k === 2 && def.label.startsWith('PLANTILLA')) {
        c.value = grandTotal;
        c.numFmt = '0.##';
        c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF004D43' } };
      }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.border = THIN_BORDER;
    }
  });

  wsGrid.getColumn(1).width = 25;
  for (let i = 0; i < dCount; i++) {
    wsGrid.getColumn(2 + i).width = 4.6;
  }
  wsGrid.getColumn(extraColsStart).width = 4.5;
  wsGrid.getColumn(extraColsStart + 1).width = 4.5;
  wsGrid.getColumn(extraColsStart + 2).width = 13;
  wsGrid.getColumn(extraColsStart + 3).width = 6;
  wsGrid.getColumn(extraColsStart + 4).width = 5;
  wsGrid.getColumn(extraColsStart + 5).width = 7;

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nocturnidad-${team.name.toLowerCase().replace(/\s+/g, '-')}-${monthLabel.toLowerCase().replace(/\s+/g, '-')}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
