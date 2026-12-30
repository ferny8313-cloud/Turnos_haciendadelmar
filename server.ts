import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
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

async function createInteractionWithTimeout(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['interactions']['create']>[0],
  timeoutMs = 20000
): Promise<{ output_text?: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('GEMINI_TIMEOUT');
      reject(err);
    }, timeoutMs);
  });
  try {
    return (await Promise.race([
      ai.interactions.create(params),
      timeoutPromise,
    ])) as { output_text?: string };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    return String(raw.projectId || process.env.FIREBASE_PROJECT_ID || '').trim();
  } catch {
    return String(process.env.FIREBASE_PROJECT_ID || '').trim();
  }
}

const FIREBASE_PROJECT_ID = getFirebaseProjectId();
const OWNER_EMAIL = 'ferny83.13@gmail.com';
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAt) return cachedCerts.certs;
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) throw new Error('Unable to fetch auth certs');
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 300;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: now + maxAgeSec * 1000 };
  return certs;
}

function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(
  authHeader: string | undefined
): Promise<{ uid: string; email: string; isOwner: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  if (!FIREBASE_PROJECT_ID) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;
    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSig = verifier.verify(cert, base64UrlDecode(parts[2]));
    if (!validSig) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) return null;

    const emailLower = String(payload.email || '').trim().toLowerCase();
    const isOwner = payload.email_verified === true && emailLower === OWNER_EMAIL;
    return { uid: payload.sub, email: emailLower, isOwner };
  } catch {
    return null;
  }
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now >= v.resetAt) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX) return false;
  bucket.count += 1;
  return true;
}

