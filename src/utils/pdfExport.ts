import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ScheduleEntry, ScheduleScope, ShiftType, Team, TeamMember, TeamWorkspace } from '../types';
import {
  HOTEL_EMBLEM_HEADER_PNG,
  HOTEL_LOGO_WATERMARK_PNG,
} from '../assets/hotelLogoData';
import { MARCELLUS_REGULAR_TTF_BASE64 } from '../assets/hotelFontData';
import {
  addDays,
  applyOverrides,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getShiftVisualStyle,
  hexToRgbArr,
  isAbsenceShift,
  isLeaderMember,
  isPiscineroMember,
  MonthWeekRow,
  sortTeamMembers,
} from './dateAndShift';

const registeredBrandFontDocs = new WeakSet<jsPDF>();

function registerHotelBrandFont(pdfDoc: jsPDF): boolean {
  if (registeredBrandFontDocs.has(pdfDoc)) return true;
  try {
    pdfDoc.addFileToVFS('Marcellus-Regular.ttf', MARCELLUS_REGULAR_TTF_BASE64);
    pdfDoc.addFont('Marcellus-Regular.ttf', 'Marcellus', 'normal');
    registeredBrandFontDocs.add(pdfDoc);
    return true;
  } catch {
    return false;
  }
}

function drawHotelBrandHeader(
  pdfDoc: jsPDF,
  titleText: string,
  options?: { titleFontSize?: number; includeEmblem?: boolean }
) {
  const hasBrandFont = registerHotelBrandFont(pdfDoc);
  const brandFont = hasBrandFont ? 'Marcellus' : 'helvetica';
  const brandStyle = hasBrandFont ? 'normal' : 'bold';

  const hotelName = 'Hotel Hacienda del Mar';
  const brandSuffix = '  ·  Meliá Collection  ·  Departamento SSTT';

  pdfDoc.setFont(brandFont, brandStyle);
  pdfDoc.setFontSize(11.2);
  pdfDoc.setTextColor(0, 99, 86);
  pdfDoc.text(hotelName, 10, 8.1);
  const hotelNameW = pdfDoc.getTextWidth(hotelName);

  pdfDoc.setFont(brandFont, brandStyle);
  pdfDoc.setFontSize(9.2);
  pdfDoc.setTextColor(148, 104, 0);
  pdfDoc.text(brandSuffix, 10 + hotelNameW, 8.1);

  pdfDoc.setFont('helvetica', 'bold');
  pdfDoc.setFontSize(options?.titleFontSize ?? 13.4);
  pdfDoc.setTextColor(0, 99, 86);
  pdfDoc.text(titleText, 10, 13.6);

  pdfDoc.setDrawColor(197, 147, 22);
  pdfDoc.setLineWidth(0.5);
  pdfDoc.line(10, 15, 287, 15);

  if (options?.includeEmblem !== false) {
    drawHotelHeaderEmblem(pdfDoc);
  }
}

function drawHotelHeaderEmblem(pdfDoc: jsPDF) {
  try {
    // 555 x 497 aspect ratio -> 12.5mm x 11.2mm right-aligned above gold rule at y=15
    pdfDoc.addImage(HOTEL_EMBLEM_HEADER_PNG, 'PNG', 274.5, 2.5, 12.5, 11.2, undefined, 'FAST');
  } catch {
    // Ignore image errors so PDF export always completes
  }
}

function drawHotelWatermark(pdfDoc: jsPDF) {
  try {
    // 555 x 691 aspect ratio -> 14% emblem / 24% wordmark alpha so it prints cleanly on white paper too
    const wmW = 108;
    const wmH = Number(((wmW * 691) / 555).toFixed(2));
    const x = (297 - wmW) / 2;
    const y = (210 - wmH) / 2 + 6;
    pdfDoc.addImage(HOTEL_LOGO_WATERMARK_PNG, 'PNG', x, y, wmW, wmH, undefined, 'FAST');
  } catch {
    // Ignore image errors so PDF export always completes
  }
}

function applyHotelWatermarkAllPages(pdfDoc: jsPDF) {
  const totalPages = pdfDoc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdfDoc.setPage(p);
    drawHotelWatermark(pdfDoc);
  }
}

