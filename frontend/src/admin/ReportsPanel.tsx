import { AttendancePanel } from './AttendancePanel.tsx';
import { StudentActivityPanel } from './StudentActivityPanel.tsx';
import { EquipmentPanel } from './EquipmentPanel.tsx';

export type ReportTab = 'attendance' | 'students' | 'equipment';

/** Reportes del administrador: asistencia y ocupación (US-022, US-027), actividad de los alumnos (US-029) y equipamiento (US-030). */
export function ReportsPanel({ tab, onTab }: { tab: ReportTab; onTab: (tab: ReportTab) => void }) {
  return <section aria-label="Reportes">
    <header className="page-head"><h1 id="page-title" tabIndex={-1}>Reportes</h1></header>
    <nav className="tabs" aria-label="Reportes">
      {([['attendance', 'Asistencia'], ['students', 'Alumnos'], ['equipment', 'Equipamiento']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-current={tab === value ? 'page' : undefined} onClick={() => onTab(value)}>{label}</button>)}
    </nav>
    {tab === 'attendance' ? <AttendancePanel /> : tab === 'students' ? <StudentActivityPanel /> : <EquipmentPanel />}
  </section>;
}
