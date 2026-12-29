import { AiChatMessage, GroupRuleProfile, PlanTargetGroup, RotationOptions, ShiftType, TeamMember } from '../types';
import {
  addDays,
  classifyShiftPeriod,
  DAYS,
  DEFAULT_ROTATION_OPTIONS,
  getAllowedShiftsForMember,
  isAbsenceShift,
  isFdPiscineroMember,
  isPiscineroMember,
  isPiscinaLowSeasonActive,
  resolveGroupRules,
} from './dateAndShift';

export interface PreviousWeekContext {
  weekStart: string;
  label: string;
  instructions?: string;
  entries: Array<{
    dayIndex: number;
    dayKey: string;
    shiftTypeId: string;
    shiftName: string;
    memberId: string;
    memberName: string;
  }>;
}

export interface LockedAbsenceInput {
  memberId: string;
  memberName: string;
  dayIndex: number;
  shiftTypeId: string;
  shiftCode: string;
  shiftName: string;
}

export interface MemberEquityStats {
  tardeDays: number;
  m81Days: number;
  m82Days: number;
  weekendDays: number;
  weekendBlocks: number;
  lastTardeWeekStart: string;
  lastM81WeekStart: string;
  lastM82WeekStart: string;
  lastWeekendWeekStart: string;
  totalWeeksSeen: number;
}

export interface LockedExistingEntry {
  memberId: string;
  memberName: string;
  dayIndex: number;
  shiftTypeId: string;
}

export interface ScheduleApiPayload {
  mode: 'ask_criteria' | 'chat' | 'generate';
  weekStart: string;
  weekLabel: string;
  shiftTypes: ShiftType[];
  teamMembers: TeamMember[];
  instructions: string;
  rotationOptions?: RotationOptions;
  answeredCriteria?: Array<{ question: string; answer: string }>;
  chatHistory: AiChatMessage[];
  previousWeeks: PreviousWeekContext[];
  equityHistory?: Record<string, MemberEquityStats>;
  lockedAbsences?: LockedAbsenceInput[];
  lockedExistingEntries?: LockedExistingEntry[];
  nextWeekLockedAbsences?: LockedAbsenceInput[];
  rotationStep?: number;
  totalWeeksToGenerate?: number;
  targetGroup?: PlanTargetGroup;
}