function drawColoredShiftLegend(
  pdfDoc: jsPDF,
  shifts: ShiftType[],
  startX: number,
  startY: number,
  maxWidth: number
): number {
  if (!shifts.length) return startY;

  const badgeH = 4.4;
  const rowGap = 1.4;
  const itemGap = 3.2;
  const lineStep = badgeH + rowGap;
  let x = startX;
  let y = startY;

  pdfDoc.setFont('helvetica', 'bold');
  pdfDoc.setFontSize(7.6);
  pdfDoc.setTextColor(71, 85, 105);
  const titleText = 'CLAVES:';
  const titleW = pdfDoc.getTextWidth(titleText);
  pdfDoc.text(titleText, x, y + 3.05);
  x += titleW + 2.6;

  shifts.forEach(sh => {
    const vis = getShiftVisualStyle(sh);
    const borderRgb = hexToRgbArr(vis.border);
    const codeText = String(sh.code || '?').trim();
    const labelText = isAbsenceShift(sh)
      ? sh.name
      : `${sh.name} (${sh.startTime}-${sh.endTime})`;

    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(7.2);
    const codeW = Math.max(6.8, pdfDoc.getTextWidth(codeText) + 2.8);

    pdfDoc.setFont('helvetica', 'normal');
    pdfDoc.setFontSize(7.2);
    const labelW = pdfDoc.getTextWidth(labelText);

    const itemW = codeW + 1.3 + labelW;
    if (x > startX && x + itemW > startX + maxWidth) {
      x = startX;
      y += lineStep;
    }

    pdfDoc.setFillColor(vis.bgRgb[0], vis.bgRgb[1], vis.bgRgb[2]);
    pdfDoc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    pdfDoc.setLineWidth(0.25);
    pdfDoc.roundedRect(x, y, codeW, badgeH, 0.8, 0.8, 'FD');

    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(7.1);
    pdfDoc.setTextColor(vis.textRgb[0], vis.textRgb[1], vis.textRgb[2]);
    pdfDoc.text(codeText, x + codeW / 2, y + 3.05, { align: 'center' });

    pdfDoc.setFont('helvetica', 'normal');
    pdfDoc.setFontSize(7.2);
    pdfDoc.setTextColor(51, 65, 85);
    pdfDoc.text(labelText, x + codeW + 1.3, y + 3.05);

    x += itemW + itemGap;
  });

  return y + badgeH + 2.4;
}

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

      drawHotelBrandHeader(pdfDoc, `${team.name} — Planning mensual · ${monthLabel}`, {
        titleFontSize: 12.8,
        includeEmblem: true,
      });

      const tableStartY = drawColoredShiftLegend(pdfDoc, baseActive, 10, 16.5, 277);

      const members = sortTeamMembers((ws.teamMembers || []).filter(m => m.active));
      const head = [['Persona', ...mDays.map(d => `${d.shortDay}\n${d.dayNumber}`), 'Trab.', 'Noct.']];
      const dCount = Math.max(1, mDays.length);
      const totalCols = dCount + 3;
      const cellShiftRefs: Array<Array<ShiftType | null>> = [];
      const rowKinds: Array<'leader' | 'pool_header' | 'pool' | 'normal'> = [];
      const bodyRows: Array<Array<string | Record<string, unknown>>> = [];
      let poolHeaderInserted = false;

      members.forEach((member, mIdx) => {
        const isLeader = isLeaderMember(member);
        const isPool = isPiscineroMember(member);
        if (isPool && !poolHeaderInserted && mIdx > 0 && !isPiscineroMember(members[mIdx - 1])) {
          poolHeaderInserted = true;
          rowKinds.push('pool_header');
          cellShiftRefs.push([]);
          bodyRows.push([
            {
              content: 'SERVICIO PISCINA',
              colSpan: totalCols,
              styles: {
                halign: 'left',
                fillColor: [207, 250, 254],
                textColor: [21, 94, 117],
                fontStyle: 'bold',
                fontSize: 7.4,
                cellPadding: { top: 1.4, bottom: 1.4, left: 1.8, right: 1.8 },
              },
            },
          ]);
        }

        rowKinds.push(isLeader ? 'leader' : isPool ? 'pool' : 'normal');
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
                nightH += computeShiftNightHours(sh, member);
                return exTxt ? `${sh.code}\n${exTxt}` : sh.code;
              }
              return exTxt ? `?\n${exTxt}` : '?';
            })
            .join('/');
        });
        cellShiftRefs.push(rowRefs);
        const label = member.role ? `${member.name} (${member.role})` : member.name;
        bodyRows.push([label, ...cells, String(workC), nightH > 0 ? formatHoursLabel(nightH) : '—']);
      });

      const body = bodyRows.length ? bodyRows : [['Sin personal activo', ...mDays.map(() => ''), '0', '—']];
      const nameW = 46;
      const totW = 11.5;
      const nW = 13.0;
      const dW = Number(((277 - nameW - totW - nW) / dCount).toFixed(2));
      const colStyles: Record<number, Record<string, unknown>> = {
        0: { cellWidth: nameW, halign: 'left', fontStyle: 'bold', fillColor: [248, 250, 252], cellPadding: { top: 1.25, bottom: 1.25, left: 1.5, right: 1.2 } },
      };
      for (let i = 1; i <= dCount; i++) colStyles[i] = { cellWidth: dW, halign: 'center' };
      colStyles[dCount + 1] = { cellWidth: totW, halign: 'center', fontStyle: 'bold', fillColor: [248, 250, 252] };
      colStyles[dCount + 2] = { cellWidth: nW, halign: 'center', fontStyle: 'bold', fillColor: [248, 250, 252] };

      const densePdf = members.length >= 16 || dCount >= 35;
      autoTable(pdfDoc, {
        startY: tableStartY,
        head,
        body: body as never,
        theme: 'grid',
        tableWidth: 277,
        margin: { left: 10, right: 10, bottom: 9 },
        rowPageBreak: 'avoid',
        styles: {
          fontSize: densePdf ? 6.9 : 7.8,
          cellPadding: { top: densePdf ? 1.1 : 1.55, bottom: densePdf ? 1.1 : 1.55, left: 0.25, right: 0.25 },
          valign: 'middle',
          halign: 'center',
        },
        headStyles: {
          fillColor: [0, 99, 86],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: dCount >= 35 ? 6.6 : 7.3,
          cellPadding: { top: 1.1, bottom: 1.1, left: 0.25, right: 0.25 },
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
            const kind = rowKinds[data.row.index] || 'normal';
            if (kind === 'pool_header') return;
            const isLeader = kind === 'leader';
            const isPool = kind === 'pool';
            if (isLeader && (data.column.index === 0 || data.column.index > dCount)) {
              data.cell.styles.fillColor = [254, 243, 199];
              data.cell.styles.textColor = [120, 53, 15];
              data.cell.styles.fontStyle = 'bold';
            } else if (isPool && (data.column.index === 0 || data.column.index > dCount)) {
              data.cell.styles.fillColor = [236, 254, 255];
              data.cell.styles.textColor = [14, 116, 144];
              data.cell.styles.fontStyle = data.column.index === 0 ? 'bolditalic' : 'bold';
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
              } else if (isPool) {
                data.cell.styles.fillColor = [240, 253, 255];
              } else {
                const md = mDays[data.column.index - 1];
                if (md && !md.inMonth) data.cell.styles.fillColor = [241, 245, 249];
                else if (md && (md.dayIndex === 5 || md.dayIndex === 6)) data.cell.styles.fillColor = [248, 250, 252];
              }
            }
          }
        },
        didDrawCell: data => {
          if (data.section !== 'body') return;
          const kind = rowKinds[data.row.index] || 'normal';
          const { x, y, width, height } = data.cell;
          if (kind === 'leader') {
            pdfDoc.setDrawColor(197, 147, 22);
            pdfDoc.setLineWidth(0.35);
            pdfDoc.line(x, y, x + width, y);
            pdfDoc.line(x, y + height, x + width, y + height);
          } else if (kind === 'pool_header') {
            pdfDoc.setDrawColor(103, 232, 249);
            pdfDoc.setLineWidth(0.35);
            pdfDoc.line(x, y, x + width, y);
          }
        },
      });
    });

    applyHotelWatermarkAllPages(pdfDoc);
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

    drawHotelBrandHeader(pdfDoc, `${team.name} — Cuadrante semanal: ${weekLabel}`, {
      titleFontSize: 13.2,
      includeEmblem: true,
    });

    const tableStartY = drawColoredShiftLegend(pdfDoc, effShifts, 10, 16.5, 277);

    const head = [['Persona', ...DAYS.map((d, i) => `${d.short} ${addDays(weekStart, i).slice(8)}`), 'Trab.']];
    const cellColors: Array<Array<ShiftType | null>> = [];
    const weeklyRowKinds: Array<'leader' | 'pool_header' | 'pool' | 'normal' | 'coverage'> = [];
    const memberRows: Array<Array<string | Record<string, unknown>>> = [];
    let weeklyPoolHeaderInserted = false;

    members.forEach((member, mIdx) => {
      const isLeader = isLeaderMember(member);
      const isPool = isPiscineroMember(member);
      if (isPool && !weeklyPoolHeaderInserted && mIdx > 0 && !isPiscineroMember(members[mIdx - 1])) {
        weeklyPoolHeaderInserted = true;
        weeklyRowKinds.push('pool_header');
        cellColors.push([]);
        memberRows.push([
          {
            content: 'SERVICIO PISCINA',
            colSpan: 9,
            styles: {
              halign: 'left',
              fillColor: [207, 250, 254],
              textColor: [21, 94, 117],
              fontStyle: 'bold',
              fontSize: 8.6,
              cellPadding: 1.8,
            },
          },
        ]);
      }

      weeklyRowKinds.push(isLeader ? 'leader' : isPool ? 'pool' : 'normal');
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
      const label = member.role ? `${member.name} (${member.role})` : member.name;
      memberRows.push([label, ...dayCells, `${workCount}/${member.maxWeeklyShifts || 5}`]);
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
    weeklyRowKinds.push('coverage');
    const body = memberRows.length > 0 ? [...memberRows, coverageRow] : [['Sin personal', '—', '—', '—', '—', '—', '—', '—', '0/0']];

    autoTable(pdfDoc, {
      startY: tableStartY,
      head,
      body: body as never,
      theme: 'grid',
      tableWidth: 277,
      margin: { left: 10, right: 10, bottom: 12 },
      rowPageBreak: 'avoid',
      styles: {
        fontSize: members.length >= 12 ? 9.2 : 10.4,
        cellPadding: members.length >= 12 ? 1.9 : 2.6,
        valign: 'middle',
        halign: 'center',
      },
      headStyles: { fillColor: [0, 99, 86], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9.6, halign: 'center' },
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
        if (data.section === 'body') {
          const kind = weeklyRowKinds[data.row.index] || 'normal';
          if (kind === 'pool_header' || kind === 'coverage') return;
          const isLeader = kind === 'leader';
          const isPool = kind === 'pool';
          if (isLeader && (data.column.index === 0 || data.column.index === 8)) {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.textColor = [120, 53, 15];
            data.cell.styles.fontStyle = 'bold';
          } else if (isPool && (data.column.index === 0 || data.column.index === 8)) {
            data.cell.styles.fillColor = [236, 254, 255];
            data.cell.styles.textColor = [14, 116, 144];
            data.cell.styles.fontStyle = data.column.index === 0 ? 'bolditalic' : 'bold';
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
            } else if (isPool) {
              data.cell.styles.fillColor = [240, 253, 255];
            }
          }
        }
      },
      didDrawCell: data => {
        if (data.section !== 'body') return;
        const kind = weeklyRowKinds[data.row.index] || 'normal';
        const { x, y, width, height } = data.cell;
        if (kind === 'leader') {
          pdfDoc.setDrawColor(197, 147, 22);
          pdfDoc.setLineWidth(0.35);
          pdfDoc.line(x, y, x + width, y);
          pdfDoc.line(x, y + height, x + width, y + height);
        } else if (kind === 'pool_header') {
          pdfDoc.setDrawColor(103, 232, 249);
          pdfDoc.setLineWidth(0.35);
          pdfDoc.line(x, y, x + width, y);
        }
      },
    });

    if (members.length > 0 && effShifts.length > 0) {
      const lastY = (pdfDoc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120;
      const remH = 197 - (lastY + 4.5);
      if (remH >= 20) {
        const incNight = effShifts.some(s => computeShiftNightHours(s) > 0 && !isAbsenceShift(s));
        pdfDoc.setFont('helvetica', 'bold');
        pdfDoc.setFontSize(9.5);
        pdfDoc.setTextColor(15, 23, 42);
        pdfDoc.text(`Desglose semanal por diminutivo · ${team.name}`, 10, lastY + 4.8);
        const sHead = ['Persona', ...effShifts.map(s => s.code), ...(incNight ? ['Noct.'] : []), 'Trab.'];
        const sBody = members.map(member => {
          const mEnts = ws.entries.filter(e => e.memberId === member.id);
          const counts = effShifts.map(s => mEnts.filter(e => e.shiftTypeId === s.id).length);
          const wTot = workShifts.reduce((a, s) => a + mEnts.filter(e => e.shiftTypeId === s.id).length, 0);
          const nTot = mEnts.reduce((a, e) => a + computeShiftNightHours(shiftById.get(e.shiftTypeId), member), 0);
          const label = member.role ? `${member.name} (${member.role})` : member.name;
          return [
            label,
            ...counts.map(c => (c > 0 ? String(c) : '—')),
            ...(incNight ? [nTot > 0 ? formatHoursLabel(nTot) : '—'] : []),
            `${wTot}/${member.maxWeeklyShifts || 5}`,
          ];
        });
        autoTable(pdfDoc, {
          startY: lastY + 6.8,
          head: [sHead],
          body: sBody,
          theme: 'grid',
          tableWidth: 277,
          margin: { left: 10, right: 10, bottom: 10 },
          styles: { fontSize: 8.4, cellPadding: 1.45, halign: 'center' },
          headStyles: { fillColor: [237, 243, 241], textColor: [0, 77, 67], fontStyle: 'bold', fontSize: 8.2 },
          columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
        });
      }
    }
  });

  applyHotelWatermarkAllPages(pdfDoc);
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

  drawHotelBrandHeader(pdfDoc, `${team.name.toUpperCase()} — CONTROL DE HORAS NOCTURNAS (22:00 - 06:00)`, {
    titleFontSize: 12.6,
    includeEmblem: true,
  });

  pdfDoc.setFont('helvetica', 'normal');
  pdfDoc.setFontSize(8.8);
  pdfDoc.setTextColor(71, 85, 105);
  pdfDoc.text(
    `Periodo: Del 01 al ${String(days.length).padStart(2, '0')} de ${monthLabel} · Turno Tarde (16-00h): 2 h/día · Noche: 6 h/día · Total departamento: ${formatHoursLabel(grandTotal)}`,
    10,
    19.2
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
  const nameW = 47;
  const empW = 19;
  const totW = 14;
  const dayW = Number(((277 - nameW - empW - totW) / dCount).toFixed(2));
  const colStyles: Record<number, Record<string, unknown>> = {
    0: { cellWidth: nameW, halign: 'left', fontStyle: 'bold', fillColor: [248, 250, 252], cellPadding: { top: 1.35, bottom: 1.35, left: 1.5, right: 1.2 } },
    1: { cellWidth: empW, halign: 'center' },
    2: { cellWidth: totW, halign: 'center', fontStyle: 'bold', fillColor: [237, 243, 241], textColor: [0, 77, 67] },
  };
  for (let i = 0; i < dCount; i++) {
    colStyles[3 + i] = { cellWidth: dayW, halign: 'center' };
  }

  autoTable(pdfDoc, {
    startY: 22.5,
    head,
    body,
    theme: 'grid',
    tableWidth: 277,
    margin: { left: 10, right: 10, bottom: 9 },
    rowPageBreak: 'avoid',
    styles: {
      fontSize: 7.7,
      cellPadding: { top: 1.35, bottom: 1.35, left: 0.3, right: 0.3 },
      valign: 'middle',
      halign: 'center',
    },
    headStyles: {
      fillColor: [0, 99, 86],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.0,
      cellPadding: { top: 1.1, bottom: 1.1, left: 0.25, right: 0.25 },
    },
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

  applyHotelWatermarkAllPages(pdfDoc);
  pdfDoc.save(`nocturnidad-${team.name.toLowerCase().replace(/\s+/g, '-')}-${monthLabel.toLowerCase().replace(/\s+/g, '-')}.pdf`);
}

export function exportAccountingPdf(params: {
  team: Team;
  year: number;
  ledgers: Array<{
    memberName: string;
    employeeNumber: string;
    apDate: string;
    observations?: string;
    rows: Array<{ label: string; months: string[]; sum: string; extra: string }>;
    netBalance: string;
    netFormula?: string;
  }>;
}) {
  const { team, year, ledgers } = params;
  const pdfDoc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  drawHotelBrandHeader(pdfDoc, `${team.name.toUpperCase()} — REGISTRO CONTABLE DE HORAS ${year}`, {
    titleFontSize: 12.6,
    includeEmblem: true,
  });

  let currentY = 18.5;
  const monthsShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  ledgers.forEach((item, idx) => {
    if (idx > 0 && currentY > 122) {
      pdfDoc.addPage('a4', 'landscape');
      drawHotelBrandHeader(pdfDoc, `${team.name.toUpperCase()} — REGISTRO CONTABLE DE HORAS ${year}`, {
        titleFontSize: 12.6,
        includeEmblem: true,
      });
      currentY = 18.5;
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
    body.push(['TOTAL', '', ...monthsShort.map(() => ''), item.netBalance, item.netFormula || '(H.Extras×1,75)-Disf.', '']);

    autoTable(pdfDoc, {
      startY: currentY,
      head,
      body,
      theme: 'grid',
      tableWidth: 277,
      margin: { left: 10, right: 10, bottom: 10 },
      rowPageBreak: 'avoid',
      styles: { fontSize: 8.0, cellPadding: 1.4, halign: 'center', valign: 'middle' },
      headStyles: { fillColor: [0, 99, 86], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.0 },
      columnStyles: {
        0: { cellWidth: 40, halign: 'left', fontStyle: 'bold', fillColor: [255, 255, 255] },
        1: { cellWidth: 11, fillColor: [124, 156, 150], textColor: [255, 255, 255], fontStyle: 'bold' },
        14: { cellWidth: 17, fontStyle: 'bold', fillColor: [246, 248, 247] },
        15: { cellWidth: 25, fontStyle: 'bold', fillColor: [246, 248, 247] },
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
        } else if (data.section === 'body' && data.column.index === 15) {
          const rawTxt = String(data.cell.text?.[0] || '').trim();
          if (rawTxt.startsWith('-')) {
            data.cell.styles.textColor = [190, 18, 60];
            data.cell.styles.fillColor = [255, 241, 242];
          }
        }
      },
    });

    const lastY = (pdfDoc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? currentY + 45;
    if (item.observations && item.observations.trim()) {
      pdfDoc.setFont('helvetica', 'italic');
      pdfDoc.setFontSize(7.2);
      pdfDoc.setTextColor(71, 85, 105);
      pdfDoc.text(`Obs.: ${item.observations.trim().slice(0, 160)}`, 10, lastY + 3.4);
      currentY = lastY + 7.5;
    } else {
      currentY = lastY + 6;
    }
  });

  applyHotelWatermarkAllPages(pdfDoc);
  pdfDoc.save(`contabilidad-horas-${team.name.toLowerCase().replace(/\s+/g, '-')}-${year}.pdf`);
}

export interface MemberSchedulePdfDay {
  iso: string;
  dayNumber: number;
  dayIndex: number; // 0=Lun .. 6=Dom
  dayShort: string;
  dayFull: string;
  inMonth: boolean;
  isWeekend: boolean;
  shift?: ShiftType;
  startTime?: string;
  endTime?: string;
  nightHours?: number;
  extraHours?: number;
  note?: string;
  isDraft?: boolean;
}

export function exportMemberSchedulePdf(params: {
  team: Team;
  member: TeamMember;
  period: 'mes' | 'semana';
  periodLabel: string;
  days: MemberSchedulePdfDay[];
  summary: {
    worked: number;
    rest: number;
    absences: number;
    nightHours: number;
    extraHours: number;
  };
}) {
  const { team, member, period, periodLabel, days, summary } = params;
  const pdfDoc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const marginX = 12;
  const contentW = pageW - marginX * 2;

  // Watermark first (underneath tables/text) or translucent after; draw before for crisp printing on white paper
  try {
    const wmW = 104;
    const wmH = Number(((wmW * 691) / 555).toFixed(2));
    const wx = (pageW - wmW) / 2;
    const wy = (297 - wmH) / 2 + 10;
    pdfDoc.addImage(HOTEL_LOGO_WATERMARK_PNG, 'PNG', wx, wy, wmW, wmH, undefined, 'FAST');
  } catch {
    // ignore watermark errors
  }

  // Brand header (portrait A4 width)
  const hasBrandFont = registerHotelBrandFont(pdfDoc);
  const brandFont = hasBrandFont ? 'Marcellus' : 'helvetica';
  const brandStyle = hasBrandFont ? 'normal' : 'bold';

  const hotelName = 'Hotel Hacienda del Mar';
  const brandSuffix = '  ·  Meliá Collection';

  pdfDoc.setFont(brandFont, brandStyle);
  pdfDoc.setFontSize(12);
  pdfDoc.setTextColor(0, 99, 86);
  pdfDoc.text(hotelName, marginX, 11.5);
  const hotelNameW = pdfDoc.getTextWidth(hotelName);

  pdfDoc.setFont(brandFont, brandStyle);
  pdfDoc.setFontSize(9.5);
  pdfDoc.setTextColor(148, 104, 0);
  pdfDoc.text(brandSuffix, marginX + hotelNameW, 11.5);

  pdfDoc.setFont('helvetica', 'bold');
  pdfDoc.setFontSize(14);
  pdfDoc.setTextColor(0, 99, 86);
  pdfDoc.text(`Turnos de ${member.name}`, marginX, 19);

  pdfDoc.setFont('helvetica', 'normal');
  pdfDoc.setFontSize(9.2);
  pdfDoc.setTextColor(71, 85, 105);
  const subtitleParts = [
    member.role || team.name,
    team.name,
    period === 'mes' ? `Mes: ${periodLabel}` : `Semana: ${periodLabel}`,
  ].filter(Boolean);
  pdfDoc.text(subtitleParts.join('  ·  '), marginX, 24.5);

  try {
    pdfDoc.addImage(HOTEL_EMBLEM_HEADER_PNG, 'PNG', pageW - marginX - 14.5, 6.5, 14.5, 13, undefined, 'FAST');
  } catch {
    // ignore emblem errors
  }

  pdfDoc.setDrawColor(197, 147, 22);
  pdfDoc.setLineWidth(0.6);
  pdfDoc.line(marginX, 27.5, pageW - marginX, 27.5);

  // Summary KPI cards
  const kpis = [
    { label: 'Días trabajados', value: String(summary.worked), color: [0, 99, 86] as [number, number, number] },
    { label: 'Días libres', value: String(summary.rest), color: [51, 65, 85] as [number, number, number] },
    { label: 'Vac. / Ausencias', value: String(summary.absences), color: [109, 40, 217] as [number, number, number] },
    {
      label: 'Horas nocturnas',
      value: summary.nightHours > 0 ? formatHoursLabel(summary.nightHours) : '0 h',
      color: [0, 77, 67] as [number, number, number],
    },
  ];
  const gap = 3;
  const cardW = (contentW - gap * (kpis.length - 1)) / kpis.length;
  const cardY = 32;
  const cardH = 15;
  kpis.forEach((k, idx) => {
    const x = marginX + idx * (cardW + gap);
    pdfDoc.setFillColor(246, 248, 247);
    pdfDoc.setDrawColor(203, 213, 225);
    pdfDoc.setLineWidth(0.25);
    pdfDoc.roundedRect(x, cardY, cardW, cardH, 2, 2, 'FD');

    pdfDoc.setFont('helvetica', 'normal');
    pdfDoc.setFontSize(7.5);
    pdfDoc.setTextColor(100, 116, 139);
    pdfDoc.text(k.label, x + cardW / 2, cardY + 5.3, { align: 'center' });

    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(12);
    pdfDoc.setTextColor(k.color[0], k.color[1], k.color[2]);
    pdfDoc.text(k.value, x + cardW / 2, cardY + 11.7, { align: 'center' });
  });

  const usedShiftsMap = new Map<string, { shift: ShiftType; count: number }>();
  days.forEach(d => {
    if (d.inMonth && d.shift) {
      const prev = usedShiftsMap.get(d.shift.id);
      if (prev) prev.count += 1;
      else usedShiftsMap.set(d.shift.id, { shift: d.shift, count: 1 });
    }
  });

  let afterTableY = 54;

  if (period === 'mes') {
    const inMonthDays = days.filter(d => d.inMonth);
    const leadingBlanks = inMonthDays.length > 0 ? inMonthDays[0].dayIndex : 0;
    const cells: Array<MemberSchedulePdfDay | null> = [
      ...Array.from({ length: leadingBlanks }, () => null),
      ...inMonthDays,
    ];
    while (cells.length % 7 !== 0) cells.push(null);

    const weeks: Array<Array<MemberSchedulePdfDay | null>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }

    const colW = contentW / 7;
    const body = weeks.map(week =>
      week.map(item => {
        if (!item) return '';
        const headLine = String(item.dayNumber);
        if (!item.shift) return `${headLine}\n—`;
        const isAbs = isAbsenceShift(item.shift);
        const sTime = item.startTime || item.shift.startTime || '';
        const eTime = item.endTime || item.shift.endTime || '';
        const compactHours =
          !isAbs && sTime && eTime
            ? sTime.endsWith(':00') && eTime.endsWith(':00')
              ? `${sTime.slice(0, 2)}–${eTime.slice(0, 2)}`
              : `${sTime.slice(0, 5)}–${eTime.slice(0, 5)}`
            : '';
        const lines = [headLine, item.shift.code];
        if (compactHours) lines.push(compactHours);
        if (item.extraHours && item.extraHours > 0) lines.push(`+${item.extraHours}h`);
        return lines.join('\n');
      })
    );

    autoTable(pdfDoc, {
      startY: 52,
      margin: { left: marginX, right: marginX },
      head: [['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']],
      body,
      theme: 'grid',
      styles: {
        fontSize: 8.6,
        cellPadding: 2.2,
        halign: 'center',
        valign: 'middle',
        minCellHeight: 22,
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [0, 99, 86],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        minCellHeight: 8.5,
      },
      columnStyles: {
        0: { cellWidth: colW },
        1: { cellWidth: colW },
        2: { cellWidth: colW },
        3: { cellWidth: colW },
        4: { cellWidth: colW },
        5: { cellWidth: colW },
        6: { cellWidth: colW },
      },
      didParseCell: data => {
        if (data.section === 'body') {
          const item = weeks[data.row.index]?.[data.column.index];
          if (!item) {
            data.cell.styles.fillColor = [248, 250, 252];
            return;
          }
          if (item.shift) {
            const vis = getShiftVisualStyle(item.shift);
            data.cell.styles.fillColor = hexToRgbArr(vis.bg);
            data.cell.styles.textColor = hexToRgbArr(vis.text);
            data.cell.styles.fontStyle = 'bold';
          } else if (item.isWeekend) {
            data.cell.styles.fillColor = [241, 245, 249];
            data.cell.styles.textColor = [148, 163, 184];
          }
        }
      },
    });

    afterTableY =
      ((pdfDoc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 180) + 7;
  } else {
    const body = days.map(item => {
      const dateStr = `${item.iso.slice(8, 10)}/${item.iso.slice(5, 7)}/${item.iso.slice(0, 4)}`;
      if (!item.shift) {
        return [item.dayFull, dateStr, '—', 'Sin asignar', '', item.note || ''];
      }
      const isAbs = isAbsenceShift(item.shift);
      const horario = isAbs
        ? '—'
        : `${item.startTime || item.shift.startTime}–${item.endTime || item.shift.endTime}`;
      const noteParts: string[] = [];
      if (item.extraHours && item.extraHours > 0) noteParts.push(`+${item.extraHours}h extra`);
      if (item.note) noteParts.push(item.note);
      return [item.dayFull, dateStr, item.shift.code, item.shift.name, horario, noteParts.join(' · ')];
    });

    autoTable(pdfDoc, {
      startY: 53,
      margin: { left: marginX, right: marginX },
      head: [['Día', 'Fecha', 'Código', 'Turno / Estado', 'Horario', 'Notas']],
      body,
      theme: 'grid',
      styles: {
        fontSize: 9.5,
        cellPadding: 3.2,
        valign: 'middle',
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: [0, 99, 86],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9.2,
      },
      columnStyles: {
        0: { cellWidth: 26, fontStyle: 'bold' },
        1: { cellWidth: 24, halign: 'center' },
        2: { cellWidth: 19, halign: 'center', fontStyle: 'bold' },
        3: { cellWidth: 50 },
        4: { cellWidth: 28, halign: 'center' },
        5: { cellWidth: contentW - 147 },
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 2) {
          const item = days[data.row.index];
          if (item?.shift) {
            const vis = getShiftVisualStyle(item.shift);
            data.cell.styles.fillColor = hexToRgbArr(vis.bg);
            data.cell.styles.textColor = hexToRgbArr(vis.text);
          }
        }
      },
    });

    afterTableY =
      ((pdfDoc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 140) + 8;
  }

  // Legend / breakdown table
  const usedList = Array.from(usedShiftsMap.values()).sort(
    (a, b) => (a.shift.sortOrder || 0) - (b.shift.sortOrder || 0)
  );
  if (usedList.length > 0 && afterTableY < 252) {
    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(9.5);
    pdfDoc.setTextColor(0, 77, 67);
    pdfDoc.text('Resumen por turno / estado', marginX, afterTableY);

    autoTable(pdfDoc, {
      startY: afterTableY + 2.5,
      margin: { left: marginX, right: marginX },
      head: [['Código', 'Descripción', 'Horario', 'Días']],
      body: usedList.map(u => [
        u.shift.code,
        u.shift.name,
        isAbsenceShift(u.shift) ? '—' : `${u.shift.startTime}–${u.shift.endTime}`,
        String(u.count),
      ]),
      theme: 'grid',
      styles: { fontSize: 8.2, cellPadding: 2, valign: 'middle' },
      headStyles: { fillColor: [237, 243, 241], textColor: [0, 77, 67], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: contentW - 72 },
        2: { cellWidth: 32, halign: 'center' },
        3: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 0) {
          const item = usedList[data.row.index];
          if (item?.shift) {
            const vis = getShiftVisualStyle(item.shift);
            data.cell.styles.fillColor = hexToRgbArr(vis.bg);
            data.cell.styles.textColor = hexToRgbArr(vis.text);
          }
        }
      },
    });
  }

  // Footer
  const genDate = new Date().toLocaleDateString('es-ES');
  pdfDoc.setFont('helvetica', 'normal');
  pdfDoc.setFontSize(7.5);
  pdfDoc.setTextColor(100, 116, 139);
  pdfDoc.text(
    `Documento individual de turnos · Hotel Hacienda del Mar · Emitido el ${genDate}`,
    pageW / 2,
    289,
    { align: 'center' }
  );

  const safeMember = member.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const safePeriod = periodLabel
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  pdfDoc.save(`turnos-${safeMember || 'persona'}-${safePeriod || period}.pdf`);
}


