import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ScheduleEntry, ScheduleScope, ShiftType, Team, TeamWorkspace } from '../types';
import {
  addDays,
  applyOverrides,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getShiftVisualStyle,
  isAbsenceShift,
  isLeaderMember,
  MonthWeekRow,
  sortTeamMembers,
} from './dateAndShift';

interface PdfExportOptions {
  scope: ScheduleScope;
  teams: Team[];
  workspaces: Record<string, TeamWorkspace>;
  monthEntries: Record<string, Record<string, ScheduleEntry[]>>;
  weekStart: string;
  weekId: string;
  weekLabel: string;
  monthLabel: string;
  monthRows: MonthWeekRow[];
}

export function exportSchedulePdf({
  scope,
  teams,
  workspaces,
  monthEntries,
  weekStart,
  weekId,
  weekLabel,
  monthLabel,
  monthRows,
}: PdfExportOptions) {
  const pdfDoc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  if (scope === 'mes') {
    teams.forEach((team, idx) => {
      if (idx > 0) pdfDoc.addPage('a4', 'landscape');
      const ws = workspaces[team.id] || { shiftTypes: [], teamMembers: [], schedules: [], entries: [] };
      const teamMonth = monthEntries[team.id] || {};
      const baseActive = ws.shiftTypes.filter(s => s.active).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

      const mDays: Array<{
        dayIndex: number;
        dayNumber: number;
        shortDay: string;
        inMonth: boolean;
        shiftMap: Map<string, ShiftType>;
        entries: ScheduleEntry[];
      }> = [];

      monthRows.forEach(row => {
        const sched = ws.schedules.find(s => s.id === row.weekId);
        const wShifts = applyOverrides(baseActive, sched?.shiftOverrides);
        const sMap = new Map(wShifts.map(s => [s.id, s]));
        const wEntries = teamMonth[row.weekId] || [];
        row.dates.forEach(d => {
          mDays.push({
            dayIndex: d.dayIndex,
            dayNumber: d.dayNumber,
            shortDay: DAYS[d.dayIndex].short.slice(0, 2),
            inMonth: d.inMonth,
            shiftMap: sMap,
            entries: wEntries,
          });
        });
      });

      pdfDoc.setFont('helvetica', 'bold');
      pdfDoc.setFontSize(8.2);
      pdfDoc.setTextColor(197, 147, 22);
      pdfDoc.text('HOTEL HACIENDA DEL MAR · MELIÁ COLLECTION', 10, 8.5);
      pdfDoc.setTextColor(0, 99, 86);
      pdfDoc.setFontSize(13);
      pdfDoc.text(`${team.name} — Planning mensual · ${monthLabel}`, 10, 13.5);
      pdfDoc.setDrawColor(197, 147, 22);
      pdfDoc.setLineWidth(0.5);
      pdfDoc.line(10, 15, 287, 15);

      const legendText = baseActive
        .map(s => (isAbsenceShift(s) ? `${s.code} = ${s.name}` : `${s.code} = ${s.name} (${s.startTime}-${s.endTime})`))
        .join('  ·  ');
      let tableStartY = 18.5;
      if (legendText) {
        pdfDoc.setFont('helvetica', 'normal');
        pdfDoc.setFontSize(7.2);
        pdfDoc.setTextColor(51, 65, 85);
        const wrappedLegend = pdfDoc.splitTextToSize(`Claves: ${legendText}`, 277);
        pdfDoc.text(wrappedLegend, 10, tableStartY);
        tableStartY += wrappedLegend.length * 3.1 + 1.5;
      }

      const members = sortTeamMembers((ws.teamMembers || []).filter(m => m.active));
      const head = [['Persona', ...mDays.map(d => `${d.shortDay}\n${d.dayNumber}`), 'Trab.', 'Noct.']];
      const cellShiftRefs: Array<Array<ShiftType | null>> = [];
      const leaderRowFlags: boolean[] = [];
      const mRows = members.map(member => {
        const isLeader = isLeaderMember(member);
        leaderRowFlags.push(isLeader);
        const rowRefs: Array<ShiftType | null> = [];
        let workC = 0;
        let nightH = 0;
        const cells = mDays.map(d => {
          const list = d.entries.filter(e => e.memberId === member.id && e.dayIndex === d.dayIndex);
          if (!list.length) {
            rowRefs.push(null);
            return '';
          }
          rowRefs.push(d.shiftMap.get(list[0].shiftTypeId) || null);
          return list
            .map(e => {
              const sh = d.shiftMap.get(e.shiftTypeId);
              const ex = Math.max(0, Number(e.extraHours || 0));
              const exTxt = ex > 0 ? `+${String(Math.round(ex * 100) / 100).replace('.', ',')}h` : '';
              if (sh) {
                if (!isAbsenceShift(sh)) workC += 1;
                nightH += computeShiftNightHours(sh);
                return exTxt ? `${sh.code}\n${exTxt}` : sh.code;
              }
              return exTxt ? `?\n${exTxt}` : '?';
            })
            .join('/');
        });
        cellShiftRefs.push(rowRefs);
        const baseLabel = member.role ? `${member.name} (${member.role})` : member.name;
        const label = isLeader ? `[JEFE] ${baseLabel}` : baseLabel;
        return [label, ...cells, String(workC), nightH > 0 ? formatHoursLabel(nightH) : '—'];
      });

      const body = mRows.length ? mRows : [['Sin personal activo', ...mDays.map(() => ''), '0', '—']];
      const dCount = Math.max(1, mDays.length);
      const nameW = 40;
      const totW = 11.5;
      const nW = 12.5;
      const dW = Number(((277 - nameW - totW - nW) / dCount).toFixed(2));
      const colStyles: Record<number, Record<string, unknown>> = {
        0: { cellWidth: nameW, halign: 'left', fontStyle: 'bold', fillColor: [248, 250, 252] },
      };
      for (let i = 1; i <= dCount; i++) colStyles[i] = { cellWidth: dW, halign: 'center' };
      colStyles[dCount + 1] = { cellWidth: totW, halign: 'center', fontStyle: 'bold', fillColor: [248, 250, 252] };
      colStyles[dCount + 2] = { cellWidth: nW, halign: 'center', fontStyle: 'bold', fillColor: [248, 250, 252] };

      const densePdf = members.length >= 16 || dCount >= 35;
      autoTable(pdfDoc, {
        startY: tableStartY,
        head,
        body,
        theme: 'grid',
        tableWidth: 277,
        margin: { left: 10, right: 10, bottom: 11 },
        rowPageBreak: 'avoid',
        styles: { fontSize: densePdf ? 5.6 : 6.4, cellPadding: densePdf ? 0.65 : 1.05, valign: 'middle', halign: 'center' },
        headStyles: {
          fillColor: [0, 99, 86],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: dCount >= 35 ? 5.6 : 6.2,
          cellPadding: 0.8,
        },
        columnStyles: colStyles,
        didParseCell: data => {
          if (data.section === 'head' && data.column.index === 0) data.cell.styles.halign = 'left';
          if (data.section === 'head' && data.column.index >= 1 && data.column.index <= dCount) {
            const md = mDays[data.column.index - 1];
            if (md && !md.inMonth) {
              data.cell.styles.fillColor = [0, 77, 67];
              data.cell.styles.textColor = [180, 210, 202];
            } else if (md && (md.dayIndex === 5 || md.dayIndex === 6)) {
              data.cell.styles.fillColor = [0, 77, 67];
              data.cell.styles.textColor = [244, 210, 106];
            }
          }
          if (data.section === 'body') {
            const isLeader = Boolean(leaderRowFlags[data.row.index]);
            if (isLeader && (data.column.index === 0 || data.column.index > dCount)) {
              data.cell.styles.fillColor = [254, 243, 199];
              data.cell.styles.textColor = [120, 53, 15];
              data.cell.styles.fontStyle = 'bold';
            }
            if (data.column.index >= 1 && data.column.index <= dCount) {
              const sh = cellShiftRefs[data.row.index]?.[data.column.index - 1];
              if (sh) {
                const vis = getShiftVisualStyle(sh);
                data.cell.styles.textColor = vis.textRgb;
                data.cell.styles.fillColor = vis.bgRgb;
                data.cell.styles.fontStyle = 'bold';
              } else if (isLeader) {
                data.cell.styles.fillColor = [254, 243, 199];
              } else {
                const md = mDays[data.column.index - 1];
                if (md && !md.inMonth) data.cell.styles.fillColor = [241, 245, 249];
                else if (md && (md.dayIndex === 5 || md.dayIndex === 6)) data.cell.styles.fillColor = [248, 250, 252];
              }
            }
          }
        },
        didDrawCell: data => {
          if (data.section === 'body' && leaderRowFlags[data.row.index]) {
            const { x, y, width, height } = data.cell;
            pdfDoc.setDrawColor(197, 147, 22);
            pdfDoc.setLineWidth(0.7);
            pdfDoc.line(x, y, x + width, y);
            pdfDoc.line(x, y + height, x + width, y + height);
            if (data.column.index === 0) {
              pdfDoc.setFillColor(197, 147, 22);
              pdfDoc.rect(x, y, 1.5, height, 'F');
            }
          }
        },
      });
    });

    pdfDoc.save(`planning-mensual-${monthLabel.toLowerCase().replace(/\s+/g, '-')}.pdf`);
    return;
  }

  teams.forEach((team, idx) => {
    if (idx > 0) pdfDoc.addPage('a4', 'landscape');
    const ws = workspaces[team.id] || { shiftTypes: [], teamMembers: [], entries: [], schedules: [] };
    const sched = ws.schedules.find(s => s.id === weekId);
    const effShifts = applyOverrides(
      ws.shiftTypes.filter(s => s.active).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
      sched?.shiftOverrides
    );
    const shiftById = new Map(effShifts.map(s => [s.id, s]));
    const workShifts = effShifts.filter(s => !isAbsenceShift(s));
    const members = sortTeamMembers((ws.teamMembers || []).filter(m => m.active));

    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(8.2);
    pdfDoc.setTextColor(197, 147, 22);
    pdfDoc.text('HOTEL HACIENDA DEL MAR · MELIÁ COLLECTION', 10, 8.5);
    pdfDoc.setTextColor(0, 99, 86);
    pdfDoc.setFontSize(13.5);
    pdfDoc.text(`${team.name} — Cuadrante semanal: ${weekLabel}`, 10, 13.5);
    pdfDoc.setDrawColor(197, 147, 22);
    pdfDoc.setLineWidth(0.5);
    pdfDoc.line(10, 15, 287, 15);

    const legend = effShifts
      .map(s => (isAbsenceShift(s) ? `${s.code} = ${s.name}` : `${s.code} = ${s.name} (${s.startTime}-${s.endTime})`))
      .join('  ·  ');
    pdfDoc.setFont('helvetica', 'normal');
    pdfDoc.setFontSize(7.6);
    pdfDoc.setTextColor(51, 65, 85);
    const wrappedLegend = pdfDoc.splitTextToSize(`Claves: ${legend}`, 277);
    pdfDoc.text(wrappedLegend, 10, 19);
    const tableStartY = 19 + wrappedLegend.length * 3.3 + 1.8;

    const head = [['Persona', ...DAYS.map((d, i) => `${d.short} ${addDays(weekStart, i).slice(8)}`), 'Trab.']];
    const cellColors: Array<Array<ShiftType | null>> = [];
    const weeklyLeaderFlags: boolean[] = [];
    const memberRows = members.map(member => {
      const isLeader = isLeaderMember(member);
      weeklyLeaderFlags.push(isLeader);
      let workCount = 0;
      const rowColors: Array<ShiftType | null> = [];
      const dayCells = DAYS.map((_, dIdx) => {
        const list = ws.entries.filter(e => e.memberId === member.id && e.dayIndex === dIdx);
        if (list.length === 0) {
          rowColors.push(null);
          return '—';
        }
        rowColors.push(shiftById.get(list[0].shiftTypeId) || null);
        return list
          .map(e => {
            const s = shiftById.get(e.shiftTypeId);
            if (s && !isAbsenceShift(s)) workCount += 1;
            const ex = Math.max(0, Number(e.extraHours || 0));
            const exTxt = ex > 0 ? ` (+${String(Math.round(ex * 100) / 100).replace('.', ',')}h)` : '';
            return `${s ? s.code : '?'}${exTxt}`;
          })
          .join('/');
      });
      cellColors.push(rowColors);
      const baseLabel = member.role ? `${member.name} (${member.role})` : member.name;
      const label = isLeader ? `[JEFE] ${baseLabel}` : baseLabel;
      return [label, ...dayCells, `${workCount}/${member.maxWeeklyShifts || 5}`];
    });
    const coverageRow = [
      'Cobertura',
      ...DAYS.map(
        (_, dIdx) =>
          workShifts
            .map(s => {
              const c = ws.entries.filter(e => e.dayIndex === dIdx && e.shiftTypeId === s.id).length;
              return c > 0 ? `${s.code}:${c}` : '';
            })
            .filter(Boolean)
            .join(' ') || '0'
      ),
      '',
    ];
    const body = memberRows.length > 0 ? [...memberRows, coverageRow] : [['Sin personal', '—', '—', '—', '—', '—', '—', '—', '0/0']];

    autoTable(pdfDoc, {
      startY: tableStartY,
      head,
      body,
      theme: 'grid',
      tableWidth: 277,
      margin: { left: 10, right: 10, bottom: 12 },
      rowPageBreak: 'avoid',
      styles: {
        fontSize: members.length >= 12 ? 7.8 : 8.8,
        cellPadding: members.length >= 12 ? 1.6 : 2.3,
        valign: 'middle',
        halign: 'center',
      },
      headStyles: { fillColor: [0, 99, 86], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
      columnStyles: {
        0: { cellWidth: 52, fontStyle: 'bold', halign: 'left' },
        1: { cellWidth: 29.5 },
        2: { cellWidth: 29.5 },
        3: { cellWidth: 29.5 },
        4: { cellWidth: 29.5 },
        5: { cellWidth: 29.5 },
        6: { cellWidth: 29.5 },
        7: { cellWidth: 29.5 },
        8: { cellWidth: 18.5, fontStyle: 'bold' },
      },
      didParseCell: data => {
        if (data.section === 'head' && data.column.index === 0) data.cell.styles.halign = 'left';
        if (data.section === 'body' && data.row.index < memberRows.length) {
          const isLeader = Boolean(weeklyLeaderFlags[data.row.index]);
          if (isLeader && (data.column.index === 0 || data.column.index === 8)) {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.textColor = [120, 53, 15];
            data.cell.styles.fontStyle = 'bold';
          }
          if (data.column.index >= 1 && data.column.index <= 7) {
            const sh = cellColors[data.row.index]?.[data.column.index - 1];
            if (sh) {
              const vis = getShiftVisualStyle(sh);
              data.cell.styles.textColor = vis.textRgb;
              data.cell.styles.fillColor = vis.bgRgb;
              data.cell.styles.fontStyle = 'bold';
            } else if (isLeader) {
              data.cell.styles.fillColor = [254, 243, 199];
            }
          }
        }
      },
      didDrawCell: data => {
        if (data.section === 'body' && data.row.index < memberRows.length && weeklyLeaderFlags[data.row.index]) {
          const { x, y, width, height } = data.cell;
          pdfDoc.setDrawColor(197, 147, 22);
          pdfDoc.setLineWidth(0.75);
          pdfDoc.line(x, y, x + width, y);
          pdfDoc.line(x, y + height, x + width, y + height);
          if (data.column.index === 0) {
            pdfDoc.setFillColor(197, 147, 22);
            pdfDoc.rect(x, y, 1.8, height, 'F');
          }
        }
      },
    });

    if (members.length > 0 && effShifts.length > 0) {
      const lastY = (pdfDoc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120;
      const remH = 197 - (lastY + 4.5);
      if (remH >= 20) {
        const incNight = effShifts.some(s => s.hasNightHours && !isAbsenceShift(s));
        pdfDoc.setFont('helvetica', 'bold');
        pdfDoc.setFontSize(8.5);
        pdfDoc.setTextColor(15, 23, 42);
        pdfDoc.text(`Desglose semanal por diminutivo · ${team.name}`, 10, lastY + 4.5);
        const sHead = ['Persona', ...effShifts.map(s => s.code), ...(incNight ? ['Noct.'] : []), 'Trab.'];
        const sBody = members.map(member => {
          const mEnts = ws.entries.filter(e => e.memberId === member.id);
          const counts = effShifts.map(s => mEnts.filter(e => e.shiftTypeId === s.id).length);
          const wTot = workShifts.reduce((a, s) => a + mEnts.filter(e => e.shiftTypeId === s.id).length, 0);
          const nTot = mEnts.reduce((a, e) => a + computeShiftNightHours(shiftById.get(e.shiftTypeId)), 0);
          const label = member.role ? `${member.name} (${member.role})` : member.name;
          return [
            label,
            ...counts.map(c => (c > 0 ? String(c) : '—')),
            ...(incNight ? [nTot > 0 ? formatHoursLabel(nTot) : '—'] : []),
            `${wTot}/${member.maxWeeklyShifts || 5}`,
          ];
        });
        autoTable(pdfDoc, {
          startY: lastY + 6.5,
          head: [sHead],
          body: sBody,
          theme: 'grid',
          tableWidth: 277,
          margin: { left: 10, right: 10, bottom: 10 },
          styles: { fontSize: 7.4, cellPadding: 1.2, halign: 'center' },
          headStyles: { fillColor: [237, 243, 241], textColor: [0, 77, 67], fontStyle: 'bold' },
          columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
        });
      }
    }
  });

  pdfDoc.save(`planning-${weekStart}.pdf`);
}

export interface NightControlDayRow {
  dayNumber: number;
  weekId: string;
  dayIndex: number;
  shortDay: string;
  isWeekend?: boolean;
  shiftMap: Map<string, ShiftType>;
}

export function exportNightControlPdf(params: {
  team: Team;
  monthLabel: string;
  days: NightControlDayRow[];
  rows: Array<{
    name: string;
    employeeNumber: string;
    totalMonthHours: number;
    dayHours: number[];
  }>;
  dailyTotals: number[];
  grandTotal: number;
}) {
  const { team, monthLabel, days, rows, dailyTotals, grandTotal } = params;
  const pdfDoc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  pdfDoc.setFont('helvetica', 'bold');
  pdfDoc.setFontSize(8.2);
  pdfDoc.setTextColor(197, 147, 22);
  pdfDoc.text('HOTEL HACIENDA DEL MAR · MELIÁ COLLECTION', 10, 8.5);
  pdfDoc.setTextColor(0, 99, 86);
  pdfDoc.setFontSize(13);
  pdfDoc.text(`${team.name.toUpperCase()} — CONTROL DE HORAS NOCTURNAS (22:00 - 06:00)`, 10, 13.5);
  pdfDoc.setDrawColor(197, 147, 22);
  pdfDoc.setLineWidth(0.5);
  pdfDoc.line(10, 15, 287, 15);

  pdfDoc.setFont('helvetica', 'normal');
  pdfDoc.setFontSize(8);
  pdfDoc.setTextColor(71, 85, 105);
  pdfDoc.text(
    `Periodo: Del 01 al ${String(days.length).padStart(2, '0')} de ${monthLabel} · Turno Tarde (16-00h): 2 h/día · Noche: 6 h/día · Total departamento: ${formatHoursLabel(grandTotal)}`,
    10,
    19
  );

  const fmtNum = (n: number) => (n > 0 ? String(Math.round(n * 100) / 100).replace('.', ',') : '');
  const head = [['NOMBRE', 'Nº EMP.', 'T.MES', ...days.map(d => `${d.shortDay}\n${d.dayNumber}`)]];
  const body = rows.map(r => [
    r.name,
    r.employeeNumber || '—',
    r.totalMonthHours > 0 ? fmtNum(r.totalMonthHours) : '0',
    ...r.dayHours.map(h => fmtNum(h)),
  ]);
  body.push([
    'TOTAL HORAS NOCTURNAS',
    '',
    grandTotal > 0 ? fmtNum(grandTotal) : '0',
    ...dailyTotals.map(t => (t > 0 ? fmtNum(t) : '0')),
  ]);

  const dCount = Math.max(1, days.length);
  const nameW = 43;
  const empW = 19;
  const totW = 13.5;
  const dayW = Number(((277 - nameW - empW - totW) / dCount).toFixed(2));
  const colStyles: Record<number, Record<string, unknown>> = {
    0: { cellWidth: nameW, halign: 'left', fontStyle: 'bold', fillColor: [248, 250, 252] },
    1: { cellWidth: empW, halign: 'center' },
    2: { cellWidth: totW, halign: 'center', fontStyle: 'bold', fillColor: [237, 243, 241], textColor: [0, 77, 67] },
  };
  for (let i = 0; i < dCount; i++) {
    colStyles[3 + i] = { cellWidth: dayW, halign: 'center' };
  }

  autoTable(pdfDoc, {
    startY: 22,
    head,
    body,
    theme: 'grid',
    tableWidth: 277,
    margin: { left: 10, right: 10, bottom: 10 },
    rowPageBreak: 'avoid',
    styles: { fontSize: 6.6, cellPadding: 1.0, valign: 'middle', halign: 'center' },
    headStyles: { fillColor: [0, 99, 86], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 6.3, cellPadding: 0.9 },
    columnStyles: colStyles,
    didParseCell: data => {
      if (data.section === 'head' && data.column.index === 0) data.cell.styles.halign = 'left';
      if (data.section === 'head' && data.column.index >= 3) {
        const day = days[data.column.index - 3];
        if (day?.isWeekend || day?.dayIndex === 5 || day?.dayIndex === 6) {
          data.cell.styles.fillColor = [0, 77, 67];
          data.cell.styles.textColor = [244, 210, 106];
        }
      }
      if (data.section === 'body') {
        const isFooter = data.row.index === body.length - 1;
        if (isFooter) {
          data.cell.styles.fillColor = [237, 243, 241];
          data.cell.styles.textColor = [0, 77, 67];
          data.cell.styles.fontStyle = 'bold';
          return;
        }
        if (data.column.index >= 3) {
          const hrs = rows[data.row.index]?.dayHours[data.column.index - 3] || 0;
          const day = days[data.column.index - 3];
          if (hrs > 0) {
            data.cell.styles.fillColor = [237, 243, 241];
            data.cell.styles.textColor = [0, 77, 67];
            data.cell.styles.fontStyle = 'bold';
          } else if (day?.isWeekend || day?.dayIndex === 5 || day?.dayIndex === 6) {
            data.cell.styles.fillColor = [248, 250, 252];
          }
        }
      }
    },
  });

  pdfDoc.save(`nocturnidad-${team.name.toLowerCase().replace(/\s+/g, '-')}-${monthLabel.toLowerCase().replace(/\s+/g, '-')}.pdf`);
}

export function exportAccountingPdf(params: {
  team: Team;
  year: number;
  ledgers: Array<{
    memberName: string;
    employeeNumber: string;
    apDate: string;
    rows: Array<{ label: string; months: string[]; sum: string; extra: string }>;
    netBalance: string;
  }>;
}) {
  const { team, year, ledgers } = params;
  const pdfDoc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  pdfDoc.setFont('helvetica', 'bold');
  pdfDoc.setFontSize(8.2);
  pdfDoc.setTextColor(197, 147, 22);
  pdfDoc.text('HOTEL HACIENDA DEL MAR · MELIÁ COLLECTION', 10, 8.5);
  pdfDoc.setTextColor(0, 99, 86);
  pdfDoc.setFontSize(13);
  pdfDoc.text(`${team.name.toUpperCase()} — REGISTRO CONTABLE DE HORAS ${year}`, 10, 13.5);
  pdfDoc.setDrawColor(197, 147, 22);
  pdfDoc.setLineWidth(0.5);
  pdfDoc.line(10, 15, 287, 15);

  let currentY = 18.5;
  const monthsShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  ledgers.forEach((item, idx) => {
    if (idx > 0 && currentY > 135) {
      pdfDoc.addPage('a4', 'landscape');
      currentY = 14;
    }

    const head = [[
      `${item.memberName}${item.employeeNumber ? ` (Nº ${item.employeeNumber})` : ''}`,
      String(year),
      ...monthsShort,
      'SUMA',
      'SUMA / BOLSA',
      'A.P.',
    ]];
    const body = item.rows.map((r, rIdx) => [
      r.label,
      '',
      ...r.months,
      r.sum,
      r.extra,
      rIdx === 0 ? item.apDate || '—' : '',
    ]);
    body.push(['TOTAL', '', ...monthsShort.map(() => ''), item.netBalance, '(H.Extras×1,75)-Disf.', '']);

    autoTable(pdfDoc, {
      startY: currentY,
      head,
      body,
      theme: 'grid',
      tableWidth: 277,
      margin: { left: 10, right: 10, bottom: 10 },
      rowPageBreak: 'avoid',
      styles: { fontSize: 6.8, cellPadding: 1.0, halign: 'center', valign: 'middle' },
      headStyles: { fillColor: [0, 99, 86], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 36, halign: 'left', fontStyle: 'bold', fillColor: [255, 255, 255] },
        1: { cellWidth: 11, fillColor: [124, 156, 150], textColor: [255, 255, 255], fontStyle: 'bold' },
        14: { cellWidth: 16, fontStyle: 'bold', fillColor: [246, 248, 247] },
        15: { cellWidth: 24, fontStyle: 'bold', fillColor: [246, 248, 247] },
        16: { cellWidth: 18 },
      },
      didParseCell: data => {
        if (data.section === 'body' && data.row.index === body.length - 1) {
          if (data.column.index === 14) {
            data.cell.styles.fillColor = [124, 156, 150];
            data.cell.styles.textColor = [255, 255, 255];
          } else {
            data.cell.styles.fillColor = [237, 243, 241];
            data.cell.styles.textColor = [0, 77, 67];
          }
          data.cell.styles.fontStyle = 'bold';
        }
      },
    });

    const lastY = (pdfDoc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? currentY + 45;
    currentY = lastY + 6;
  });

  pdfDoc.save(`contabilidad-horas-${team.name.toLowerCase().replace(/\s+/g, '-')}-${year}.pdf`);
}

