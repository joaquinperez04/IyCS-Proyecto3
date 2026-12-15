import { useEffect, useState } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { formatWorkoutDate, workoutStatusLabel } from '../workouts/workouts.ts';
import {
  COMPLIANCE_PERIODS, complianceLevel, formatCompliance, getComplianceSummary, getStudentCompliance, isCompliancePeriod, sortByAttention,
  type CompliancePeriod, type ComplianceSummary, type StudentCompliance,
} from './compliance.ts';

const STORAGE_KEY = 'gymhelper.compliance-days';

/** El período elegido se recuerda durante la sesión del navegador al pasar del listado al detalle. */
function storedPeriod(): CompliancePeriod {
  try {
    const value = Number(sessionStorage.getItem(STORAGE_KEY));
    return isCompliancePeriod(value) ? value : 30;
  } catch {
    return 30;
  }
}

function PeriodTabs({ days, onChange, disabled }: { days: CompliancePeriod; onChange: (days: CompliancePeriod) => void; disabled: boolean }) {
  return <div className="tabs" role="group" aria-label="Período">
    {COMPLIANCE_PERIODS.map(value => <button
      key={value}
      type="button"
      disabled={disabled}
      aria-current={value === days ? 'true' : undefined}
      onClick={() => onChange(value)}
    >Últimos {value} días</button>)}
  </div>;
}

function Percent({ value }: { value: number | null }) {
  return <span className={'compliance-value ' + complianceLevel(value)}>{formatCompliance(value)}</span>;
}

/**
 * US-021: cumplimiento de los alumnos vinculados. Sin `studentId` lista a todos (primero quien necesita
 * atención); con él muestra el detalle por entrenamiento y ejercicio.
 */
export function CompliancePanel({ studentId, studentName, onOpenStudent, onOpenWorkout, onBack, backLabel }: {
  studentId?: number;
  studentName?: string;
  onOpenStudent: (studentId: number) => void;
  onOpenWorkout: (workoutId: number) => void;
  onBack: () => void;
  backLabel: string;
}) {
  const [days, setDays] = useState<CompliancePeriod>(storedPeriod);
  const [summary, setSummary] = useState<ComplianceSummary | null>(null),
    [detail, setDetail] = useState<StudentCompliance | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const request = studentId === undefined
      ? getComplianceSummary(days, controller.signal).then(value => { if (!controller.signal.aborted) setSummary(value); })
      : getStudentCompliance(studentId, days, controller.signal).then(value => { if (!controller.signal.aborted) setDetail(value); });
    request
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo consultar el cumplimiento.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, [studentId, days, attempt]);

  const changeDays = (value: CompliancePeriod) => {
    setDays(value);
    try { sessionStorage.setItem(STORAGE_KEY, String(value)); } catch { /* Sin almacenamiento se usa el valor en memoria. */ }
  };
  const period = studentId === undefined ? summary?.period : detail?.period;

  return <section aria-label="Cumplimiento" aria-busy={loading}>
    <button type="button" className="back" onClick={onBack}><Icon name="back" />{backLabel}</button>
    <header className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>{studentId === undefined ? 'Cumplimiento' : studentName ?? 'Cumplimiento del alumno'}</h1>
        <p className="context">
          {studentId === undefined ? 'Alumnos vinculados' : 'Cumplimiento'}
          {period && <> · {formatWorkoutDate(period.from)} al {formatWorkoutDate(period.to)}</>}
        </p>
      </div>
    </header>
    <PeriodTabs days={days} onChange={changeDays} disabled={loading} />
    {loading && <p role="status" className="notice muted">Consultando cumplimiento…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
    {!error && studentId === undefined && summary &&
      (summary.students.length === 0
        ? <div className="empty"><h2>Sin alumnos vinculados</h2><p>Cuando aceptes solicitudes, vas a ver acá su cumplimiento.</p></div>
        : <ul aria-label="Cumplimiento por alumno" className="list compliance-list">
          {sortByAttention(summary.students).map(entry => <li key={entry.studentId}>
            <button type="button" className="routine-row" onClick={() => onOpenStudent(entry.studentId)}>
              <span className="row-copy">
                <span className="row-title">{entry.firstName} {entry.lastName}</span>
                <span className="row-meta">{entry.workouts === 0 ? 'No registró entrenamientos en el período' : `${entry.workouts} ${entry.workouts === 1 ? 'entrenamiento' : 'entrenamientos'}`}</span>
              </span>
              <Percent value={entry.compliance} />
              <Icon name="chevron" />
            </button>
          </li>)}
        </ul>)}
    {!error && studentId !== undefined && detail &&
      (detail.workouts.length === 0
        ? <div className="empty"><h2>Sin entrenamientos en el período</h2><p>El cumplimiento se calcula con los entrenamientos completados o abandonados.</p></div>
        : <>
          <dl className="progress-stats">
            <div><dt>Cumplimiento del período</dt><dd><Percent value={detail.compliance} /></dd></div>
            <div><dt>Entrenamientos</dt><dd>{detail.workouts.length}</dd></div>
          </dl>
          <ul aria-label="Cumplimiento por entrenamiento" className="list">
            {detail.workouts.map(workout => <li key={workout.workoutId}>
              <button type="button" className="routine-row compliance-workout" onClick={() => onOpenWorkout(workout.workoutId)}>
                <span className="row-copy">
                  <span className="row-meta"><time dateTime={workout.workoutDate}>{formatWorkoutDate(workout.workoutDate)}</time> · {workoutStatusLabel[workout.status]}</span>
                  <span className="row-title">{workout.routineName}</span>
                  {workout.exercises.map(exercise => <span key={exercise.position} className="row-meta">
                    {exercise.exerciseName}: {exercise.compliance} % de {exercise.prescribedSets} {exercise.prescribedSets === 1 ? 'serie' : 'series'}
                  </span>)}
                </span>
                <Percent value={workout.compliance} />
                <Icon name="chevron" />
              </button>
            </li>)}
          </ul>
        </>)}
    <p className="small muted footnote">
      Cada serie prescrita cuenta según lo que alcanzó de lo indicado (repeticiones o duración, y peso), con un máximo de 100 %.
      Las series no realizadas cuentan 0 % y las adicionales no se tienen en cuenta.
    </p>
  </section>;
}
