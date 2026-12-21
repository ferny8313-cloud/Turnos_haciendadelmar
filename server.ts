import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DAYS_LABEL = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

interface ShiftInput {
  id: string;
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  minStaff?: number;
  maxStaff?: number;
  active?: boolean;
  hasNightHours?: boolean;
}

interface MemberInput {
  id: string;
  name: string;
  role?: string;
  allowedShiftIds?: string[];
  preferredShiftIds?: string[];
  unavailableDays?: string[];
  maxWeeklyShifts?: number;
  notes?: string;
  active?: boolean;
}

function isAbsence(s: ShiftInput): boolean {
  if (!s) return false;
  if (String(s.id || '').startsWith('estado_')) return true;
  return s.startTime === '00:00' && s.endTime === '00:00' && Number(s.minStaff || 0) === 0;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/generate-schedule', async (req, res) => {
    try {
      const body = req.body || {};
      const mode = String(body.mode || 'generate');
      if (!['ask_criteria', 'chat', 'generate'].includes(mode)) {
        return res.status(400).json({ error: 'Modo de asistente no válido.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'No hay clave GEMINI_API_KEY configurada en el servidor. Configúrala en Settings > Secrets o utiliza el modo de reglas locales.',
        });
      }

      const rawShifts: ShiftInput[] = Array.isArray(body.shiftTypes) ? body.shiftTypes : [];
      const rawMembers: MemberInput[] = Array.isArray(body.teamMembers) ? body.teamMembers : [];
      const activeShifts = rawShifts.filter(s => s && s.active !== false);
      const activeMembers = rawMembers.filter(m => m && m.active !== false);

      if (activeShifts.filter(s => !isAbsence(s)).length === 0) {
        return res.status(400).json({ error: 'Debes tener al menos un turno de trabajo activo.' });
      }
      if (activeMembers.length === 0) {
        return res.status(400).json({ error: 'Debes añadir al menos una persona activa en el equipo.' });
      }

      const isPoolMember = (m: MemberInput) => {
        const r = String(m.role || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (r.includes('piscin')) return true;
        const n = String(m.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return (
          (r === '' || r.includes('tecnic') || r.includes('sstt')) &&
          (n.includes('lasheras') || n.includes('mingorance') || n.includes('frederic') || n.includes('perrin') || n.includes('kevin'))
        );
      };
      const isPoolShift = (s: ShiftInput) => {
        const n = String(s.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return String(s.id || '').startsWith('turno_piscina_') || s.id === 'turno_m6' || n.includes('piscina') || s.code === 'M6';
      };

      const targetGroup: 'all' | 'sstt' | 'piscina' =
        body.targetGroup === 'sstt' || body.targetGroup === 'piscina' ? body.targetGroup : 'all';
      const scopedMembers =
        targetGroup === 'sstt'
          ? activeMembers.filter(m => !isPoolMember(m))
          : targetGroup === 'piscina'
          ? activeMembers.filter(m => isPoolMember(m))
          : activeMembers;

      const contextPayload = {
        weekStart: String(body.weekStart || ''),
        weekLabel: String(body.weekLabel || ''),
        targetGroup,
        rotationStep: Number(body.rotationStep || 1),
        totalWeeksToGenerate: Number(body.totalWeeksToGenerate || 1),
        instructions: String(body.instructions || ''),
        rotationOptions: body.rotationOptions || {},
        answeredCriteria: Array.isArray(body.answeredCriteria) ? body.answeredCriteria : [],
        chatHistory: Array.isArray(body.chatHistory) ? body.chatHistory.slice(-12) : [],
        previousWeeks: Array.isArray(body.previousWeeks) ? body.previousWeeks.slice(-4) : [],
        lockedAbsences: Array.isArray(body.lockedAbsences) ? body.lockedAbsences : [],
        nextWeekLockedAbsences: Array.isArray(body.nextWeekLockedAbsences) ? body.nextWeekLockedAbsences : [],
        shiftTypes: activeShifts.map(s => ({
          id: s.id,
          name: s.name,
          code: s.code,
          startTime: s.startTime,
          endTime: s.endTime,
          isAbsence: isAbsence(s),
          isPiscinaShift: isPoolShift(s),
          minStaff: Number(s.minStaff || 0),
          maxStaff: Number(s.maxStaff || 0),
          hasNightHours: Boolean(s.hasNightHours),
        })),
        teamMembers: scopedMembers.map(m => {
          const piscinero = isPoolMember(m);
          return {
            id: m.id,
            name: m.name,
            role: m.role || '',
            rotationGroup: piscinero ? 'PISCINA' : 'SSTT',
            maxWeeklyShifts: Number(m.maxWeeklyShifts || 5),
            allowedShiftIds: Array.isArray(m.allowedShiftIds) ? m.allowedShiftIds : [],
            preferredShiftIds: Array.isArray(m.preferredShiftIds) ? m.preferredShiftIds : [],
            unavailableDays: Array.isArray(m.unavailableDays) ? m.unavailableDays : [],
            notes: m.notes || '',
          };
        }),
      };

      if (mode === 'ask_criteria') {
        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          store: false,
          system_instruction:
            'Eres un planificador experto de cuadrantes de turnos laborales en español. Analiza el equipo, los turnos, las reglas previas y las semanas anteriores. Responde SIEMPRE con JSON válido siguiendo el esquema.',
          input:
            'Genera un breve resumen de diagnóstico y de 3 a 4 preguntas rápidas con 3 opciones cortas cada una para afinar los criterios de rotación, descansos y coberturas de esta semana.\n\nContexto:\n' +
            JSON.stringify(contextPayload),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                summary: { type: 'string', description: 'Resumen amigable del estado del equipo y turnos.' },
                questions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      question: { type: 'string' },
                      quickOptions: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['id', 'question', 'quickOptions'],
                  },
                },
              },
              required: ['summary', 'questions'],
            },
          },
        });

        const parsed = JSON.parse(interaction.output_text || '{}');
        return res.json({
          summary: String(parsed.summary || 'Listo para organizar los turnos.'),
          questions: Array.isArray(parsed.questions) ? parsed.questions : [],
        });
      }

      if (mode === 'chat') {
        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          store: false,
          system_instruction:
            'Eres un asistente experto de cuadrantes laborales en español. Conversa con el responsable del equipo para clarificar y consolidar las reglas de turnos, descansos, rotaciones y restricciones. Devuelve JSON con reply (respuesta clara en español), refinedCriteria (texto consolidado y conciso <= 950 caracteres con todas las reglas vigentes para guardar en el cuadro de criterios) y readyToGenerate (boolean).',
          input:
            'Contexto actual y conversación:\n' + JSON.stringify(contextPayload),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                reply: { type: 'string' },
                refinedCriteria: { type: 'string' },
                readyToGenerate: { type: 'boolean' },
              },
              required: ['reply', 'refinedCriteria', 'readyToGenerate'],
            },
          },
        });

        const parsed = JSON.parse(interaction.output_text || '{}');
        return res.json({
          reply: String(parsed.reply || 'Reglas actualizadas.'),
          refinedCriteria: String(parsed.refinedCriteria || contextPayload.instructions).slice(0, 1000),
          readyToGenerate: Boolean(parsed.readyToGenerate ?? true),
        });
      }

      // mode === 'generate'
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction:
          'Eres un motor de planificación de cuadrantes semanales de trabajo (Lunes=0 a Domingo=6). ' +
          'Reglas estrictas:\n' +
          '1. Solo puedes usar los memberId y shiftTypeId exactos proporcionados en el contexto.\n' +
          '2. Cada persona puede tener como máximo 1 asignación por día (dayIndex 0..6).\n' +
          '3. Respeta maxWeeklyShifts (turnos de trabajo, sin contar estados de ausencia como L, D, V, VAC, IT, ENF, AP, P, F).\n' +
          '4. Respeta unavailableDays (lun=0, mar=1, mie=2, jue=3, vie=4, sab=5, dom=6), allowedShiftIds, excludeFromTardesMemberIds, y evita Noche -> Mañana el día siguiente si avoidNightToMorning es true (incluyendo domingo previo en previousWeeks -> lunes).\n' +
          '5. Si markRestWithFreeCode es true (en rotationOptions.ssttRules para SSTT o rotationOptions.piscinaRules para PISCINA) y existe un turno de descanso (estado_libre, código L o D), asigna ese turno en los días libres de cada trabajador.\n' +
          '6. Si previousWeeks tiene historial, rota los turnos y/o libranzas de forma justa y equilibrando tardes acumuladas (balanceTardes) y fines de semana (balanceWeekends) según el perfil de cada grupo.\n' +
          '7. REGLAS INDEPENDIENTES POR COLECTIVO: Los miembros con rotationGroup "SSTT" deben seguir exclusivamente las opciones e instrucciones de rotationOptions.ssttRules (y turnos de SSTT, nunca turnos de Piscina). Los miembros con rotationGroup "PISCINA" llevan una rotación TOTALMENTE INDEPENDIENTE siguiendo exclusivamente rotationOptions.piscinaRules y sus turnos de Piscina (isPiscinaShift=true / allowedShiftIds).\n' +
          '8. Respeta OBLIGATORIAMENTE lockedAbsences: si una persona tiene una ausencia fijada (Vacaciones V, Baja IT, Permiso P/AP, SFD, ERT, etc.) en un dayIndex, DEBES asignarle exactamente ese shiftTypeId en ese dayIndex, ajustar los días restantes de esa persona y reorganizar al resto del equipo.\n' +
          '9. Indica en warnings cualquier turno/día que no alcance su minStaff y señala si se debe a vacaciones/bajas en ese tramo.\n' +
          '10. PATRÓN SSTT 8 FILAS SÁBADO→VIERNES (si rotationOptions.ssttRules.rotationMode es "sstt_sat_fri_1t"): Para el grupo "SSTT", los 3 turnos de guardia — T (Tarde), M81 (Guardia Pisos) y M82 (Guardia Zonas comunes) — rotan equitativamente entre todos los técnicos disponibles en bloques OBLIGATORIOS de 7 DÍAS SEGUIDOS de Sábado a Viernes (descansando J–V antes y S–D después). Estructura semanal exacta (L M X J V S D): Fila 1 y 8: M M M M M D D; Fila 2: M M M D D T T (inicia bloque T días 1–2/7); Fila 3: T T T T T D D (finaliza bloque T días 3–7/7 — OBLIGATORIAMENTE el mismo técnico que hizo T el S–D de previousWeeks); Fila 4: M M M D D M81 M81 (inicia bloque M81 días 1–2/7); Fila 5: M81 M81 M81 M81 M81 D D (finaliza bloque M81 días 3–7/7 — mismo técnico que hizo M81 el S–D previo); Fila 6: M M M D D M82 M82 (inicia bloque M82 días 1–2/7); Fila 7: M82 M82 M82 M82 M82 D D (finaliza bloque M82 días 3–7/7 — mismo técnico que hizo M82 el S–D previo). Así SIEMPRE hay exacto 1 M81 + 1 M82 + 1 T cada fin de semana (2M + 1T) y entre semana 1 M81 + 1 M82 + 1 T con el resto en M. Responsables / exentos de tardes hacen M L–V y descansa S–D. Equilibra T, M81, M82 y fines de semana evitando repetir guardia o fin de semana dos semanas seguidas.\n' +
          '11. VACACIONES (OBLIGATORIO): (a) Si un trabajador comienza vacaciones (V) el lunes en nextWeekLockedAbsences (dayIndex=0), su fin de semana anterior en esta semana (Sábado=5 y Domingo=6) DEBE ser obligatoriamente de descanso (L/D). (b) Si a un trabajador le toca Tarde (T) y tiene vacaciones planificadas en esta semana (L–V o S–D) o en la semana siguiente (nextWeekLockedAbsences L–V), NO le asignes esas tardes: modifica/reasigna el bloque de Tarde a otro trabajador disponible y avísalo en warnings.\n' +
          '12. PISCINA POR TEMPORADAS (rotationOptions.piscinaRules): En temporada baja (Noviembre a Febrero, o piscinaSeason="low" / rotationMode="piscina_low_10_4"), TODOS los turnos de piscina son SOLO DE MAÑANA (PM, nunca tardes): un solo piscinero titular hace un ciclo continuo de 10 días seguidos de Mañana (PM) + 4 días seguidos de Descanso (D) (piscinaLowWorkDays/piscinaLowRestDays), y el fijo discontinuo/cobertura se incorpora SOLO esos 4 días para cubrirlo también en Mañana (PM), quedando sin turno el resto de días. Los piscineros en IT/SFD/V se respetan intactos. En temporada alta (Marzo a Octubre, o piscinaSeason="high"), usa la rotación independiente de varios piscineros.',
        input:
          'Genera el cuadrante completo para la semana indicada.\n\nContexto:\n' + JSON.stringify(contextPayload),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string', description: 'Resumen breve en español de la rotación aplicada.' },
              warnings: { type: 'array', items: { type: 'string' } },
              assignments: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    dayIndex: { type: 'integer', description: '0=Lunes .. 6=Domingo' },
                    shiftTypeId: { type: 'string' },
                    memberId: { type: 'string' },
                    note: { type: 'string' },
                  },
                  required: ['dayIndex', 'shiftTypeId', 'memberId'],
                },
              },
            },
            required: ['summary', 'warnings', 'assignments'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text || '{}');
      const memberMap = new Map(scopedMembers.map(m => [m.id, m]));
      const shiftMap = new Map(activeShifts.map(s => [s.id, s]));
      const seenCell = new Set<string>();
      const validAssignments: Array<{
        dayIndex: number;
        shiftTypeId: string;
        memberId: string;
        memberName: string;
        note: string;
      }> = [];

      const rawLocked = Array.isArray(body.lockedAbsences) ? body.lockedAbsences : [];
      for (const la of rawLocked) {
        const dIdx = Math.round(Number(la?.dayIndex));
        if (!Number.isInteger(dIdx) || dIdx < 0 || dIdx > 6) continue;
        const member = memberMap.get(String(la?.memberId || ''));
        const shift = shiftMap.get(String(la?.shiftTypeId || ''));
        if (!member || !shift) continue;
        const cellKey = `${member.id}::${dIdx}`;
        if (seenCell.has(cellKey)) continue;
        seenCell.add(cellKey);
        validAssignments.push({
          dayIndex: dIdx,
          shiftTypeId: shift.id,
          memberId: member.id,
          memberName: member.name,
          note: '',
        });
      }

      const rawAssignments = Array.isArray(parsed.assignments) ? parsed.assignments : [];
      for (const a of rawAssignments) {
        const dIdx = Math.round(Number(a?.dayIndex));
        if (!Number.isInteger(dIdx) || dIdx < 0 || dIdx > 6) continue;
        const member = memberMap.get(String(a?.memberId || ''));
        const shift = shiftMap.get(String(a?.shiftTypeId || ''));
        if (!member || !shift) continue;
        const cellKey = `${member.id}::${dIdx}`;
        if (seenCell.has(cellKey)) continue;
        seenCell.add(cellKey);
        validAssignments.push({
          dayIndex: dIdx,
          shiftTypeId: shift.id,
          memberId: member.id,
          memberName: member.name,
          note: String(a?.note || '').slice(0, 160),
        });
      }

      const warnings: string[] = Array.isArray(parsed.warnings)
        ? parsed.warnings.map((w: unknown) => String(w)).slice(0, 12)
        : [];

      // Verify coverage minimums deterministically
      const workShifts = activeShifts.filter(s => !isAbsence(s));
      for (let d = 0; d < 7; d++) {
        for (const sh of workShifts) {
          const pSh = isPoolShift(sh);
          if (targetGroup === 'sstt' && pSh) continue;
          if (targetGroup === 'piscina' && !pSh) continue;
          const count = validAssignments.filter(a => a.dayIndex === d && a.shiftTypeId === sh.id).length;
          const minS = Number(sh.minStaff || 0);
          if (count < minS) {
            const msg = `${DAYS_LABEL[d]}: ${sh.name} (${count}/${minS} mín.)`;
            if (!warnings.includes(msg)) warnings.push(msg);
          }
        }
      }

      return res.json({
        summary: String(parsed.summary || 'Cuadrante generado con Gemini.').slice(0, 580),
        warnings: warnings.slice(0, 12),
        assignments: validAssignments,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error interno generando el cuadrante.';
      console.error('Error in /api/generate-schedule:', err);
      return res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`TurnosPro server running on http://0.0.0.0:${port}`);
  });
}

startServer();