function normPlannerText(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function hasWordToken(paddedNorm: string, word: string): boolean {
  const clean = normPlannerText(word).replace(/[^a-z0-9]+/g, ' ').trim();
  if (!clean) return false;
  return paddedNorm.includes(` ${clean} `);
}

function toPaddedTokens(str: string): string {
  return ` ${normPlannerText(str).replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

function extractRestDayPairsFromText(rawText: string): Array<[number, number]> {
  const n = normPlannerText(rawText);
  const pairs: Array<[number, number]> = [];
  const seen = new Set<string>();
  const pushPair = (a: number | undefined, b: number | undefined) => {
    if (a === undefined || b === undefined || a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}-${hi}`;
    if (!seen.has(key)) {
      seen.add(key);
      pairs.push([lo, hi]);
    }
  };

  const shortMap: Record<string, number> = { l: 0, m: 1, x: 2, j: 3, v: 4, s: 5, d: 6 };
  const pairRe = /\b([lmxjvds])\s*[-\/]\s*([lmxjvds])\b/g;
  let match: RegExpExecArray | null;
  while ((match = pairRe.exec(n)) !== null) {
    pushPair(shortMap[match[1]], shortMap[match[2]]);
  }

  const fullMap: Record<string, number> = {
    lunes: 0, martes: 1, miercoles: 2, jueves: 3, viernes: 4, sabado: 5, domingo: 6,
  };
  const fullPairRe = /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s*(?:y|,|-)\s*(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/g;
  while ((match = fullPairRe.exec(n)) !== null) {
    pushPair(fullMap[match[1]], fullMap[match[2]]);
  }
  return pairs;
}

function extractSingleDaysFromText(rawText: string): number[] {
  const padded = toPaddedTokens(rawText);
  const fullMap = [
    { key: 'lunes', idx: 0 },
    { key: 'martes', idx: 1 },
    { key: 'miercoles', idx: 2 },
    { key: 'jueves', idx: 3 },
    { key: 'viernes', idx: 4 },
    { key: 'sabado', idx: 5 },
    { key: 'domingo', idx: 6 },
  ];
  const found: number[] = [];
  fullMap.forEach(item => {
    if (hasWordToken(padded, item.key)) found.push(item.idx);
  });
  return found;
}

function memberMatchesClause(member: TeamMember, clauseNorm: string): boolean {
  const padded = toPaddedTokens(clauseNorm);
  const full = normPlannerText(member.name);
  if (!full) return false;
  if (hasWordToken(padded, full)) return true;
  const firstWord = full.split(/\s+/)[0];
  if (firstWord && firstWord.length >= 3) {
    return hasWordToken(padded, firstWord);
  }
  return false;
}

export function runLocalSmartPlanner(payload: ScheduleApiPayload) {
  const mode = payload.mode || 'generate';
  const activeShifts = (payload.shiftTypes || []).filter(s => s.active);
  const activeMembers = (payload.teamMembers || []).filter(m => m.active);
  const workShifts = activeShifts.filter(s => !isAbsenceShift(s)).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const absenceShifts = activeShifts.filter(s => isAbsenceShift(s)).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

  if (workShifts.length === 0) {
    throw new Error('Debes tener al menos un turno de trabajo activo (Mañana, Tarde, Noche, etc.).');
  }
  if (activeMembers.length === 0) {
    throw new Error('Debes añadir al menos un miembro activo en el equipo.');
  }

  const previousWeeks = Array.isArray(payload.previousWeeks) ? payload.previousWeeks : [];
  const chatHistory = Array.isArray(payload.chatHistory) ? payload.chatHistory : [];
  const answeredCriteria = Array.isArray(payload.answeredCriteria) ? payload.answeredCriteria : [];
  const baseInstructions = String(payload.instructions || '').trim();
  const userChatTexts = chatHistory
    .filter(c => c && c.role === 'user')
    .map(c => String(c.text || '').trim())
    .filter(Boolean);
  const rotOpt: RotationOptions = {
    ...DEFAULT_ROTATION_OPTIONS,
    ...(payload.rotationOptions || {}),
    excludeFromTardesMemberIds: Array.isArray(payload.rotationOptions?.excludeFromTardesMemberIds)
      ? payload.rotationOptions!.excludeFromTardesMemberIds
      : [],
  };
  const ssttProfile = resolveGroupRules(rotOpt, 'sstt');
  const piscinaProfile = resolveGroupRules(rotOpt, 'piscina');

  const combinedText = [
    baseInstructions,
    ssttProfile.instructions,
    piscinaProfile.instructions,
    ...answeredCriteria.map(c => `${c.question || ''} ${c.answer || ''}`),
    ...userChatTexts,
  ]
    .filter(Boolean)
    .join('\n');
  const combinedNorm = normPlannerText(combinedText);

  if (mode === 'ask_criteria') {
    const namesStr = activeMembers.map(m => m.name).join(', ');
    const workStr = workShifts.map(s => `${s.name} (${s.code})`).join(', ');
    const hasNight = workShifts.some(s => s.hasNightHours || normPlannerText(s.name).includes('noche'));
    const questions = [
      {
        id: 'q_rotacion',
        question: `¿Cómo quieres organizar la rotación de turnos de ${payload.weekLabel || 'esta semana'}?`,
        quickOptions: [
          'Rotar turno cada semana manteniendo turno fijo toda la semana',
          'Rotar turno cada semana (M → T → N)',
          'Reparto equitativo según turnos permitidos',
        ],
      },
      {
        id: 'q_descansos',
        question: '¿Cómo repartimos los días libres semanales entre el equipo?',
        quickOptions: [
          'Libranzas rotativas L-M, M-X, J-V',
          '2 días libres seguidos rotando cada semana',
          'Fines de semana o días libres repartidos',
        ],
      },
      {
        id: 'q_libres',
        question: '¿Marcamos los días libres en el cuadrante con el código L?',
        quickOptions: [
          'Sí, marcar descansos con Día libre (L)',
          'No, dejar los días libres en blanco',
          'Solo si hay patrón de libranza definido',
        ],
      },
    ];
    if (hasNight) {
      questions.push({
        id: 'q_noche',
        question: 'Al haber turno de Noche, ¿qué descanso aplicamos tras trabajar de noche?',
        quickOptions: [
          'Evitar Mañana justo al día siguiente de Noche',
          'Dar lunes libre si el domingo estuvo de Noche',
          'Sin restricción especial',
        ],
      });
    }
    return {
      summary:
        `He revisado tu equipo (${namesStr}) y los turnos activos (${workStr}).` +
        (previousWeeks.length > 0 ? ` Tengo ${previousWeeks.length} semana(s) anterior(es) para continuar la rotación.` : '') +
        ' Responde estas preguntas rápidas o dime las reglas en el chat.',
      questions,
    };
  }

  const restPatterns = extractRestDayPairsFromText(combinedText);
  const orderedMembers = [...activeMembers].sort((a, b) => {
    const idxA = combinedNorm.indexOf(normPlannerText(a.name));
    const idxB = combinedNorm.indexOf(normPlannerText(b.name));
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return String(a.name).localeCompare(String(b.name), 'es');
  });

  if (mode === 'chat') {
    const lastUserMsg = userChatTexts[userChatTexts.length - 1] || '';
    const merged = [baseInstructions, lastUserMsg]
      .filter(Boolean)
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .join('. ')
      .slice(0, 950);

    const mentionedNames = orderedMembers.filter(m => memberMatchesClause(m, combinedNorm)).map(m => m.name);
    const targetNames = mentionedNames.length > 0 ? mentionedNames : orderedMembers.map(m => m.name);
    const restSummary =
      restPatterns.length > 0
        ? ` con libranzas rotativas (${restPatterns.map(p => `${DAYS[p[0]].short}-${DAYS[p[1]].short}`).join(', ')})`
        : '';
    const rotDetected = combinedNorm.includes('rot') || combinedNorm.includes('altern') || combinedNorm.includes('cada semana');

    const replyParts = [`Perfecto, ya tengo las reglas preparadas para ${targetNames.join(', ')}.`];
    if (rotDetected) {
      replyParts.push(
        `Aplicaré rotación semanal manteniendo el turno asignado cada semana${restSummary}${previousWeeks.length > 0 ? ', avanzando un paso desde la semana anterior.' : '.'}`
      );
    } else if (restSummary) {
      replyParts.push(`Respetaré esos descansos${restSummary} y el máximo semanal de cada trabajador.`);
    } else {
      replyParts.push('He guardado tus indicaciones en el cuadro de criterios.');
    }
    replyParts.push('Cuando quieras, pulsa "Organizar turnos con IA" para crear el cuadrante de 1 a 4 semanas.');

    return {
      reply: replyParts.join(' '),
      refinedCriteria: merged,
      readyToGenerate: true,
    };
  }

  const excludeTardeSet = new Set(rotOpt.excludeFromTardesMemberIds);
  const freeShift = absenceShifts.find(
    s =>
      s.id === 'estado_libre' ||
      normPlannerText(s.code) === 'l' ||
      normPlannerText(s.code) === 'd' ||
      normPlannerText(s.name).includes('libre') ||
      normPlannerText(s.name).includes('descanso')
  );
  const shiftById = new Map(activeShifts.map(s => [s.id, s]));

  const isVacationLike = (shiftId?: string, shiftCode?: string, shiftName?: string): boolean => {
    const id = String(shiftId || '');
    const code = normPlannerText(shiftCode || '');
    const name = normPlannerText(shiftName || '');
    return id === 'estado_vacaciones' || code === 'v' || code === 'vac' || name.includes('vacacion');
  };

  const lockedAbsences = new Map<string, string>();
  const currLockedVacDays = new Map<string, Set<number>>();
  if (Array.isArray(payload.lockedAbsences)) {
    payload.lockedAbsences.forEach(la => {
      if (!la || !la.memberId || !la.shiftTypeId) return;
      const d = Number(la.dayIndex);
      if (Number.isInteger(d) && d >= 0 && d <= 6 && shiftById.has(la.shiftTypeId)) {
        lockedAbsences.set(`${la.memberId}::${d}`, la.shiftTypeId);
        const sh = shiftById.get(la.shiftTypeId);
        if (isVacationLike(la.shiftTypeId, la.shiftCode || sh?.code, la.shiftName || sh?.name)) {
          if (!currLockedVacDays.has(la.memberId)) currLockedVacDays.set(la.memberId, new Set());
          currLockedVacDays.get(la.memberId)!.add(d);
        }
      }
    });
  }
  const nextWeekLockedVacDays = new Map<string, Set<number>>();
  if (Array.isArray(payload.nextWeekLockedAbsences)) {
    payload.nextWeekLockedAbsences.forEach(la => {
      if (!la || !la.memberId) return;
      const d = Number(la.dayIndex);
      if (!Number.isInteger(d) || d < 0 || d > 6) return;
      const sh = la.shiftTypeId ? shiftById.get(la.shiftTypeId) : undefined;
      if (isVacationLike(la.shiftTypeId, la.shiftCode || sh?.code, la.shiftName || sh?.name)) {
        if (!nextWeekLockedVacDays.has(la.memberId)) nextWeekLockedVacDays.set(la.memberId, new Set());
        nextWeekLockedVacDays.get(la.memberId)!.add(d);
      }
    });
  }
  const mustRestWeekendBeforeVac = (mId: string): boolean => {
    const nextVac = nextWeekLockedVacDays.get(mId);
    if (!nextVac || nextVac.size === 0) return false;
    return nextVac.has(0);
  };
  const hasVacCurrentMonFri = (mId: string): boolean => {
    const cur = currLockedVacDays.get(mId);
    return Boolean(cur && [0, 1, 2, 3, 4].some(d => cur.has(d)));
  };
  const hasVacCurrentSatSun = (mId: string): boolean => {
    const cur = currLockedVacDays.get(mId);
    return Boolean(cur && (cur.has(5) || cur.has(6)));
  };
  const hasVacNextMonFri = (mId: string): boolean => {
    const nxt = nextWeekLockedVacDays.get(mId);
    return Boolean(nxt && [0, 1, 2, 3, 4].some(d => nxt.has(d)));
  };
  const cannotStartTardeBlock = (mId: string): boolean =>
    hasVacCurrentSatSun(mId) || hasVacNextMonFri(mId);
  const memberLockedRest = new Map<string, Set<number>>();
  const memberLockedWorkShift = new Map<string, ShiftType>();

  const parseClausesForGroup = (text: string, groupMembers: TeamMember[]) => {
    const clauses = String(text || '')
      .split(/[.\n;]+/)
      .map(c => c.trim())
      .filter(Boolean);

    clauses.forEach(clause => {
      const cn = normPlannerText(clause);
      const cnPad = toPaddedTokens(clause);
      const matchedMembers = groupMembers.filter(m => memberMatchesClause(m, cn));
      if (matchedMembers.length === 0) return;

      const clausePairs = extractRestDayPairsFromText(clause);
      const clauseDays = Array.from(new Set([...extractSingleDaysFromText(clause), ...clausePairs.flat()]));

      const isNegatedOrMeta =
        cn.includes('sin vacacion') ||
        cn.includes('no vacacion') ||
        cn.includes('no tiene vacacion') ||
        cn.includes('no esta de vacacion') ||
        cn.includes('no esta en vacacion') ||
        cn.includes('quitar vacacion') ||
        cn.includes('borrar vacacion') ||
        cn.includes('eliminar vacacion') ||
        cn.includes('sin baja') ||
        cn.includes('no baja') ||
        cn.includes('quitar baja') ||
        cn.includes('no tiene baja') ||
        cn.includes('respetar obligatoriamente') ||
        cn.includes('ausencias/vacaciones confirmadas');
      if (isNegatedOrMeta) return;

      const matchedAbsence = absenceShifts.find(s => {
        const sName = normPlannerText(s.name);
        const sCode = normPlannerText(s.code);
        if (s.id !== 'estado_libre' && (cn.includes(sName) || (sCode.length >= 2 && hasWordToken(cnPad, sCode)))) return true;
        if (s.id === 'estado_enfermo' && (cn.includes('baja') || cn.includes('enferm'))) return true;
        if (s.id === 'estado_vacaciones' && cn.includes('vacacion')) return true;
        if ((s.id === 'estado_ap' || s.code === 'AP') && cn.includes('asuntos')) return true;
        if (s.id === 'estado_asuntos' && cn.includes('permiso')) return true;
        if (s.id === 'estado_festivo' && cn.includes('festiv')) return true;
        return false;
      });

      if (matchedAbsence && matchedMembers.length === 1) {
        const m = matchedMembers[0];
        const daysToMark = clauseDays.length > 0 ? clauseDays : [0, 1, 2, 3, 4, 5, 6];
        daysToMark.forEach(dIdx => lockedAbsences.set(`${m.id}::${dIdx}`, matchedAbsence.id));
        return;
      }

      if (matchedMembers.length === 1 && !cn.includes('rot')) {
        const m = matchedMembers[0];
        if ((cn.includes('descans') || cn.includes('libre') || cn.includes('no puede')) && clauseDays.length > 0) {
          if (!memberLockedRest.has(m.id)) memberLockedRest.set(m.id, new Set());
          clauseDays.forEach(dIdx => memberLockedRest.get(m.id)!.add(dIdx));
        }
        if (cn.includes('solo') || cn.includes('siempre') || cn.includes('fijo')) {
          const matchedWork = workShifts.find(s => {
            const sName = normPlannerText(s.name);
            const sCode = normPlannerText(s.code);
            return cn.includes(sName) || (sCode.length >= 1 && hasWordToken(cnPad, sCode));
          });
          if (matchedWork) memberLockedWorkShift.set(m.id, matchedWork);
        }
      }
    });
  };

  const targetGroup: PlanTargetGroup = payload.targetGroup || 'all';
  const includeSstt = targetGroup !== 'piscina';
  const includePiscina = targetGroup !== 'sstt';

  const ssttGroup = includeSstt ? orderedMembers.filter(m => !isPiscineroMember(m)) : [];
  const piscinaGroup = includePiscina ? orderedMembers.filter(m => isPiscineroMember(m)) : [];

  const sharedContextText = [
    baseInstructions,
    ...answeredCriteria.map(c => `${c.question || ''} ${c.answer || ''}`),
    ...userChatTexts,
  ]
    .filter(Boolean)
    .join('\n');

  parseClausesForGroup(`${sharedContextText}\n${ssttProfile.instructions}`, ssttGroup);
  parseClausesForGroup(`${sharedContextText}\n${piscinaProfile.instructions}`, piscinaGroup);

  // Locked manual entries already placed in this target week (e.g. when preserving manual edits)
  const lockedExistingMap = new Map<string, string>();
  if (Array.isArray(payload.lockedExistingEntries)) {
    payload.lockedExistingEntries.forEach(le => {
      if (!le || !le.memberId || !le.shiftTypeId) return;
      const d = Number(le.dayIndex);
      if (Number.isInteger(d) && d >= 0 && d <= 6 && shiftById.has(le.shiftTypeId)) {
        lockedExistingMap.set(`${le.memberId}::${d}`, le.shiftTypeId);
      }
    });
  }

  // Long-term equity counters (seeded from payload.equityHistory across all past weeks, or fallback to previousWeeks)
  const histTardes = new Map<string, number>();
  const histWeekends = new Map<string, number>();
  const histWeekendBlocks = new Map<string, number>();
  const histM81 = new Map<string, number>();
  const histM82 = new Map<string, number>();
  const lastTardeWeek = new Map<string, string>();
  const lastM81Week = new Map<string, string>();
  const lastM82Week = new Map<string, string>();
  const lastWeekendWeek = new Map<string, string>();

  const hasEquityPayload = Boolean(payload.equityHistory && Object.keys(payload.equityHistory).length > 0);
  orderedMembers.forEach(m => {
    const eq = hasEquityPayload ? payload.equityHistory?.[m.id] : undefined;
    histTardes.set(m.id, eq ? Number(eq.tardeDays || 0) : 0);
    histWeekends.set(m.id, eq ? Number(eq.weekendDays || 0) : 0);
    histWeekendBlocks.set(m.id, eq ? Number(eq.weekendBlocks || 0) : 0);
    histM81.set(m.id, eq ? Number(eq.m81Days || 0) : 0);
    histM82.set(m.id, eq ? Number(eq.m82Days || 0) : 0);
    lastTardeWeek.set(m.id, eq ? String(eq.lastTardeWeekStart || '') : '');
    lastM81Week.set(m.id, eq ? String(eq.lastM81WeekStart || '') : '');
    lastM82Week.set(m.id, eq ? String(eq.lastM82WeekStart || '') : '');
    lastWeekendWeek.set(m.id, eq ? String(eq.lastWeekendWeekStart || '') : '');
  });

  const updateLatest = (map: Map<string, string>, mId: string, wsIso: string) => {
    if (!wsIso) return;
    const cur = map.get(mId) || '';
    if (!cur || wsIso > cur) map.set(mId, wsIso);
  };

  if (!hasEquityPayload) {
    previousWeeks.forEach(pw => {
      const wsIso = String(pw.weekStart || '');
      const wkndWorkedMembers = new Set<string>();
      (pw.entries || []).forEach(e => {
        const m = orderedMembers.find(
          x => (e.memberId && x.id === e.memberId) || normPlannerText(x.name) === normPlannerText(e.memberName)
        );
        if (!m) return;
        const sh =
          (e.shiftTypeId ? shiftById.get(e.shiftTypeId) : undefined) ||
          workShifts.find(s => normPlannerText(s.name) === normPlannerText(e.shiftName));
        if (sh && !isAbsenceShift(sh) && (Number(e.dayIndex) === 5 || Number(e.dayIndex) === 6)) {
          histWeekends.set(m.id, (histWeekends.get(m.id) || 0) + 1);
          wkndWorkedMembers.add(m.id);
          updateLatest(lastWeekendWeek, m.id, wsIso);
        }
        if (sh ? classifyShiftPeriod(sh) === 'tarde' : normPlannerText(e.shiftName).includes('tarde')) {
          histTardes.set(m.id, (histTardes.get(m.id) || 0) + 1);
          updateLatest(lastTardeWeek, m.id, wsIso);
        }
        const codeCompact = normPlannerText(sh?.code || '').replace(/\s+/g, '');
        const nameCompact = normPlannerText(e.shiftName || '').replace(/\s+/g, '');
        if (sh?.id === 'turno_m81' || codeCompact === 'm81' || nameCompact.includes('m81')) {
          histM81.set(m.id, (histM81.get(m.id) || 0) + 1);
          updateLatest(lastM81Week, m.id, wsIso);
        } else if (sh?.id === 'turno_m82' || codeCompact === 'm82' || nameCompact.includes('m82')) {
          histM82.set(m.id, (histM82.get(m.id) || 0) + 1);
          updateLatest(lastM82Week, m.id, wsIso);
        }
      });
      wkndWorkedMembers.forEach(mId => {
        histWeekendBlocks.set(mId, (histWeekendBlocks.get(mId) || 0) + 1);
      });
    });
  }

  const prevWeek = previousWeeks.length > 0 ? previousWeeks[previousWeeks.length - 1] : null;
  const dayKeyToIndex: Record<string, number> = { lun: 0, mar: 1, mie: 2, jue: 3, vie: 4, sab: 5, dom: 6 };

  // Detect workers who rested BOTH Monday (0) and Tuesday (1) in prevWeek (so they MUST NOT rest Sat+Sun next week)
  const prevMonTueRest = new Set<string>();
  const isRestShiftEntry = (sh?: ShiftType, shiftName?: string): boolean => {
    if (sh) {
      const codeUp = normPlannerText(sh.code || '');
      const nameN = normPlannerText(sh.name || '');
      return sh.id === 'estado_libre' || codeUp === 'l' || codeUp === 'd' || nameN.includes('libre') || nameN.includes('descanso');
    }
    const nm = normPlannerText(shiftName || '');
    return nm.includes('libre') || nm.includes('descanso');
  };
  if (prevWeek && Array.isArray(prevWeek.entries)) {
    orderedMembers.forEach(m => {
      const mEntries = prevWeek.entries.filter(
        e => (e.memberId && e.memberId === m.id) || normPlannerText(e.memberName) === normPlannerText(m.name)
      );
      if (mEntries.length === 0) return;
      const isRestOn = (day: number): boolean => {
        const ent = mEntries.find(e => Number(e.dayIndex) === day);
        if (!ent) return true; // blank day counts as rest if member had other entries that week
        const sh =
          (ent.shiftTypeId ? shiftById.get(ent.shiftTypeId) : undefined) ||
          activeShifts.find(s => normPlannerText(s.name) === normPlannerText(ent.shiftName));
        return isRestShiftEntry(sh, ent.shiftName);
      };
      if (isRestOn(0) && isRestOn(1)) {
        prevMonTueRest.add(m.id);
      }
    });
  }

  const buildGroupSettings = (profile: GroupRuleProfile) => {
    const groupText = [sharedContextText, profile.instructions].filter(Boolean).join('\n');
    const groupNorm = normPlannerText(groupText);
    const groupRestPatterns = extractRestDayPairsFromText(profile.instructions || groupText);
    const markFree =
      Boolean(freeShift) &&
      Boolean(profile.markRestWithFreeCode) &&
      !groupNorm.includes('en blanco') &&
      !groupNorm.includes('sin marcar');
    const weeklyRotate =
      profile.rotationMode === 'weekly_same_shift' ||
      (profile.rotationMode === 'auto' &&
        (groupNorm.includes('rot') || groupNorm.includes('altern') || Number(payload.totalWeeksToGenerate || 1) > 1));
    const balanceMixed = profile.rotationMode === 'balance_mixed';
    const avoidNightToMorning = Boolean(profile.avoidNightToMorning) && !groupNorm.includes('sin restriccion');
    const defaultRestBlocks: Array<[number, number]> = profile.consecutiveRestDays
      ? [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]
      : [[0, 1], [2, 3], [4, 5], [5, 6], [1, 2], [3, 4]];
    const activeRestPool = groupRestPatterns.length > 0 ? groupRestPatterns : defaultRestBlocks;
    return {
      profile,
      markFree,
      weeklyRotate,
      balanceMixed,
      avoidNightToMorning,
      activeRestPool,
    };
  };

  const ssttCfg = buildGroupSettings(ssttProfile);
  const piscinaCfg = buildGroupSettings(piscinaProfile);

  const ssttWorkShifts = workShifts.filter(s => !s.id.startsWith('piscina_'));
  const ssttMorningShift =
    ssttWorkShifts.find(s => s.id === 'turno_manana') ||
    ssttWorkShifts.find(s => normPlannerText(s.code) === 'm') ||
    ssttWorkShifts.find(s => classifyShiftPeriod(s) === 'manana');
  const ssttAfternoonShift =
    ssttWorkShifts.find(s => s.id === 'turno_tarde') ||
    ssttWorkShifts.find(s => normPlannerText(s.code) === 't') ||
    ssttWorkShifts.find(s => classifyShiftPeriod(s) === 'tarde');

  const ssttPromptNorm = normPlannerText([sharedContextText, ssttProfile.instructions].filter(Boolean).join('\n'));
  const useSsttSatFriPattern =
    ssttGroup.length > 0 &&
    Boolean(ssttMorningShift) &&
    Boolean(ssttAfternoonShift) &&
    (ssttProfile.rotationMode === 'sstt_sat_fri_1t' ||
      (ssttProfile.rotationMode === 'auto' &&
        (ssttPromptNorm.includes('sabado a viernes') ||
          ssttPromptNorm.includes('una persona la tarde') ||
          ssttPromptNorm.includes('1 persona la tarde') ||
          ssttPromptNorm.includes('2 de manana y 1 de tarde') ||
          ssttPromptNorm.includes('2 personas turno de manana'))));

  const assignments: Array<{
    dayIndex: number;
    shiftTypeId: string;
    memberId: string;
    memberName: string;
    note: string;
  }> = [];
  const summaryLines: string[] = [];
  const warnings: string[] = [];
  let ssttHandledBySatFri = false;

  if (useSsttSatFriPattern && ssttMorningShift && ssttAfternoonShift) {
    ssttHandledBySatFri = true;
    const M = ssttMorningShift;
    const T = ssttAfternoonShift;
    const M81 =
      ssttWorkShifts.find(s => s.id === 'turno_m81') ||
      ssttWorkShifts.find(s => normPlannerText(s.code).replace(/\s+/g, '') === 'm81') ||
      M;
    const M82 =
      ssttWorkShifts.find(s => s.id === 'turno_m82') ||
      ssttWorkShifts.find(s => normPlannerText(s.code).replace(/\s+/g, '') === 'm82') ||
      M;
    const hasGuardShifts = M81.id !== M.id || M82.id !== M.id;
    const isM81Shift = (sh: ShiftType) =>
      sh.id === M81.id && M81.id !== M.id || normPlannerText(sh.code).replace(/\s+/g, '') === 'm81';
    const isM82Shift = (sh: ShiftType) =>
      sh.id === M82.id && M82.id !== M.id || normPlannerText(sh.code).replace(/\s+/g, '') === 'm82';

    const orderedSstt = [...ssttGroup].sort((a, b) => {
      const sa = Number(a.sortOrder ?? 999);
      const sb = Number(b.sortOrder ?? 999);
      if (sa !== sb) return sa - sb;
      return String(a.name).localeCompare(String(b.name), 'es');
    });

    const isUnavailable = (m: TeamMember, d: number) => {
      if (!ssttProfile.respectConstraints) return false;
      const u = (m.unavailableDays || []).map(k => dayKeyToIndex[k]);
      return u.includes(d);
    };
    const isLockedAbs = (mId: string, d: number) => lockedAbsences.has(`${mId}::${d}`);
    const isAvailable = (m: TeamMember, d: number) =>
      !isLockedAbs(m.id, d) && !isUnavailable(m, d) && !(memberLockedRest.get(m.id)?.has(d));

    const fixedMorningMembers: TeamMember[] = [];
    const pool: TeamMember[] = [];

    orderedSstt.forEach(m => {
      const roleNorm = normPlannerText(m.role || '');
      const isLead = roleNorm.includes('responsable') || roleNorm.includes('encargad');
      const allowed = ssttProfile.respectConstraints ? getAllowedShiftsForMember(m, workShifts) : workShifts;
      const canDoTarde = allowed.some(s => s.id === T.id);
      const lockedWork = memberLockedWorkShift.get(m.id);
      const lockedNonTarde = Boolean(lockedWork && lockedWork.id !== T.id);
      if (excludeTardeSet.has(m.id) || lockedNonTarde || !canDoTarde || (isLead && !ssttPromptNorm.includes('responsable en tarde'))) {
        fixedMorningMembers.push(m);
      } else {
        pool.push(m);
      }
    });

    // Previous week telemetry strictly for SSTT pool (T, M81 Habitaciones, M82 Zonas Comunes ZZCC)
    const prevSatT = new Set<string>();
    const prevSunT = new Set<string>();
    const prevSatSunT = new Set<string>();
    const prevWeekdayT = new Set<string>();

    const prevSatM81 = new Set<string>();
    const prevSunM81 = new Set<string>();
    const prevSatSunM81 = new Set<string>();
    const prevWeekdayM81 = new Set<string>();

    const prevSatM82 = new Set<string>();
    const prevSunM82 = new Set<string>();
    const prevSatSunM82 = new Set<string>();
    const prevWeekdayM82 = new Set<string>();

    const prevWeekendWorkers = new Set<string>();
    if (prevWeek && Array.isArray(prevWeek.entries)) {
      prevWeek.entries.forEach(e => {
        const m = pool.find(
          x => (e.memberId && x.id === e.memberId) || normPlannerText(x.name) === normPlannerText(e.memberName)
        );
        if (!m) return;
        const sh =
          (e.shiftTypeId ? shiftById.get(e.shiftTypeId) : undefined) ||
          workShifts.find(s => normPlannerText(s.name) === normPlannerText(e.shiftName));
        if (!sh || isAbsenceShift(sh)) return;
        const d = Number(e.dayIndex);
        if (d === 5 || d === 6) prevWeekendWorkers.add(m.id);
        if (sh.id === T.id || classifyShiftPeriod(sh) === 'tarde') {
          if (d === 5) {
            prevSatT.add(m.id);
            prevSatSunT.add(m.id);
          } else if (d === 6) {
            prevSunT.add(m.id);
            prevSatSunT.add(m.id);
          } else if (d >= 0 && d <= 4) {
            prevWeekdayT.add(m.id);
          }
        } else if (hasGuardShifts && isM81Shift(sh)) {
          if (d === 5) {
            prevSatM81.add(m.id);
            prevSatSunM81.add(m.id);
          } else if (d === 6) {
            prevSunM81.add(m.id);
            prevSatSunM81.add(m.id);
          } else if (d >= 0 && d <= 4) {
            prevWeekdayM81.add(m.id);
          }
        } else if (hasGuardShifts && isM82Shift(sh)) {
          if (d === 5) {
            prevSatM82.add(m.id);
            prevSatSunM82.add(m.id);
          } else if (d === 6) {
            prevSunM82.add(m.id);
            prevSatSunM82.add(m.id);
          } else if (d >= 0 && d <= 4) {
            prevWeekdayM82.add(m.id);
          }
        }
      });
    }

    const n = pool.length;
    const step = Number(payload.rotationStep || 0);
    const hasWeekdayAvail = (m: TeamMember) => [0, 1, 2, 3, 4].some(d => isAvailable(m, d));
    const hasBothWeekendAvail = (m: TeamMember) => isAvailable(m, 5) && isAvailable(m, 6);
    const hasAnyWeekendAvail = (m: TeamMember) => isAvailable(m, 5) || isAvailable(m, 6);
    const cyclicBackDist = (fromIdx: number, candIdx: number) => (fromIdx - candIdx + Math.max(1, n)) % Math.max(1, n);
    const cyclicFwdDist = (fromIdx: number, candIdx: number) => (candIdx - fromIdx + Math.max(1, n)) % Math.max(1, n);

    const canDoGuard = (m: TeamMember, shift: ShiftType) => {
      if (!ssttProfile.respectConstraints) return true;
      return getAllowedShiftsForMember(m, workShifts).some(s => s.id === shift.id);
    };

    // Exact 8-row template roles:
    // Row 3 (L-V T, S-D D)   | Row 2 (L-X M, J-V D, S-D T)
    // Row 5 (L-V M81, S-D D) | Row 4 (L-X M, J-V D, S-D M81)
    // Row 7 (L-V M82, S-D D) | Row 6 (L-X M, J-V D, S-D M82)
    let row3Member: TeamMember | null = null;
    let row2Member: TeamMember | null = null;
    let row5Member: TeamMember | null = null;
    let row4Member: TeamMember | null = null;
    let row7Member: TeamMember | null = null;
    let row6Member: TeamMember | null = null;
    let expectedContMember: TeamMember | null = null;
    let tardeReassignedForVac: TeamMember | null = null;

    if (n > 0) {
      const assignedWeekdayBlockIds = new Set<string>();
      const compareRecency = (lastMap: Map<string, string>, aId: string, bId: string): number => {
        const la = lastMap.get(aId) || '';
        const lb = lastMap.get(bId) || '';
        if (!la && lb) return -1; // never did it -> highest priority!
        if (la && !lb) return 1;
        if (la !== lb) return la.localeCompare(lb); // oldest date first!
        return 0;
      };

      const pickCont = (
        prevSat: Set<string>,
        prevSun: Set<string>,
        prevSatSun: Set<string>,
        prevWkday: Set<string>,
        histMap: Map<string, number>,
        lastMap: Map<string, string>,
        guardShift?: ShiftType
      ): TeamMember | null => {
        const pri = (m: TeamMember) => {
          if (prevSat.has(m.id) && prevSun.has(m.id)) return 0;
          if (prevSun.has(m.id)) return 1;
          if (prevSat.has(m.id)) return 2;
          return 9;
        };
        const starters = pool
          .filter(
            m =>
              !assignedWeekdayBlockIds.has(m.id) &&
              prevSatSun.has(m.id) &&
              (!guardShift || canDoGuard(m, guardShift))
          )
          .sort((a, b) => pri(a) - pri(b));
        const clean = starters.filter(m => hasWeekdayAvail(m) && !hasVacCurrentMonFri(m.id));
        if (clean.length > 0) return clean[0];

        const fallbackPool = pool.filter(
          m =>
            !assignedWeekdayBlockIds.has(m.id) &&
            hasWeekdayAvail(m) &&
            !hasVacCurrentMonFri(m.id) &&
            (!guardShift || canDoGuard(m, guardShift))
        );
        // Prefer techs who did NOT rest Mon+Tue last week (since row3/5/7 rest Sat+Sun)
        const noMonTueRestFallback = fallbackPool.filter(m => !prevMonTueRest.has(m.id));
        const effFallback = noMonTueRestFallback.length > 0 ? noMonTueRestFallback : fallbackPool;
        effFallback.sort((a, b) => {
          const pA = prevWkday.has(a.id) ? 1 : 0;
          const pB = prevWkday.has(b.id) ? 1 : 0;
          if (pA !== pB) return pA - pB;
          const rec = compareRecency(lastMap, a.id, b.id);
          if (rec !== 0) return rec;
          const hDiff = (histMap.get(a.id) || 0) - (histMap.get(b.id) || 0);
          if (hDiff !== 0) return hDiff;
          return (histWeekends.get(a.id) || 0) - (histWeekends.get(b.id) || 0);
        });
        if (effFallback.length > 0) return effFallback[0];
        return (
          pool.find(
            m =>
              !assignedWeekdayBlockIds.has(m.id) &&
              hasWeekdayAvail(m) &&
              (!guardShift || canDoGuard(m, guardShift))
          ) || null
        );
      };

      // Step A0: Respect any manually locked T/M81/M82 shifts inside this target week
      const findLockedOwner = (days: number[], kindCheck: (s: ShiftType) => boolean): TeamMember | null => {
        const counts = new Map<string, number>();
        pool.forEach(m => {
          let c = 0;
          days.forEach(d => {
            const sId = lockedExistingMap.get(`${m.id}::${d}`);
            if (!sId) return;
            const sh = shiftById.get(sId);
            if (sh && !isAbsenceShift(sh) && kindCheck(sh)) c += 1;
          });
          if (c > 0) counts.set(m.id, c);
        });
        let best: TeamMember | null = null;
        let bestC = 0;
        counts.forEach((c, mId) => {
          if (c > bestC) {
            bestC = c;
            best = pool.find(x => x.id === mId) || null;
          }
        });
        return best;
      };

      const manualRow3 = findLockedOwner([0, 1, 2, 3, 4], sh => sh.id === T.id || classifyShiftPeriod(sh) === 'tarde');
      const manualRow2 = findLockedOwner([5, 6], sh => sh.id === T.id || classifyShiftPeriod(sh) === 'tarde');
      const manualRow5 = hasGuardShifts ? findLockedOwner([0, 1, 2, 3, 4], isM81Shift) : null;
      const manualRow4 = hasGuardShifts ? findLockedOwner([5, 6], isM81Shift) : null;
      const manualRow7 = hasGuardShifts ? findLockedOwner([0, 1, 2, 3, 4], isM82Shift) : null;
      const manualRow6 = hasGuardShifts ? findLockedOwner([5, 6], isM82Shift) : null;

      // Step A1: Row 3 (T L-V, D S-D)
      if (manualRow3) {
        row3Member = manualRow3;
      } else if (prevWeek) {
        const allPrevTStarters = pool
          .filter(m => prevSatSunT.has(m.id))
          .sort((a, b) => {
            const pa = prevSatT.has(a.id) && prevSunT.has(a.id) ? 0 : prevSunT.has(a.id) ? 1 : 2;
            const pb = prevSatT.has(b.id) && prevSunT.has(b.id) ? 0 : prevSunT.has(b.id) ? 1 : 2;
            return pa - pb;
          });
        expectedContMember = allPrevTStarters[0] || null;
        const contClean = allPrevTStarters.filter(m => hasWeekdayAvail(m) && !hasVacCurrentMonFri(m.id));
        if (contClean.length > 0) {
          row3Member = contClean[0];
        } else {
          if (expectedContMember && hasVacCurrentMonFri(expectedContMember.id)) {
            tardeReassignedForVac = expectedContMember;
          }
          const rawFallback = pool.filter(
            m => hasWeekdayAvail(m) && !hasVacCurrentMonFri(m.id) && m.id !== expectedContMember?.id
          );
          const noMonTueFallback = rawFallback.filter(m => !prevMonTueRest.has(m.id));
          const noVacFallback = (noMonTueFallback.length > 0 ? noMonTueFallback : rawFallback).sort((a, b) => {
            const pA = prevWeekdayT.has(a.id) ? 1 : 0;
            const pB = prevWeekdayT.has(b.id) ? 1 : 0;
            if (pA !== pB) return pA - pB;
            const rec = compareRecency(lastTardeWeek, a.id, b.id);
            if (rec !== 0) return rec;
            const hDiff = (histTardes.get(a.id) || 0) - (histTardes.get(b.id) || 0);
            if (hDiff !== 0) return hDiff;
            return (histWeekends.get(a.id) || 0) - (histWeekends.get(b.id) || 0);
          });
          row3Member = noVacFallback[0] || pool.find(hasWeekdayAvail) || null;
        }
      } else {
        // First week with no previous week: still respect long-term equity if available
        if (hasEquityPayload) {
          const orderedEq = [...pool]
            .filter(m => hasWeekdayAvail(m) && !hasVacCurrentMonFri(m.id))
            .sort((a, b) => {
              const rec = compareRecency(lastTardeWeek, a.id, b.id);
              if (rec !== 0) return rec;
              return (histTardes.get(a.id) || 0) - (histTardes.get(b.id) || 0);
            });
          row3Member = orderedEq[0] || pool.find(hasWeekdayAvail) || null;
        } else {
          const baseIdx = n >= 3 ? ((2 - step) % n + n) % n : 0;
          const orderedFromBase = pool.map((_, offset) => pool[(baseIdx + offset) % n]);
          row3Member =
            orderedFromBase.find(m => hasWeekdayAvail(m) && !hasVacCurrentMonFri(m.id)) ||
            orderedFromBase.find(hasWeekdayAvail) ||
            null;
        }
      }
      if (row3Member) assignedWeekdayBlockIds.add(row3Member.id);
      const row3Idx = row3Member ? pool.findIndex(m => m.id === row3Member!.id) : 0;

      // Step A2 & A3: Row 5 (M81 L-V, D S-D) and Row 7 (M82 L-V, D S-D)
      if (hasGuardShifts) {
        if (manualRow5 && !assignedWeekdayBlockIds.has(manualRow5.id)) {
          row5Member = manualRow5;
          assignedWeekdayBlockIds.add(row5Member.id);
        }
        if (manualRow7 && !assignedWeekdayBlockIds.has(manualRow7.id)) {
          row7Member = manualRow7;
          assignedWeekdayBlockIds.add(row7Member.id);
        }
        if (prevWeek) {
          if (!row5Member) {
            row5Member = pickCont(prevSatM81, prevSunM81, prevSatSunM81, prevWeekdayM81, histM81, lastM81Week, M81);
            if (row5Member) assignedWeekdayBlockIds.add(row5Member.id);
          }
          if (!row7Member) {
            row7Member = pickCont(prevSatM82, prevSunM82, prevSatSunM82, prevWeekdayM82, histM82, lastM82Week, M82);
            if (row7Member) assignedWeekdayBlockIds.add(row7Member.id);
          }
        } else {
          const pickByEquityOrOffset = (rel: number, guardShift: ShiftType, lastMap: Map<string, string>, histMap: Map<string, number>) => {
            const avail = pool.filter(m => !assignedWeekdayBlockIds.has(m.id) && hasWeekdayAvail(m) && canDoGuard(m, guardShift));
            if (hasEquityPayload) {
              const clean = avail.filter(m => !hasVacCurrentMonFri(m.id));
              const ord = (clean.length > 0 ? clean : avail).sort((a, b) => {
                const rec = compareRecency(lastMap, a.id, b.id);
                if (rec !== 0) return rec;
                return (histMap.get(a.id) || 0) - (histMap.get(b.id) || 0);
              });
              return ord[0] || null;
            }
            const targetIdx = (row3Idx + rel) % n;
            const ord = pool.map((_, off) => pool[(targetIdx + off) % n]);
            return (
              ord.find(m => !assignedWeekdayBlockIds.has(m.id) && hasWeekdayAvail(m) && !hasVacCurrentMonFri(m.id) && canDoGuard(m, guardShift)) ||
              ord.find(m => !assignedWeekdayBlockIds.has(m.id) && hasWeekdayAvail(m) && canDoGuard(m, guardShift)) ||
              null
            );
          };
          if (!row5Member) {
            row5Member = pickByEquityOrOffset(2, M81, lastM81Week, histM81);
            if (row5Member) assignedWeekdayBlockIds.add(row5Member.id);
          }
          if (!row7Member) {
            row7Member = pickByEquityOrOffset(4, M82, lastM82Week, histM82);
            if (row7Member) assignedWeekdayBlockIds.add(row7Member.id);
          }
        }
      }

      // Step B: Row 2 (S-D T), Row 4 (S-D M81), Row 6 (S-D M82) — STRICT LONG-TERM EQUITY!
      const assignedWeekendIds = new Set<string>();
      if (manualRow2) assignedWeekendIds.add(manualRow2.id);
      if (manualRow4) assignedWeekendIds.add(manualRow4.id);
      if (manualRow6) assignedWeekendIds.add(manualRow6.id);

      const pickWeekendBlock = (
        histPrimary: Map<string, number>,
        lastPrimary: Map<string, string>,
        prevWkdayPrimary: Set<string>,
        prevSatSunPrimary: Set<string>,
        preferredRelFromRow3: number,
        guardShift?: ShiftType
      ): TeamMember | null => {
        const excludeFinished = pool.filter(
          m => !assignedWeekdayBlockIds.has(m.id) && !assignedWeekendIds.has(m.id) && (!guardShift || canDoGuard(m, guardShift))
        );
        const allowFallback = pool.filter(
          m => m.id !== row3Member?.id && !assignedWeekendIds.has(m.id) && (!guardShift || canDoGuard(m, guardShift))
        );
        const basePool = excludeFinished.length > 0 ? excludeFinished : allowFallback;
        const cleanVacPool = basePool.filter(m => !cannotStartTardeBlock(m.id) && !mustRestWeekendBeforeVac(m.id));
        const noPreVacPool = cleanVacPool.length > 0 ? cleanVacPool : basePool.filter(m => !mustRestWeekendBeforeVac(m.id));
        const effPool = noPreVacPool.length > 0 ? noPreVacPool : basePool;
        const both = effPool.filter(hasBothWeekendAvail);
        const cands = both.length > 0 ? both : effPool.filter(hasAnyWeekendAvail);
        if (cands.length === 0) return null;

        if (!prevWeek && !hasEquityPayload) {
          const targetIdx = (row3Idx + preferredRelFromRow3 + n) % n;
          cands.sort(
            (a, b) =>
              cyclicFwdDist(targetIdx, pool.findIndex(m => m.id === a.id)) -
              cyclicFwdDist(targetIdx, pool.findIndex(m => m.id === b.id))
          );
        } else {
          cands.sort((a, b) => {
            // 1. Never work two consecutive weekends if another tech rested last weekend
            const wkA = prevWeekendWorkers.has(a.id) ? 1 : 0;
            const wkB = prevWeekendWorkers.has(b.id) ? 1 : 0;
            if (wkA !== wkB) return wkA - wkB;
            // 2. If someone rested L-M last week, prioritize them to WORK Sat-Sun this week!
            const lmA = prevMonTueRest.has(a.id) ? 0 : 1;
            const lmB = prevMonTueRest.has(b.id) ? 0 : 1;
            if (lmA !== lmB) return lmA - lmB;
            // 3. Don't repeat the exact same weekday/weekend guard immediately after doing it
            if (prevWkdayPrimary.has(a.id) !== prevWkdayPrimary.has(b.id)) {
              return prevWkdayPrimary.has(a.id) ? 1 : -1;
            }
            if (prevSatSunPrimary.has(a.id) !== prevSatSunPrimary.has(b.id)) {
              return prevSatSunPrimary.has(a.id) ? 1 : -1;
            }
            // 4. Strong equity: who has gone LONGEST without doing this specific shift (e.g. Tarde)?
            const recPrimary = compareRecency(lastPrimary, a.id, b.id);
            if (recPrimary !== 0) return recPrimary;
            // 5. Lowest cumulative days of this specific shift across ALL historical weeks
            const hDiff = (histPrimary.get(a.id) || 0) - (histPrimary.get(b.id) || 0);
            if (hDiff !== 0) return hDiff;
            // 6. Fair weekends: who has gone longest without working a weekend, then fewest total weekend days
            const recWknd = compareRecency(lastWeekendWeek, a.id, b.id);
            if (recWknd !== 0) return recWknd;
            const hwDiff = (histWeekends.get(a.id) || 0) - (histWeekends.get(b.id) || 0);
            if (hwDiff !== 0) return hwDiff;
            // 7. Avoid doubling up right after finishing any other block
            const pAnyA = prevWeekdayT.has(a.id) || prevWeekdayM81.has(a.id) || prevWeekdayM82.has(a.id) ? 1 : 0;
            const pAnyB = prevWeekdayT.has(b.id) || prevWeekdayM81.has(b.id) || prevWeekdayM82.has(b.id) ? 1 : 0;
            if (pAnyA !== pAnyB) return pAnyA - pAnyB;
            return (
              cyclicBackDist(row3Idx, pool.findIndex(m => m.id === a.id)) -
              cyclicBackDist(row3Idx, pool.findIndex(m => m.id === b.id))
            );
          });
        }
        return cands[0];
      };

      // Pick T starter first (row 2)
      row2Member = manualRow2 || pickWeekendBlock(histTardes, lastTardeWeek, prevWeekdayT, prevSatSunT, -1);
      if (row2Member) assignedWeekendIds.add(row2Member.id);

      // Pick M81 starter (row 4) and M82 starter (row 6)
      if (hasGuardShifts) {
        row4Member = manualRow4 || pickWeekendBlock(histM81, lastM81Week, prevWeekdayM81, prevSatSunM81, 1, M81);
        if (row4Member) assignedWeekendIds.add(row4Member.id);
        row6Member = manualRow6 || pickWeekendBlock(histM82, lastM82Week, prevWeekdayM82, prevSatSunM82, 3, M82);
        if (row6Member) assignedWeekendIds.add(row6Member.id);
      } else {
        row4Member = pickWeekendBlock(histWeekends, lastWeekendWeek, new Set(), new Set(), 1);
        if (row4Member) assignedWeekendIds.add(row4Member.id);
        row6Member = pickWeekendBlock(histWeekends, lastWeekendWeek, new Set(), new Set(), 3);
        if (row6Member) assignedWeekendIds.add(row6Member.id);
      }
    }

    // Step D: Build editable cell matrix for SSTT ('abs' | 'rest' | 'M' | 'M81' | 'M82' | 'T')
    type CellKind = 'abs' | 'rest' | 'M' | 'M81' | 'M82' | 'T';
    const isMorningKind = (c?: CellKind) => c === 'M' || c === 'M81' || c === 'M82';
    const grid = new Map<string, CellKind[]>();
    const maxWMap = new Map<string, number>();

    const shiftIdToCellKind = (shiftId: string): CellKind => {
      const sh = shiftById.get(shiftId);
      if (!sh) return 'M';
      if (isAbsenceShift(sh)) {
        return isRestShiftEntry(sh) ? 'rest' : 'abs';
      }
      if (sh.id === T.id || classifyShiftPeriod(sh) === 'tarde') return 'T';
      if (hasGuardShifts && isM81Shift(sh)) return 'M81';
      if (hasGuardShifts && isM82Shift(sh)) return 'M82';
      return 'M';
    };

    const preVacRestMembers: string[] = [];
    const monTueRuleAppliedMembers: string[] = [];
    const initRow = (m: TeamMember, pattern: CellKind[]) => {
      const row: CellKind[] = [];
      let lockedCount = 0;
      const forcePreVacWkndRest = mustRestWeekendBeforeVac(m.id);
      if (forcePreVacWkndRest) preVacRestMembers.push(m.name);
      for (let d = 0; d < 7; d++) {
        const manualId = lockedExistingMap.get(`${m.id}::${d}`);
        if (isLockedAbs(m.id, d)) {
          row.push('abs');
          lockedCount += 1;
        } else if (manualId) {
          const k = shiftIdToCellKind(manualId);
          row.push(k);
          if (k === 'abs') lockedCount += 1;
        } else if (
          isUnavailable(m, d) ||
          memberLockedRest.get(m.id)?.has(d) ||
          (forcePreVacWkndRest && (d === 5 || d === 6))
        ) {
          row.push('rest');
        } else {
          row.push(pattern[d]);
        }
      }
      const baseMaxW = ssttProfile.respectConstraints ? Math.max(1, Math.min(7, Number(m.maxWeeklyShifts || 5))) : 5;
      maxWMap.set(m.id, Math.min(baseMaxW, Math.max(0, 7 - lockedCount)));
      grid.set(m.id, row);
    };

    fixedMorningMembers.forEach(m => {
      initRow(m, ['M', 'M', 'M', 'M', 'M', 'rest', 'rest']);
    });

    const wkndM81Kind: CellKind = hasGuardShifts ? 'M81' : 'M';
    const wkndM82Kind: CellKind = hasGuardShifts ? 'M82' : 'M';

    pool.forEach(m => {
      if (row3Member && m.id === row3Member.id) {
        initRow(m, ['T', 'T', 'T', 'T', 'T', 'rest', 'rest']);
      } else if (row5Member && m.id === row5Member.id) {
        initRow(m, ['M81', 'M81', 'M81', 'M81', 'M81', 'rest', 'rest']);
      } else if (row7Member && m.id === row7Member.id) {
        initRow(m, ['M82', 'M82', 'M82', 'M82', 'M82', 'rest', 'rest']);
      } else if (row2Member && m.id === row2Member.id) {
        initRow(m, ['M', 'M', 'M', 'rest', 'rest', 'T', 'T']);
      } else if (row4Member && m.id === row4Member.id) {
        initRow(m, ['M', 'M', 'M', 'rest', 'rest', wkndM81Kind, wkndM81Kind]);
      } else if (row6Member && m.id === row6Member.id) {
        initRow(m, ['M', 'M', 'M', 'rest', 'rest', wkndM82Kind, wkndM82Kind]);
      } else if (prevMonTueRest.has(m.id) && !mustRestWeekendBeforeVac(m.id)) {
        // After resting Mon+Tue last week, MUST NOT rest Sat+Sun -> prefer Wed+Thu rest and work Sat+Sun
        monTueRuleAppliedMembers.push(m.name);
        initRow(m, ['M', 'M', 'rest', 'rest', 'M', 'M', 'M']);
      } else {
        initRow(m, ['M', 'M', 'M', 'M', 'M', 'rest', 'rest']);
      }
    });

    const countWorked = (mId: string) =>
      (grid.get(mId) || []).filter(c => c === 'M' || c === 'M81' || c === 'M82' || c === 'T').length;
    const countExactKind = (d: number, kind: CellKind, includeFixed = true) => {
      let c = 0;
      const list = includeFixed ? orderedSstt : pool;
      list.forEach(m => {
        if (grid.get(m.id)?.[d] === kind) c += 1;
      });
      return c;
    };
    const countMorning = (d: number) => {
      let c = 0;
      orderedSstt.forEach(m => {
        if (isMorningKind(grid.get(m.id)?.[d])) c += 1;
      });
      return c;
    };
    const countTWeek = (mId: string) => (grid.get(mId) || []).filter(c => c === 'T').length;

    // Step E1: Repair pass — guarantee exactly 1 T per day (0..6)
    for (let d = 0; d < 7; d++) {
      let tCount = countExactKind(d, 'T');
      const primaryOwner = d >= 5 ? row2Member : row3Member;
      const vacBlockedForT = (mId: string) =>
        d >= 5 ? cannotStartTardeBlock(mId) || mustRestWeekendBeforeVac(mId) : hasVacCurrentMonFri(mId);
      if (tCount === 0) {
        if (
          primaryOwner &&
          !vacBlockedForT(primaryOwner.id) &&
          grid.get(primaryOwner.id)?.[d] === 'rest' &&
          isAvailable(primaryOwner, d)
        ) {
          grid.get(primaryOwner.id)![d] = 'T';
          tCount = 1;
        } else {
          const mCands = pool
            .filter(m => isMorningKind(grid.get(m.id)?.[d]))
            .sort((a, b) => {
              const plainA = grid.get(a.id)?.[d] === 'M' ? 0 : 1;
              const plainB = grid.get(b.id)?.[d] === 'M' ? 0 : 1;
              if (plainA !== plainB) return plainA - plainB;
              const vacA = vacBlockedForT(a.id) ? 1 : 0;
              const vacB = vacBlockedForT(b.id) ? 1 : 0;
              if (vacA !== vacB) return vacA - vacB;
              const ownA = a.id === primaryOwner?.id ? 0 : 1;
              const ownB = b.id === primaryOwner?.id ? 0 : 1;
              if (ownA !== ownB) return ownA - ownB;
              const adjA = (d > 0 && grid.get(a.id)?.[d - 1] === 'T') || (d < 6 && grid.get(a.id)?.[d + 1] === 'T') ? 0 : 1;
              const adjB = (d > 0 && grid.get(b.id)?.[d - 1] === 'T') || (d < 6 && grid.get(b.id)?.[d + 1] === 'T') ? 0 : 1;
              if (adjA !== adjB) return adjA - adjB;
              return (histTardes.get(a.id) || 0) + countTWeek(a.id) - ((histTardes.get(b.id) || 0) + countTWeek(b.id));
            });
          if (mCands.length > 0) {
            grid.get(mCands[0].id)![d] = 'T';
            tCount = 1;
          } else {
            const restCands = pool
              .filter(m => grid.get(m.id)?.[d] === 'rest' && isAvailable(m, d) && !vacBlockedForT(m.id))
              .sort((a, b) => countWorked(a.id) - countWorked(b.id));
            if (restCands.length > 0) {
              const chosen = restCands[0];
              grid.get(chosen.id)![d] = 'T';
              if (countWorked(chosen.id) > (maxWMap.get(chosen.id) || 5)) {
                const dropDay = [3, 4, 2, 1, 0].find(wd => wd !== d && grid.get(chosen.id)?.[wd] === 'M' && countMorning(wd) > 2);
                if (dropDay !== undefined) grid.get(chosen.id)![dropDay] = 'rest';
              }
              tCount = 1;
            }
          }
        }
      } else if (tCount > 1) {
        const tMembers = orderedSstt.filter(m => grid.get(m.id)?.[d] === 'T');
        const primaryId = primaryOwner?.id;
        tMembers.sort((a, b) => (a.id === primaryId ? -1 : b.id === primaryId ? 1 : 0));
        for (let k = 1; k < tMembers.length; k++) {
          grid.get(tMembers[k].id)![d] = 'M';
        }
      }
    }

    // Step E1b: Repair pass — guarantee exactly 1 M81 and 1 M82 per day (0..6) when active
    if (hasGuardShifts) {
      const repairGuard = (
        kind: 'M81' | 'M82',
        shift: ShiftType,
        primaryWkday: TeamMember | null,
        primaryWknd: TeamMember | null,
        histMap: Map<string, number>
      ) => {
        for (let d = 0; d < 7; d++) {
          const cnt = countExactKind(d, kind);
          const owner = d >= 5 ? primaryWknd : primaryWkday;
          if (cnt === 0) {
            const plainMCands = pool
              .filter(m => grid.get(m.id)?.[d] === 'M' && canDoGuard(m, shift))
              .sort((a, b) => {
                const ownA = a.id === owner?.id ? 0 : 1;
                const ownB = b.id === owner?.id ? 0 : 1;
                if (ownA !== ownB) return ownA - ownB;
                return (histMap.get(a.id) || 0) - (histMap.get(b.id) || 0);
              });
            if (plainMCands.length > 0) {
              grid.get(plainMCands[0].id)![d] = kind;
            } else {
              const restCands = pool
                .filter(
                  m =>
                    grid.get(m.id)?.[d] === 'rest' &&
                    isAvailable(m, d) &&
                    canDoGuard(m, shift) &&
                    !(d >= 5 && mustRestWeekendBeforeVac(m.id)) &&
                    !(d >= 5 && (m.id === row3Member?.id || m.id === row5Member?.id || m.id === row7Member?.id))
                )
                .sort((a, b) => (histMap.get(a.id) || 0) - (histMap.get(b.id) || 0));
              if (restCands.length > 0) {
                const chosen = restCands[0];
                grid.get(chosen.id)![d] = kind;
                if (countWorked(chosen.id) > (maxWMap.get(chosen.id) || 5)) {
                  const dropDay = [3, 4, 2, 1, 0].find(wd => wd !== d && grid.get(chosen.id)?.[wd] === 'M' && countMorning(wd) > 2);
                  if (dropDay !== undefined) grid.get(chosen.id)![dropDay] = 'rest';
                }
              }
            }
          } else if (cnt > 1) {
            const list = orderedSstt.filter(m => grid.get(m.id)?.[d] === kind);
            list.sort((a, b) => (a.id === owner?.id ? -1 : b.id === owner?.id ? 1 : 0));
            for (let k = 1; k < list.length; k++) grid.get(list[k].id)![d] = 'M';
          }
        }
      };
      repairGuard('M81', M81, row5Member, row4Member, histM81);
      repairGuard('M82', M82, row7Member, row6Member, histM82);
    }

    // Step E2: Repair pass — guarantee at least 2 morning techs (M/M81/M82) on Sat & Sun
    [5, 6].forEach(d => {
      while (countMorning(d) < 2) {
        const restCands = pool
          .filter(
            m =>
              grid.get(m.id)?.[d] === 'rest' &&
              isAvailable(m, d) &&
              m.id !== row3Member?.id &&
              m.id !== row5Member?.id &&
              m.id !== row7Member?.id &&
              !mustRestWeekendBeforeVac(m.id)
          )
          .sort((a, b) => {
            const nvA = hasVacNextMonFri(a.id) ? 1 : 0;
            const nvB = hasVacNextMonFri(b.id) ? 1 : 0;
            if (nvA !== nvB) return nvA - nvB;
            const wkA = prevWeekendWorkers.has(a.id) ? 1 : 0;
            const wkB = prevWeekendWorkers.has(b.id) ? 1 : 0;
            if (wkA !== wkB) return wkA - wkB;
            const hwDiff = (histWeekends.get(a.id) || 0) - (histWeekends.get(b.id) || 0);
            if (hwDiff !== 0) return hwDiff;
            return countWorked(a.id) - countWorked(b.id);
          });
        const cand = restCands[0];
        if (!cand) break;
        const row = grid.get(cand.id)!;
        if (hasGuardShifts && countExactKind(d, 'M81') === 0 && canDoGuard(cand, M81)) row[d] = 'M81';
        else if (hasGuardShifts && countExactKind(d, 'M82') === 0 && canDoGuard(cand, M82)) row[d] = 'M82';
        else row[d] = 'M';
        if (countWorked(cand.id) > (maxWMap.get(cand.id) || 5)) {
          const dropDay = [3, 4, 2, 1, 0].find(wd => row[wd] === 'M' && countMorning(wd) > 2);
          if (dropDay !== undefined) row[dropDay] = 'rest';
        }
      }
    });

    // Step E3: Repair pass — guarantee at least 2 morning techs on weekdays (0..4)
    [0, 1, 2, 3, 4].forEach(d => {
      while (countMorning(d) < 2) {
        const cand = pool
          .filter(m => grid.get(m.id)?.[d] === 'rest' && isAvailable(m, d))
          .sort((a, b) => {
            const preA = (a.id === row2Member?.id || a.id === row4Member?.id || a.id === row6Member?.id) && d >= 3 ? 1 : 0;
            const preB = (b.id === row2Member?.id || b.id === row4Member?.id || b.id === row6Member?.id) && d >= 3 ? 1 : 0;
            if (preA !== preB) return preA - preB;
            return countWorked(a.id) - countWorked(b.id);
          })[0];
        if (!cand) break;
        const row = grid.get(cand.id)!;
        row[d] = 'M';
        if (countWorked(cand.id) > (maxWMap.get(cand.id) || 5)) {
          const dropDay = [3, 4, 2, 1, 0].find(wd => wd !== d && row[wd] === 'M' && countMorning(wd) > 2);
          if (dropDay !== undefined) row[dropDay] = 'rest';
        }
      }
    });

    // Warn if the mandatory 7-day Sat→Fri Tarde block was interrupted/reassigned due to planned vacation or unavailability
    if (tardeReassignedForVac) {
      warnings.push(
        `SSTT tardes modificadas por vacaciones: ${tardeReassignedForVac.name} tiene vacaciones planificadas L–V; se reasignó la Tarde a ${row3Member?.name || 'sustituto'}.`
      );
    } else if (expectedContMember && (!row3Member || row3Member.id !== expectedContMember.id)) {
      warnings.push(
        `SSTT bloque Tarde 7 días: ${expectedContMember.name} empezó el sábado/domingo pero no está disponible L–V para completarlo (se asignó sustitución).`
      );
    } else if (row3Member) {
      const missingMonFri = [0, 1, 2, 3, 4].filter(d => grid.get(row3Member!.id)?.[d] !== 'T');
      if (missingMonFri.length > 0) {
        const missingLabels = missingMonFri.map(d => DAYS[d].full).join(', ');
        warnings.push(
          `SSTT bloque Tarde 7 días: ${row3Member.name} no pudo completar T en ${missingLabels} por ausencia/descanso fijado.`
        );
      }
    }
    if (row2Member) {
      const missingSatSun = [5, 6].filter(d => grid.get(row2Member!.id)?.[d] !== 'T');
      if (missingSatSun.length > 0) {
        const missingLabels = missingSatSun.map(d => DAYS[d].full).join(', ');
        warnings.push(
          `SSTT bloque Tarde 7 días: ${row2Member.name} no pudo iniciar T en ${missingLabels} (se cubrió con relevo).`
        );
      }
    }

    // Step E4: Enforce L–M → NO S–D rule (prefer X–J rest) on rotating pool when not forced by continuation/vacations/manual locks
    pool.forEach(m => {
      const row = grid.get(m.id);
      if (!row) return;
      const restedMonTuePrev = prevMonTueRest.has(m.id);
      const restsMonTueCurr = row[0] === 'rest' && row[1] === 'rest';
      const restsSatSunCurr = row[5] === 'rest' && row[6] === 'rest';
      if ((restedMonTuePrev || restsMonTueCurr) && restsSatSunCurr && !mustRestWeekendBeforeVac(m.id)) {
        const satSunManual = lockedExistingMap.has(`${m.id}::5`) || lockedExistingMap.has(`${m.id}::6`);
        const isFinishingBlock = m.id === row3Member?.id || m.id === row5Member?.id || m.id === row7Member?.id;
        if (!satSunManual && !isFinishingBlock && isAvailable(m, 5) && isAvailable(m, 6)) {
          // Prefer Wed (2) & Thu (3) as replacement rest days
          if (row[2] === 'M' && row[3] === 'M' && !lockedExistingMap.has(`${m.id}::2`) && !lockedExistingMap.has(`${m.id}::3`)) {
            row[2] = 'rest';
            row[3] = 'rest';
            row[5] = 'M';
            row[6] = 'M';
            if (!monTueRuleAppliedMembers.includes(m.name)) monTueRuleAppliedMembers.push(m.name);
          }
        }
      }
    });

    // Emit SSTT assignments and build summary
    const tEnd = row3Member?.name || 'sin cubrir';
    const tStart = row2Member?.name || 'sin cubrir';
    const m81End = row5Member?.name || 'sin cubrir';
    const m81Start = row4Member?.name || 'sin cubrir';
    const m82End = row7Member?.name || 'sin cubrir';
    const m82Start = row6Member?.name || 'sin cubrir';
    summaryLines.push(
      hasGuardShifts
        ? `SSTT (Sáb→Vie · 7 días seguidos): T L–V ${tEnd} / S–D ${tStart} · M81 L–V ${m81End} / S–D ${m81Start} · M82 L–V ${m82End} / S–D ${m82Start}${
            preVacRestMembers.length > 0 ? ` · Descanso S–D previo a vacaciones: ${preVacRestMembers.join(', ')}` : ''
          }${
            monTueRuleAppliedMembers.length > 0 ? ` · Tras L–M libre → X–J libre: ${monTueRuleAppliedMembers.join(', ')}` : ''
          }`
        : `SSTT (7 días T seguidos Sáb→Vie): Fin bloque L–V ${tEnd} (3–7/7) · Nuevo bloque S–D ${tStart} (1–2/7, sigue L–V) · Finde M: ${[row4Member?.name, row6Member?.name].filter(Boolean).join(', ') || '—'}${
            preVacRestMembers.length > 0 ? ` · Descanso S–D previo a vacaciones: ${preVacRestMembers.join(', ')}` : ''
          }${
            monTueRuleAppliedMembers.length > 0 ? ` · Tras L–M libre → X–J libre: ${monTueRuleAppliedMembers.join(', ')}` : ''
          }`
    );

    orderedSstt.forEach(m => {
      const row = grid.get(m.id)!;
      const lockedW = memberLockedWorkShift.get(m.id);
      for (let d = 0; d < 7; d++) {
        const absId = lockedAbsences.get(`${m.id}::${d}`);
        if (absId || row[d] === 'abs') {
          if (absId) {
            assignments.push({ dayIndex: d, shiftTypeId: absId, memberId: m.id, memberName: m.name, note: '' });
          }
          continue;
        }
        const manualId = lockedExistingMap.get(`${m.id}::${d}`);
        if (manualId) {
          assignments.push({ dayIndex: d, shiftTypeId: manualId, memberId: m.id, memberName: m.name, note: '' });
          continue;
        }
        if (row[d] === 'rest') {
          if (ssttCfg.markFree && freeShift) {
            assignments.push({ dayIndex: d, shiftTypeId: freeShift.id, memberId: m.id, memberName: m.name, note: '' });
          }
          continue;
        }
        const shiftId =
          row[d] === 'T'
            ? T.id
            : row[d] === 'M81'
            ? M81.id
            : row[d] === 'M82'
            ? M82.id
            : lockedW
            ? lockedW.id
            : M.id;
        assignments.push({ dayIndex: d, shiftTypeId: shiftId, memberId: m.id, memberName: m.name, note: '' });
      }
    });

    for (let d = 0; d < 7; d++) {
      const mCnt = countMorning(d);
      const tCnt = countExactKind(d, 'T');
      const m81Cnt = hasGuardShifts ? countExactKind(d, 'M81') : 1;
      const m82Cnt = hasGuardShifts ? countExactKind(d, 'M82') : 1;
      if (mCnt < 2 || tCnt < 1 || m81Cnt < 1 || m82Cnt < 1) {
        const prefix = d >= 5 ? 'Finde SSTT ' : 'SSTT ';
        const parts: string[] = [];
        if (mCnt < 2) parts.push(`Mañana ${mCnt}/2 mín.`);
        if (tCnt < 1) parts.push(`Tarde ${tCnt}/1 mín.`);
        if (hasGuardShifts && m81Cnt < 1) parts.push('M81 0/1');
        if (hasGuardShifts && m82Cnt < 1) parts.push('M82 0/1');
        warnings.push(`${prefix}${DAYS[d].full}: ${parts.join(', ')}`);
      }
    }
  }

  // Piscina Low Season (Nov–Feb or forced): 1 titular does N consecutive morning days (default 10)
  // + R consecutive rest days (default 4), covered ONLY during those R days by the fijo discontinuo!
  let piscinaHandledByLowSeason = false;
  const shouldRunPiscinaLow =
    (targetGroup === 'piscina' || targetGroup === 'all') &&
    piscinaGroup.length > 0 &&
    isPiscinaLowSeasonActive(piscinaProfile, payload.weekStart);

  if (shouldRunPiscinaLow) {
    const piscinaWorkShifts = workShifts.filter(s => s.id.startsWith('piscina_') || s.id.startsWith('turno_piscina_') || s.id === 'turno_m6');
    const poolWorkFallback = piscinaWorkShifts.length > 0 ? piscinaWorkShifts : workShifts;
    const pmShift =
      poolWorkFallback.find(s => s.id === 'turno_piscina_m') ||
      poolWorkFallback.find(s => normPlannerText(s.code) === 'm') ||
      poolWorkFallback.find(s => classifyShiftPeriod(s) === 'manana') ||
      poolWorkFallback[0];
    const coverShift = pmShift;

    if (pmShift && coverShift) {
      piscinaHandledByLowSeason = true;
      const workDays = Math.max(1, Math.min(20, Number(piscinaProfile.piscinaLowWorkDays || 10)));
      const restDays = Math.max(1, Math.min(10, Number(piscinaProfile.piscinaLowRestDays || 4)));
      const cycleLen = workDays + restDays;

      const isFullWeekLockedAbs = (mId: string) =>
        [0, 1, 2, 3, 4, 5, 6].every(d => lockedAbsences.has(`${mId}::${d}`));

      const availPiscina = piscinaGroup.filter(m => !isFullWeekLockedAbs(m.id));
      const explicitMain = piscinaProfile.piscinaMainMemberId
        ? piscinaGroup.find(m => m.id === piscinaProfile.piscinaMainMemberId)
        : undefined;
      const explicitFd = piscinaProfile.piscinaFdMemberId
        ? piscinaGroup.find(m => m.id === piscinaProfile.piscinaFdMemberId)
        : undefined;

      const mainMember =
        (explicitMain && !isFullWeekLockedAbs(explicitMain.id) ? explicitMain : undefined) ||
        availPiscina.find(m => !isFdPiscineroMember(m) && m.id !== explicitFd?.id) ||
        availPiscina[0] ||
        null;

      const fdMember =
        (explicitFd && explicitFd.id !== mainMember?.id && !isFullWeekLockedAbs(explicitFd.id)
          ? explicitFd
          : undefined) ||
        availPiscina.find(m => m.id !== mainMember?.id && isFdPiscineroMember(m)) ||
        availPiscina.find(m => m.id !== mainMember?.id) ||
        null;

      const utcDayNum = (iso: string) => {
        const [y, mo, da] = String(iso || '').split('-').map(Number);
        if (!y || !mo || !da) return NaN;
        return Math.floor(Date.UTC(y, mo - 1, da) / 86400000);
      };

      // Compute cycle offset [0..cycleLen-1] for dayIndex 0 (Monday) of payload.weekStart
      let mondayCyclePos = ((Number(payload.rotationStep || 0) * 7) % cycleLen + cycleLen) % cycleLen;
      const anchorIso = String(piscinaProfile.piscinaCycleAnchorDate || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(anchorIso) && /^\d{4}-\d{2}-\d{2}$/.test(payload.weekStart)) {
        const diff = utcDayNum(payload.weekStart) - utcDayNum(anchorIso);
        if (Number.isFinite(diff)) {
          mondayCyclePos = ((diff % cycleLen) + cycleLen) % cycleLen;
        }
      } else if (mainMember && previousWeeks.length > 0) {
        // Infer exact cycle position by counting consecutive trailing work or rest days for mainMember
        const histKinds: Array<'W' | 'R' | 'X'> = [];
        previousWeeks.forEach(pw => {
          for (let d = 0; d < 7; d++) {
            const ent = (pw.entries || []).find(
              e =>
                Number(e.dayIndex) === d &&
                ((e.memberId && e.memberId === mainMember.id) ||
                  normPlannerText(e.memberName) === normPlannerText(mainMember.name))
            );
            if (!ent) {
              histKinds.push('X');
              continue;
            }
            const sh =
              (ent.shiftTypeId ? shiftById.get(ent.shiftTypeId) : undefined) ||
              activeShifts.find(s => normPlannerText(s.name) === normPlannerText(ent.shiftName));
            if (!sh) {
              histKinds.push('X');
            } else if (isAbsenceShift(sh)) {
              const codeUp = String(sh.code || '').trim().toUpperCase();
              histKinds.push(sh.id === 'estado_libre' || codeUp === 'D' || codeUp === 'L' ? 'R' : 'X');
            } else {
              histKinds.push('W');
            }
          }
        });
        let idx = histKinds.length - 1;
        while (idx >= 0 && histKinds[idx] === 'X') idx--;
        if (idx >= 0) {
          const lastKind = histKinds[idx];
          let streak = 0;
          while (idx >= 0 && histKinds[idx] === lastKind) {
            streak++;
            idx--;
          }
          if (lastKind === 'W') {
            mondayCyclePos = streak >= workDays ? workDays : streak;
          } else if (lastKind === 'R') {
            mondayCyclePos = streak >= restDays ? 0 : workDays + streak;
          }
        }
      }

      const preVacRestNames: string[] = [];
      const titularWorkedDays: string[] = [];
      const fdCoverDays: string[] = [];

      // Emit locked absences for every inactive / absent pool member
      piscinaGroup.forEach(m => {
        if (m.id === mainMember?.id || m.id === fdMember?.id) return;
        for (let d = 0; d < 7; d++) {
          const absId = lockedAbsences.get(`${m.id}::${d}`);
          if (absId) {
            assignments.push({ dayIndex: d, shiftTypeId: absId, memberId: m.id, memberName: m.name, note: '' });
          }
        }
      });

      const mainForcePreVacWknd = mainMember ? mustRestWeekendBeforeVac(mainMember.id) : false;
      if (mainMember && mainForcePreVacWknd) preVacRestNames.push(mainMember.name);

      for (let d = 0; d < 7; d++) {
        const cyclePos = (mondayCyclePos + d) % cycleLen;
        const isMainRestSlot = cyclePos >= workDays;
        const mainAbsId = mainMember ? lockedAbsences.get(`${mainMember.id}::${d}`) : undefined;
        const fdAbsId = fdMember ? lockedAbsences.get(`${fdMember.id}::${d}`) : undefined;
        const mainMustRest = Boolean(mainMember && mainForcePreVacWknd && (d === 5 || d === 6));
        const mainNeedsCover = !mainMember || Boolean(mainAbsId) || isMainRestSlot || mainMustRest;

        if (mainMember) {
          if (mainAbsId) {
            assignments.push({ dayIndex: d, shiftTypeId: mainAbsId, memberId: mainMember.id, memberName: mainMember.name, note: '' });
          } else if (isMainRestSlot || mainMustRest) {
            if (piscinaCfg.markFree && freeShift) {
              assignments.push({ dayIndex: d, shiftTypeId: freeShift.id, memberId: mainMember.id, memberName: mainMember.name, note: '' });
            }
          } else {
            assignments.push({ dayIndex: d, shiftTypeId: pmShift.id, memberId: mainMember.id, memberName: mainMember.name, note: '' });
            titularWorkedDays.push(DAYS[d].short);
          }
        }

        if (fdMember) {
          if (fdAbsId) {
            assignments.push({ dayIndex: d, shiftTypeId: fdAbsId, memberId: fdMember.id, memberName: fdMember.name, note: '' });
          } else if (mainNeedsCover) {
            assignments.push({ dayIndex: d, shiftTypeId: coverShift.id, memberId: fdMember.id, memberName: fdMember.name, note: '' });
            fdCoverDays.push(DAYS[d].short);
          }
          // During the titular's 10 working days, FD stays unassigned (only called in to cover the 4 rest days)
        } else if (mainNeedsCover && !isMainRestSlot) {
          warnings.push(`Piscina (temp. baja) ${DAYS[d].full}: sin fijo discontinuo disponible para cubrir.`);
        } else if (isMainRestSlot && !fdMember) {
          warnings.push(`Piscina (temp. baja) ${DAYS[d].full}: descanso del titular sin cobertura de fijo discontinuo.`);
        }
      }

      const coverLabel = `Mañana (${coverShift.code})`;
      summaryLines.push(
        `Piscina (Temp. baja ${workDays}M + ${restDays}D · solo Mañana): Titular ${mainMember?.name || 'sin titular'} (${titularWorkedDays.join(', ') || 'descanso/ausencia'}) · Cobertura FD ${fdMember?.name || 'ninguno'} ${
          fdCoverDays.length > 0 ? `${fdCoverDays.join(', ')} en ${coverLabel}` : 'sin días esta semana'
        }${preVacRestNames.length > 0 ? ` · Descanso S–D previo a vacaciones: ${preVacRestNames.join(', ')}` : ''}`
      );
      if (mainMember && /^\d{4}-\d{2}-\d{2}$/.test(payload.weekStart)) {
        const weekEndPos = (mondayCyclePos + 6) % cycleLen;
        void addDays(payload.weekStart, 6);
        void weekEndPos;
      }
    }
  }

  const genericMembers = (() => {
    let list = orderedMembers;
    if (targetGroup === 'sstt') list = ssttGroup;
    else if (targetGroup === 'piscina') list = piscinaGroup;
    if (ssttHandledBySatFri) list = list.filter(m => isPiscineroMember(m));
    if (piscinaHandledByLowSeason) list = list.filter(m => !isPiscineroMember(m));
    return list;
  })();

  const memberPlans = genericMembers.map(member => {
    const isPiscinero = isPiscineroMember(member);
    const cfg = isPiscinero ? piscinaCfg : ssttCfg;
    const prof = cfg.profile;
    const groupMembers = isPiscinero ? piscinaGroup : ssttGroup;
    const groupIdx = Math.max(0, groupMembers.findIndex(x => x.id === member.id));

    let allowedWork = prof.respectConstraints
      ? getAllowedShiftsForMember(member, workShifts)
      : [...workShifts];
    if (excludeTardeSet.has(member.id)) {
      const nonTarde = allowedWork.filter(s => classifyShiftPeriod(s) !== 'tarde');
      if (nonTarde.length > 0) allowedWork = nonTarde;
    }
    if (allowedWork.length === 0) allowedWork = workShifts;

    let targetShift: ShiftType | null = memberLockedWorkShift.get(member.id) || null;
    const prevRestDays = new Set<number>();
    let prevSundayWasNight = false;

    if (prevWeek && Array.isArray(prevWeek.entries)) {
      const mPrevEntries = prevWeek.entries.filter(
        e => (e.memberId && e.memberId === member.id) || normPlannerText(e.memberName) === normPlannerText(member.name)
      );
      const workCountsByShift = new Map<string, number>();
      const workedDays = new Set<number>();

      mPrevEntries.forEach(e => {
        const matchedW = allowedWork.find(
          s => (e.shiftTypeId && s.id === e.shiftTypeId) || normPlannerText(s.name) === normPlannerText(e.shiftName)
        );
        if (matchedW) {
          workedDays.add(Number(e.dayIndex));
          workCountsByShift.set(matchedW.id, (workCountsByShift.get(matchedW.id) || 0) + 1);
          if (Number(e.dayIndex) === 6 && classifyShiftPeriod(matchedW) === 'noche') {
            prevSundayWasNight = true;
          }
        }
      });
      for (let d = 0; d < 7; d++) {
        if (!workedDays.has(d)) prevRestDays.add(d);
      }

      if (!targetShift && workCountsByShift.size > 0 && prof.rotationMode !== 'fixed_shift_rotate_rest') {
        let bestShiftId: string | null = null;
        let bestCount = -1;
        workCountsByShift.forEach((cnt, sId) => {
          if (cnt > bestCount) {
            bestCount = cnt;
            bestShiftId = sId;
          }
        });
        const prevIdx = allowedWork.findIndex(s => s.id === bestShiftId);
        if (prevIdx !== -1) {
          targetShift =
            cfg.weeklyRotate && allowedWork.length > 1
              ? allowedWork[(prevIdx + 1) % allowedWork.length]
              : allowedWork[prevIdx];
        }
      }
    }

    if (!targetShift) {
      const prefShift = allowedWork.find(s => (member.preferredShiftIds || []).includes(s.id));
      if (prefShift && (!cfg.weeklyRotate || prof.rotationMode === 'fixed_shift_rotate_rest')) {
        targetShift = prefShift;
      } else if (prof.balanceTardes && allowedWork.some(s => classifyShiftPeriod(s) === 'tarde')) {
        const sortedByTardes = [...groupMembers]
          .filter(m => !excludeTardeSet.has(m.id))
          .sort((a, b) => (histTardes.get(a.id) || 0) - (histTardes.get(b.id) || 0));
        const rank = sortedByTardes.findIndex(x => x.id === member.id);
        const tardeShift = allowedWork.find(s => classifyShiftPeriod(s) === 'tarde');
        const nonTardes = allowedWork.filter(s => classifyShiftPeriod(s) !== 'tarde');
        if (rank !== -1 && tardeShift && rank < Math.max(1, Math.ceil(sortedByTardes.length / Math.max(1, allowedWork.length)))) {
          targetShift = tardeShift;
        } else if (nonTardes.length > 0) {
          targetShift = nonTardes[groupIdx % nonTardes.length];
        } else {
          targetShift = allowedWork[groupIdx % allowedWork.length];
        }
      } else {
        const prefIdx = prefShift ? allowedWork.findIndex(s => s.id === prefShift.id) : 0;
        const stepShift = prevWeek ? 1 : 0;
        targetShift = allowedWork[(groupIdx + prefIdx + stepShift) % allowedWork.length];
      }
    }

    const maxW = prof.respectConstraints ? Math.max(1, Math.min(7, Number(member.maxWeeklyShifts || 5))) : 5;
    let lockedAbsDays = 0;
    for (let d = 0; d < 7; d++) {
      if (lockedAbsences.has(`${member.id}::${d}`)) lockedAbsDays += 1;
    }
    const availableDaysCount = Math.max(0, 7 - lockedAbsDays);
    const effectiveMaxW = Math.min(maxW, availableDaysCount);
    const neededRest =
      lockedAbsDays > 0
        ? Math.max(0, Math.round((availableDaysCount * Math.max(0, 7 - maxW)) / 7))
        : Math.max(0, 7 - maxW);
    const unavailableSet = prof.respectConstraints
      ? new Set((member.unavailableDays || []).map(k => dayKeyToIndex[k]).filter(x => x !== undefined))
      : new Set<number>();
    const lockedRestSet = memberLockedRest.get(member.id) || new Set<number>();
    const restSet = new Set<number>(
      [...unavailableSet, ...lockedRestSet].filter(d => !lockedAbsences.has(`${member.id}::${d}`))
    );

    // Mandatory rule: rest weekend (Sat–Sun) immediately before starting vacation on Monday
    if (mustRestWeekendBeforeVac(member.id)) {
      if (!lockedAbsences.has(`${member.id}::5`)) restSet.add(5);
      if (!lockedAbsences.has(`${member.id}::6`)) restSet.add(6);
    }

    // Modify Tarde shift to a non-Tarde shift when the worker has planned vacations overlapping the block
    if (
      classifyShiftPeriod(targetShift) === 'tarde' &&
      (hasVacCurrentMonFri(member.id) || cannotStartTardeBlock(member.id))
    ) {
      const nonTardeAlt = allowedWork.find(s => classifyShiftPeriod(s) === 'manana') || allowedWork.find(s => classifyShiftPeriod(s) !== 'tarde');
      if (nonTardeAlt) targetShift = nonTardeAlt;
    }

    if (
      cfg.avoidNightToMorning &&
      prevSundayWasNight &&
      classifyShiftPeriod(targetShift) === 'manana' &&
      restSet.size < neededRest &&
      !lockedAbsences.has(`${member.id}::0`)
    ) {
      restSet.add(0);
    }

    const prevRestMonTue = prevMonTueRest.has(member.id) || (prevRestDays.has(0) && prevRestDays.has(1));
    const blockWeekendRest = (prevRestMonTue || (restSet.has(0) && restSet.has(1))) && !mustRestWeekendBeforeVac(member.id);

    if (restSet.size < neededRest) {
      const safeRestPool = blockWeekendRest
        ? cfg.activeRestPool.filter(p => !p.includes(5) && !p.includes(6))
        : cfg.activeRestPool;
      const poolToUse = safeRestPool.length > 0 ? safeRestPool : cfg.activeRestPool;
      let chosenPairIdx = groupIdx % poolToUse.length;
      if (blockWeekendRest) {
        // Prefer Mié–Jue [2, 3] whenever coming off Mon+Tue rest
        const wedThuIdx = poolToUse.findIndex(p => p.includes(2) && p.includes(3));
        chosenPairIdx = wedThuIdx !== -1 ? wedThuIdx : 0;
      } else if (prof.balanceWeekends && previousWeeks.length > 0) {
        const weekendRank = [...groupMembers]
          .sort((a, b) => (histWeekends.get(b.id) || 0) - (histWeekends.get(a.id) || 0));
        const needsWeekendRest = weekendRank.findIndex(x => x.id === member.id) < Math.max(1, Math.floor(groupMembers.length / 2));
        const weekendPairIdx = poolToUse.findIndex(p => p.includes(5) || p.includes(6));
        const weekdayPairIdx = poolToUse.findIndex(p => !p.includes(5) && !p.includes(6));
        if (needsWeekendRest && weekendPairIdx !== -1) {
          chosenPairIdx = weekendPairIdx;
        } else if (!needsWeekendRest && weekdayPairIdx !== -1) {
          chosenPairIdx = (weekdayPairIdx + groupIdx) % poolToUse.length;
        }
      } else if (prevWeek && prevRestDays.size > 0) {
        let bestOverlap = -1;
        let bestIdx = 0;
        poolToUse.forEach((pair, pIdx) => {
          const overlap = pair.filter(d => prevRestDays.has(d)).length;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestIdx = pIdx;
          }
        });
        chosenPairIdx = (bestIdx + (cfg.weeklyRotate || prof.rotationMode === 'fixed_shift_rotate_rest' ? 1 : 0)) % poolToUse.length;
      }
      const chosenPair = poolToUse[chosenPairIdx] || [];
      chosenPair.forEach(d => {
        if (restSet.size < neededRest && !lockedAbsences.has(`${member.id}::${d}`)) restSet.add(d);
      });
      const fallbackOrder = blockWeekendRest ? [2, 3, 1, 4, 0] : [5, 6, 4, 3, 2, 1, 0];
      for (let i = 0; i < fallbackOrder.length && restSet.size < neededRest; i++) {
        const cand = blockWeekendRest ? fallbackOrder[i] : (fallbackOrder[i] + groupIdx) % 7;
        if (!lockedAbsences.has(`${member.id}::${cand}`)) restSet.add(cand);
      }
    }

    return { member, targetShift, restSet, unavailableSet, maxW: effectiveMaxW, markFree: cfg.markFree };
  });

  memberPlans.forEach(plan => {
    const { member, targetShift, restSet, unavailableSet, maxW, markFree } = plan;
    let workedCount = 0;
    const memberRestList: string[] = [];

    for (let d = 0; d < 7; d++) {
      const absId = lockedAbsences.get(`${member.id}::${d}`);
      if (absId) {
        assignments.push({ dayIndex: d, shiftTypeId: absId, memberId: member.id, memberName: member.name, note: '' });
        continue;
      }
      const manualId = lockedExistingMap.get(`${member.id}::${d}`);
      if (manualId) {
        const sh = shiftById.get(manualId);
        if (sh && !isAbsenceShift(sh)) workedCount += 1;
        else if (isRestShiftEntry(sh)) memberRestList.push(DAYS[d].short);
        assignments.push({ dayIndex: d, shiftTypeId: manualId, memberId: member.id, memberName: member.name, note: '' });
        continue;
      }
      if (restSet.has(d) || unavailableSet.has(d) || workedCount >= maxW) {
        memberRestList.push(DAYS[d].short);
        if (markFree && freeShift) {
          assignments.push({ dayIndex: d, shiftTypeId: freeShift.id, memberId: member.id, memberName: member.name, note: '' });
        }
        continue;
      }
      workedCount += 1;
      assignments.push({ dayIndex: d, shiftTypeId: targetShift.id, memberId: member.id, memberName: member.name, note: '' });
    }
    summaryLines.push(`${member.name}: ${targetShift.code}${memberRestList.length ? ` (descansa ${memberRestList.join('-')})` : ''}`);
  });

  const balanceTardesForGroup = (groupMembers: TeamMember[], cfg: ReturnType<typeof buildGroupSettings>) => {
    if (!cfg.profile.balanceTardes || !(cfg.balanceMixed || cfg.profile.rotationMode === 'auto')) return;
    const eligibleT = groupMembers.filter(m => {
      if (excludeTardeSet.has(m.id) || memberLockedWorkShift.has(m.id)) return false;
      const allowed = cfg.profile.respectConstraints
        ? getAllowedShiftsForMember(m, workShifts)
        : workShifts;
      return allowed.some(s => classifyShiftPeriod(s) === 'tarde');
    });
    const countWeekT = (mId: string) =>
      assignments.filter(a => a.memberId === mId && classifyShiftPeriod(shiftById.get(a.shiftTypeId)) === 'tarde').length;
    const countCumT = (mId: string) => (histTardes.get(mId) || 0) + countWeekT(mId);

    for (let iter = 0; iter < 20 && eligibleT.length >= 2; iter++) {
      const list = eligibleT
        .map(m => ({ m, cum: countCumT(m.id), wk: countWeekT(m.id) }))
        .sort((a, b) => b.cum - a.cum);
      const hi = list.find(x => x.wk > 0);
      const lo = list[list.length - 1];
      if (!hi || hi.m.id === lo.m.id || hi.cum - lo.cum < 2) break;
      let swapped = false;
      for (let d = 0; d < 7 && !swapped; d++) {
        const aHi = assignments.find(a => a.memberId === hi.m.id && a.dayIndex === d);
        const aLo = assignments.find(a => a.memberId === lo.m.id && a.dayIndex === d);
        if (!aHi || !aLo) continue;
        const sHi = shiftById.get(aHi.shiftTypeId);
        const sLo = shiftById.get(aLo.shiftTypeId);
        if (!sHi || !sLo || classifyShiftPeriod(sHi) !== 'tarde' || isAbsenceShift(sLo) || classifyShiftPeriod(sLo) === 'tarde') continue;
        const loAllowed = cfg.profile.respectConstraints ? getAllowedShiftsForMember(lo.m, workShifts) : workShifts;
        const hiAllowed = cfg.profile.respectConstraints ? getAllowedShiftsForMember(hi.m, workShifts) : workShifts;
        if (loAllowed.some(s => s.id === sHi.id) && hiAllowed.some(s => s.id === sLo.id)) {
          aHi.shiftTypeId = sLo.id;
          aLo.shiftTypeId = sHi.id;
          swapped = true;
        }
      }
      if (!swapped) break;
    }
  };

  if (!ssttHandledBySatFri) {
    balanceTardesForGroup(ssttGroup, ssttCfg);
  }
  balanceTardesForGroup(piscinaGroup, piscinaCfg);

  const isPiscinaShiftCheck = (sh: ShiftType) => {
    const n = normPlannerText(sh.name || '');
    return sh.id.startsWith('turno_piscina_') || sh.id === 'turno_m6' || n.includes('piscina') || sh.code === 'M6';
  };
  for (let d = 0; d < 7; d++) {
    workShifts.forEach(sh => {
      const poolSh = isPiscinaShiftCheck(sh);
      if (targetGroup === 'sstt' && poolSh) return;
      if (targetGroup === 'piscina' && !poolSh) return;
      if (ssttHandledBySatFri && (sh.id === ssttMorningShift?.id || sh.id === ssttAfternoonShift?.id)) return;
      const count = assignments.filter(a => a.dayIndex === d && a.shiftTypeId === sh.id).length;
      if (count < Number(sh.minStaff || 0)) {
        warnings.push(`${DAYS[d].full}: ${sh.name} (${count}/${sh.minStaff} mín.)`);
      }
    });
  }

  return {
    summary: (summaryLines.join(' · ') || 'Cuadrante semanal organizado.').slice(0, 580),
    warnings: warnings.slice(0, 10),
    assignments,
  };
}

