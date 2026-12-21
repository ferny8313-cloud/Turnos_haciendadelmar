import React, { useState } from 'react';
import { AiTeamState, PlanTargetGroup, RotationMode, RotationOptions, Team, TeamMember, WeeklySchedule } from '../types';
import { DEFAULT_ROTATION_OPTIONS, isPiscineroMember, isPiscinaLowSeasonActive, resolveGroupRules } from '../utils/dateAndShift';
import { SsttRotationPreview } from './SsttRotationPreview';
import { PiscinaLowSeasonPreview } from './PiscinaLowSeasonPreview';

interface AiAssistantPanelProps {
  team: Team;
  weekStart: string;
  weekLabel: string;
  activeMembers: TeamMember[];
  currentSchedule?: WeeklySchedule;
  prevScheduleWithInstructions?: WeeklySchedule;
  aiState: AiTeamState;
  onUpdateAiState: (patch: Partial<AiTeamState>) => void;
  onUpdateRotation: (patch: Partial<RotationOptions>) => void;
  onAskCriteria: () => void;
  onSendChat: () => void;
  onOpenWeeksModal: (targetGroup: PlanTargetGroup) => void;
  onGenerateLocalRules: (targetGroup: PlanTargetGroup) => void;
  onOpenPlanMonth?: (initialGroup?: PlanTargetGroup) => void;
  weekVacationNotes?: string[];
  hasAnnualVacationPlanForYear?: boolean;
  onGoToVacationsTab?: () => void;
}