function clampText(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '512kb' }));

  app.post('/api/generate-schedule', async (req, res) => {
    try {
      const verified = await verifyFirebaseIdToken(req.headers.authorization);
      if (!verified) {
        return res.status(401).json({
          error: 'Debes iniciar sesión con la cuenta responsable autorizada para utilizar el asistente IA.',
        });
      }
      if (!verified.isOwner) {
        return res.status(403).json({
          error: 'Acceso restringido. Solo el responsable autorizado puede generar cuadrantes con IA.',
        });
      }

      const rateKey = `${verified.uid}:${req.ip || 'unknown'}`;
      if (!checkRateLimit(rateKey)) {
        return res.status(429).json({
          error: 'Has realizado demasiadas solicitudes seguidas. Espera un minuto y vuelve a intentarlo.',
        });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const mode = clampText(body.mode || 'generate', 32);
      if (!['ask_criteria', 'chat', 'generate'].includes(mode)) {
        return res.status(400).json({ error: 'Modo de asistente no válido.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'No hay clave GEMINI_API_KEY configurada en el servidor. Configúrala en Settings > Secrets o utiliza el modo de reglas locales.',
        });
      }

      const rawShifts: ShiftInput[] = Array.isArray(body.shiftTypes) ? body.shiftTypes.slice(0, 40) : [];
      const rawMembers: MemberInput[] = Array.isArray(body.teamMembers) ? body.teamMembers.slice(0, 100) : [];
      const activeShifts = rawShifts.filter(s => s && typeof s === 'object' && s.active !== false);
      const activeMembers = rawMembers.filter(m => m && typeof m === 'object' && m.active !== false);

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
        weekStart: clampText(body.weekStart, 16),
        weekLabel: clampText(body.weekLabel, 100),
        targetGroup,
        rotationStep: Math.min(52, Math.max(1, Number(body.rotationStep || 1))),
        totalWeeksToGenerate: Math.min(12, Math.max(1, Number(body.totalWeeksToGenerate || 1))),
        instructions: clampText(body.instructions, 1500),
        rotationOptions: body.rotationOptions && typeof body.rotationOptions === 'object' ? body.rotationOptions : {},
        answeredCriteria: Array.isArray(body.answeredCriteria) ? body.answeredCriteria.slice(0, 20) : [],
        chatHistory: Array.isArray(body.chatHistory)
          ? body.chatHistory.slice(-12).map((c: { role?: unknown; text?: unknown }) => ({
              role: c?.role === 'assistant' ? 'assistant' : 'user',
              text: clampText(c?.text, 800),
            }))
          : [],
        previousWeeks: Array.isArray(body.previousWeeks) ? body.previousWeeks.slice(-4) : [],
        equityHistory: body.equityHistory && typeof body.equityHistory === 'object' ? body.equityHistory : undefined,
        lockedAbsences: Array.isArray(body.lockedAbsences) ? body.lockedAbsences.slice(0, 400) : [],
        lockedExistingEntries: Array.isArray(body.lockedExistingEntries) ? body.lockedExistingEntries.slice(0, 400) : [],
        nextWeekLockedAbsences: Array.isArray(body.nextWeekLockedAbsences) ? body.nextWeekLockedAbsences.slice(0, 400) : [],
        shiftTypes: activeShifts.map(s => ({
          id: clampText(s.id, 128),
          name: clampText(s.name, 80),
          code: clampText(s.code, 12),
          startTime: clampText(s.startTime, 8),
          endTime: clampText(s.endTime, 8),
          isAbsence: isAbsence(s),
          isPiscinaShift: isPoolShift(s),
          minStaff: Number(s.minStaff || 0),
          maxStaff: Number(s.maxStaff || 0),
          hasNightHours: Boolean(s.hasNightHours),
        })),
        teamMembers: scopedMembers.map(m => {
          const piscinero = isPoolMember(m);
          return {
            id: clampText(m.id, 128),
            name: clampText(m.name, 80),
            role: clampText(m.role, 60),
            rotationGroup: piscinero ? 'PISCINA' : 'SSTT',
            maxWeeklyShifts: Math.min(7, Math.max(1, Number(m.maxWeeklyShifts || 5))),
            allowedShiftIds: Array.isArray(m.allowedShiftIds) ? m.allowedShiftIds.slice(0, 30) : [],
            preferredShiftIds: Array.isArray(m.preferredShiftIds) ? m.preferredShiftIds.slice(0, 30) : [],
            unavailableDays: Array.isArray(m.unavailableDays) ? m.unavailableDays.slice(0, 7) : [],
            notes: clampText(m.notes, 400),
          };
        }),
      };

      if (mode === 'ask_criteria') {
        const interaction = await createInteractionWithTimeout(ai, {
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
        const interaction = await createInteractionWithTimeout(ai, {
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
      const interaction = await createInteractionWithTimeout(ai, {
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
          '12. PISCINA POR TEMPORADAS (rotationOptions.piscinaRules): En temporada baja (Noviembre a Febrero, o piscinaSeason="low" / rotationMode="piscina_low_10_4"), TODOS los turnos de piscina son SOLO DE MAÑANA (PM, nunca tardes): un solo piscinero titular hace un ciclo continuo de 10 días seguidos de Mañana (PM) + 4 días seguidos de Descanso (D) (piscinaLowWorkDays/piscinaLowRestDays), y el fijo discontinuo/cobertura se incorpora SOLO esos 4 días para cubrirlo también en Mañana (PM), quedando sin turno el resto de días. Los piscineros en IT/SFD/V se respetan intactos. En temporada alta (Marzo a Octubre, o piscinaSeason="high"), usa la rotación independiente de varios piscineros.\n' +
          '13. EQUIDAD HISTÓRICA A LARGO PLAZO (equityHistory): Si se proporciona equityHistory, PRIORIZA para Tarde (T), Guardia Habitaciones (M81), Guardia ZZCC (M82) y fines de semana a quienes lleven MÁS TIEMPO sin hacer ese turno (lastTardeWeekStart / lastM81WeekStart / lastM82WeekStart / lastWeekendWeekStart más antiguo o vacío) y tengan MENOS días acumulados (tardeDays, m81Days, m82Days, weekendDays). Ningún técnico disponible debe quedar todas las semanas solo de Mañana con todos los fines de semana libres ni pasar meses sin rotar a Tarde.\n' +
          '14. REGLA DE DESCANSOS L–M → NO S–D (OBLIGATORIA): Si un trabajador descansó Lunes y Martes (dayIndex 0 y 1) en la semana anterior (previousWeeks) o en la semana actual, NO puede descansar Sábado y Domingo (dayIndex 5 y 6); en ese caso debe trabajar S–D y descansar preferiblemente Miércoles y Jueves (dayIndex 2 y 3), o Martes y Miércoles si el Jueves no tiene suficiente personal para mantener el mínimo M81 + M82 + T.\n' +
          '15. CAMBIOS MANUALES: Trata los turnos reales de previousWeeks y cualquier entrada en lockedExistingEntries como verdad absoluta (incluyendo cambios manuales o permutas); respeta lockedExistingEntries intactos y continúa la rotación a partir de ellos sin duplicar turnos de guardia/tarde.\n' +
          '16. COBERTURA MÍNIMA INNEGOCIABLE (JUEVES, VIERNES, SÁBADO Y DOMINGO): Salvo excepción justificada por vacaciones/bajas/ausencias, en SSTT SIEMPRE debe haber como mínimo 2 turnos de mañana (exactamente 1 M81 + 1 M82) y 1 turno de tarde (T) tanto los fines de semana (dayIndex 5 y 6) como los jueves y viernes (dayIndex 3 y 4), incluso cuando descanse la mayoría del personal. Nunca reduzcas jueves o viernes por debajo de M81 + M82 + T para dar descansos ni al ajustar horas semanales; si no fuera posible por ausencias, indícalo claramente en warnings.\n' +
          '17. DESCANSOS SEGUIDOS Y LÍMITE DE TARDES (INNEGOCIABLE): En cada semana de lunes a domingo, TODO trabajador de 5 días sin ausencias largas debe tener MÁXIMO 5 días trabajados y EXACTAMENTE 2 DÍAS DE DESCANSO CONSECUTIVOS (parejas válidas: L–M, M–X, X–J, J–V o S–D). PROHIBIDO colocar tramos de lunes a domingo sin descanso (0 descansos o 6–7 días seguidos). Quien termina guardia de lunes a viernes (T, M81 o M82) DEBE descansar sábado y domingo; nunca le asignes turno en fin de semana. Prohibido partir los descansos (como L + D) o repartir descansos sueltos entre semana. Además, el MÁXIMO absoluto de días seguidos de Tarde (T) es 7 (de Sábado a Viernes): quien hace T de lunes a viernes NO puede volver a hacer T el sábado y domingo de esa misma semana, y quien termina una racha de 5 o más tardes seguidas en domingo previo NO puede hacer T de lunes a viernes.',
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
        if (targetGroup !== 'piscina') {
          const ssttDay = validAssignments.filter(a => {
            if (a.dayIndex !== d) return false;
            const mem = memberMap.get(a.memberId);
            return mem && !isPoolMember(mem);
          });
          const ssttM81 = workShifts.find(s => s.id === 'turno_m81' || String(s.code || '').trim().toUpperCase() === 'M81');
          const ssttM82 = workShifts.find(s => s.id === 'turno_m82' || String(s.code || '').trim().toUpperCase() === 'M82');
          const ssttT = workShifts.find(s => s.id === 'turno_tarde' || (!isPoolShift(s) && String(s.code || '').trim().toUpperCase() === 'T'));
          const mCnt = ssttDay.filter(a => {
            const sh = shiftMap.get(a.shiftTypeId);
            if (!sh || isAbsence(sh) || isPoolShift(sh)) return false;
            const c = String(sh.code || '').trim().toUpperCase();
            return c.startsWith('M') || sh.id === 'turno_m81' || sh.id === 'turno_m82' || sh.id === 'turno_manana';
          }).length;
          const m81Cnt = ssttM81 ? ssttDay.filter(a => a.shiftTypeId === ssttM81.id).length : 1;
          const m82Cnt = ssttM82 ? ssttDay.filter(a => a.shiftTypeId === ssttM82.id).length : 1;
          const tCnt = ssttT ? ssttDay.filter(a => a.shiftTypeId === ssttT.id).length : 1;
          if (mCnt < 2 || m81Cnt < 1 || m82Cnt < 1 || tCnt < 1) {
            const parts: string[] = [];
            if (mCnt < 2) parts.push(`Mañana ${mCnt}/2 mín.`);
            if (ssttM81 && m81Cnt < 1) parts.push('M81 0/1');
            if (ssttM82 && m82Cnt < 1) parts.push('M82 0/1');
            if (ssttT && tCnt < 1) parts.push(`Tarde ${tCnt}/1 mín.`);
            const msg = `${d >= 5 ? 'Finde SSTT ' : d >= 3 ? 'Mín. SSTT ' : 'SSTT '}${DAYS_LABEL[d]}: ${parts.join(', ')}`;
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
      console.error('Error in /api/generate-schedule:', err);
      if (err instanceof Error && err.message === 'GEMINI_TIMEOUT') {
        return res.status(504).json({ error: 'El servicio de IA tardó demasiado en responder.' });
      }
      return res.status(500).json({ error: 'Error interno generando el cuadrante. Inténtalo de nuevo o usa el modo de reglas locales.' });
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
