import React, { useState } from 'react';

type Cell = 'M' | 'M81' | 'M82' | 'T' | 'D';

interface MatrixRow {
  label: string;
  cells: Cell[];
  note: string;
  highlight?: 'tarde' | 'm81' | 'm82';
}

const SAT_FRI_HEADER = ['S', 'D', 'L', 'M', 'X', 'J', 'V'];
const SAT_FRI_ROWS: MatrixRow[] = [
  { label: '1', cells: ['D', 'D', 'M', 'M', 'M', 'M', 'M'], note: 'Finde libre · L–V Mañana' },
  { label: '2', cells: ['T', 'T', 'T', 'T', 'T', 'T', 'T'], note: '7 días T seguidos (oblig.)', highlight: 'tarde' },
  { label: '3', cells: ['D', 'D', 'M', 'M', 'M', 'D', 'D'], note: 'Sale de T · prepara relevo' },
  { label: '4', cells: ['M81', 'M81', 'M81', 'M81', 'M81', 'M81', 'M81'], note: '7 días M81 Habitaciones seguidos', highlight: 'm81' },
  { label: '5', cells: ['D', 'D', 'M', 'M', 'M', 'D', 'D'], note: 'Sale de M81 · prepara relevo' },
  { label: '6', cells: ['M82', 'M82', 'M82', 'M82', 'M82', 'M82', 'M82'], note: '7 días M82 ZZCC seguidos', highlight: 'm82' },
  { label: '7', cells: ['D', 'D', 'M', 'M', 'M', 'D', 'D'], note: 'Sale de M82 · prepara relevo' },
  { label: '8', cells: ['D', 'D', 'M', 'M', 'M', 'M', 'M'], note: 'Finde libre · L–V Mañana' },
];

const MON_SUN_HEADER = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MON_SUN_ROWS: MatrixRow[] = [
  { label: '1', cells: ['M', 'M', 'M', 'M', 'M', 'D', 'D'], note: 'L–V Mañana' },
  { label: '2', cells: ['M', 'M', 'M', 'D', 'D', 'T', 'T'], note: 'Inicia T (1–2/7 · S–D)', highlight: 'tarde' },
  { label: '3', cells: ['T', 'T', 'T', 'T', 'T', 'D', 'D'], note: 'Termina T (3–7/7 · L–V)', highlight: 'tarde' },
  { label: '4', cells: ['M', 'M', 'M', 'D', 'D', 'M81', 'M81'], note: 'Inicia M81 Habitaciones (1–2/7)', highlight: 'm81' },
  { label: '5', cells: ['M81', 'M81', 'M81', 'M81', 'M81', 'D', 'D'], note: 'Termina M81 (3–7/7)', highlight: 'm81' },
  { label: '6', cells: ['M', 'M', 'M', 'D', 'D', 'M82', 'M82'], note: 'Inicia M82 ZZCC (1–2/7)', highlight: 'm82' },
  { label: '7', cells: ['M82', 'M82', 'M82', 'M82', 'M82', 'D', 'D'], note: 'Termina M82 (3–7/7)', highlight: 'm82' },
  { label: '8', cells: ['M', 'M', 'M', 'M', 'M', 'D', 'D'], note: 'L–V Mañana' },
];

const BLOCK_TIMELINE: Array<{ day: string; code: string; tag: string; active?: boolean }> = [
  { day: 'J', code: 'D', tag: 'Pre' },
  { day: 'V', code: 'D', tag: 'Pre' },
  { day: 'S', code: '★', tag: '1/7', active: true },
  { day: 'D', code: '★', tag: '2/7', active: true },
  { day: 'L', code: '★', tag: '3/7', active: true },
  { day: 'M', code: '★', tag: '4/7', active: true },
  { day: 'X', code: '★', tag: '5/7', active: true },
  { day: 'J', code: '★', tag: '6/7', active: true },
  { day: 'V', code: '★', tag: '7/7', active: true },
  { day: 'S', code: 'D', tag: 'Post' },
  { day: 'D', code: 'D', tag: 'Post' },
];