const ROT_LABELS: Record<RotationMode, string> = {
  auto: 'Automático (según tus instrucciones)',
  weekly_same_shift: 'Mismo turno toda la semana + rotar semanas',
  balance_mixed: 'Equilibrar mañanas y tardes por días',
  fixed_shift_rotate_rest: 'Turnos fijos y rotar solo los descansos',
  sstt_sat_fri_1t: 'Rotación SSTT Sáb–Vie (7 días T seguidos · Finde 2M+1T)',
  piscina_low_10_4: 'Piscina Temp. baja (10M + 4D · Cobertura FD)',
};

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  team,
  weekStart,
  weekLabel,
  activeMembers,
  currentSchedule,
  prevScheduleWithInstructions,
  aiState,
  onUpdateAiState,
  onUpdateRotation,
  onAskCriteria,
  onSendChat,
  onOpenWeeksModal,
  onGenerateLocalRules,
  onOpenPlanMonth,
  weekVacationNotes = [],
  hasAnnualVacationPlanForYear = false,
  onGoToVacationsTab,
}) => {
  const rotOpts = aiState.rotationOptions || DEFAULT_ROTATION_OPTIONS;
  const ssttRuleProfile = resolveGroupRules(rotOpts, 'sstt');
  const ssttMembersCount = activeMembers.filter(m => !isPiscineroMember(m)).length;
  const piscinaMembersCount = activeMembers.filter(m => isPiscineroMember(m)).length;
  const hasBothGroups = ssttMembersCount > 0 && piscinaMembersCount > 0;
  const [targetGroup, setTargetGroup] = useState<PlanTargetGroup>(hasBothGroups ? 'sstt' : 'all');
  const effectiveTarget: PlanTargetGroup = hasBothGroups ? targetGroup : 'all';
  const exemptSet = new Set(rotOpts.excludeFromTardesMemberIds || []);

  const toggleExempt = (memberId: string) => {
    const curr = Array.isArray(rotOpts.excludeFromTardesMemberIds) ? rotOpts.excludeFromTardesMemberIds : [];
    const next = curr.includes(memberId) ? curr.filter(x => x !== memberId) : [...curr, memberId];
    onUpdateRotation({ excludeFromTardesMemberIds: next });
  };

  return (
    <div className="bg-white border border-[#d8e1de] rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-100">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Asistente IA de criterios y rotaciones · {team.name}
          </h3>
          <p className="text-xs text-slate-500">
            Describe cómo rotar turnos, descansos, restricciones y equilibrio de tardes para 1 a 4 semanas seguidas
          </p>
        </div>
        <button
          type="button"
          onClick={() => onUpdateAiState({ expanded: !aiState.expanded })}
          className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 shrink-0 cursor-pointer"
        >
          {aiState.expanded ? 'Ocultar ▲' : 'Mostrar ▼'}
        </button>
      </div>

      {aiState.expanded && (
        <div className="p-4 sm:p-5 space-y-4">
          {activeMembers.length === 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              Añade primero los nombres de las personas de este equipo (en el lateral o en la pestaña{' '}
              <strong>Equipo</strong>) para poder organizar sus turnos.
            </div>
          ) : (
            <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <span className="font-semibold text-slate-800">Personal activo ({activeMembers.length}):</span>{' '}
              {activeMembers.map(m => m.name + (m.role ? ` (${m.role})` : '')).join(', ')}
            </div>
          )}

          <div
            className={`rounded-lg border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              weekVacationNotes.length > 0
                ? 'border-purple-200 bg-purple-50/70 text-purple-950'
                : hasAnnualVacationPlanForYear
                ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                : 'border-slate-200 bg-slate-50/70 text-slate-600'
            }`}
          >
            <div>
              {weekVacationNotes.length > 0 ? (
                <>
                  <span className="font-bold">Vacaciones del plan anual en esta semana (se respetan al generar): </span>
                  <span>{weekVacationNotes.join(' · ')}</span>
                </>
              ) : hasAnnualVacationPlanForYear ? (
                <span>
                  <strong>Plan anual de vacaciones activo:</strong> nadie del equipo tiene vacaciones planificadas esta semana.
                </span>
              ) : (
                <span>
                  <strong>Plan anual de vacaciones:</strong> sube tu Excel anual para que cada turno generado sepa quién está de vacaciones.
                </span>
              )}
            </div>
            {onGoToVacationsTab && (
              <button
                type="button"
                onClick={onGoToVacationsTab}
                className="px-2.5 py-1 rounded-md border border-current/25 bg-white font-semibold hover:bg-slate-50 shrink-0 cursor-pointer"
              >
                {hasAnnualVacationPlanForYear ? 'Ver plan anual' : 'Subir Excel vacaciones'}
              </button>
            )}
          </div>

          <div className="border border-[#006356]/25 rounded-xl bg-[#edf3f1]/50 overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#edf3f1] border-b border-[#d8e1de]">
              <div>
                <div className="text-xs font-semibold text-[#004d43]">
                  Rotación, restricciones y equilibrio de tardes
                </div>
                <div className="text-[11px] text-[#006356]">
                  {ROT_LABELS[rotOpts.rotationMode] || ROT_LABELS.auto}
                  {rotOpts.balanceTardes ? ' · Tardes equilibradas' : ''}
                  {exemptSet.size > 0 ? ` · ${exemptSet.size} exento(s) de tardes` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateAiState({ showRotationAdvanced: !aiState.showRotationAdvanced })}
                className="px-2.5 py-1 rounded-md border border-[#006356]/30 bg-white text-[11px] font-medium text-[#004d43] hover:bg-[#edf3f1] shrink-0 cursor-pointer"
              >
                {aiState.showRotationAdvanced ? 'Plegar' : 'Configurar reglas'}
              </button>
            </div>

            {aiState.showRotationAdvanced && (
              <div className="p-4 space-y-3.5 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Modo de rotación
                    </label>
                    <select
                      value={rotOpts.rotationMode}
                      onChange={e => onUpdateRotation({ rotationMode: e.target.value as RotationMode })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
                    >
                      <option value="sstt_sat_fri_1t">Rotación SSTT Sáb–Vie (7 días T seguidos · Finde 2M+1T)</option>
                      <option value="auto">Automático (según tus instrucciones)</option>
                      <option value="weekly_same_shift">Rotación semanal (mismo turno toda la semana)</option>
                      <option value="balance_mixed">Equilibrio mixto por días (reparto diario de tardes)</option>
                      <option value="fixed_shift_rotate_rest">Turnos preferidos fijos + rotar días libres</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] font-medium text-slate-700">
                        Regla opcional por cargo o puesto
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateRotation({
                            cargoCoverageRule:
                              'Al menos 1 persona con cargo Encargado/a o Responsable en cada turno principal',
                          })
                        }
                        className="text-[11px] text-[#006356] hover:underline cursor-pointer"
                      >
                        Usar ejemplo
                      </button>
                    </div>
                    <input
                      type="text"
                      value={rotOpts.cargoCoverageRule || ''}
                      onChange={e => onUpdateRotation({ cargoCoverageRule: e.target.value })}
                      placeholder="Ej.: Al menos 1 Encargado/a en mañana y tarde"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {[
                    { key: 'balanceTardes' as const, title: 'Equilibrar tardes', desc: 'Reparto justo semanal + acumulado' },
                    { key: 'balanceMorningNight' as const, title: 'Equilibrar mañanas y noches', desc: 'Evita sobrecargar a los mismos' },
                    { key: 'balanceWeekends' as const, title: 'Equilibrar fines de semana', desc: 'Alterna sábados y domingos' },
                    { key: 'respectConstraints' as const, title: 'Restricciones estrictas', desc: 'Permitidos, máx/sem y no disp.' },
                    { key: 'avoidNightToMorning' as const, title: 'Evitar Noche → Mañana', desc: 'Incluye domingo → lunes' },
                    { key: 'consecutiveRestDays' as const, title: 'Libranzas seguidas', desc: 'Agrupa días libres juntos' },
                  ].map(item => (
                    <label
                      key={item.key}
                      className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(rotOpts[item.key])}
                        onChange={e => onUpdateRotation({ [item.key]: e.target.checked })}
                        className="mt-0.5 rounded border-slate-300 text-[#006356]"
                      />
                      <span className="leading-snug">
                        <strong className="block text-slate-900">{item.title}</strong>
                        <span className="text-[10px] text-slate-500">{item.desc}</span>
                      </span>
                    </label>
                  ))}

                  <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer sm:col-span-2 lg:col-span-3">
                    <input
                      type="checkbox"
                      checked={Boolean(rotOpts.markRestWithFreeCode)}
                      onChange={e => onUpdateRotation({ markRestWithFreeCode: e.target.checked })}
                      className="mt-0.5 rounded border-slate-300 text-[#006356]"
                    />
                    <span className="leading-snug">
                      <strong className="block text-slate-900">Marcar días libres con L</strong>
                      <span className="text-[10px] text-slate-500">
                        Rellena las libranzas de la semana automáticamente
                      </span>
                    </span>
                  </label>
                </div>

                {activeMembers.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-[#d8e1de]">
                    <div className="text-[11px] font-medium text-slate-700">
                      Personas que NO deben hacer tardes (exentas de rotación de tardes):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeMembers.map(m => {
                        const ex = exemptSet.has(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleExempt(m.id)}
                            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                              ex
                                ? 'bg-amber-100 border-amber-400 text-amber-950'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-[#006356]/45'
                            }`}
                          >
                            {ex ? 'Sin tardes: ' : ''}
                            {m.name}
                            {m.role ? ` · ${m.role}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">
                Criterios y reglas guardadas para esta semana ({weekLabel})
              </label>
              {!aiState.instructions.trim() && prevScheduleWithInstructions?.instructions && (
                <button
                  type="button"
                  onClick={() => onUpdateAiState({ instructions: prevScheduleWithInstructions.instructions || '' })}
                  className="text-xs font-medium text-[#006356] hover:underline cursor-pointer"
                >
                  Usar reglas de la semana anterior
                </button>
              )}
            </div>
            <textarea
              rows={2}
              maxLength={1000}
              value={aiState.instructions}
              onChange={e => onUpdateAiState({ instructions: e.target.value })}
              placeholder="Ej.: Rafa, Paco y Juan rotan cada semana de turno manteniendo el mismo turno toda la semana. Uno descansa lunes y martes, otro martes y miércoles, otro jueves y viernes y van rotando."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#006356]"
            />
          </div>

          <div className="border border-[#d8e1de] rounded-xl bg-slate-50/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">Conversación con la IA de turnos</span>
              <button
                type="button"
                disabled={Boolean(aiState.loadingMode)}
                onClick={onAskCriteria}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {aiState.loadingMode === 'criteria' ? 'Analizando equipo...' : 'Pedir que me pregunte criterios'}
              </button>
            </div>

            {aiState.chatHistory.length > 0 && (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {aiState.chatHistory.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#006356] text-white ml-8'
                        : 'bg-white border border-slate-200 text-slate-800 mr-8'
                    }`}
                  >
                    <div className="font-semibold mb-0.5 text-[11px] opacity-80">
                      {msg.role === 'user' ? 'Tú' : 'Asistente de turnos'}
                    </div>
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={e => {
                e.preventDefault();
                onSendChat();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={aiState.chatInput}
                onChange={e => onUpdateAiState({ chatInput: e.target.value })}
                placeholder="Dile a la IA qué quieres hacer (ej.: Rafa, Paco y Juan rotan turno y descansos L-M, M-X, J-V)..."
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#006356]"
              />
              <button
                type="submit"
                disabled={Boolean(aiState.loadingMode) || !aiState.chatInput.trim()}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {aiState.loadingMode === 'chat' ? 'Pensando...' : 'Enviar'}
              </button>
            </form>
          </div>

          {aiState.questions.length > 0 && (
            <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                Preguntas rápidas de la IA para afinar esta semana
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {aiState.questions.map(q => (
                  <div key={q.id} className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-slate-900">{q.question}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(q.quickOptions || []).map(opt => {
                        const selected = aiState.answers[q.id] === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              onUpdateAiState({
                                answers: {
                                  ...aiState.answers,
                                  [q.id]: selected ? '' : opt,
                                },
                              })
                            }
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#006356] border-[#006356] text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-[#006356]/45'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={aiState.answers[q.id] || ''}
                      onChange={e =>
                        onUpdateAiState({
                          answers: {
                            ...aiState.answers,
                            [q.id]: e.target.value,
                          },
                        })
                      }
                      placeholder="O escribe tu respuesta aquí..."
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#006356]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasBothGroups && (
            <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">
                  ¿A qué colectivo quieres generar esta semana?
                </div>
                <span className="text-[11px] text-slate-500">
                  El otro colectivo no se toca
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'sstt' as const, label: `Solo SSTT (${ssttMembersCount})`, sub: 'No toca Piscineros' },
                  { id: 'piscina' as const, label: `Solo Piscineros (${piscinaMembersCount})`, sub: 'No toca SSTT' },
                  { id: 'all' as const, label: `Ambos (${activeMembers.length})`, sub: 'Reglas separadas' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTargetGroup(opt.id)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      effectiveTarget === opt.id
                        ? opt.id === 'piscina'
                          ? 'border-[#0e7490] bg-cyan-50 text-[#0e7490] ring-2 ring-[#0e7490]/20'
                          : 'border-[#006356] bg-[#edf3f1] text-[#004d43] ring-2 ring-[#006356]/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                    <div className="text-[10px] opacity-80">{opt.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {(effectiveTarget === 'sstt' || effectiveTarget === 'all') &&
            ssttRuleProfile.rotationMode === 'sstt_sat_fri_1t' && (
              <SsttRotationPreview compact />
            )}

          {(effectiveTarget === 'piscina' || effectiveTarget === 'all') &&
            piscinaMembersCount > 0 &&
            isPiscinaLowSeasonActive(resolveGroupRules(rotOpts, 'piscina'), weekStart) && (() => {
              const pRules = resolveGroupRules(rotOpts, 'piscina');
              return (
                <PiscinaLowSeasonPreview
                  compact
                  workDays={pRules.piscinaLowWorkDays ?? 10}
                  restDays={pRules.piscinaLowRestDays ?? 4}
                  coverShiftType={pRules.piscinaCoverShiftType || 'manana'}
                  mainMemberName={activeMembers.find(m => m.id === pRules.piscinaMainMemberId)?.name}
                  fdMemberName={activeMembers.find(m => m.id === pRules.piscinaFdMemberId)?.name}
                />
              );
            })()}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500">
              {effectiveTarget === 'sstt'
                ? 'Genera solo SSTT: bloque obligatorio de 7 días T seguidos (Sáb→Vie) y finde 2M+1T. Piscineros intactos.'
                : effectiveTarget === 'piscina'
                ? isPiscinaLowSeasonActive(resolveGroupRules(rotOpts, 'piscina'), weekStart)
                  ? 'Temporada baja (Nov–Feb): 1 titular 10M + 4D y fijo discontinuo cubre esos 4 días. SSTT intacto.'
                  : 'Temporada alta (Mar–Oct): rotación semanal independiente de Piscineros. SSTT intacto.'
                : 'Aplica reglas separadas para SSTT y Piscineros.'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenPlanMonth && (
                <button
                  type="button"
                  disabled={Boolean(aiState.loadingMode) || activeMembers.length === 0}
                  onClick={() => onOpenPlanMonth(effectiveTarget)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#006356]/35 bg-[#edf3f1] text-[#004d43] hover:bg-[#dfebe7] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mes completo
                </button>
              )}
              <button
                type="button"
                disabled={Boolean(aiState.loadingMode) || activeMembers.length === 0}
                onClick={() => onOpenWeeksModal(effectiveTarget)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Con IA (1–4 sems)
              </button>
              <button
                type="button"
                disabled={Boolean(aiState.loadingMode) || activeMembers.length === 0}
                onClick={() => onGenerateLocalRules(effectiveTarget)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#006356] text-white hover:bg-[#004d43] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {aiState.loadingMode === 'generate'
                  ? aiState.generateProgress || 'Generando cuadrante...'
                  : effectiveTarget === 'sstt'
                  ? 'Generar semana SSTT'
                  : effectiveTarget === 'piscina'
                  ? 'Generar semana Piscina'
                  : 'Generar semana exacta'}
              </button>
            </div>
          </div>

          {aiState.errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {aiState.errorMsg}
            </div>
          )}

          {(aiState.multiWeekResultMsg || currentSchedule?.summary || aiState.warnings.length > 0) && (
            <div className="space-y-2 pt-1">
              {aiState.multiWeekResultMsg && (
                <div className="rounded-lg border border-[#006356]/30 bg-[#edf3f1] px-3.5 py-2.5 text-xs text-[#004d43]">
                  {aiState.multiWeekResultMsg}
                </div>
              )}
              {currentSchedule?.summary && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
                  {currentSchedule.summary}
                </div>
              )}
              {aiState.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">Observaciones de cobertura:</div>
                  <ul className="list-disc list-inside space-y-0.5">
                    {aiState.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
