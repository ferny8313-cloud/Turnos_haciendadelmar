export interface HolidayItem {
  date: string; // YYYY-MM-DD
  name: string;
  local?: boolean;
}

/**
 * Official 14 public holidays for Estepona (Málaga, Andalucía) based on BOJA
 * (Decreto 101/2025 for 2026 and Decreto 84/2026 for 2027) plus local holidays.
 */
const ESTEPONA_HOLIDAYS_BY_YEAR: Record<number, HolidayItem[]> = {
  2026: [
    { date: '2026-01-01', name: 'Año Nuevo' },
    { date: '2026-01-06', name: 'Epifanía del Señor (Reyes)' },
    { date: '2026-02-28', name: 'Día de Andalucía' },
    { date: '2026-04-02', name: 'Jueves Santo' },
    { date: '2026-04-03', name: 'Viernes Santo' },
    { date: '2026-05-01', name: 'Fiesta del Trabajo' },
    { date: '2026-05-15', name: 'San Isidro Labrador (local)', local: true },
    { date: '2026-07-16', name: 'Virgen del Carmen (local)', local: true },
    { date: '2026-08-15', name: 'Asunción de la Virgen' },
    { date: '2026-10-12', name: 'Fiesta Nacional de España' },
    { date: '2026-11-02', name: 'Todos los Santos (traslado lunes)' },
    { date: '2026-12-07', name: 'Día de la Constitución (traslado lunes)' },
    { date: '2026-12-08', name: 'Inmaculada Concepción' },
    { date: '2026-12-25', name: 'Navidad' },
  ],
  2027: [
    { date: '2027-01-01', name: 'Año Nuevo' },
    { date: '2027-01-06', name: 'Epifanía del Señor (Reyes)' },
    { date: '2027-03-01', name: 'Día de Andalucía (traslado lunes)' },
    { date: '2027-03-25', name: 'Jueves Santo' },
    { date: '2027-03-26', name: 'Viernes Santo' },
    { date: '2027-05-01', name: 'Fiesta del Trabajo' },
    { date: '2027-05-15', name: 'San Isidro Labrador (local)', local: true },
    { date: '2027-07-16', name: 'Virgen del Carmen (local)', local: true },
    { date: '2027-08-16', name: 'Asunción de la Virgen (traslado lunes)' },
    { date: '2027-10-12', name: 'Fiesta Nacional de España' },
    { date: '2027-11-01', name: 'Todos los Santos' },
    { date: '2027-12-06', name: 'Día de la Constitución' },
    { date: '2027-12-08', name: 'Inmaculada Concepción' },
    { date: '2027-12-25', name: 'Navidad' },
  ],
};

function computeEasterSunday(year: number): Date {
  // Anonymous Gregorian algorithm
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getDefaultHolidaysForYear(year: number): HolidayItem[] {
  const known = ESTEPONA_HOLIDAYS_BY_YEAR[year];
  if (known) return known.map(h => ({ ...h }));

  const easter = computeEasterSunday(year);
  const maundyThursday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 3);
  const goodFriday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);

  const shiftIfSunday = (mm: number, dd: number, label: string): HolidayItem => {
    const dt = new Date(year, mm - 1, dd);
    if (dt.getDay() === 0) {
      dt.setDate(dt.getDate() + 1);
      return { date: toIso(dt), name: `${label} (traslado lunes)` };
    }
    return { date: toIso(dt), name: label };
  };

  return [
    { date: `${year}-01-01`, name: 'Año Nuevo' },
    { date: `${year}-01-06`, name: 'Epifanía del Señor (Reyes)' },
    shiftIfSunday(2, 28, 'Día de Andalucía'),
    { date: toIso(maundyThursday), name: 'Jueves Santo' },
    { date: toIso(goodFriday), name: 'Viernes Santo' },
    { date: `${year}-05-01`, name: 'Fiesta del Trabajo' },
    { date: `${year}-05-15`, name: 'San Isidro Labrador (local)', local: true },
    { date: `${year}-07-16`, name: 'Virgen del Carmen (local)', local: true },
    shiftIfSunday(8, 15, 'Asunción de la Virgen'),
    shiftIfSunday(10, 12, 'Fiesta Nacional de España'),
    shiftIfSunday(11, 1, 'Todos los Santos'),
    shiftIfSunday(12, 6, 'Día de la Constitución'),
    shiftIfSunday(12, 8, 'Inmaculada Concepción'),
    { date: `${year}-12-25`, name: 'Navidad' },
  ].sort((a, b) => a.date.localeCompare(b.date));
}

function storageKey(teamId: string, year: number): string {
  return `turnospro_holidays_${teamId}_${year}`;
}

export function loadHolidaysForTeamYear(teamId: string, year: number): {
  holidays: HolidayItem[];
  isCustom: boolean;
} {
  try {
    const raw = window.localStorage.getItem(storageKey(teamId, year));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const clean: HolidayItem[] = parsed
          .filter(
            (item: unknown): item is HolidayItem =>
              Boolean(item) &&
              typeof (item as HolidayItem).date === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test((item as HolidayItem).date) &&
              Number((item as HolidayItem).date.slice(0, 4)) === year
          )
          .map(item => ({
            date: item.date,
            name: String(item.name || 'Festivo').trim().slice(0, 80) || 'Festivo',
            local: Boolean(item.local),
          }))
          .sort((a, b) => a.date.localeCompare(b.date));
        return { holidays: clean, isCustom: true };
      }
    }
  } catch {
    // Fallback to official defaults
  }
  return { holidays: getDefaultHolidaysForYear(year), isCustom: false };
}

export function saveHolidaysForTeamYear(teamId: string, year: number, holidays: HolidayItem[]): void {
  try {
    const dedup = new Map<string, HolidayItem>();
    holidays.forEach(h => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(h.date) && Number(h.date.slice(0, 4)) === year) {
        dedup.set(h.date, {
          date: h.date,
          name: String(h.name || 'Festivo').trim().slice(0, 80) || 'Festivo',
          local: Boolean(h.local),
        });
      }
    });
    const sorted = Array.from(dedup.values()).sort((a, b) => a.date.localeCompare(b.date));
    window.localStorage.setItem(storageKey(teamId, year), JSON.stringify(sorted));
  } catch {
    // Ignore storage errors
  }
}

export function resetHolidaysForTeamYear(teamId: string, year: number): HolidayItem[] {
  try {
    window.localStorage.removeItem(storageKey(teamId, year));
  } catch {
    // Ignore storage errors
  }
  return getDefaultHolidaysForYear(year);
}
