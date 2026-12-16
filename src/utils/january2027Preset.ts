import { ScheduleEntry, TeamMember } from '../types';
import { getMondayIso, parseIsoDate, sanitizeId, weekIdFromMonday } from './dateAndShift';

// Código corto por día (1..31 de enero de 2027) -> shiftTypeId
const CODE_TO_SHIFT_ID: Record<string, string> = {
  M: 'turno_manana',
  T: 'turno_tarde',
  G: 'turno_guardia',
  M81: 'turno_m81',
  M82: 'turno_m82',
  T81: 'turno_t81',
  T82: 'turno_t82',
  MT: 'turno_mt',
  N: 'turno_noche',
  PM: 'turno_piscina_m',
  PMT: 'turno_piscina_mt',
  PT: 'turno_piscina_t',
  M6: 'turno_m6',
  D: 'estado_libre',
  V: 'estado_vacaciones',
  IT: 'estado_enfermo',
  F: 'estado_festivo',
  P: 'estado_asuntos',
  LS: 'estado_ls',
  BE: 'estado_be',
  C: 'estado_curso',
  SFD: 'estado_sfd',
  SDF: 'estado_sfd',
  ERT: 'estado_ert',
  AI: 'estado_ai',
};

// Cuadrante oficial Enero 2027 (01/01/2027 – 31/01/2027) · Hotel Hacienda del Mar Meliá Collection
const JANUARY_2027_RAW: Array<{ presetId: string; days: Array<string | null> }> = [
  {
    presetId: 'sstt_1', // Fernando Guzman
    days: [
      'F', 'D', 'D', 'P', 'P', 'F', 'M', 'M', 'D', 'D',
      'M', 'M', 'M', 'M', 'P', 'D', 'D', 'M', 'M', 'M',
      'M', 'P', 'D', 'D', 'M', 'M', 'M', 'M', 'P', 'D', 'D',
    ],
  },
  {
    presetId: 'sstt_2', // Miguel Acevedo
    days: [
      'D', 'T', 'T', 'T', 'T', 'T', 'T', 'T', 'D', 'D',
      'M', 'M', 'M', 'M81', 'M81', 'D', 'D', 'M', 'M', 'M',
      'M82', 'M82', 'D', 'D', 'M', 'M', 'M', 'D', 'D', 'M81', 'M81',
    ],
  },
  {
    presetId: 'sstt_3', // Juan Miguel Galán
    days: [
      'M81', 'D', 'D', 'M', 'M', 'M81', 'M81', 'M81', 'D', 'D',
      'V', 'V', 'V', 'V', 'V', 'V', 'V', 'M82', 'M82', 'M82',
      'D', 'D', 'T', 'T', 'T', 'T', 'T', 'T', 'T', 'D', 'D',
    ],
  },
  {
    presetId: 'sstt_4', // Cayetano Alarcón
    days: [
      'D', 'M82', 'M81', 'M81', 'M81', 'D', 'D', 'M', 'M81', 'M81',
      'M81', 'M81', 'M81', 'D', 'D', 'T', 'T', 'T', 'T', 'T',
      'T', 'T', 'D', 'D', 'M', 'M', 'M', 'D', 'D', 'M82', 'M82',
    ],
  },
  {
    presetId: 'sstt_5', // Jose Carlos Gómez Gago
    days: [
      'M82', 'D', 'D', 'M', 'M', 'D', 'D', 'M', 'T', 'T',
      'T', 'T', 'T', 'T', 'T', 'D', 'D', 'M', 'M', 'M',
      'D', 'D', 'M81', 'M81', 'M81', 'M81', 'M81', 'M81', 'M81', 'D', 'D',
    ],
  },
  {
    presetId: 'sstt_6', // Julio Quintana
    days: [
      'D', 'D', 'M82', 'M82', 'M82', 'M82', 'M82', 'M82', 'D', 'D',
      'M', 'M', 'M', 'D', 'D', 'M81', 'M81', 'M81', 'M81', 'M81',
      'M81', 'M81', 'D', 'D', 'M', 'M', 'M', 'D', 'D', 'T', 'T',
    ],
  },
  {
    presetId: 'sstt_7', // Cristobal Vázquez
    days: [
      'T', 'D', 'D', 'M', 'M', 'M', 'D', 'D', 'M82', 'M82',
      'M82', 'M82', 'M82', 'M82', 'M82', 'D', 'D', 'M', 'M', 'M',
      'D', 'D', 'M82', 'M82', 'M82', 'M82', 'M82', 'M82', 'M82', 'D', 'D',
    ],
  },
  {
    presetId: 'sstt_8', // Norberto Madoi (SDF)
    days: Array(31).fill('SFD'),
  },
  {
    presetId: 'sstt_9', // Iván Aragón (SDF)
    days: Array(31).fill('SFD'),
  },
  {
    presetId: 'sstt_10', // Angel Lasheras (Piscinero · IT)
    days: Array(31).fill('IT'),
  },
  {
    presetId: 'sstt_12', // Alejandro Mingorance (Piscinero · IT)
    days: Array(31).fill('IT'),
  },
  {
    presetId: 'sstt_13', // Frederic Perrín (Piscinero)
    days: [
      'PM', 'PM', 'PM', 'PM', 'PM', 'PM', 'PM', 'PM', 'D', 'D',
      'D', 'D', 'PM', 'PM', 'PM', 'PM', 'PM', 'PM', 'PM', 'PM',
      'PM', 'PM', 'D', 'D', 'D', 'D', 'PM', 'PM', 'PM', 'PM', 'PM',
    ],
  },
  {
    presetId: 'sstt_14', // Kevin García (Piscinero · Cobertura fines de semana)
    days: [
      null, null, null, null, null, null, null, null, 'PM', 'PM',
      'PM', 'PM', null, null, null, null, null, null, null, null,
      null, null, 'PM', 'PM', 'PM', 'PM', null, null, null, null, null,
    ],
  },
];

