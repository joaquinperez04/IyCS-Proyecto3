import { useEffect, useRef, useState } from 'react';
import { getStudentPlanning, getStudentRoutine, StudentPlanningError, type StudentPlanningView, type StudentRoutineView } from './student-planning.ts';
import { formatProgramDate, programStatusLabel } from './training-programs.ts';
import { formatRestTime, routineExerciseSummary } from './routine-exercises.ts';
import { routineDay } from './training-routines.ts';
import { Icon } from '../ui/Icon.tsx';
import { getWorkoutsToday, startWorkout, WorkoutError, type WorkoutsToday } from '../workouts/workouts.ts';

export function StudentPlanningPanel({ studentId, routineId, onOpenRoutine, onOpenHistory, onOpenWorkouts, onOpenProgress, onOpenWorkout, onBack }: {
  studentId: number;
  routineId?: number;
  onOpenRoutine: (id: number) => void;
  onOpenHistory: () => void;
  /** US-016: historial de entrenamientos realizados. */
  onOpenWorkouts: () => void;
  /** US-017: progreso por ejercicio. */
  onOpenProgress: () => void;
  /** US-015: abre un entrenamiento en curso o recién iniciado. */
  onOpenWorkout: (id: number) => void;
  onBack: () => void;
}) {
  const [planning, setPlanning] = useState<StudentPlanningView | null>(null);
  const [details, setDetails] = useState<StudentRoutineView | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<StudentPlanningError | null>(null),
    [attempt, setAttempt] = useState(0);
  const [today, setToday] = useState<WorkoutsToday | null>(null),
    [workoutError, setWorkoutError] = useState(''),
    [starting, setStarting] = useState(false);
  const start = useRef<AbortController | null>(null);
  useEffect(() => () => start.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setPlanning(null);
    setDetails(null);
    setToday(null);
    setWorkoutError('');

    // El estado de los entrenamientos no impide consultar la planificación si falla.
    getWorkoutsToday(controller.signal)
      .then(value => { if (!controller.signal.aborted) setToday(value); })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setWorkoutError(failure instanceof WorkoutError ? failure.message : 'No se pudo consultar tus entrenamientos.');
      });

    async function load() {
      try {
        const value = await getStudentPlanning(studentId, controller.signal);

        if (controller.signal.aborted) {
          return;
        }

        setPlanning(value);

        if (routineId !== undefined) {
          if (!value.program || !value.routines.some(routine => routine.id === routineId)) {
            throw new StudentPlanningError('La rutina ya no está disponible.', 404);
          }

          const routine = await getStudentRoutine(routineId, value.program.id, controller.signal);

          if (!controller.signal.aborted) {
            setDetails(routine);
          }
        }
      } catch (failure: unknown) {
        if (!controller.signal.aborted) {
          setError(failure instanceof StudentPlanningError ? failure : new StudentPlanningError('No se pudo consultar tu planificación. Intentá nuevamente.'));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();
    const resume = () => {
      if (document.visibilityState === 'visible') {
        setAttempt(value => value + 1);
      }
    };
    document.addEventListener('visibilitychange', resume);

    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', resume);
    };
  }, [studentId, routineId, attempt]);

  const feedback = <>
    {loading && <p role="status" className="notice muted">{routineId === undefined ? 'Consultando tu plan…' : 'Consultando rutina…'}</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error.message}</p>
        {error.status !== 400 && error.status !== 404 &&
          <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>}
      </div>}
  </>;

  async function begin(id: number) {
    if (start.current) {
      return;
    }

    const controller = new AbortController();
    start.current = controller;
    setStarting(true);
    setWorkoutError('');

    try {
      const workout = await startWorkout(id, controller.signal);

      if (!controller.signal.aborted) {
        onOpenWorkout(workout.id);
      }
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        setWorkoutError(failure instanceof WorkoutError ? failure.message : 'No se pudo iniciar el entrenamiento. Intentá nuevamente.');
        // Otro dispositivo pudo iniciar o completar un entrenamiento: se actualiza el estado.
        getWorkoutsToday(controller.signal).then(value => { if (!controller.signal.aborted) setToday(value); }).catch(() => undefined);
      }
    } finally {
      start.current = null;

      if (!controller.signal.aborted) {
        setStarting(false);
      }
    }
  }

  const current = today?.inProgress ?? null;
  const resumeBanner = current &&
    <div className="plan-summary workout-banner" role="status">
      <div>
        <p className="section-label">Entrenamiento en curso</p>
        <h3 className="row-title">{current.routineName}</h3>
      </div>
      <button type="button" className="primary" onClick={() => onOpenWorkout(current.id)}>Retomar</button>
    </div>;

  if (routineId !== undefined) {
    const routine = details?.routine;
    const completedToday = routine ? today?.completedRoutineIds.includes(routine.id) : false;
    const workoutActions = routine && today &&
      <div className="workout-start">
        {current
          ? current.routineId === routine.id
            ? <button type="button" className="primary" onClick={() => onOpenWorkout(current.id)}>Retomar entrenamiento</button>
            : resumeBanner
          : completedToday
            ? <p className="muted">Ya completaste esta rutina hoy.</p>
            : !routine.ready
              ? <p className="muted">Tu entrenador todavía no dejó lista esta rutina para entrenar.</p>
              : <button type="button" className="primary" disabled={starting} onClick={() => void begin(routine.id)}>
                {starting ? 'Iniciando…' : 'Iniciar entrenamiento'}
              </button>}
      </div>;

    return <section aria-label="Consulta de rutina" className="student-planning" aria-busy={loading}>
      <button type="button" className="back" onClick={onBack}><Icon name="back" />Mi plan</button>
      <header className="page-head">
        <div>
          <h1 id="page-title" tabIndex={-1}>{error?.status === 404 ? 'Rutina no disponible' : details?.routine.name ?? 'Rutina'}</h1>
          {planning?.program && <p className="context">{details ? routineDay(details.routine) + ' · ' : ''}{planning.program.name}</p>}
        </div>
      </header>
      {feedback}
      {!loading && !error && details &&
        <>
          {details.routine.description && <p className="routine-description">{details.routine.description}</p>}
          {workoutActions}
          {workoutError && <p role="alert" className="notice text-danger">{workoutError}</p>}
          <div className="section-head"><h2>Ejercicios <span className="muted small">· {details.exercises.length}</span></h2></div>
          {details.exercises.length === 0 && <div className="empty"><p>Todavía no hay ejercicios en esta rutina.</p></div>}
          <ul className="list" aria-label="Ejercicios de la rutina">
            {details.exercises.map(entry => <li key={entry.id}>
              <article className="student-exercise" aria-labelledby={'student-exercise-' + entry.id}>
                <h3 id={'student-exercise-' + entry.id} className="row-title">{entry.exercise.name}</h3>
                <p className="row-meta">{entry.exercise.target} · {entry.exercise.equipment}</p>
                <p className="student-exercise-summary">{routineExerciseSummary(entry)}</p>
                {(entry.restSeconds !== null || entry.recommendedRir !== null) &&
                  <p className="row-meta">
                    {[entry.restSeconds === null ? '' : 'Descanso ' + formatRestTime(entry.restSeconds), entry.recommendedRir === null ? '' : 'RIR ' + entry.recommendedRir].filter(Boolean).join(' · ')}
                  </p>}
                <details className="exercise-description">
                  <summary><Icon name="chevron" />Cómo se realiza</summary>
                  <p>{entry.exercise.instructions}</p>
                </details>
              </article>
            </li>)}
          </ul>
        </>}
    </section>;
  }

  return <section aria-label="Mi plan" className="student-planning" aria-busy={loading}>
    <div className="section-head">
      <h2 className="student-section-title">Mi plan</h2>
      <div className="section-actions">
        <button type="button" className="secondary" onClick={onOpenWorkouts}>Entrenamientos</button>
        <button type="button" className="secondary" onClick={onOpenProgress}>Progreso</button>
        <button type="button" className="secondary" onClick={onOpenHistory}>Historial</button>
      </div>
    </div>
    {feedback}
    {!loading && resumeBanner}
    {!loading && workoutError && <p role="alert" className="notice text-danger">{workoutError}</p>}
    {!loading && !error && planning &&
      (planning.plan === null
        ? <div className="empty"><h3>Sin programa activo</h3><p>Todavía no tenés un plan cargado.</p></div>
        : <>
          <div className="plan-summary">
            <h3 className="student-plan-name">{planning.plan.name}</h3>
            <p className="objective">{planning.plan.objective}</p>
          </div>
          {planning.program === null
            ? <div className="empty"><h3>Sin programa activo</h3><p>Tu plan no tiene un programa activo en este momento.</p></div>
            : <>
              <div className="program-line">
                <div>
                  <p className="section-label">Programa</p>
                  <h3>{planning.program.name}</h3>
                  <p><time dateTime={planning.program.startDate}>{formatProgramDate(planning.program.startDate)}</time> — <time dateTime={planning.program.endDate}>{formatProgramDate(planning.program.endDate)}</time></p>
                </div>
                <span className="status-label">{programStatusLabel[planning.program.status]}</span>
              </div>
              <div className="section-head"><h3>Rutinas <span className="muted small">· {planning.routines.length}</span></h3></div>
              {planning.routines.length === 0 && <div className="empty"><p>Este programa todavía no tiene rutinas.</p></div>}
              <ul className="list" aria-label="Mis rutinas">
                {planning.routines.map(routine => <li key={routine.id}>
                  <button type="button" className="routine-row" onClick={() => onOpenRoutine(routine.id)}>
                    <span className="row-copy">
                      <span className="row-meta">{routineDay(routine)}</span>
                      <span className="row-title">{routine.name}</span>
                      {routine.description && <span className="row-meta">{routine.description}</span>}
                      {today?.completedRoutineIds.includes(routine.id) && <span className="row-meta status-label">Completada hoy</span>}
                    </span>
                    <Icon name="chevron" />
                  </button>
                </li>)}
              </ul>
            </>}
        </>)}
  </section>;
}
