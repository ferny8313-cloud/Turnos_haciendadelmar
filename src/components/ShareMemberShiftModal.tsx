import React, { useMemo, useState } from 'react';
import {
  PublicTechLink,
  ScheduleEntry,
  Team,
  TeamWorkspace,
} from '../types';
import {
  addDays,
  applyOverrides,
  computeShiftNightHours,
  DAYS,
  formatHoursLabel,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscineroMember,
  MonthWeekRow,
  normalizeCodeKey,
  sortTeamMembers,
} from '../utils/dateAndShift';
import {
  exportMemberSchedulePdf,
  MemberSchedulePdfDay,
} from '../utils/pdfExport';
import {
  buildPublicTechLinkUrl,
  buildWhatsAppShareUrl,
} from '../utils/publicTechLinks';

interface ShareMemberShiftModalProps {
  team: Team;
  ws: TeamWorkspace;
  initialMemberId: string;
  initialPeriod?: 'mes' | 'semana';
  weekStart: string;
  weekId: string;
  weekLabel: string;
  monthLabel: string;
  monthRows: MonthWeekRow[];
  teamMonthEntries: Record<string, ScheduleEntry[]>;
  publicLinks: PublicTechLink[];
  canManageLinks: boolean;
  onCreatePublicLink?: (params: {
    label: string;
    linkedMemberId: string;
  }) => Promise<PublicTechLink>;
  onClose: () => void;
}

