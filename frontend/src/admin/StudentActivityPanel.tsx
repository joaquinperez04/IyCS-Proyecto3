import { useEffect, useState } from 'react';
import { getStudentActivity, type StudentActivity } from './student-activity.ts';

/** US-029: resumen de la actividad de los alumnos y los que están en riesgo de abandono. Estado de hoy. */
export function StudentActivityPanel() {
  const [activity, setActivity] = useState<StudentActivity | null>(null);
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getStudentActivity(controller.signal).then(
      value => { if (!controller.signal.aborted) setActivity(value); },
      (failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo consultar la actividad.'); },
    );
    return () => controller.abort();
  }, [attempt]);

  if (error) return <div className="notice">
    <p role="alert" className="text-danger">{error}</p>
    <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
  </div>;
  if (!activity) return <p role="status" className="notice muted">Consultando alumnos…</p>;
  if (activity.students === 0) return <div className="empty"><h2>Todavía no hay alumnos</h2><p>Cuando se registren, vas a ver su actividad acá.</p></div>;

  return <>
    <dl className="progress-stats">
      <div><dt>Alumnos</dt><dd>{activity.students}</dd></div>
      <div><dt>Con entrenador</dt><dd>{activity.withTrainer}</dd></div>
      <div><dt>Sin entrenador</dt><dd>{activity.withoutTrainer}</dd></div>
      <div><dt>Activos</dt><dd>{activity.active}</dd></div>
      <div><dt>Inactivos</dt><dd>{activity.inactive}</dd></div>
      <div><dt>Nunca entrenaron</dt><dd>{activity.neverTrained}</dd></div>
    </dl>
    <p className="small muted">Activo: entrenó en los últimos 7 días. Inactivo: entrenó alguna vez, pero no en los últimos 7 días.</p>
    <h2 className="attendance-title">En riesgo de abandono ({activity.atRisk.length})</h2>
    <p className="small muted">Entrenaron alguna vez y llevan 14 días o más sin entrenar.</p>
    {activity.atRisk.length === 0
      ? <p className="muted">Ningún alumno está en riesgo de abandono.</p>
      : <ul className="compact-list">
        {activity.atRisk.map(student => <li key={student.id}>
          <span className="row-title">{student.firstName} {student.lastName}</span>
          <span className="row-meta">
            <span className="student-attention">Hace {student.daysWithoutTraining} días</span>
            {' · '}{student.trainerName ? 'Entrenador: ' + student.trainerName : 'Sin entrenador'}
          </span>
        </li>)}
      </ul>}
  </>;
}
