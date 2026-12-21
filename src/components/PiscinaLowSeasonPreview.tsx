import React from 'react';

interface PiscinaLowSeasonPreviewProps {
  workDays?: number;
  restDays?: number;
  coverShiftType?: 'manana' | 'tarde';
  mainMemberName?: string;
  fdMemberName?: string;
  compact?: boolean;
}

export const PiscinaLowSeasonPreview: React.FC<PiscinaLowSeasonPreviewProps> = ({
  workDays = 10,
  restDays = 4,
  mainMemberName,
  fdMemberName,
  compact = false,
}) => {
  const safeWork = Math.max(1, Math.min(20, Number(workDays || 10)));
  const safeRest = Math.max(1, Math.min(10, Number(restDays || 4)));
  const total = safeWork + safeRest;
  const coverCode = 'M';
  const coverLabel = 'Mañana (PM)';

  const days = Array.from({ length: total }, (_, idx) => idx);
  const titularLabel = mainMemberName ? mainMemberName.split(' ')[0] : 'Titular';
  const fdLabel = fdMemberName ? fdMemberName.split(' ')[0] : 'F. Disc.';

  return (
    <div className="rounded-xl border border-cyan-300/70 bg-cyan-50/60 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-bold text-cyan-950">
          Temporada baja Piscina (Nov–Feb · Solo Mañana) · Ciclo {safeWork}M + {safeRest}D ({total} días)
        </div>
        <div className="text-[10px] font-semibold text-cyan-800">
          Fijo discontinuo cubre {safeRest} días en {coverLabel}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table
          className={`w-full border-collapse text-center bg-white rounded-lg overflow-hidden border border-cyan-200/80 ${
            compact ? 'text-[9.5px]' : 'text-[10.5px]'
          }`}
        >
          <thead>
            <tr className="bg-cyan-100/70 text-cyan-950 border-b border-cyan-200/80">
              <th className="py-1 px-2 text-left font-bold border-r border-cyan-200/80 whitespace-nowrap">
                Piscinero
              </th>
              {days.map(idx => (
                <th
                  key={idx}
                  className={`py-1 px-0.5 font-semibold border-r border-cyan-100 last:border-r-0 min-w-[20px] ${
                    idx >= safeWork ? 'bg-amber-100/80 text-amber-950' : ''
                  } ${idx === safeWork ? 'border-l-2 border-l-cyan-500/50' : ''}`}
                >
                  {idx + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-100">
              <td className="py-1 px-2 text-left font-bold text-cyan-950 bg-slate-50 border-r border-cyan-200/80 whitespace-nowrap">
                {titularLabel}
              </td>
              {days.map(idx => {
                const isWork = idx < safeWork;
                return (
                  <td
                    key={idx}
                    className={`py-1 px-0.5 border-r border-slate-100 last:border-r-0 font-bold ${
                      isWork
                        ? 'bg-cyan-100/90 text-cyan-950'
                        : 'bg-slate-100 text-slate-400 font-medium'
                    } ${idx === safeWork ? 'border-l-2 border-l-cyan-500/50' : ''}`}
                  >
                    {isWork ? 'M' : 'D'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-1 px-2 text-left font-bold text-amber-950 bg-slate-50 border-r border-cyan-200/80 whitespace-nowrap">
                {fdLabel}
              </td>
              {days.map(idx => {
                const isCover = idx >= safeWork;
                return (
                  <td
                    key={idx}
                    className={`py-1 px-0.5 border-r border-slate-100 last:border-r-0 ${
                      isCover
                        ? 'bg-amber-200/90 text-amber-950 font-bold'
                        : 'bg-white text-slate-300'
                    } ${idx === safeWork ? 'border-l-2 border-l-cyan-500/50' : ''}`}
                  >
                    {isCover ? coverCode : '—'}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="text-[10px] text-cyan-900 leading-snug">
        En temporada baja todos los turnos de piscina son <strong>solo de Mañana (PM)</strong>: el titular encadena <strong>{safeWork} días de Mañana</strong> y descansa <strong>{safeRest} días seguidos</strong>; el fijo discontinuo entra <strong>solo esos {safeRest} días de Mañana</strong>. En temporada alta (Mar–Oct) se aplica la rotación de varios piscineros.
      </div>
    </div>
  );
};
