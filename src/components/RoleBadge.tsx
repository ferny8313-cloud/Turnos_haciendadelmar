import React from 'react';
import { getRoleBadgeStyle } from '../utils/dateAndShift';

interface RoleBadgeProps {
  role?: string;
}

export const RoleBadge: React.FC<RoleBadgeProps> = ({ role }) => {
  const clean = String(role || '').trim();
  if (!clean) return null;
  const st = getRoleBadgeStyle(clean);
  return (
    <span
      className="inline-block px-1.5 py-0.5 rounded border text-[10px] font-medium leading-tight max-w-full truncate"
      style={{ background: st.bg, color: st.text, borderColor: st.border }}
    >
      {clean}
    </span>
  );
};
