import React, { useRef, useState } from 'react';
import { Team, TeamMember, TeamWorkspace } from '../types';
import {
  DAYS,
  getMemberContractLabel,
  getMemberContractType,
  getShiftVisualStyle,
  isAbsenceShift,
  resolveMemberVacationAllowance,
  sortTeamMembers,
} from '../utils/dateAndShift';
import {
  computeRosterDiff,
  exportRosterToExcel,
  parseRosterExcel,
  RosterDiffResult,
} from '../utils/rosterExcel';
import { RoleBadge } from './RoleBadge';

interface TeamTabProps {
  team: Team;
  ws: TeamWorkspace;
  onAddMember: () => void;
  onEditMember: (memberId: string) => void;
  onDeleteMember: (memberId: string) => void;
  onOpenMemberStats: (memberId: string) => void;
  onOpenShareMember?: (memberId: string) => void;
  onMoveMemberOrder: (memberId: string, delta: number, onlyActive: boolean) => void;
  onReorderMembersDrag: (dragId: string, dropId: string) => void;
  onLoadSsttTemplate: () => Promise<void> | void;
  onLoadJanuary2027: () => Promise<void> | void;
  onInspectDecJanRoster?: () => Promise<{
    keepMembers: TeamMember[];
    extraActiveMembers: TeamMember[];
    hasDecJanData: boolean;
  }>;
  onApplyRosterCleanup?: (memberIds: string[], mode: 'deactivate' | 'delete') => Promise<void>;
  onApplyRosterExcel?: (diff: RosterDiffResult, deactivateMissingIds: string[]) => Promise<void>;
  readOnly?: boolean;
  canViewEmployeeNumbers?: boolean;
}

