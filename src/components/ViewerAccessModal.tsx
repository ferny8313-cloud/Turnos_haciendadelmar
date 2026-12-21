import React, { useState } from 'react';
import { AuthorizedViewer, PublicTechLink, TeamMember, ViewerAccessScope } from '../types';
import { sortTeamMembers } from '../utils/dateAndShift';
import { buildPublicTechLinkUrl, buildWhatsAppShareUrl } from '../utils/publicTechLinks';
import { isLikelyValidEmail, normalizeViewerEmail } from '../utils/viewerAccess';

interface ViewerAccessModalProps {
  viewers: AuthorizedViewer[];
  publicLinks: PublicTechLink[];
  members: TeamMember[];
  syncingLinks?: boolean;
  onCreatePublicLink: (params: { label: string; linkedMemberId: string }) => Promise<PublicTechLink>;
  onUpdatePublicLink: (
    link: PublicTechLink,
    patch: { active?: boolean; label?: string; linkedMemberId?: string }
  ) => Promise<void>;
  onRegeneratePublicLink: (link: PublicTechLink) => Promise<PublicTechLink>;
  onDeletePublicLink: (link: PublicTechLink) => Promise<void>;
  onSyncAllPublicLinks: () => Promise<void>;
  onAddViewer: (params: {
    viewerEmail: string;
    viewerName: string;
    canViewEmployeeNumbers: boolean;
    accessScope: ViewerAccessScope;
    linkedMemberId: string;
  }) => Promise<void>;
  onUpdateViewer: (
    viewer: AuthorizedViewer,
    patch: {
      canViewEmployeeNumbers?: boolean;
      accessScope?: ViewerAccessScope;
      linkedMemberId?: string;
      active?: boolean;
    }
  ) => Promise<void>;
  onDeleteViewer: (viewer: AuthorizedViewer) => Promise<void>;
  onClose: () => void;
}

