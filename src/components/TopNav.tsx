import React from 'react';
import { AppTab, AppUser } from '../types';

interface TopNavProps {
  user: AppUser;
  tab: AppTab;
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
  onSelectTab,
  onSwitchAccount,
  onLogout,
}) => {
  return (
    <>
      <header className="bg-[#006356] border-b-2 border-[#c59316] px-4 sm:px-6 py-3 flex items-center justify-between gap-8 text-white">
        <span className="text-lg font-bold font-display tracking-tight text-white whitespace-nowrap shrink-0">
          TurnosPro · Hacienda del Mar
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {TABS.map(t => (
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

        <div className="flex items-center gap-2.5 shrink-0 text-xs">
          <span className="hidden lg:inline text-emerald-100/80 truncate max-w-[180px]">
            {user.isLocalDemo ? 'Modo local' : user.email || ''}
          </span>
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
      </header>

      <nav className="md:hidden bg-white border-b border-[#d8e1de] px-4 py-2 flex items-center gap-2 overflow-x-auto text-xs font-medium">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => onSelectTab(t.id)}
            className={`px-3 py-1.5 rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === t.id ? 'bg-[#006356] text-white' : 'text-slate-600 hover:bg-[#edf3f1]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </>
  );
};