const cellClass = (c: Cell) => {
  if (c === 'T') return 'bg-amber-200/85 text-amber-950 font-bold';
  if (c === 'M81') return 'bg-sky-100 text-sky-950 font-bold';
  if (c === 'M82') return 'bg-indigo-100 text-indigo-950 font-bold';
  if (c === 'D') return 'bg-slate-100 text-slate-500 font-medium';
  return 'bg-emerald-50/70 text-[#004d43] font-semibold';
};

const rowNoteClass = (hl?: 'tarde' | 'm81' | 'm82') => {
  if (hl === 'tarde') return 'font-bold text-amber-900 bg-amber-50/60';
  if (hl === 'm81') return 'font-bold text-sky-900 bg-sky-50/60';
  if (hl === 'm82') return 'font-bold text-indigo-900 bg-indigo-50/60';
  return 'text-slate-600';
};

export const SsttRotationPreview: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [view, setView] = useState<'mon_sun' | 'sat_fri'>('mon_sun');

  const header = view === 'sat_fri' ? SAT_FRI_HEADER : MON_SUN_HEADER;
  const rows = view === 'sat_fri' ? SAT_FRI_ROWS : MON_SUN_ROWS;
  const weekendIndices = view === 'sat_fri' ? [0, 1] : [5, 6];

  return (
    <div className="rounded-xl border border-[#006356]/30 bg-[#edf3f1]/60 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-bold text-[#004d43]">
            Plantilla SSTT Sábado → Viernes (T · M81 Habitaciones · M82 ZZCC)
          </div>
          <div className="text-[10px] font-semibold text-[#006356]">
            Los 3 turnos de guardia/tarde rotan en bloques de 7 días seguidos (Sáb → Vie)
          </div>
        </div>
        <div className="inline-flex rounded-lg border border-[#006356]/25 bg-white p-0.5 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => setView('mon_sun')}
            className={`px-2 py-0.5 rounded-md transition ${
              view === 'mon_sun' ? 'bg-[#006356] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lun → Dom (Cuadrante)
          </button>
          <button
            type="button"
            onClick={() => setView('sat_fri')}
            className={`px-2 py-0.5 rounded-md transition ${
              view === 'sat_fri' ? 'bg-[#006356] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sáb → Vie (7 días)
          </button>
        </div>
      </div>

      {/* Continuous 7-day block strip shared by T, M81, and M82 */}
      <div className="rounded-lg border border-[#006356]/25 bg-white/80 px-2 py-1.5 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-bold text-[#004d43]">
          <span>Bloque obligatorio 7 días seguidos (★ = T, M81 o M82)</span>
          <span className="text-slate-600 font-semibold">Descansa J–V antes y S–D después</span>
        </div>
        <div className="overflow-x-auto">
          <div className="grid grid-cols-11 gap-0.5 min-w-[300px] text-center">
            {BLOCK_TIMELINE.map((item, i) => (
              <div
                key={`${item.day}-${i}`}
                className={`rounded-sm py-0.5 border text-[9.5px] leading-tight ${
                  item.active
                    ? 'bg-amber-100/90 border-amber-400 text-amber-950 font-bold'
                    : 'bg-slate-50 border-slate-200 text-slate-500 font-medium'
                } ${i === 2 ? 'rounded-l-md border-l-2 border-l-[#006356]' : ''} ${
                  i === 8 ? 'rounded-r-md border-r-2 border-r-[#006356]' : ''
                }`}
              >
                <div>{item.day}</div>
                <div className="text-[10px]">{item.code}</div>
                <div className={`text-[8.5px] ${item.active ? 'text-amber-900' : 'text-slate-400'}`}>
                  {item.tag}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table
          className={`w-full border-collapse text-center bg-white rounded-lg overflow-hidden border border-[#d8e1de] ${
            compact ? 'text-[9.5px]' : 'text-[10.5px]'
          }`}
        >
          <thead>
            <tr className="bg-[#f2f6f4] text-slate-700 border-b border-[#d8e1de]">
              <th className="py-1 px-1.5 font-bold w-7 border-r border-[#d8e1de]">#</th>
              {header.map((d, idx) => {
                const isWknd = weekendIndices.includes(idx);
                const isDivider =
                  (view === 'mon_sun' && idx === 5) || (view === 'sat_fri' && idx === 2);
                return (
                  <th
                    key={`${view}-${d}-${idx}`}
                    className={`py-1 px-1 font-bold border-r border-[#d8e1de] last:border-r-0 ${
                      isWknd ? 'bg-[#006356]/10 text-[#004d43]' : ''
                    } ${isDivider ? 'border-l-2 border-l-[#006356]/30' : ''}`}
                  >
                    {d}
                  </th>
                );
              })}
              {!compact && <th className="py-1 px-2 text-left font-semibold text-slate-500">Rol del bloque</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={`${view}-${row.label}`} className="border-b border-slate-100 last:border-b-0">
                <td className="py-0.5 px-1 font-bold text-slate-500 bg-slate-50 border-r border-[#d8e1de]">
                  {row.label}
                </td>
                {row.cells.map((c, idx) => {
                  const isDivider =
                    (view === 'mon_sun' && idx === 5) || (view === 'sat_fri' && idx === 2);
                  return (
                    <td
                      key={idx}
                      className={`py-0.5 px-1 border-r border-slate-100 ${cellClass(c)} ${
                        isDivider ? 'border-l-2 border-l-[#006356]/30' : ''
                      }`}
                    >
                      {c}
                    </td>
                  );
                })}
                {!compact && (
                  <td className={`py-0.5 px-2 text-left text-[10px] whitespace-nowrap ${rowNoteClass(row.highlight)}`}>
                    {row.note}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-[#f6f8f7] border-t border-[#d8e1de] text-[9.5px] font-bold text-[#004d43]">
              <td className="py-1 px-1 border-r border-[#d8e1de]">Tot</td>
              {header.map((_, idx) => {
                const mCnt = rows.filter(r => r.cells[idx] === 'M' || r.cells[idx] === 'M81' || r.cells[idx] === 'M82').length;
                const tCnt = rows.filter(r => r.cells[idx] === 'T').length;
                const isWknd = weekendIndices.includes(idx);
                const isDivider =
                  (view === 'mon_sun' && idx === 5) || (view === 'sat_fri' && idx === 2);
                return (
                  <td
                    key={idx}
                    className={`py-1 px-0.5 border-r border-[#d8e1de] last:border-r-0 ${
                      isWknd ? 'bg-[#006356]/15' : ''
                    } ${isDivider ? 'border-l-2 border-l-[#006356]/30' : ''}`}
                  >
                    {mCnt}M+{tCnt}T
                  </td>
                );
              })}
              {!compact && <td className="py-1 px-2 text-left text-slate-500">1 M81 + 1 M82 + 1 T</td>}
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="text-[10px] text-slate-600 leading-snug space-y-0.5">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          <span><strong className="text-amber-900">T</strong>: Tarde SSTT</span>
          <span><strong className="text-sky-900">M81</strong>: Guardia Habitaciones · Ext. 31533</span>
          <span><strong className="text-indigo-900">M82</strong>: Guardia ZZCC · Ext. 31532</span>
          <span><strong className="text-[#004d43]">M</strong>: Mañana normal</span>
        </div>
        <div className="text-[#004d43] font-medium">
          Vacaciones: el fin de semana anterior (S–D) a empezar vacaciones es siempre descanso (D), y si le toca Tarde con vacaciones planificadas se reasigna a otro compañero.
        </div>
      </div>
    </div>
  );
};