export const ViewerAccessModal: React.FC<ViewerAccessModalProps> = ({
  viewers,
  publicLinks,
  members,
  syncingLinks = false,
  onCreatePublicLink,
  onUpdatePublicLink,
  onRegeneratePublicLink,
  onDeletePublicLink,
  onSyncAllPublicLinks,
  onAddViewer,
  onUpdateViewer,
  onDeleteViewer,
  onClose,
}) => {
  const activeMembers = sortTeamMembers(members.filter(m => m.active));
  const [modalTab, setModalTab] = useState<'links' | 'google'>('links');

  // Google account viewers state
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [accessScope, setAccessScope] = useState<ViewerAccessScope>('cuadrante_only');
  const [linkedMemberId, setLinkedMemberId] = useState('');
  const [allowEmpNum, setAllowEmpNum] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // No-Google public link state
  const [linkMemberId, setLinkMemberId] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkBusyId, setLinkBusyId] = useState<string | null>(null);
  const [confirmDeleteLinkId, setConfirmDeleteLinkId] = useState<string | null>(null);
  const [confirmRegenLinkId, setConfirmRegenLinkId] = useState<string | null>(null);
  const [linkSuccessMsg, setLinkSuccessMsg] = useState<string | null>(null);
  const [linkErrorMsg, setLinkErrorMsg] = useState<string | null>(null);

  const shareUrl = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';

  const copyText = async (text: string, key: string, onFail: (m: string) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 2200);
    } catch {
      onFail('No se pudo copiar el enlace automáticamente. Selecciónalo y cópialo.');
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenMember = linkMemberId ? activeMembers.find(m => m.id === linkMemberId) : undefined;
    const finalLabel =
      linkLabel.trim().slice(0, 120) ||
      (chosenMember ? `Turnos · ${chosenMember.name}` : 'Cuadrante SSTT y Piscina');

    setCreatingLink(true);
    setLinkErrorMsg(null);
    setLinkSuccessMsg(null);
    try {
      const created = await onCreatePublicLink({
        label: finalLabel,
        linkedMemberId: linkMemberId,
      });
      setLinkLabel('');
      setLinkMemberId('');
      const createdUrl = buildPublicTechLinkUrl(created.id);
      if (createdUrl) {
        try {
          await navigator.clipboard.writeText(createdUrl);
          setCopiedKey(created.id);
          setTimeout(() => setCopiedKey(prev => (prev === created.id ? null : prev)), 2500);
          setLinkSuccessMsg(`Enlace creado y copiado para «${created.label}».`);
        } catch {
          setLinkSuccessMsg(`Enlace creado para «${created.label}». Pulsa Copiar o WhatsApp para enviarlo.`);
        }
      }
    } catch (err) {
      setLinkErrorMsg(err instanceof Error ? err.message : 'Error al crear el enlace.');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleSubmitGoogleViewer = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = normalizeViewerEmail(email);
    if (!isLikelyValidEmail(cleanEmail) || cleanEmail.length > 96) {
      setErrorMsg('Introduce un correo de Google válido (máx. 96 caracteres).');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onAddViewer({
        viewerEmail: cleanEmail,
        viewerName: name.trim().slice(0, 120),
        canViewEmployeeNumbers: accessScope === 'full' ? allowEmpNum : false,
        accessScope,
        linkedMemberId: accessScope === 'cuadrante_only' ? linkedMemberId : '',
      });
      setEmail('');
      setName('');
      setAllowEmpNum(false);
      setLinkedMemberId('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar el acceso autorizado.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-[#d8e1de] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-bold leading-tight">Acceso y enlaces (solo lectura)</h3>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              Enlaces directos para técnicos sin cuenta Google o acceso completo para Dirección/RRHH.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white text-sm font-semibold px-2 py-1 rounded hover:bg-white/10 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        <div className="px-5 pt-3.5 bg-[#f6f8f7] border-b border-[#d8e1de] flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setModalTab('links')}
            className={`px-3.5 py-2 rounded-t-lg text-xs font-bold border-b-2 cursor-pointer transition-colors ${
              modalTab === 'links'
                ? 'bg-white text-[#006356] border-[#006356]'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Enlaces sin Google ({publicLinks.length})
          </button>
          <button
            type="button"
            onClick={() => setModalTab('google')}
            className={`px-3.5 py-2 rounded-t-lg text-xs font-bold border-b-2 cursor-pointer transition-colors ${
              modalTab === 'google'
                ? 'bg-white text-[#006356] border-[#006356]'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Cuentas Google ({viewers.length})
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {modalTab === 'links' ? (
            <>
              <div className="rounded-xl bg-[#edf3f1] border border-[#006356]/20 p-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#004d43]">
                <div className="flex-1 min-w-[220px]">
                  Los técnicos abren el enlace en el móvil <strong>sin iniciar sesión en Google</strong>. Solo ven semanas marcadas como <strong>Publicadas</strong>; nunca se incluyen nº de empleado, contabilidad ni vacaciones.
                </div>
                {publicLinks.length > 0 && (
                  <button
                    type="button"
                    disabled={syncingLinks}
                    onClick={async () => {
                      setLinkErrorMsg(null);
                      setLinkSuccessMsg(null);
                      try {
                        await onSyncAllPublicLinks();
                        setLinkSuccessMsg('Todos los enlaces se han actualizado con las semanas publicadas.');
                      } catch (err) {
                        setLinkErrorMsg(err instanceof Error ? err.message : 'Error al sincronizar.');
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#006356]/35 bg-white text-[#006356] font-semibold hover:bg-[#f6f8f7] disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {syncingLinks ? 'Actualizando...' : 'Actualizar enlaces'}
                  </button>
                )}
              </div>

              <form onSubmit={handleCreateLink} className="space-y-3 border border-slate-200 rounded-xl p-4 bg-white">
                <div className="text-xs font-bold text-slate-900">Crear enlace para técnico o equipo</div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">¿Qué podrá ver?</span>
                    <select
                      value={linkMemberId}
                      onChange={e => {
                        const val = e.target.value;
                        setLinkMemberId(val);
                        if (!linkLabel.trim() && val) {
                          const m = activeMembers.find(item => item.id === val);
                          if (m) setLinkLabel(`Turnos · ${m.name}`);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    >
                      <option value="">Todo el cuadrante publicado</option>
                      {activeMembers.map(m => (
                        <option key={m.id} value={m.id}>
                          Solo sus turnos: {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">Nombre del enlace (opcional)</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={linkLabel}
                      onChange={e => setLinkLabel(e.target.value)}
                      placeholder="Ej: Enlace Fernando / Equipo SSTT"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#006356]/25 focus:border-[#006356]"
                    />
                  </label>
                </div>

                {linkErrorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                    {linkErrorMsg}
                  </div>
                )}
                {linkSuccessMsg && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
                    {linkSuccessMsg}
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingLink}
                    className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
                  >
                    {creatingLink ? 'Creando enlace...' : 'Generar enlace sin Google'}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-900">
                  Enlaces creados ({publicLinks.length})
                </div>

                {publicLinks.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-slate-500 text-[11px]">
                    Todavía no has creado enlaces directos. Genera uno arriba y envíalo por WhatsApp.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {publicLinks.map(lk => {
                      const busy = linkBusyId === lk.id;
                      const url = buildPublicTechLinkUrl(lk.id);
                      const waUrl = buildWhatsAppShareUrl(url, lk.label);
                      const member = lk.linkedMemberId
                        ? activeMembers.find(m => m.id === lk.linkedMemberId)
                        : undefined;
                      const isDel = confirmDeleteLinkId === lk.id;
                      const isRegen = confirmRegenLinkId === lk.id;

                      return (
                        <div key={lk.id} className="p-3.5 bg-white space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-slate-900 flex items-center gap-2 flex-wrap">
                                <span>{lk.label}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    lk.active
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                                  }`}
                                >
                                  {lk.active ? 'Activo' : 'Pausado'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {lk.linkedMemberId
                                  ? `Solo sus turnos (${member?.name || 'Técnico'})`
                                  : 'Todo el cuadrante publicado'}{' '}
                                · {lk.availableMonths?.length || 0} mes(es) publicados · Actualizado{' '}
                                {lk.updatedAt ? new Date(lk.updatedAt).toLocaleDateString('es-ES') : '—'}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => copyText(url, lk.id, setLinkErrorMsg)}
                                className="px-2.5 py-1 rounded border border-[#006356]/35 bg-white text-[#006356] hover:bg-[#edf3f1] font-semibold cursor-pointer"
                              >
                                {copiedKey === lk.id ? '¡Copiado!' : 'Copiar'}
                              </button>
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 rounded border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-semibold"
                              >
                                WhatsApp
                              </a>
                            </div>
                          </div>

                          <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[10px] font-mono-tabular text-slate-500 truncate select-all">
                            {url}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setLinkBusyId(lk.id);
                                setLinkErrorMsg(null);
                                try {
                                  await onUpdatePublicLink(lk, { active: !lk.active });
                                } catch (err) {
                                  setLinkErrorMsg(err instanceof Error ? err.message : 'Error al actualizar.');
                                } finally {
                                  setLinkBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 font-medium cursor-pointer disabled:opacity-50"
                            >
                              {lk.active ? 'Pausar' : 'Reactivar'}
                            </button>

                            {isRegen ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setLinkBusyId(lk.id);
                                    setLinkErrorMsg(null);
                                    try {
                                      const fresh = await onRegeneratePublicLink(lk);
                                      setConfirmRegenLinkId(null);
                                      setLinkSuccessMsg(`Nuevo enlace generado para «${fresh.label}». El anterior ha dejado de funcionar.`);
                                    } catch (err) {
                                      setLinkErrorMsg(err instanceof Error ? err.message : 'Error al regenerar.');
                                    } finally {
                                      setLinkBusyId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer disabled:opacity-50"
                                >
                                  Confirmar cambio
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRegenLinkId(null)}
                                  className="px-2 py-1 text-slate-500 hover:text-slate-700 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setConfirmRegenLinkId(lk.id);
                                  setConfirmDeleteLinkId(null);
                                }}
                                className="px-2.5 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 font-medium cursor-pointer disabled:opacity-50"
                              >
                                Regenerar enlace
                              </button>
                            )}

                            {isDel ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setLinkBusyId(lk.id);
                                    setLinkErrorMsg(null);
                                    try {
                                      await onDeletePublicLink(lk);
                                      setConfirmDeleteLinkId(null);
                                    } catch (err) {
                                      setLinkErrorMsg(err instanceof Error ? err.message : 'Error al eliminar.');
                                    } finally {
                                      setLinkBusyId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteLinkId(null)}
                                  className="px-2 py-1 text-slate-500 hover:text-slate-700 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setConfirmDeleteLinkId(lk.id);
                                  setConfirmRegenLinkId(null);
                                }}
                                className="px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer disabled:opacity-50"
                              >
                                Quitar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-[#d8e1de] bg-[#f6f8f7] p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800">Enlace de acceso con cuenta Google</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">{shareUrl}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(shareUrl, 'base', setErrorMsg)}
                  className="px-3 py-1.5 rounded-lg border border-[#006356]/35 bg-white text-[#006356] font-semibold hover:bg-[#edf3f1] cursor-pointer shrink-0"
                >
                  {copiedKey === 'base' ? '¡Enlace copiado!' : 'Copiar enlace'}
                </button>
              </div>

              <form onSubmit={handleSubmitGoogleViewer} className="space-y-3 border border-slate-200 rounded-xl p-4 bg-white">
                <div className="text-xs font-bold text-slate-900">Añadir cuenta Google autorizada</div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">Correo de Google *</span>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="ejemplo@gmail.com"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#006356]/25 focus:border-[#006356]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">Nombre o cargo (opcional)</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="Ej: Dirección / RRHH"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#006356]/25 focus:border-[#006356]"
                    />
                  </label>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">Tipo de acceso</span>
                    <select
                      value={accessScope}
                      onChange={e => {
                        const next = e.target.value as ViewerAccessScope;
                        setAccessScope(next);
                        if (next === 'cuadrante_only') setAllowEmpNum(false);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    >
                      <option value="cuadrante_only">Técnico · Solo Cuadrante publicado</option>
                      <option value="full">Solo lectura completo (todas las pestañas)</option>
                    </select>
                  </label>

                  {accessScope === 'cuadrante_only' && (
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-600">Vincular a técnico (opcional)</span>
                      <select
                        value={linkedMemberId}
                        onChange={e => setLinkedMemberId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                      >
                        <option value="">Ver todo el cuadrante publicado</option>
                        {activeMembers.map(m => (
                          <option key={m.id} value={m.id}>
                            Solo sus turnos: {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {accessScope === 'full' ? (
                  <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={allowEmpNum}
                      onChange={e => setAllowEmpNum(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#006356] focus:ring-[#006356]"
                    />
                    <div>
                      <div className="font-semibold text-slate-800">Permitir ver números de empleado</div>
                      <div className="text-[11px] text-slate-500">
                        Desmarcado por defecto: los nº de empleado quedan protegidos y ocultos en pantalla y en descargas.
                      </div>
                    </div>
                  </label>
                ) : (
                  <div className="rounded-lg bg-[#edf3f1] border border-[#006356]/20 px-3 py-2 text-[11px] text-[#004d43]">
                    El modo técnico bloquea Contabilidad, Vacaciones, Nocturnidad, Historial y nº de empleado en la base de datos.
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                    {errorMsg}
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? 'Guardando...' : 'Autorizar cuenta Google'}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-900">
                  Cuentas autorizadas ({viewers.length})
                </div>

                {viewers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-slate-500 text-[11px]">
                    Aún no has autorizado ninguna cuenta Google.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {viewers.map(v => {
                      const busy = busyId === v.id;
                      const isDel = confirmDeleteId === v.id;
                      const vScope: ViewerAccessScope = v.accessScope || 'full';
                      const linkedMember = v.linkedMemberId
                        ? activeMembers.find(m => m.id === v.linkedMemberId)
                        : undefined;

                      return (
                        <div key={v.id} className="p-3.5 bg-white space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">
                                {v.viewerName ? `${v.viewerName} · ` : ''}
                                <span className="font-normal text-slate-700">{v.viewerEmail}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {v.active ? 'Activo' : 'Pausado'} ·{' '}
                                {vScope === 'cuadrante_only'
                                  ? linkedMember
                                    ? `Técnico (solo ${linkedMember.name})`
                                    : 'Solo Cuadrante publicado'
                                  : v.canViewEmployeeNumbers
                                  ? 'Completo · ve nº empleado'
                                  : 'Completo · nº empleado ocultos'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusyId(v.id);
                                  setErrorMsg(null);
                                  try {
                                    await onUpdateViewer(v, { active: !v.active });
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Error al actualizar.');
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 font-medium cursor-pointer disabled:opacity-50"
                              >
                                {v.active ? 'Pausar' : 'Reactivar'}
                              </button>
                              {isDel ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setBusyId(v.id);
                                    setErrorMsg(null);
                                    try {
                                      await onDeleteViewer(v);
                                      setConfirmDeleteId(null);
                                    } catch (err) {
                                      setErrorMsg(err instanceof Error ? err.message : 'Error al revocar.');
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                                >
                                  Confirmar
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteId(v.id)}
                                  className="px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer disabled:opacity-50"
                                >
                                  Quitar
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-[11px]">
                            <select
                              disabled={busy}
                              value={vScope}
                              onChange={async e => {
                                const nextScope = e.target.value as ViewerAccessScope;
                                setBusyId(v.id);
                                setErrorMsg(null);
                                try {
                                  await onUpdateViewer(v, {
                                    accessScope: nextScope,
                                    canViewEmployeeNumbers:
                                      nextScope === 'cuadrante_only' ? false : v.canViewEmployeeNumbers,
                                    linkedMemberId: nextScope === 'cuadrante_only' ? v.linkedMemberId || '' : '',
                                  });
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Error al cambiar nivel.');
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="px-2 py-1 border border-slate-200 rounded bg-slate-50 text-slate-700"
                            >
                              <option value="cuadrante_only">Solo Cuadrante (Técnico)</option>
                              <option value="full">Solo lectura completo</option>
                            </select>

                            {vScope === 'cuadrante_only' ? (
                              <select
                                disabled={busy}
                                value={v.linkedMemberId || ''}
                                onChange={async e => {
                                  setBusyId(v.id);
                                  setErrorMsg(null);
                                  try {
                                    await onUpdateViewer(v, { linkedMemberId: e.target.value });
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Error al vincular.');
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="px-2 py-1 border border-slate-200 rounded bg-slate-50 text-slate-700"
                              >
                                <option value="">Todo el equipo</option>
                                {activeMembers.map(m => (
                                  <option key={m.id} value={m.id}>
                                    Solo: {m.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  disabled={busy}
                                  checked={v.canViewEmployeeNumbers}
                                  onChange={async e => {
                                    setBusyId(v.id);
                                    setErrorMsg(null);
                                    try {
                                      await onUpdateViewer(v, { canViewEmployeeNumbers: e.target.checked });
                                    } catch (err) {
                                      setErrorMsg(err instanceof Error ? err.message : 'Error al cambiar permiso.');
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="rounded border-slate-300 text-[#006356] focus:ring-[#006356]"
                                />
                                <span className="font-medium text-slate-700">Ver nº de empleado</span>
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
