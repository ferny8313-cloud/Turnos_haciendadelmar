import { AiChatMessage, GroupRuleProfile, PlanTargetGroup, RotationOptions, ShiftType, TeamMember } from '../types';
import {
  classifyShiftPeriod,
  DAYS,
  DEFAULT_ROTATION_OPTIONS,
  getAllowedShiftsForMember,
  isAbsenceShift,
  isPiscineroMember,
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
  lockedAbsences?: LockedAbsenceInput[];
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

  const lockedAbsences = new Map<string, string>();
  if (Array.isArray(payload.lockedAbsences)) {
    payload.lockedAbsences.forEach(la => {
      if (!la || !la.memberId || !la.shiftTypeId) return;
      const d = Number(la.dayIndex);
      if (Number.isInteger(d) && d >= 0 && d <= 6 && shiftById.has(la.shiftTypeId)) {
        lockedAbsences.set(`${la.memberId}::${d}`, la.shiftTypeId);
      }
    });
  }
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
        if (s.id === 'estado_asuntos' && cn.includes('asuntos')) return true;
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

  const histTardes = new Map<string, number>();
  const histWeekends = new Map<string, number>();
  orderedMembers.forEach(m => {
    histTardes.set(m.id, 0);
    histWeekends.set(m.id, 0);
  });
  previousWeeks.forEach(pw => {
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
      }
      if (sh ? classifyShiftPeriod(sh) === 'tarde' : normPlannerText(e.shiftName).includes('tarde')) {
        histTardes.set(m.id, (histTardes.get(m.id) || 0) + 1);
      }
    });
  });

  const prevWeek = previousWeeks.length > 0 ? previousWeeks[previousWeeks.length - 1] : null;
  const dayKeyToIndex: Record<string, number> = { lun: 0, mar: 1, mie: 2, jue: 3, vie: 4, sab: 5, dom: 6 };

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

    // Previous week telemetry strictly for SSTT pool
    const prevSatSunT = new Set<string>();
    const prevWeekdayT = new Set<string>();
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
          if (d === 5 || d === 6) prevSatSunT.add(m.id);
          else if (d >= 0 && d <= 4) prevWeekdayT.add(m.id);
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

    let row3Member: TeamMember | null = null;
    let row2Member: TeamMember | null = null;
    let row4Member: TeamMember | null = null;
    let row6Member: TeamMember | null = null;

    if (n > 0) {
      // Step A: Row 3 (L–V T, S–D D) — continue Sat–Sun T from previous week!
      if (prevWeek) {
        const contCandidates = pool.filter(m => prevSatSunT.has(m.id) && hasWeekdayAvail(m));
        if (contCandidates.length > 0) {
          row3Member = contCandidates[0];
        } else {
          const fallback3 = pool
            .filter(m => hasWeekdayAvail(m))
            .sort((a, b) => {
              const pA = prevWeekdayT.has(a.id) ? 1 : 0;
              const pB = prevWeekdayT.has(b.id) ? 1 : 0;
              if (pA !== pB) return pA - pB;
              return (histTardes.get(a.id) || 0) - (histTardes.get(b.id) || 0);
            });
          row3Member = fallback3[0] || null;
        }
      } else {
        // First week: mirror screenshot rows 1..8 (idx 2 = Row 3, idx 1 = Row 2, idx 3 = Row 4, idx 5 = Row 6)
        const baseIdx = n >= 3 ? ((2 - step) % n + n) % n : 0;
        const orderedFromBase = pool.map((_, offset) => pool[(baseIdx + offset) % n]);
        row3Member = orderedFromBase.find(hasWeekdayAvail) || null;
      }

      const row3Idx = row3Member ? pool.findIndex(m => m.id === row3Member!.id) : 0;

      // Step B: Row 2 (L–X M, J–V D, S–D T) — starts next Sat–Fri Tarde block!
      const row2Pool = pool.filter(m => m.id !== row3Member?.id);
      const row2Both = row2Pool.filter(hasBothWeekendAvail);
      const row2Cands = row2Both.length > 0 ? row2Both : row2Pool.filter(hasAnyWeekendAvail);
      if (row2Cands.length > 0) {
        if (!prevWeek) {
          row2Cands.sort((a, b) =>
            cyclicBackDist(row3Idx, pool.findIndex(m => m.id === a.id)) -
            cyclicBackDist(row3Idx, pool.findIndex(m => m.id === b.id))
          );
        } else {
          row2Cands.sort((a, b) => {
            const wkA = prevWeekendWorkers.has(a.id) ? 1 : 0;
            const wkB = prevWeekendWorkers.has(b.id) ? 1 : 0;
            if (wkA !== wkB) return wkA - wkB;
            const wtA = prevWeekdayT.has(a.id) ? 1 : 0;
            const wtB = prevWeekdayT.has(b.id) ? 1 : 0;
            if (wtA !== wtB) return wtA - wtB;
            const stA = prevSatSunT.has(a.id) ? 1 : 0;
            const stB = prevSatSunT.has(b.id) ? 1 : 0;
            if (stA !== stB) return stA - stB;
            const htDiff = (histTardes.get(a.id) || 0) - (histTardes.get(b.id) || 0);
            if (htDiff !== 0) return htDiff;
            const hwDiff = (histWeekends.get(a.id) || 0) - (histWeekends.get(b.id) || 0);
            if (hwDiff !== 0) return hwDiff;
            return (
              cyclicBackDist(row3Idx, pool.findIndex(m => m.id === a.id)) -
              cyclicBackDist(row3Idx, pool.findIndex(m => m.id === b.id))
            );
          });
        }
        row2Member = row2Cands[0];
      }

      // Step C: Row 4 & Row 6 (L–X M, J–V D, S–D M) — 2 morning techs for weekend!
      const wkPool = pool.filter(m => m.id !== row3Member?.id && m.id !== row2Member?.id);
      const wkBoth = wkPool.filter(hasBothWeekendAvail);
      const wkAny = wkPool.filter(hasAnyWeekendAvail);
      const wkOrdered = [...wkBoth, ...wkAny.filter(m => !wkBoth.some(b => b.id === m.id))];

      if (!prevWeek) {
        const preferredTargets = n >= 6 ? [1, 3] : [1, 2];
        const chosenIds = new Set<string>();
        preferredTargets.forEach(rel => {
          const targetIdx = (row3Idx + rel) % n;
          const exact = wkBoth.find(m => pool.findIndex(x => x.id === m.id) === targetIdx && !chosenIds.has(m.id));
          if (exact) chosenIds.add(exact.id);
        });
        const remaining = wkOrdered.filter(m => !chosenIds.has(m.id));
        const finalWk = [
          ...Array.from(chosenIds).map(id => pool.find(m => m.id === id)!),
          ...remaining,
        ];
        row4Member = finalWk[0] || null;
        row6Member = finalWk[1] || null;
      } else {
        // Reserve the next-in-line tech for Tarde (lowest cumulative tardes) off weekend M when surplus staff exist
        const reserveCandidates = wkBoth
          .filter(m => !prevWeekdayT.has(m.id) && !prevSatSunT.has(m.id))
          .sort((a, b) => {
            const htDiff = (histTardes.get(a.id) || 0) - (histTardes.get(b.id) || 0);
            if (htDiff !== 0) return htDiff;
            return (
              cyclicBackDist(pool.findIndex(m => m.id === row2Member?.id) || row3Idx, pool.findIndex(m => m.id === a.id)) -
              cyclicBackDist(pool.findIndex(m => m.id === row2Member?.id) || row3Idx, pool.findIndex(m => m.id === b.id))
            );
          });
        const nonPrevWkndBothCount = wkBoth.filter(m => !prevWeekendWorkers.has(m.id)).length;
        const reservedForNextTId =
          nonPrevWkndBothCount >= 3 && reserveCandidates.length > 0 ? reserveCandidates[0].id : null;

        wkOrdered.sort((a, b) => {
          const bothA = hasBothWeekendAvail(a) ? 0 : 1;
          const bothB = hasBothWeekendAvail(b) ? 0 : 1;
          if (bothA !== bothB) return bothA - bothB;
          const wkA = prevWeekendWorkers.has(a.id) ? 1 : 0;
          const wkB = prevWeekendWorkers.has(b.id) ? 1 : 0;
          if (wkA !== wkB) return wkA - wkB;
          const resA = a.id === reservedForNextTId ? 1 : 0;
          const resB = b.id === reservedForNextTId ? 1 : 0;
          if (resA !== resB) return resA - resB;
          const hwDiff = (histWeekends.get(a.id) || 0) - (histWeekends.get(b.id) || 0);
          if (hwDiff !== 0) return hwDiff;
          const htDiff = (histTardes.get(b.id) || 0) - (histTardes.get(a.id) || 0);
          if (htDiff !== 0) return htDiff;
          return (
            cyclicFwdDist(row3Idx, pool.findIndex(m => m.id === a.id)) -
            cyclicFwdDist(row3Idx, pool.findIndex(m => m.id === b.id))
          );
        });
        row4Member = wkOrdered[0] || null;
        row6Member = wkOrdered[1] || null;
      }
    }

    // Step D: Build editable cell matrix for SSTT ('abs' | 'rest' | 'M' | 'T')
    type CellKind = 'abs' | 'rest' | 'M' | 'T';
    const grid = new Map<string, CellKind[]>();
    const maxWMap = new Map<string, number>();

    const initRow = (m: TeamMember, pattern: CellKind[]) => {
      const row: CellKind[] = [];
      let lockedCount = 0;
      for (let d = 0; d < 7; d++) {
        if (isLockedAbs(m.id, d)) {
          row.push('abs');
          lockedCount += 1;
        } else if (isUnavailable(m, d) || memberLockedRest.get(m.id)?.has(d)) {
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

    pool.forEach(m => {
      if (row3Member && m.id === row3Member.id) {
        initRow(m, ['T', 'T', 'T', 'T', 'T', 'rest', 'rest']);
      } else if (row2Member && m.id === row2Member.id) {
        initRow(m, ['M', 'M', 'M', 'rest', 'rest', 'T', 'T']);
      } else if ((row4Member && m.id === row4Member.id) || (row6Member && m.id === row6Member.id)) {
        initRow(m, ['M', 'M', 'M', 'rest', 'rest', 'M', 'M']);
      } else {
        initRow(m, ['M', 'M', 'M', 'M', 'M', 'rest', 'rest']);
      }
    });

    const countWorked = (mId: string) =>
      (grid.get(mId) || []).filter(c => c === 'M' || c === 'T').length;
    const countKind = (d: number, kind: 'M' | 'T', includeFixed = true) => {
      let c = 0;
      const list = includeFixed ? orderedSstt : pool;
      list.forEach(m => {
        if (grid.get(m.id)?.[d] === kind) c += 1;
      });
      return c;
    };
    const countTWeek = (mId: string) => (grid.get(mId) || []).filter(c => c === 'T').length;

    // Step E1: Repair pass — guarantee exactly 1 T per day (0..6)
    for (let d = 0; d < 7; d++) {
      let tCount = countKind(d, 'T');
      if (tCount === 0) {
        const mCands = pool
          .filter(m => grid.get(m.id)?.[d] === 'M')
          .sort((a, b) => {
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
            .filter(m => grid.get(m.id)?.[d] === 'rest' && isAvailable(m, d))
            .sort((a, b) => countWorked(a.id) - countWorked(b.id));
          if (restCands.length > 0) {
            const chosen = restCands[0];
            grid.get(chosen.id)![d] = 'T';
            if (countWorked(chosen.id) > (maxWMap.get(chosen.id) || 5)) {
              const dropDay = [3, 4, 2, 1, 0].find(wd => wd !== d && grid.get(chosen.id)?.[wd] === 'M' && countKind(wd, 'M') > 2);
              if (dropDay !== undefined) grid.get(chosen.id)![dropDay] = 'rest';
            }
            tCount = 1;
          }
        }
      } else if (tCount > 1) {
        const tMembers = orderedSstt.filter(m => grid.get(m.id)?.[d] === 'T');
        const primaryId = d >= 5 ? row2Member?.id : row3Member?.id;
        tMembers.sort((a, b) => (a.id === primaryId ? -1 : b.id === primaryId ? 1 : 0));
        for (let k = 1; k < tMembers.length; k++) {
          grid.get(tMembers[k].id)![d] = 'M';
        }
      }
    }

    // Step E2: Repair pass — guarantee at least 2 M on Saturday & Sunday (5, 6)
    [5, 6].forEach(d => {
      while (countKind(d, 'M') < 2) {
        const restCands = pool
          .filter(m => grid.get(m.id)?.[d] === 'rest' && isAvailable(m, d) && m.id !== row3Member?.id)
          .sort((a, b) => {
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
        row[d] = 'M';
        if (countWorked(cand.id) > (maxWMap.get(cand.id) || 5)) {
          const dropDay = [3, 4, 2, 1, 0].find(wd => row[wd] === 'M' && countKind(wd, 'M') > 2);
          if (dropDay !== undefined) row[dropDay] = 'rest';
        }
      }
    });

    // Step E3: Repair pass — guarantee at least 2 M on weekdays (0..4)
    [0, 1, 2, 3, 4].forEach(d => {
      while (countKind(d, 'M') < 2) {
        const cand = pool
          .filter(m => grid.get(m.id)?.[d] === 'rest' && isAvailable(m, d))
          .sort((a, b) => countWorked(a.id) - countWorked(b.id))[0];
        if (!cand) break;
        const row = grid.get(cand.id)!;
        row[d] = 'M';
        if (countWorked(cand.id) > (maxWMap.get(cand.id) || 5)) {
          const dropDay = [3, 4, 2, 1, 0].find(wd => wd !== d && row[wd] === 'M' && countKind(wd, 'M') > 2);
          if (dropDay !== undefined) row[dropDay] = 'rest';
        }
      }
    });

    // Emit SSTT assignments and build summary
    const tardeSatSunName = row2Member?.name || 'sin cubrir';
    const tardeMonFriName = row3Member?.name || 'sin cubrir';
    const wkMNames = [row4Member?.name, row6Member?.name].filter(Boolean).join(', ');
    summaryLines.push(
      `SSTT (Sáb→Vie): Tarde L-V ${tardeMonFriName} · S-D ${tardeSatSunName} · Finde M: ${wkMNames || '—'}`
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
        if (row[d] === 'rest') {
          if (ssttCfg.markFree && freeShift) {
            assignments.push({ dayIndex: d, shiftTypeId: freeShift.id, memberId: m.id, memberName: m.name, note: '' });
          }
          continue;
        }
        const shiftId = row[d] === 'T' ? T.id : (lockedW ? lockedW.id : M.id);
        assignments.push({ dayIndex: d, shiftTypeId: shiftId, memberId: m.id, memberName: m.name, note: '' });
      }
    });

    for (let d = 0; d < 7; d++) {
      const mCnt = countKind(d, 'M');
      const tCnt = countKind(d, 'T');
      if (mCnt < 2 || tCnt < 1) {
        const prefix = d >= 5 ? 'Finde SSTT ' : 'SSTT ';
        const parts: string[] = [];
        if (mCnt < 2) parts.push(`Mañana ${mCnt}/2 mín.`);
        if (tCnt < 1) parts.push(`Tarde ${tCnt}/1 mín.`);
        warnings.push(`${prefix}${DAYS[d].full}: ${parts.join(', ')}`);
      }
    }
  }

  const genericMembers = ssttHandledBySatFri
    ? piscinaGroup
    : targetGroup === 'sstt'
    ? ssttGroup
    : targetGroup === 'piscina'
    ? piscinaGroup
    : orderedMembers;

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

    if (
      cfg.avoidNightToMorning &&
      prevSundayWasNight &&
      classifyShiftPeriod(targetShift) === 'manana' &&
      restSet.size < neededRest &&
      !lockedAbsences.has(`${member.id}::0`)
    ) {
      restSet.add(0);
    }

    if (restSet.size < neededRest) {
      let chosenPairIdx = groupIdx % cfg.activeRestPool.length;
      if (prof.balanceWeekends && previousWeeks.length > 0) {
        const weekendRank = [...groupMembers]
          .sort((a, b) => (histWeekends.get(b.id) || 0) - (histWeekends.get(a.id) || 0));
        const needsWeekendRest = weekendRank.findIndex(x => x.id === member.id) < Math.max(1, Math.floor(groupMembers.length / 2));
        const weekendPairIdx = cfg.activeRestPool.findIndex(p => p.includes(5) || p.includes(6));
        const weekdayPairIdx = cfg.activeRestPool.findIndex(p => !p.includes(5) && !p.includes(6));
        if (needsWeekendRest && weekendPairIdx !== -1) {
          chosenPairIdx = weekendPairIdx;
        } else if (!needsWeekendRest && weekdayPairIdx !== -1) {
          chosenPairIdx = (weekdayPairIdx + groupIdx) % cfg.activeRestPool.length;
        }
      } else if (prevWeek && prevRestDays.size > 0) {
        let bestOverlap = -1;
        let bestIdx = 0;
        cfg.activeRestPool.forEach((pair, pIdx) => {
          const overlap = pair.filter(d => prevRestDays.has(d)).length;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestIdx = pIdx;
          }
        });
        chosenPairIdx = (bestIdx + (cfg.weeklyRotate || prof.rotationMode === 'fixed_shift_rotate_rest' ? 1 : 0)) % cfg.activeRestPool.length;
      }
      const chosenPair = cfg.activeRestPool[chosenPairIdx] || [];
      chosenPair.forEach(d => {
        if (restSet.size < neededRest && !lockedAbsences.has(`${member.id}::${d}`)) restSet.add(d);
      });
      for (let d = 5; d >= 0 && restSet.size < neededRest; d--) {
        const cand = (d + groupIdx) % 7;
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

  let res: Response;
  try {
    res = await fetch('/api/generate-schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