export const JANUARY_2027_WEEKS = [
  { weekStart: '2026-12-28', label: '28 dic – 3 ene 2027' },
  { weekStart: '2027-01-04', label: '4–10 ene 2027' },
  { weekStart: '2027-01-11', label: '11–17 ene 2027' },
  { weekStart: '2027-01-18', label: '18–24 ene 2027' },
  { weekStart: '2027-01-25', label: '25–31 ene 2027' },
] as const;

export function buildJanuary2027Entries(
  ownerId: string,
  memberByPresetId: Map<string, TeamMember>
): {
  entriesByWeekId: Record<string, ScheduleEntry[]>;
  janDayIndicesByWeekId: Record<string, number[]>;
} {
  const entriesByWeekId: Record<string, ScheduleEntry[]> = {};
  const janDayIndicesByWeekId: Record<string, number[]> = {};

  for (let dayNum = 1; dayNum <= 31; dayNum++) {
    const iso = `2027-01-${String(dayNum).padStart(2, '0')}`;
    const dt = parseIsoDate(iso);
    const wsIso = getMondayIso(dt);
    const wId = weekIdFromMonday(wsIso);
    const jsDay = dt.getDay();
    const dayIndex = jsDay === 0 ? 6 : jsDay - 1;

    if (!janDayIndicesByWeekId[wId]) janDayIndicesByWeekId[wId] = [];
    if (!janDayIndicesByWeekId[wId].includes(dayIndex)) {
      janDayIndicesByWeekId[wId].push(dayIndex);
    }
    if (!entriesByWeekId[wId]) entriesByWeekId[wId] = [];

    JANUARY_2027_RAW.forEach(row => {
      const code = row.days[dayNum - 1];
      if (!code) return;
      const member = memberByPresetId.get(row.presetId);
      const shiftTypeId = CODE_TO_SHIFT_ID[code];
      if (!member || !shiftTypeId) return;

      entriesByWeekId[wId].push({
        id: sanitizeId(`${member.id}__d${dayIndex}__${shiftTypeId}`),
        ownerId,
        weekId: wId,
        dayIndex,
        shiftTypeId,
        memberId: member.id,
        memberName: member.name.slice(0, 80),
        note: '',
      });
    });
  }

  return { entriesByWeekId, janDayIndicesByWeekId };
}