export const ShareMemberShiftModal: React.FC<ShareMemberShiftModalProps> = ({
  team,
  ws,
  initialMemberId,
  initialPeriod = 'mes',
  weekStart,
  weekId,
  weekLabel,
  monthLabel,
  monthRows,
  teamMonthEntries,
  publicLinks,
  canManageLinks,
  onCreatePublicLink,
  onClose,
}) => {
  const activeMembers = useMemo(
    () => sortTeamMembers((ws.teamMembers || []).filter(m => m.active)),
    [ws.teamMembers]
  );

  const [memberId, setMemberId] = useState(
    initialMemberId || activeMembers[0]?.id || ''
  );
  const [period, setPeriod] = useState<'mes' | 'semana'>(initialPeriod);
  const [copiedText, setCopiedText] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkSuccess, setLinkSuccess] = useState<string | null>(null);

  const member =
    activeMembers.find(m => m.id === memberId) || activeMembers[0] || null;

  const schedByWeekId = useMemo(
    () => new Map((ws.schedules || []).map(s => [s.id, s])),
    [ws.schedules]
  );

  const baseActiveShifts = useMemo(
    () =>
      (ws.shiftTypes || [])
        .filter(s => s.active)
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    [ws.shiftTypes]
  );

  const { days, summary, hasDraftDays } = useMemo(() => {
    const list: MemberSchedulePdfDay[] = [];
    let worked = 0;
    let rest = 0;
    let absences = 0;
    let nightHours = 0;
    let extraHours = 0;
    let draftFound = false;

    if (!member) {
      return {
        days: list,
        summary: { worked, rest, absences, nightHours, extraHours },
        hasDraftDays: false,
      };
    }

    const pushDay = (
      iso: string,
      dayIndex: number,
      dayNumber: number,
      inMonth: boolean,
      wId: string,
      wEntries: ScheduleEntry[]
    ) => {
      const sched = schedByWeekId.get(wId);
      const isDraft = sched?.status !== 'published';
      if (inMonth && isDraft) draftFound = true;
      const effShifts = applyOverrides(baseActiveShifts, sched?.shiftOverrides);
      const shiftMap = new Map(effShifts.map(s => [s.id, s]));
      const entry = wEntries.find(
        e => e.memberId === member.id && Number(e.dayIndex) === dayIndex
      );
      const sh = entry ? shiftMap.get(entry.shiftTypeId) : undefined;
      const isMisassignedSsttTarde = Boolean(
        sh && !isPiscineroMember(member) && sh.id === 'turno_piscina_t'
      );
      const startTime = sh
        ? isMisassignedSsttTarde
          ? '16:00'
          : sh.startTime
        : undefined;
      const endTime = sh
        ? isMisassignedSsttTarde
          ? '00:00'
          : sh.endTime
        : undefined;
      const nh =
        sh && !isAbsenceShift(sh)
          ? computeShiftNightHours(
              isMisassignedSsttTarde
                ? { ...sh, startTime: '16:00', endTime: '00:00' }
                : sh,
              member
            )
          : 0;
      const eh = entry?.extraHours ? Number(entry.extraHours) : 0;

      if (inMonth && sh) {
        if (eh > 0) extraHours += eh;
        if (isAbsenceShift(sh)) {
          const code = normalizeCodeKey(sh.code);
          if (
            sh.id === 'estado_libre' ||
            sh.id === 'estado_festivo' ||
            code === 'D' ||
            code === 'DL' ||
            code === 'L' ||
            code === 'F'
          ) {
            rest += 1;
          } else {
            absences += 1;
          }
        } else {
          worked += 1;
          nightHours += nh;
        }
      }

      list.push({
        iso,
        dayNumber,
        dayIndex,
        dayShort: DAYS[dayIndex].short,
        dayFull: DAYS[dayIndex].full,
        inMonth,
        isWeekend: dayIndex >= 5,
        shift: sh,
        startTime,
        endTime,
        nightHours: nh,
        extraHours: eh,
        note: entry?.note?.trim() || undefined,
        isDraft,
      });
    };

    if (period === 'semana') {
      const wEntries = ws.entries || [];
      for (let d = 0; d < 7; d++) {
        const iso = addDays(weekStart, d);
        pushDay(iso, d, Number(iso.slice(8, 10)), true, weekId, wEntries);
      }
    } else {
      monthRows.forEach(row => {
        const wEntries = teamMonthEntries[row.weekId] || [];
        row.dates.forEach(d => {
          pushDay(
            d.iso,
            d.dayIndex,
            d.dayNumber,
            d.inMonth,
            row.weekId,
            wEntries
          );
        });
      });
    }

    return {
      days: list,
      summary: {
        worked,
        rest,
        absences,
        nightHours: Math.round(nightHours * 100) / 100,
        extraHours: Math.round(extraHours * 100) / 100,
      },
      hasDraftDays: draftFound,
    };
  }, [
    member,
    period,
    weekStart,
    weekId,
    monthRows,
    teamMonthEntries,
    ws.entries,
    schedByWeekId,
    baseActiveShifts,
  ]);

  const periodLabel = period === 'mes' ? monthLabel : weekLabel;

  const shareText = useMemo(() => {
    if (!member) return '';
    const lines: string[] = [
      `*Turnos de ${member.name}* · ${periodLabel}`,
      `Hotel Hacienda del Mar · ${team.name}`,
      '',
    ];
    days
      .filter(d => d.inMonth)
      .forEach(d => {
        const dd = String(d.dayNumber).padStart(2, '0');
        const label = `${d.dayShort} ${dd}`;
        if (!d.shift) {
          lines.push(`${label}: Sin asignar`);
          return;
        }
        const isAbs = isAbsenceShift(d.shift);
        const timePart =
          !isAbs && d.startTime && d.endTime
            ? ` (${d.startTime}–${d.endTime})`
            : ` (${d.shift.name})`;
        const extraPart =
          d.extraHours && d.extraHours > 0 ? ` · +${d.extraHours}h extra` : '';
        const notePart = d.note ? ` · ${d.note}` : '';
        lines.push(`${label}: *${d.shift.code}*${timePart}${extraPart}${notePart}`);
      });

    lines.push('');
    const summaryParts = [
      `${summary.worked} trab.`,
      `${summary.rest} libres`,
    ];
    if (summary.absences > 0) summaryParts.push(`${summary.absences} vac./aus.`);
    if (summary.nightHours > 0) {
      summaryParts.push(`${formatHoursLabel(summary.nightHours)} noct.`);
    }
    if (summary.extraHours > 0) {
      summaryParts.push(`+${formatHoursLabel(summary.extraHours)} extra`);
    }
    lines.push(`Resumen: ${summaryParts.join(' · ')}`);
    return lines.join('\n');
  }, [member, periodLabel, team.name, days, summary]);

  const whatsAppTextUrl = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(shareText)}`,
    [shareText]
  );

  const personalLink = useMemo(() => {
    if (!member) return null;
    return (
      publicLinks.find(lk => lk.active && lk.linkedMemberId === member.id) ||
      null
    );
  }, [publicLinks, member]);

  const personalLinkUrl = personalLink
    ? buildPublicTechLinkUrl(personalLink.id)
    : '';

  const copyToClipboard = async (text: string, type: 'text' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'text') {
        setCopiedText(true);
        setTimeout(() => setCopiedText(false), 2200);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2200);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCreatePersonalLink = async () => {
    if (!member || !onCreatePublicLink) return;
    setCreatingLink(true);
    setLinkError(null);
    setLinkSuccess(null);
    try {
      const created = await onCreatePublicLink({
        label: `Turnos · ${member.name}`,
        linkedMemberId: member.id,
      });
      const url = buildPublicTechLinkUrl(created.id);
      if (url) {
        try {
          await navigator.clipboard.writeText(url);
          setCopiedLink(true);
          setTimeout(() => setCopiedLink(false), 2500);
          setLinkSuccess('Enlace personal creado y copiado.');
        } catch {
          setLinkSuccess('Enlace personal creado.');
        }
      }
    } catch (err) {
      setLinkError(
        err instanceof Error
          ? err.message
          : 'No se pudo crear el enlace personal.'
      );
    } finally {
      setCreatingLink(false);
    }
  };

  if (!member) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl border border-[#d8e1de] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold leading-tight truncate">
              Compartir turno · {member.name}
            </h3>
            <p className="text-xs text-emerald-100/90 mt-0.5 truncate">
              {member.role || team.name} · Envía su cuadrante por WhatsApp, PDF o enlace personal
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/85 hover:text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Worker & Period selector */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {activeMembers.length > 1 && (
              <select
                value={member.id}
                onChange={e => {
                  setMemberId(e.target.value);
                  setLinkError(null);
                  setLinkSuccess(null);
                }}
                className="flex-1 min-w-[180px] border border-slate-300 rounded-lg px-3 py-2 bg-white text-xs font-semibold text-slate-800"
              >
                {activeMembers.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1 p-1 bg-[#edf3f1] border border-[#d8e1de] rounded-lg">
              <button
                type="button"
                onClick={() => setPeriod('mes')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  period === 'mes'
                    ? 'bg-[#006356] text-white'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                Mes ({monthLabel})
              </button>
              <button
                type="button"
                onClick={() => setPeriod('semana')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  period === 'semana'
                    ? 'bg-[#006356] text-white'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                Semana actual
              </button>
            </div>
          </div>

          {/* Quick summary strip */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] py-2 px-1">
              <div className="text-[10px] text-slate-500">Trabajados</div>
              <div className="text-sm font-bold font-mono-tabular text-[#006356]">
                {summary.worked}
              </div>
            </div>
            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] py-2 px-1">
              <div className="text-[10px] text-slate-500">Libres</div>
              <div className="text-sm font-bold font-mono-tabular text-slate-800">
                {summary.rest}
              </div>
            </div>
            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] py-2 px-1">
              <div className="text-[10px] text-slate-500">Vac./Aus.</div>
              <div className="text-sm font-bold font-mono-tabular text-purple-700">
                {summary.absences}
              </div>
            </div>
            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] py-2 px-1">
              <div className="text-[10px] text-slate-500">Nocturnas</div>
              <div className="text-sm font-bold font-mono-tabular text-[#004d43]">
                {summary.nightHours > 0 ? formatHoursLabel(summary.nightHours) : '0 h'}
              </div>
            </div>
          </div>

          {/* Instant WhatsApp / Text / PDF */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-900">
                Envío directo ({periodLabel})
              </div>
              {hasDraftDays && (
                <span className="text-[10.5px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                  Incluye días en borrador
                </span>
              )}
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 max-h-40 overflow-y-auto">
              <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-700">
                {shareText}
              </pre>
            </div>

            {/* Compact colored shift chips preview for quick visual verification */}
            <div className="flex flex-wrap gap-1 max-h-14 overflow-y-auto">
              {days
                .filter(d => d.inMonth)
                .map(d => {
                  const vis = d.shift ? getShiftVisualStyle(d.shift) : null;
                  return (
                    <span
                      key={d.iso}
                      title={`${d.dayFull} ${d.dayNumber}: ${d.shift ? d.shift.name : 'Sin asignar'}`}
                      className="px-1.5 py-0.5 rounded border text-[10px] font-mono-tabular font-bold"
                      style={
                        vis
                          ? {
                              backgroundColor: vis.bg,
                              borderColor: vis.border,
                              color: vis.text,
                            }
                          : {
                              backgroundColor: '#f8fafc',
                              borderColor: '#e2e8f0',
                              color: '#94a3b8',
                            }
                      }
                    >
                      {d.dayNumber}:{d.shift?.code || '–'}
                    </span>
                  );
                })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <a
                href={whatsAppTextUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white font-bold text-center transition-colors"
              >
                WhatsApp
              </a>
              <button
                type="button"
                onClick={() => copyToClipboard(shareText, 'text')}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer"
              >
                {copiedText ? '¡Texto copiado!' : 'Copiar texto'}
              </button>
              <button
                type="button"
                onClick={() =>
                  exportMemberSchedulePdf({
                    team,
                    member,
                    period,
                    periodLabel,
                    days,
                    summary,
                  })
                }
                className="px-3 py-2 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer"
              >
                Descargar PDF
              </button>
            </div>
          </div>

          {/* Personal public link (no Google account required) */}
          <div className="rounded-xl border border-[#006356]/25 bg-[#edf3f1]/60 p-3.5 space-y-2.5">
            <div className="font-bold text-[#004d43]">
              Enlace personal (sin cuenta de Google)
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Ideal si {member.name} quiere consultar siempre sus propios turnos desde el móvil.
              Solo muestra semanas marcadas como <strong>Publicadas</strong> (nunca nº de empleado, vacaciones ni contabilidad).
            </p>

            {personalLink ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 bg-white border border-[#006356]/25 rounded-lg px-2.5 py-2">
                  <span className="text-[11px] font-mono-tabular text-slate-700 truncate flex-1">
                    {personalLinkUrl}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyToClipboard(personalLinkUrl, 'link')}
                    className="px-3 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer"
                  >
                    {copiedLink ? '¡Enlace copiado!' : 'Copiar enlace'}
                  </button>
                  <a
                    href={buildWhatsAppShareUrl(
                      personalLinkUrl,
                      `tus turnos (${member.name})`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white font-semibold"
                  >
                    Enviar enlace por WhatsApp
                  </a>
                </div>
              </div>
            ) : canManageLinks && onCreatePublicLink ? (
              <button
                type="button"
                disabled={creatingLink}
                onClick={handleCreatePersonalLink}
                className="px-3.5 py-2 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                {creatingLink
                  ? 'Creando enlace...'
                  : `Crear enlace personal para ${member.name}`}
              </button>
            ) : (
              <div className="text-[11px] text-slate-500">
                No hay un enlace personal activo todavía para {member.name}.
              </div>
            )}

            {hasDraftDays && (
              <div className="text-[10.5px] text-amber-800">
                Nota: hay semanas sin publicar en {periodLabel}. Para compartirlas ya mismo usa <strong>WhatsApp</strong> o <strong>Descargar PDF</strong> arriba.
              </div>
            )}
            {linkError && (
              <div className="text-[11px] text-rose-700 font-medium">
                {linkError}
              </div>
            )}
            {linkSuccess && (
              <div className="text-[11px] text-[#006356] font-semibold">
                {linkSuccess}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
