import React, { useState } from 'react';
import {
  AnnualHourLedger,
  AnnualVacationPlan,
  ScheduleEntry,
  ShiftType,
  Team,
  TeamMember,
  WeeklySchedule,
} from '../types';

export interface TurnosProBackupPayload {
  app: 'TurnosPro';
  version: number;
  exportedAt: string;
  teams: Team[];
  dataByTeam: Record<
    string,
    {
      shiftTypes: ShiftType[];
      teamMembers: TeamMember[];
      schedules: WeeklySchedule[];
      entriesByWeek: Record<string, ScheduleEntry[]>;
      ledgers: AnnualHourLedger[];
      vacationPlans: AnnualVacationPlan[];
    }
  >;
}

interface BackupModalProps {
  onBuildBackup: () => Promise<TurnosProBackupPayload>;
  onRestoreBackup: (payload: TurnosProBackupPayload) => Promise<void>;
  onClose: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  onBuildBackup,
  onRestoreBackup,
  onClose,
}) => {
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [parsed, setParsed] = useState<TurnosProBackupPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleDownload = async () => {
    setExporting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payload = await onBuildBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `turnospro-copia-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg('Copia de seguridad descargada correctamente.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo generar la copia JSON.');
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setErrorMsg(null);
    setStatusMsg(null);
    setParsed(null);
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('El archivo de copia supera el límite máximo permitido (15 MB).');
      return;
    }
    try {
      const text = await file.text();
      const obj = JSON.parse(text, (key, value) => {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
        return value;
      }) as TurnosProBackupPayload;
      if (
        !obj ||
        typeof obj !== 'object' ||
        obj.app !== 'TurnosPro' ||
        !Array.isArray(obj.teams) ||
        obj.teams.length > 20 ||
        !obj.dataByTeam ||
        typeof obj.dataByTeam !== 'object' ||
        Array.isArray(obj.dataByTeam)
      ) {
        setErrorMsg('El archivo no es una copia válida de TurnosPro (.json).');
        return;
      }
      setParsed(obj);
    } catch {
      setErrorMsg('No se pudo leer el archivo JSON.');
    }
  };

  const summary = parsed
    ? parsed.teams.reduce(
        (acc, t) => {
          const d = parsed.dataByTeam[t.id];
          if (!d) return acc;
          acc.members += d.teamMembers?.length || 0;
          acc.shifts += d.shiftTypes?.length || 0;
          acc.weeks += d.schedules?.length || 0;
          acc.entries += Object.values(d.entriesByWeek || {}).reduce(
            (s, arr) => s + (Array.isArray(arr) ? arr.length : 0),
            0
          );
          acc.ledgers += d.ledgers?.length || 0;
          acc.vacations += d.vacationPlans?.length || 0;
          return acc;
        },
        { members: 0, shifts: 0, weeks: 0, entries: 0, ledgers: 0, vacations: 0 }
      )
    : null;

  const handleRestore = async () => {
    if (!parsed) return;
    setRestoring(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onRestoreBackup(parsed);
      setStatusMsg('Copia restaurada correctamente en tu espacio.');
      setParsed(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al restaurar la copia.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-white rounded-2xl border border-[#d8e1de] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-[#006356] border-b-2 border-[#c59316] px-5 py-3.5 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-bold leading-tight">Copia de seguridad (JSON)</h3>
            <p className="text-xs text-emerald-100/90 mt-0.5">
              Descarga o restaura equipos, empleados, turnos, cuadrantes, vacaciones y contabilidad.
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

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-[#f6f8f7]">
            <div className="font-bold text-slate-900">1. Descargar copia completa</div>
            <p className="text-[11px] text-slate-600">
              Guarda un archivo en tu ordenador con todos los datos actuales (incluidos números de empleado).
            </p>
            <button
              type="button"
              disabled={exporting}
              onClick={handleDownload}
              className="px-4 py-2 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
            >
              {exporting ? 'Preparando copia...' : 'Descargar copia (.json)'}
            </button>
          </div>

          <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-white">
            <div className="font-bold text-slate-900">2. Restaurar desde archivo</div>
            <p className="text-[11px] text-slate-600">
              Los registros de la copia se fusionarán y actualizarán por ID en tu espacio sin borrar datos fuera del archivo.
            </p>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="block w-full text-[11px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:text-slate-700 file:font-semibold hover:file:bg-slate-100 cursor-pointer"
            />

            {parsed && summary && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2 text-amber-900">
                <div className="font-bold text-[11px]">
                  Archivo listo ({parsed.exportedAt?.slice(0, 10) || 'sin fecha'})
                </div>
                <div className="text-[11px]">
                  {parsed.teams.length} equipos · {summary.members} personas · {summary.shifts} turnos ·{' '}
                  {summary.weeks} semanas · {summary.entries} asignaciones · {summary.vacations} planes vacaciones ·{' '}
                  {summary.ledgers} fichas contables
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={handleRestore}
                    className="px-3.5 py-1.5 rounded-lg bg-[#006356] text-white font-semibold hover:bg-[#004d43] disabled:opacity-50 cursor-pointer"
                  >
                    {restoring ? 'Restaurando...' : 'Confirmar restauración'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900 font-medium">
              {statusMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