export async function callScheduleApi(payload: ScheduleApiPayload, useLocalRulesOnly = false) {
  if (useLocalRulesOnly) {
    return runLocalSmartPlanner(payload);
  }

  let idToken: string | null = null;
  try {
    const { auth } = await import('../services/firebaseClient');
    if (auth.currentUser) {
      idToken = await auth.currentUser.getIdToken();
    }
  } catch {
    idToken = null;
  }

  if (!idToken) {
    if (payload.mode === 'generate') {
      const localRes = runLocalSmartPlanner(payload);
      return {
        ...localRes,
        summary: `${localRes.summary} (Generado con motor de reglas locales).`.slice(0, 580),
      };
    }
    throw new Error('Inicia sesión con Google para usar el asistente IA o utiliza el modo de reglas locales.');
  }

  let res: Response;
  try {
    res = await fetch('/api/generate-schedule', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    if (payload.mode === 'generate') {
      const localRes = runLocalSmartPlanner(payload);
      return {
        ...localRes,
        summary: `${localRes.summary} (Generado con motor de reglas locales sin conexión al servidor IA).`.slice(0, 580),
      };
    }
    throw new Error('No hay servidor IA disponible en este alojamiento estático; puedes generar turnos con reglas locales.');
  }

  if (res.status === 404 || res.status === 405) {
    if (payload.mode === 'generate') {
      const localRes = runLocalSmartPlanner(payload);
      return {
        ...localRes,
        summary: `${localRes.summary} (Modo estático/GitHub Pages: reglas locales aplicadas).`.slice(0, 580),
      };
    }
    if (payload.mode === 'ask_criteria') {
      return {
        summary: 'Modo estático activo (sin servidor IA). Puedes escribir tus criterios manualmente o generar directamente con las reglas locales.',
        questions: [],
      };
    }
    return {
      reply: 'En alojamiento estático (GitHub Pages) no hay backend de IA conectado; escribe o edita tus reglas y pulsa Generar para usar el planificador local.',
      refinedCriteria: payload.instructions || '',
      readyToGenerate: true,
    };
  }

  const rawText = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(rawText);
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errMsg = data && typeof data.error === 'string' ? data.error : 'No se pudo completar la petición de IA.';
    throw new Error(errMsg);
  }

  if (!data) {
    throw new Error('Respuesta no válida del servidor.');
  }

  return data;
}
