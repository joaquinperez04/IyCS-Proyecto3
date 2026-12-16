import { AttendancePanel } from './AttendancePanel.tsx';
import { StudentActivityPanel } from './StudentActivityPanel.tsx';

export type ReportTab = 'attendance' | 'students';

/** Reportes del administrador: asistencia y ocupación (US-022, US-027) y actividad de los alumnos (US-029). */
export function ReportsPanel({ tab, onTab }: { tab: ReportTab; onTab: (tab: ReportTab) => void }) {
  return <section aria-label="Reportes">
    <header className="page-head"><h1 id="page-title" tabIndex={-1}>Reportes</h1></header>
    <nav className="tabs" aria-label="Reportes">
      {([['attendance', 'Asistencia'], ['students', 'Alumnos']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-current={tab === value ? 'page' : undefined} onClick={() => onTab(value)}>{label}</button>)}
    </nav>
    {tab === 'attendance' ? <AttendancePanel /> : <StudentActivityPanel />}
  </section>;
}