export const TeamTab: React.FC<TeamTabProps> = ({
  team,
  ws,
  onAddMember,
  onEditMember,
  onDeleteMember,
  onOpenMemberStats,
  onOpenShareMember,
  onMoveMemberOrder,
  onReorderMembersDrag,
  onLoadSsttTemplate,
  onLoadJanuary2027,
  onInspectDecJanRoster,
  onApplyRosterCleanup,
  onApplyRosterExcel,
  readOnly = false,
  canViewEmployeeNumbers = true,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loadingPreset, setLoadingPreset] = useState(false);
  const [loadingJan2027, setLoadingJan2027] = useState(false);
  const [inspectingRoster, setInspectingRoster] = useState(false);
  const [rosterModal, setRosterModal] = useState<{
    keepMembers: TeamMember[];
    extraActiveMembers: TeamMember[];
    selectedIds: string[];
    hasDecJanData: boolean;
  } | null>(null);
  const [cleaningRoster, setCleaningRoster] = useState(false);
  const [confirmDeleteRoster, setConfirmDeleteRoster] = useState(false);
  const [rosterDoneMsg, setRosterDoneMsg] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [parsingExcel, setParsingExcel] = useState(false);
  const [excelErrorMsg, setExcelErrorMsg] = useState<string | null>(null);
  const [excelDiffModal, setExcelDiffModal] = useState<{
    fileName: string;
    diff: RosterDiffResult;
    deactivateIds: string[];
    redownloadAfter: boolean;
  } | null>(null);
  const [applyingExcel, setApplyingExcel] = useState(false);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  const sortedMembers = sortTeamMembers(ws.teamMembers);
  const activeCount = sortedMembers.filter(m => m.active).length;

  const handleExportRosterExcel = async () => {
    setExportingExcel(true);
    setExcelErrorMsg(null);
    setRosterDoneMsg(null);
    try {
      const fileName = await exportRosterToExcel(
        team.name,
        ws.teamMembers,
        ws.shiftTypes,
        canViewEmployeeNumbers
      );
      setRosterDoneMsg(`Plantilla exportada a Excel: ${fileName}. Puedes editarla y volver a subirla aquí cuando haya cambios.`);
    } catch (err) {
      setExcelErrorMsg((err as Error).message || 'No se pudo generar el Excel de plantilla.');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleRosterExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsingExcel(true);
    setExcelErrorMsg(null);
    setRosterDoneMsg(null);
    try {
      const rows = await parseRosterExcel(file, ws.shiftTypes);
      const hasEmpCol = canViewEmployeeNumbers && rows.some(r => r.employeeNumber !== undefined);
      const diff = computeRosterDiff(rows, ws.teamMembers, ws.shiftTypes, hasEmpCol);
      setExcelDiffModal({
        fileName: file.name,
        diff,
        deactivateIds: [],
        redownloadAfter: false,
      });
    } catch (err) {
      setExcelErrorMsg((err as Error).message || 'No se pudo leer el Excel de plantilla.');
    } finally {
      setParsingExcel(false);
    }
  };

  const openRosterCleanup = async () => {
    if (!onInspectDecJanRoster) return;
    setInspectingRoster(true);
    setRosterDoneMsg(null);
    setConfirmDeleteRoster(false);
    try {
      const res = await onInspectDecJanRoster();
      setRosterModal({
        keepMembers: res.keepMembers,
        extraActiveMembers: res.extraActiveMembers,
        selectedIds: res.extraActiveMembers.map(m => m.id),
        hasDecJanData: res.hasDecJanData,
      });
    } finally {
      setInspectingRoster(false);
    }
  };
  const distinctRoles = Array.from(
    new Set(sortedMembers.map(m => String(m.role || '').trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'es'));
  const hasNoRole = sortedMembers.some(m => !String(m.role || '').trim());

  const filteredMembers = sortedMembers.filter(m => {
    if (roleFilter === 'all') return true;
    if (roleFilter === '__none__') return !String(m.role || '').trim();
    return String(m.role || '').trim() === roleFilter;
  });

  const shiftMap = new Map(ws.shiftTypes.map(s => [s.id, s]));
  const dayMap = new Map<string, string>(DAYS.map(d => [d.key, d.short]));

  const handleLoadPreset = async () => {
    setLoadingPreset(true);
    try {
      await onLoadSsttTemplate();
    } finally {
      setLoadingPreset(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="bg-white border border-[#d8e1de] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Equipo · {team.name}</h2>
          <p className="text-xs text-slate-500">
            {readOnly
              ? 'Vista de solo lectura del personal, cargos y turnos permitidos.'
              : canViewEmployeeNumbers
              ? 'Gestiona personal, nº de empleado, bolsa de vacaciones, cargos y orden en el cuadrante.'
              : 'Gestiona personal, bolsa de vacaciones, cargos y orden en el cuadrante.'}
          </p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingJan2027 || loadingPreset}
              onClick={async () => {
                setLoadingJan2027(true);
                try {
                  await onLoadJanuary2027();
                } finally {
                  setLoadingJan2027(false);
                }
              }}
              className="px-3.5 py-2 text-xs font-medium border border-[#c59316]/50 bg-[#fef9e7] text-[#7c5800] rounded-lg hover:bg-[#fcf2ce] disabled:opacity-50 cursor-pointer"
            >
              {loadingJan2027 ? 'Cargando Ene 2027...' : 'Cargar plantilla + Ene 2027'}
            </button>
            <button
              type="button"
              disabled={loadingPreset || loadingJan2027}
              onClick={handleLoadPreset}
              className="px-3.5 py-2 text-xs font-medium border border-[#006356]/30 bg-[#edf3f1] text-[#004d43] rounded-lg hover:bg-[#deebe7] disabled:opacity-50 cursor-pointer"
            >
              {loadingPreset ? 'Actualizando plantilla...' : 'Cargar plantilla SSTT + Piscina (13)'}
            </button>
            {onInspectDecJanRoster && onApplyRosterCleanup && (
              <button
                type="button"
                disabled={inspectingRoster || loadingPreset || loadingJan2027}
                onClick={openRosterCleanup}
                className="px-3.5 py-2 text-xs font-semibold border border-amber-400 bg-amber-50 text-amber-900 rounded-lg hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                {inspectingRoster ? 'Revisando...' : 'Dejar plantilla Dic 26 / Ene 27'}
              </button>
            )}
            <button
              type="button"
              disabled={exportingExcel || ws.teamMembers.length === 0}
              onClick={handleExportRosterExcel}
              className="px-3.5 py-2 text-xs font-medium border border-[#006356]/35 bg-white text-[#004d43] rounded-lg hover:bg-[#edf3f1] disabled:opacity-50 cursor-pointer"
            >
              {exportingExcel ? 'Exportando...' : 'Descargar Excel plantilla'}
            </button>
            {onApplyRosterExcel && (
              <>
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleRosterExcelFile}
                />
                <button
                  type="button"
                  disabled={parsingExcel}
                  onClick={() => excelInputRef.current?.click()}
                  className="px-3.5 py-2 text-xs font-semibold border border-sky-300 bg-sky-50 text-sky-900 rounded-lg hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
                >
                  {parsingExcel ? 'Leyendo Excel...' : 'Subir / Actualizar Excel plantilla'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onAddMember}
              className="px-4 py-2 text-xs font-medium bg-[#006356] text-white rounded-lg hover:bg-[#004d43] cursor-pointer"
            >
              + Añadir persona
            </button>
          </div>
        )}
      </div>

      {!readOnly && onInspectDecJanRoster && onApplyRosterCleanup && activeCount > 13 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-amber-950">
            <strong>Tienes {activeCount} personas activas en la plantilla.</strong>{' '}
            Si se han añadido trabajadores antiguos al importar turnos del año pasado, pulsa aquí para quedarte solo con la plantilla de <strong>diciembre 2026 y enero 2027</strong>.
          </div>
          <button
            type="button"
            disabled={inspectingRoster}
            onClick={openRosterCleanup}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold disabled:opacity-50 cursor-pointer shrink-0"
          >
            {inspectingRoster ? 'Revisando...' : 'Revisar y limpiar plantilla'}
          </button>
        </div>
      )}

      {excelErrorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 text-xs font-medium text-rose-800">
          {excelErrorMsg}
        </div>
      )}

      {rosterDoneMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-medium text-emerald-800">
          {rosterDoneMsg}
        </div>
      )}

      {sortedMembers.length > 0 && (distinctRoles.length > 0 || hasNoRole) && (
        <div className="bg-white border border-[#d8e1de] rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500 font-medium mr-1">Filtrar cargo:</span>
          <button
            type="button"
            onClick={() => setRoleFilter('all')}
            className={`px-2.5 py-1 rounded-md border font-medium cursor-pointer ${
              roleFilter === 'all'
                ? 'bg-[#006356] text-white border-[#006356]'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            Todos ({sortedMembers.length})
          </button>
          {distinctRoles.map(role => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`px-2.5 py-1 rounded-md border font-medium cursor-pointer ${
                roleFilter === role
                  ? 'bg-[#006356] text-white border-[#006356]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {role}
            </button>
          ))}
          {hasNoRole && (
            <button
              type="button"
              onClick={() => setRoleFilter('__none__')}
              className={`px-2.5 py-1 rounded-md border font-medium cursor-pointer ${
                roleFilter === '__none__'
                  ? 'bg-[#006356] text-white border-[#006356]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Sin cargo
            </button>
          )}
        </div>
      )}

      {filteredMembers.length === 0 ? (
        <div className="bg-white border border-[#d8e1de] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600">
            {sortedMembers.length === 0
              ? 'Todavía no hay personas en este equipo.'
              : 'Ninguna persona coincide con el cargo seleccionado.'}
          </p>
          {sortedMembers.length === 0 && (
            <button
              type="button"
              onClick={onAddMember}
              className="px-4 py-2 text-xs font-medium bg-[#006356] text-white rounded-lg hover:bg-[#004d43] cursor-pointer"
            >
              Añadir primera persona
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-200">
            {filteredMembers.map((member: TeamMember, idx: number) => {
              const allowedList = (member.allowedShiftIds || [])
                .map(id => shiftMap.get(id))
                .filter((s): s is NonNullable<typeof s> => Boolean(s) && !isAbsenceShift(s));
              const unavailLabels = (member.unavailableDays || [])
                .map(k => dayMap.get(k) || k)
                .filter(Boolean);
              const isConfirmDel = confirmDeleteId === member.id;

              return (
                <div
                  key={member.id}
                  draggable
                  onDragStart={() => setDraggedId(member.id)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => {
                    if (draggedId && draggedId !== member.id) {
                      onReorderMembersDrag(draggedId, member.id);
                    }
                    setDraggedId(null);
                  }}
                  onDragEnd={() => setDraggedId(null)}
                  className={`px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    !member.active ? 'bg-slate-50/70 opacity-75' : 'hover:bg-slate-50/40'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {!readOnly && (
                      <div className="flex flex-col gap-0.5 pt-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onMoveMemberOrder(member.id, -1, false)}
                          title="Subir"
                          className="px-1.5 py-0.5 text-[10px] leading-none rounded border border-slate-200 bg-white hover:bg-[#edf3f1] disabled:opacity-30 cursor-pointer"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          disabled={idx === filteredMembers.length - 1}
                          onClick={() => onMoveMemberOrder(member.id, 1, false)}
                          title="Bajar"
                          className="px-1.5 py-0.5 text-[10px] leading-none rounded border border-slate-200 bg-white hover:bg-[#edf3f1] disabled:opacity-30 cursor-pointer"
                        >
                          ▼
                        </button>
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{member.name}</span>
                        <RoleBadge role={member.role} />
                        {canViewEmployeeNumbers && member.employeeNumber && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono-tabular text-slate-700">
                            Nº {member.employeeNumber}
                          </span>
                        )}
                        {(() => {
                          const cType = getMemberContractType(member);
                          if (cType === 'fijo') return null;
                          const badgeCls =
                            cType === 'jefe_sstt'
                              ? 'bg-[#fef9e7] border-[#c59316]/45 text-[#7c5800]'
                              : cType === 'fijo_discontinuo'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : cType === 'prejubilacion'
                              ? 'bg-sky-50 border-sky-200 text-sky-800'
                              : 'bg-purple-50 border-purple-200 text-purple-800';
                          return (
                            <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium ${badgeCls}`}>
                              {getMemberContractLabel(member)}
                            </span>
                          );
                        })()}
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-mono-tabular text-emerald-800">
                          Bolsa vac: {resolveMemberVacationAllowance(member)}d
                        </span>
                        {!member.active && (
                          <span className="text-[11px] font-medium text-slate-500">(Inactivo)</span>
                        )}
                        <span className="text-xs font-mono-tabular text-slate-500">
                          Máx. {member.maxWeeklyShifts || 5} turnos/sem
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {allowedList.length > 0 ? (
                          <span className="flex flex-wrap items-center gap-1">
                            <span>Permitidos:</span>
                            {allowedList.map(s => {
                              const vis = getShiftVisualStyle(s);
                              return (
                                <span
                                  key={s.id}
                                  className="px-1.5 py-0.5 rounded border font-mono-tabular text-[10px] font-bold"
                                  style={{ backgroundColor: vis.bg, borderColor: vis.border, color: vis.text }}
                                >
                                  {s.code}
                                </span>
                              );
                            })}
                          </span>
                        ) : (
                          <span>Todos los turnos permitidos</span>
                        )}

                        {unavailLabels.length > 0 && (
                          <span className="text-rose-700">· No disp.: {unavailLabels.join(', ')}</span>
                        )}
                      </div>

                      {member.notes && (
                        <p className="text-xs text-slate-500 line-clamp-1">{member.notes}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenMemberStats(member.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                    >
                      Conteo
                    </button>
                    {onOpenShareMember && member.active && (
                      <button
                        type="button"
                        onClick={() => onOpenShareMember(member.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#006356]/35 bg-[#edf3f1] text-[#004d43] hover:bg-[#dceae5] font-semibold cursor-pointer"
                      >
                        Compartir
                      </button>
                    )}
                    {!readOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditMember(member.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                        >
                          Editar
                        </button>
                        {isConfirmDel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteMember(member.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-medium cursor-pointer"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(member.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 font-medium cursor-pointer"
                          >
                            Eliminar
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {rosterModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !cleaningRoster && setRosterModal(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-xl p-5 space-y-4 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Ajustar plantilla a diciembre 2026 y enero 2027
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {rosterModal.hasDecJanData
                    ? 'Se conservan los trabajadores que tienen turnos asignados en diciembre de 2026 o enero de 2027. Los demás se pueden desactivar (conservando su histórico) o eliminar.'
                    : 'No se encontraron turnos en dic 2026 ni ene 2027 en este equipo; se usa la plantilla oficial SSTT + Piscina (13) como referencia.'}
                </p>
              </div>
              <button
                type="button"
                disabled={cleaningRoster}
                onClick={() => setRosterModal(null)}
                className="text-slate-400 hover:text-slate-700 text-base leading-none px-1 cursor-pointer"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 max-h-[50vh] overflow-y-auto">
              <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-3 space-y-1.5">
                <div className="font-bold text-emerald-900">
                  Se mantienen ({rosterModal.keepMembers.length})
                </div>
                <ul className="space-y-1 text-[11px] text-emerald-950">
                  {rosterModal.keepMembers.map(m => (
                    <li key={m.id} className="truncate">
                      • {m.name}
                    </li>
                  ))}
                  {rosterModal.keepMembers.length === 0 && (
                    <li className="text-slate-400">Ninguno</li>
                  )}
                </ul>
              </div>

              <div className="border border-amber-200 bg-amber-50/50 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-amber-950">
                    Sin turnos en Dic 26 / Ene 27 ({rosterModal.extraActiveMembers.length})
                  </span>
                </div>
                {rosterModal.extraActiveMembers.length === 0 ? (
                  <p className="text-[11px] text-emerald-800">
                    Tu plantilla activa ya coincide exactamente con dic 2026 / ene 2027.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {rosterModal.extraActiveMembers.map(m => {
                      const checked = rosterModal.selectedIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className="flex items-center gap-2 text-[11px] text-slate-800 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={e => {
                              setConfirmDeleteRoster(false);
                              setRosterModal(prev => {
                                if (!prev) return prev;
                                const next = e.target.checked
                                  ? Array.from(new Set([...prev.selectedIds, m.id]))
                                  : prev.selectedIds.filter(id => id !== m.id);
                                return { ...prev, selectedIds: next };
                              });
                            }}
                          />
                          <span className="truncate">{m.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={cleaningRoster}
                onClick={() => setRosterModal(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
              >
                Cerrar
              </button>

              {rosterModal.selectedIds.length > 0 && onApplyRosterCleanup && (
                <div className="flex flex-wrap items-center gap-2">
                  {confirmDeleteRoster ? (
                    <>
                      <button
                        type="button"
                        disabled={cleaningRoster}
                        onClick={async () => {
                          setCleaningRoster(true);
                          try {
                            await onApplyRosterCleanup(rosterModal.selectedIds, 'delete');
                            setRosterDoneMsg(
                              `Se eliminaron ${rosterModal.selectedIds.length} persona(s) antigua(s). La plantilla activa queda ajustada a dic 2026 / ene 2027.`
                            );
                            setRosterModal(null);
                            setConfirmDeleteRoster(false);
                          } finally {
                            setCleaningRoster(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {cleaningRoster ? 'Eliminando...' : `Sí, eliminar (${rosterModal.selectedIds.length})`}
                      </button>
                      <button
                        type="button"
                        disabled={cleaningRoster}
                        onClick={() => setConfirmDeleteRoster(false)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 cursor-pointer"
                      >
                        No
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={cleaningRoster}
                        onClick={() => setConfirmDeleteRoster(true)}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Eliminar ({rosterModal.selectedIds.length})
                      </button>
                      <button
                        type="button"
                        disabled={cleaningRoster}
                        onClick={async () => {
                          setCleaningRoster(true);
                          try {
                            await onApplyRosterCleanup(rosterModal.selectedIds, 'deactivate');
                            setRosterDoneMsg(
                              `Se desactivaron ${rosterModal.selectedIds.length} persona(s) antigua(s) conservando su histórico de turnos. Ya no salen en el cuadrante ni en Contabilidad.`
                            );
                            setRosterModal(null);
                          } finally {
                            setCleaningRoster(false);
                          }
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {cleaningRoster
                          ? 'Aplicando...'
                          : `Desactivar y guardar histórico (${rosterModal.selectedIds.length})`}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {excelDiffModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !applyingExcel && setExcelDiffModal(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl p-5 space-y-4 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Sincronizar plantilla desde Excel
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Archivo: <strong>{excelDiffModal.fileName}</strong> · Revisa los cambios antes de aplicarlos.
                </p>
              </div>
              <button
                type="button"
                disabled={applyingExcel}
                onClick={() => setExcelDiffModal(null)}
                className="text-slate-400 hover:text-slate-700 text-base leading-none px-1 cursor-pointer"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>

            {excelDiffModal.diff.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-0.5 max-h-24 overflow-y-auto">
                {excelDiffModal.diff.warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 py-2">
                <div className="text-base font-bold text-emerald-800">{excelDiffModal.diff.toCreate.length}</div>
                <div className="text-[10px] font-medium text-emerald-900">Nuevos</div>
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50 py-2">
                <div className="text-base font-bold text-sky-800">{excelDiffModal.diff.toUpdate.length}</div>
                <div className="text-[10px] font-medium text-sky-900">Actualizados</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="text-base font-bold text-slate-700">{excelDiffModal.diff.unchanged.length}</div>
                <div className="text-[10px] font-medium text-slate-600">Sin cambios</div>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 py-2">
                <div className="text-base font-bold text-amber-800">{excelDiffModal.diff.missingActive.length}</div>
                <div className="text-[10px] font-medium text-amber-900">No están en Excel</div>
              </div>
            </div>

            <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
              {excelDiffModal.diff.toCreate.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-1">
                  <div className="font-bold text-emerald-900">
                    Nuevas personas ({excelDiffModal.diff.toCreate.length})
                  </div>
                  {excelDiffModal.diff.toCreate.map(m => (
                    <div key={m.id} className="text-[11px] text-emerald-950">
                      + <strong>{m.name}</strong> · {m.role || 'Sin cargo'} · Vac: {m.vacationAllowance ?? 50}d
                    </div>
                  ))}
                </div>
              )}

              {excelDiffModal.diff.toUpdate.length > 0 && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-1">
                  <div className="font-bold text-sky-900">
                    Personas con cambios ({excelDiffModal.diff.toUpdate.length})
                  </div>
                  {excelDiffModal.diff.toUpdate.map(u => (
                    <div key={u.existing.id} className="text-[11px] text-slate-800">
                      • <strong>{u.next.name}</strong>{' '}
                      <span className="text-sky-800">({u.changedFields.join(', ')})</span>
                    </div>
                  ))}
                </div>
              )}

              {excelDiffModal.diff.missingActive.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-950">
                      Activos que NO aparecen en el Excel ({excelDiffModal.diff.missingActive.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExcelDiffModal(prev =>
                          prev
                            ? {
                                ...prev,
                                deactivateIds:
                                  prev.deactivateIds.length === prev.diff.missingActive.length
                                    ? []
                                    : prev.diff.missingActive.map(m => m.id),
                              }
                            : prev
                        )
                      }
                      className="text-[10px] font-semibold text-amber-800 underline cursor-pointer"
                    >
                      {excelDiffModal.deactivateIds.length === excelDiffModal.diff.missingActive.length
                        ? 'Desmarcar todos'
                        : 'Marcar todos para desactivar'}
                    </button>
                  </div>
                  <p className="text-[10.5px] text-amber-900">
                    Marca los que quieras pasar a <strong>Inactivo</strong> (conservando su histórico). Si no los marcas, seguirán activos.
                  </p>
                  <div className="space-y-1">
                    {excelDiffModal.diff.missingActive.map(m => {
                      const checked = excelDiffModal.deactivateIds.includes(m.id);
                      return (
                        <label key={m.id} className="flex items-center gap-2 text-[11px] text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={e =>
                              setExcelDiffModal(prev => {
                                if (!prev) return prev;
                                const next = e.target.checked
                                  ? Array.from(new Set([...prev.deactivateIds, m.id]))
                                  : prev.deactivateIds.filter(id => id !== m.id);
                                return { ...prev, deactivateIds: next };
                              })
                            }
                          />
                          <span>{m.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {excelDiffModal.diff.toCreate.length === 0 &&
                excelDiffModal.diff.toUpdate.length === 0 &&
                excelDiffModal.diff.missingActive.length === 0 && (
                  <p className="text-center text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl py-4">
                    Tu plantilla actual ya coincide al 100% con este Excel.
                  </p>
                )}
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={excelDiffModal.redownloadAfter}
                onChange={e =>
                  setExcelDiffModal(prev =>
                    prev ? { ...prev, redownloadAfter: e.target.checked } : prev
                  )
                }
              />
              <span>Descargar copia actualizada del Excel justo después de aplicar los cambios</span>
            </label>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={applyingExcel}
                onClick={() => setExcelDiffModal(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  applyingExcel ||
                  (excelDiffModal.diff.toCreate.length === 0 &&
                    excelDiffModal.diff.toUpdate.length === 0 &&
                    excelDiffModal.deactivateIds.length === 0)
                }
                onClick={async () => {
                  if (!onApplyRosterExcel) return;
                  setApplyingExcel(true);
                  setExcelErrorMsg(null);
                  try {
                    const { diff, deactivateIds, redownloadAfter } = excelDiffModal;
                    await onApplyRosterExcel(diff, deactivateIds);
                    if (redownloadAfter) {
                      // Build merged snapshot so exported file matches just-applied changes immediately
                      const byId = new Map(ws.teamMembers.map(m => [m.id, m]));
                      diff.toUpdate.forEach(u => byId.set(u.next.id, u.next));
                      diff.toCreate.forEach(c => byId.set(c.id, { ...c, ownerId: ws.teamMembers[0]?.ownerId || '' }));
                      deactivateIds.forEach(id => {
                        const cur = byId.get(id);
                        if (cur) byId.set(id, { ...cur, active: false });
                      });
                      await exportRosterToExcel(
                        team.name,
                        Array.from(byId.values()),
                        ws.shiftTypes,
                        canViewEmployeeNumbers
                      );
                    }
                    setRosterDoneMsg(
                      `Plantilla sincronizada desde Excel: ${diff.toCreate.length} nuevo(s), ${diff.toUpdate.length} actualizado(s), ${deactivateIds.length} desactivado(s).`
                    );
                    setExcelDiffModal(null);
                  } catch (err) {
                    setExcelErrorMsg((err as Error).message || 'No se pudieron aplicar los cambios del Excel.');
                  } finally {
                    setApplyingExcel(false);
                  }
                }}
                className="px-4 py-1.5 rounded-lg bg-[#006356] hover:bg-[#004d43] text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                {applyingExcel ? 'Aplicando...' : 'Aplicar cambios a la plantilla'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
