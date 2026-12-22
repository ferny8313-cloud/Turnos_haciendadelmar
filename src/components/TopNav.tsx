import React, { useState } from 'react';
import { AppTab, AppUser, ViewerInvite } from '../types';

interface TopNavProps {
  user: AppUser;
  tab: AppTab;
  isReadOnly?: boolean;
  isTechnicianOnly?: boolean;
  isAppOwner?: boolean;
  sharedWorkspaces?: ViewerInvite[];
  selectedWorkspaceOwnerId?: string;
  onSelectWorkspaceOwner?: (ownerId: string | null) => void;
  onOpenViewerAccess?: () => void;
  onOpenBackup?: () => void;
  onSelectTab: (tab: AppTab) => void;
  onSwitchAccount: () => void;
  onLogout: () => void;
}

const TABS: Array<{ id: AppTab; label: string }> = [
  { id: 'cuadrante', label: 'Cuadrante' },
  { id: 'nocturnidad', label: 'Nocturnidad' },
  { id: 'contabilidad', label: 'Contabilidad' },
  { id: 'vacaciones', label: 'Vacaciones' },
  { id: 'equipo', label: 'Equipo' },
  { id: 'turnos', label: 'Turnos' },
  { id: 'historial', label: 'Historial' },
];

export const TopNav: React.FC<TopNavProps> = ({
  user,
  tab,
  isReadOnly = false,
  isTechnicianOnly = false,
  isAppOwner = false,
  sharedWorkspaces = [],
  selectedWorkspaceOwnerId,
  onSelectWorkspaceOwner,
  onOpenViewerAccess,
  onOpenBackup,
  onSelectTab,
  onSwitchAccount,
  onLogout,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const showSwitcher =
    !user.isLocalDemo &&
    Boolean(onSelectWorkspaceOwner) &&
    ((isAppOwner && sharedWorkspaces.length > 0) || sharedWorkspaces.length > 1);
  const visibleTabs = isTechnicianOnly ? TABS.filter(t => t.id === 'cuadrante') : TABS;

  return (
    <>
      <header className="bg-[#006356] border-b-2 border-[#c59316] px-4 sm:px-6 py-2.5 sm:py-3 text-white relative">
        <div className="flex items-center justify-between gap-3 sm:gap-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-base sm:text-lg font-bold font-display tracking-tight text-white whitespace-nowrap truncate">
              TurnosPro
              <span className="hidden sm:inline"> · Hacienda del Mar</span>
            </span>
            {isReadOnly && (
              <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-[#c59316]/25 border border-[#f4d26a]/50 text-[#f4d26a] text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap shrink-0">
                {isTechnicianOnly ? 'Solo cuadrante' : 'Solo lectura'}
              </span>
            )}
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {visibleTabs.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'text-[#f4d26a] font-semibold underline decoration-[#f4d26a] underline-offset-8'
                    : 'text-emerald-50/85 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {/* Desktop actions */}
          <div className="hidden md:flex items-center gap-2 shrink-0 text-xs">
            {showSwitcher && (
              <select
                value={selectedWorkspaceOwnerId || (isAppOwner ? '__own__' : sharedWorkspaces[0]?.ownerId || '')}
                onChange={e => onSelectWorkspaceOwner?.(e.target.value === '__own__' ? null : e.target.value)}
                title="Cambiar entre espacios autorizados"
                className="px-2.5 py-1.5 rounded-lg border border-white/25 bg-[#004d43] text-white text-xs focus:outline-none cursor-pointer max-w-[190px]"
              >
                {isAppOwner && <option value="__own__">Mi espacio (Editor)</option>}
                {sharedWorkspaces.map(sw => (
                  <option key={sw.id} value={sw.ownerId}>
                    Ver: {sw.ownerDisplayName || sw.ownerEmail}
                  </option>
                ))}
              </select>
            )}
            <span className="hidden xl:inline text-emerald-100/80 truncate max-w-[170px]">
              {user.isLocalDemo ? 'Modo local' : user.email || ''}
            </span>
            {!isReadOnly && onOpenBackup && (
              <button
                type="button"
                onClick={onOpenBackup}
                className="px-3 py-1.5 font-medium border border-white/25 rounded-lg text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Respaldo
              </button>
            )}
            {!user.isLocalDemo && !isReadOnly && onOpenViewerAccess && (
              <button
                type="button"
                onClick={onOpenViewerAccess}
                className="px-3 py-1.5 font-medium border border-[#f4d26a]/60 rounded-lg text-[#f4d26a] hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Acceso
              </button>
            )}
            {!user.isLocalDemo && (
              <button
                type="button"
                onClick={onSwitchAccount}
                className="px-3 py-1.5 font-medium border border-white/25 rounded-lg text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Cuenta
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 font-medium border border-white/25 rounded-lg text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Salir
            </button>
          </div>

          {/* Mobile compact menu button */}
          <div className="flex md:hidden items-center gap-2 shrink-0">
            {!user.isLocalDemo && !isReadOnly && onOpenViewerAccess && (
              <button
                type="button"
                onClick={onOpenViewerAccess}
                className="min-h-[38px] px-3 text-xs font-semibold border border-[#f4d26a]/60 rounded-lg text-[#f4d26a] hover:bg-white/10 whitespace-nowrap cursor-pointer"
              >
                Acceso
              </button>
            )}
            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(v => !v)}
              className="min-h-[38px] px-3 text-xs font-semibold border border-white/30 bg-white/10 rounded-lg text-white hover:bg-white/20 whitespace-nowrap cursor-pointer"
            >
              {mobileMenuOpen ? 'Cerrar' : 'Menú'}
            </button>
          </div>
        </div>

        {/* Mobile expandable menu */}
        {mobileMenuOpen && (
          <div className="md:hidden mt-3 pt-3 border-t border-white/20 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 text-emerald-50/90">
              <span className="truncate">{user.email || 'Usuario'}</span>
              {isReadOnly && (
                <span className="text-[11px] font-semibold text-[#f4d26a] shrink-0">
                  {isTechnicianOnly ? 'Solo cuadrante' : 'Solo lectura'}
                </span>
              )}
            </div>

            {showSwitcher && (
              <select
                value={selectedWorkspaceOwnerId || (isAppOwner ? '__own__' : sharedWorkspaces[0]?.ownerId || '')}
                onChange={e => {
                  onSelectWorkspaceOwner?.(e.target.value === '__own__' ? null : e.target.value);
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-white/25 bg-[#004d43] text-white text-xs"
              >
                {isAppOwner && <option value="__own__">Mi espacio (Editor)</option>}
                {sharedWorkspaces.map(sw => (
                  <option key={sw.id} value={sw.ownerId}>
                    Ver: {sw.ownerDisplayName || sw.ownerEmail}
                  </option>
                ))}
              </select>
            )}

            <div className="grid grid-cols-2 gap-2">
              {!isReadOnly && onOpenBackup && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenBackup();
                  }}
                  className="min-h-[42px] px-3 rounded-lg border border-white/25 bg-white/10 text-white font-semibold cursor-pointer"
                >
                  Respaldo
                </button>
              )}
              {!user.isLocalDemo && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSwitchAccount();
                  }}
                  className="min-h-[42px] px-3 rounded-lg border border-white/25 bg-white/10 text-white font-semibold cursor-pointer"
                >
                  Cambiar cuenta
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="min-h-[42px] px-3 rounded-lg border border-white/30 bg-[#004d43] text-white font-semibold cursor-pointer col-span-2"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        )}
      </header>

      {visibleTabs.length > 1 && (
        <nav className="md:hidden bg-white border-b border-[#d8e1de] px-3 py-2 flex items-center gap-1.5 overflow-x-auto text-xs font-medium">
          {visibleTabs.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`min-h-[38px] px-3.5 py-2 rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-[#006356] text-white font-semibold'
                  : 'text-slate-600 hover:bg-[#edf3f1]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      )}
    </>
  );
};
