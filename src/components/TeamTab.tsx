import React, { useState } from 'react';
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
  readOnly = false,
  canViewEmployeeNumbers = true,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loadingPreset, setLoadingPreset] = useState(false);
  const [loadingJan2027, setLoadingJan2027] = useState(false);

  const sortedMembers = sortTeamMembers(ws.teamMembers);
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
    </section>
  );
};
