import {
  PublicTechDayCell,
  PublicTechMemberLite,
  PublicTechTeamMonth,
  ScheduleEntry,
  Team,
  TeamWorkspace,
} from '../types';
import {
  addDays,
  applyOverrides,
  computeShiftNightHours,
  getShiftVisualStyle,
  isAbsenceShift,
  isPiscineroMember,
  sortTeamMembers,
} from './dateAndShift';

export const PUBLIC_TECH_TOKEN_REGEX = /^[a-zA-Z0-9_\-]{32,96}$/;
export const MONTH_KEY_REGEX = /^[0-9]{4}-[0-1][0-9]$/;

export function generatePublicTechToken(): string {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isValidPublicTechTokenClient(token: string | null | undefined): token is string {
  return typeof token === 'string' && PUBLIC_TECH_TOKEN_REGEX.test(token);
}

export function getPublicTechTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('t')?.trim();
    if (isValidPublicTechTokenClient(fromQuery)) return fromQuery;

    if (window.location.hash) {
      const cleanHash = window.location.hash.replace(/^#/, '');
      const hashParams = new URLSearchParams(cleanHash.includes('=') ? cleanHash : '');
      const fromHash = hashParams.get('t')?.trim();
      if (isValidPublicTechTokenClient(fromHash)) return fromHash;
    }
  } catch {
    return null;
  }
  return null;
}

export function clearPublicTechTokenFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('t');
    if (url.hash && url.hash.includes('t=')) {
      url.hash = '';
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}

export function buildPublicTechLinkUrl(token: string): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}?t=${encodeURIComponent(token)}`;
}

export function buildWhatsAppShareUrl(url: string, label: string): string {
  const cleanLabel = label.trim() || 'tu cuadrante';
  const text = `Hola, aquí tienes el enlace para consultar ${cleanLabel} (TurnosPro · Hacienda del Mar). No necesitas cuenta de Google:\n${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildPublicTechSnapshots(params: {
  teams: Team[];
  workspaces: Record<string, TeamWorkspace>;
  publishedEntriesByTeamWeek: Record<string, Record<string, ScheduleEntry[]>>;
  linkedMemberId: string;
}): {
  availableMonths: string[];
  months: Record<string, Record<string, PublicTechTeamMonth>>;
} {
  const { teams, workspaces, publishedEntriesByTeamWeek, linkedMemberId } = params;
  const months: Record<string, Record<string, PublicTechTeamMonth>> = {};

  teams.forEach(team => {
    const ws = workspaces[team.id];
    if (!ws) return;
    const publishedSchedules = (ws.schedules || []).filter(s => s.status === 'published');
    if (publishedSchedules.length === 0) return;

    const allActiveMembers = sortTeamMembers((ws.teamMembers || []).filter(m => m.active));
    const filteredMembers = linkedMemberId
      ? allActiveMembers.filter(m => m.id === linkedMemberId)
      : allActiveMembers;
    if (filteredMembers.length === 0) return;

    const allowedMemberSet = new Set(filteredMembers.map(m => m.id));
    const memberById = new Map(filteredMembers.map(m => [m.id, m]));
    const teamWeeks = publishedEntriesByTeamWeek[team.id] || {};

    publishedSchedules.forEach(sched => {
      const entries = teamWeeks[sched.id] || [];
      if (entries.length === 0) return;

      const effectiveShifts = applyOverrides(ws.shiftTypes || [], sched.shiftOverrides);
      const shiftMap = new Map(effectiveShifts.map(s => [s.id, s]));

      entries.forEach(entry => {
        if (!allowedMemberSet.has(entry.memberId)) return;
        const sh = shiftMap.get(entry.shiftTypeId);
        if (!sh) return;
        const dayIdx = Number(entry.dayIndex);
        if (dayIdx < 0 || dayIdx > 6) return;

        const iso = addDays(sched.weekStart, dayIdx);
        const monthKey = iso.slice(0, 7);
        if (!MONTH_KEY_REGEX.test(monthKey)) return;

        if (!months[monthKey]) months[monthKey] = {};
        if (!months[monthKey][team.id]) {
          const liteMembers: PublicTechMemberLite[] = filteredMembers.map(m => ({
            id: m.id,
            name: String(m.name || '').slice(0, 80),
            role: String(m.role || '').slice(0, 60),
          }));
          months[monthKey][team.id] = {
            name: String(team.name || '').slice(0, 80),
            members: liteMembers,
            days: {},
          };
        }

        const teamMonth = months[monthKey][team.id];
        if (!teamMonth.days[iso]) teamMonth.days[iso] = {};

        const entryMember = memberById.get(entry.memberId);
        const isMisassignedSsttTarde = Boolean(
          entryMember && !isPiscineroMember(entryMember) && sh.id === 'turno_piscina_t'
        );
        const isAbs = isAbsenceShift(sh);
        const nightHrs = isAbs ? 0 : computeShiftNightHours(sh, entryMember);
        const visualStyle = getShiftVisualStyle(sh);
        const cell: PublicTechDayCell = {
          c: String(sh.code || '').slice(0, 10),
          s: isMisassignedSsttTarde ? '16:00' : String(sh.startTime || '00:00').slice(0, 5),
          e: isMisassignedSsttTarde ? '00:00' : String(sh.endTime || '00:00').slice(0, 5),
          col: String(visualStyle.bg || sh.color || '#006356').slice(0, 16),
          a: isAbs,
        };
        if (nightHrs > 0) {
          cell.n = Math.round(nightHrs * 100) / 100;
        }
        const trimmedNote = typeof entry.note === 'string' ? entry.note.trim().slice(0, 120) : '';
        if (trimmedNote) {
          cell.nt = trimmedNote;
        }

        teamMonth.days[iso][entry.memberId] = cell;
      });
    });
  });

  const availableMonths = Object.keys(months)
    .filter(m => Object.keys(months[m]).length > 0)
    .sort()
    .slice(-36);

  const trimmedMonths: Record<string, Record<string, PublicTechTeamMonth>> = {};
  availableMonths.forEach(m => {
    trimmedMonths[m] = months[m];
  });

  return { availableMonths, months: trimmedMonths };
}
