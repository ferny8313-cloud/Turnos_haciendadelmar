import React from 'react';

const MATRIX_ROWS: Array<{ label: string; cells: Array<'M' | 'T' | 'D'>; note?: string }> = [
  { label: '1', cells: ['M', 'M', 'M', 'M', 'M', 'D', 'D'] },
  { label: '2', cells: ['M', 'M', 'M', 'D', 'D', 'T', 'T'], note: 'Empieza T (S–D)' },
  { label: '3', cells: ['T', 'T', 'T', 'T', 'T', 'D', 'D'], note: 'Continúa T (L–V)' },
  { label: '4', cells: ['M', 'M', 'M', 'D', 'D', 'M', 'M'], note: 'Finde M' },
  { label: '5', cells: ['M', 'M', 'M', 'M', 'M', 'D', 'D'] },
  { label: '6', cells: ['M', 'M', 'M', 'D', 'D', 'M', 'M'], note: 'Finde M' },
  { label: '7', cells: ['M', 'M', 'M', 'M', 'M', 'D', 'D'] },
  { label: '8', cells: ['M', 'M', 'M', 'M', 'M', 'D', 'D'] },
];

const DAYS_HEADER = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export const SsttRotationPreview: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  return (
    <div className="rounded-xl border border-[#006356]/30 bg-[#edf3f1]/60 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-bold text-[#004d43]">
          Plantilla SSTT Sábado → Viernes (1 Tarde/día · Finde 2M + 1T)
        </div>
        <div className="text-[10px] font-semibold text-[#006356]">
          Cada semana avanza la rotación de forma equitativa
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className={`w-full border-collapse text-center bg-white rounded-lg overflow-hidden border border-[#d8e1de] ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
          <thead>
            <tr className="bg-[#f2f6f4] text-slate-700 border-b border-[#d8e1de]">
              <th className="py-1 px-1.5 font-bold w-8 border-r border-[#d8e1de]">#</th>
              {DAYS_HEADER.map((d, idx) => (
                <th
                  key={d}
                  className={`py-1 px-1 font-bold border-r border-[#d8e1de] last:border-r-0 ${
                    idx >= 5 ? 'bg-[#006356]/10 text-[#004d43]' : ''
                  }`}
                >
                  {d}
                </th>
              ))}
              {!compact && <th className="py-1 px-2 text-left font-semibold text-slate-500">Rol semanal</th>}
            </tr>
          </thead>
          <tbody>
            {MATRIX_ROWS.map(row => (
              <tr key={row.label} className="border-b border-slate-100 last:border-b-0">
                <td className="py-0.5 px-1.5 font-bold text-slate-500 bg-slate-50 border-r border-[#d8e1de]">
                  {row.label}
                </td>
                {row.cells.map((c, idx) => {
                  const cls =
                    c === 'T'
                      ? 'bg-amber-100 text-amber-950 font-bold'
                      : c === 'D'
                      ? 'bg-slate-100 text-slate-500 font-medium'
                      : 'bg-emerald-50/70 text-[#004d43] font-semibold';
                  return (
                    <td
                      key={idx}
                      className={`py-0.5 px-1 border-r border-slate-100 ${cls} ${
                        idx === 5 ? 'border-l-2 border-l-[#006356]/30' : ''
                      }`}
                    >
                      {c}
                    </td>
                  );
                })}
                {!compact && (
                  <td className="py-0.5 px-2 text-left text-[10px] text-slate-600 whitespace-nowrap">
                    {row.note || 'L–V Mañana'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-[#f6f8f7] border-t border-[#d8e1de] text-[10px] font-bold text-[#004d43]">
              <td className="py-1 px-1.5 border-r border-[#d8e1de]">Tot</td>
              {DAYS_HEADER.map((_, idx) => {
                const mCnt = MATRIX_ROWS.filter(r => r.cells[idx] === 'M').length;
                const tCnt = MATRIX_ROWS.filter(r => r.cells[idx] === 'T').length;
                return (
                  <td
                    key={idx}
                    className={`py-1 px-0.5 border-r border-[#d8e1de] last:border-r-0 ${
                      idx >= 5 ? 'bg-[#006356]/15 border-l-2 border-l-[#006356]/30' : ''
                    }`}
                  >
                    {mCnt}M+{tCnt}T
                  </td>
                );
              })}
              {!compact && <td className="py-1 px-2 text-left text-slate-500">Mín: 2M + 1T</td>}
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="text-[10.5px] text-slate-600 leading-snug">
        La fila <strong>2</strong> empieza Tarde el <strong>sábado–domingo</strong> (librando J–V) y la semana siguiente pasa a la fila <strong>3</strong> (Tarde L–V, librando S–D).
      </div>
    </div>
  );
};
