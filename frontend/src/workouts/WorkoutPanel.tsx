import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { formatRestTime, routineExerciseSummary } from '../plans/routine-exercises.ts';
import {
  addExtraSet, completeWorkout, discardWorkout, formatElapsed, formatWorkoutDate, getWorkout, MAX_COMMENT_LENGTH, parseSetResult, recordWorkoutSet, removeExtraSet,
  saveExerciseComment, saveWorkoutComment, setResultDraft, setResultSummary, setStatusLabel, WorkoutError, workoutProgress, workoutReport, workoutStatusLabel,
  type SetResultErrors, type Workout, type WorkoutExercise, type WorkoutReport, type WorkoutSet,
} from './workouts.ts';

type Draft = { amount: string; weight: string };
type Rest = { exerciseName: string; endsAt: number; seconds: number };

/** US-015: ejecución de una rutina. Cada serie se guarda al registrarla, así se puede retomar sin perder datos. */
export function WorkoutPanel({ workoutId, onBack, onBusyChange, backLabel = 'Mi plan', load = getWorkout }: {
  workoutId: number;
  onBack: () => void;
  onBusyChange: (busy: boolean) => void;
  /** US-016: desde el historial se vuelve al listado de entrenamientos. */
  backLabel?: string;
  /** US-008: el entrenador consulta los entrenamientos cerrados de su alumno, siempre en solo lectura. */
  load?: (workoutId: number, signal: AbortSignal) => Promise<Workout>;
}) {
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState<WorkoutError | null>(null),
    [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, SetResultErrors>>({});
  const [editing, setEditing] = useState<Record<number, boolean>>({});
  const [extraOpen, setExtraOpen] = useState<Record<number, boolean>>({});
  const [comment, setComment] = useState('');
  const [commentStatus, setCommentStatus] = useState('');
  // US-015: menú de tres puntos por ejercicio y comentarios en edición (texto sin guardar por ejercicio).
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [dialog, setDialog] = useState<'complete' | 'discard' | null>(null);
  // Reporte que se muestra al finalizar; ocupa el mismo diálogo que la confirmación.
  const [report, setReport] = useState<WorkoutReport | null>(null);
  const [rest, setRest] = useState<Rest | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const write = useRef<AbortController | null>(null);
  const busyRef = useRef(false);

  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (menuFor === null) return;
    const outside = (event: PointerEvent) => { if (!(event.target as Element).closest?.('.exercise-menu-wrap')) setMenuFor(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuFor(null); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [menuFor]);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);

    load(workoutId, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) {
          setWorkout(value);
          setComment(current => current || value.comment || '');
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(failure instanceof WorkoutError ? failure : failure instanceof Error
            ? new WorkoutError(failure.message, (failure as { status?: number }).status ?? 0)
            : new WorkoutError('No se pudo consultar el entrenamiento. Intentá nuevamente.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    // Al volver a la aplicación se recupera lo guardado, por si se registró desde otra pestaña.
    const resume = () => {
      if (document.visibilityState === 'visible' && !busyRef.current) {
        setAttempt(value => value + 1);
      }
    };
    document.addEventListener('visibilitychange', resume);

    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', resume);
    };
  }, [workoutId, attempt, load]);

  const inProgress = workout?.status === 'in_progress';
  useEffect(() => {
    if (!inProgress && !rest) {
      return;
    }

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [inProgress, rest]);

  const run = useCallback(async (action: (signal: AbortSignal) => Promise<Workout>): Promise<Workout | null> => {
    if (busyRef.current) {
      return null;
    }

    const controller = new AbortController();
    write.current = controller;
    busyRef.current = true;
    setBusy(true);
    setActionError('');

    try {
      const value = await action(controller.signal);

      if (!controller.signal.aborted) {
        setWorkout(value);
      }

      return value;
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        const error = failure instanceof WorkoutError ? failure : new WorkoutError('No se pudo guardar. Intentá nuevamente.');
        setActionError(error.message);

        // Si el entrenamiento ya se cerró o dejó de existir, se muestra su estado actual.
        if (error.code === 'not-in-progress' || error.status === 404) {
          setAttempt(value => value + 1);
        }
      }

      return null;
    } finally {
      busyRef.current = false;
      write.current = null;

      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  }, []);

  function draftFor(key: string, exercise: WorkoutExercise, set?: WorkoutSet): Draft {
    return drafts[key] ?? setResultDraft(exercise, set);
  }

  function changeDraft(key: string, field: keyof Draft, value: string, base: Draft) {
    setDrafts(current => ({ ...current, [key]: { ...(current[key] ?? base), [field]: value } }));
    setErrors(current => ({ ...current, [key]: { ...current[key], [field === 'amount' ? 'amount' : 'weightKg']: undefined } }));
  }

  function startRest(exercise: WorkoutExercise) {
    if (exercise.restSeconds) {
      setRest({ exerciseName: exercise.exerciseName, seconds: exercise.restSeconds, endsAt: Date.now() + exercise.restSeconds * 1000 });
      setNow(Date.now());
    }
  }

  async function saveSet(event: FormEvent, exercise: WorkoutExercise, set: WorkoutSet) {
    event.preventDefault();
    const key = 'set-' + set.id;
    const draft = draftFor(key, exercise, set);
    const parsed = parseSetResult(exercise.measurementType, draft.amount, draft.weight);
    setErrors(current => ({ ...current, [key]: parsed.errors }));

    if (Object.keys(parsed.errors).length) {
      document.getElementById(key + '-' + Object.keys(parsed.errors)[0])?.focus();
      return;
    }

    if (await run(signal => recordWorkoutSet(workoutId, set.id, { status: 'done', result: parsed.result }, signal))) {
      setEditing(current => ({ ...current, [set.id]: false }));
      setDrafts(current => { const { [key]: _, ...remaining } = current; return remaining; });

      if (set.status !== 'done') {
        startRest(exercise);
      }
    }
  }

  async function addExtra(event: FormEvent, exercise: WorkoutExercise) {
    event.preventDefault();
    const key = 'extra-' + exercise.id;
    const last = exercise.sets.findLast(set => set.status === 'done');
    const draft = draftFor(key, exercise, last);
    const parsed = parseSetResult(exercise.measurementType, draft.amount, draft.weight);
    setErrors(current => ({ ...current, [key]: parsed.errors }));

    if (Object.keys(parsed.errors).length) {
      document.getElementById(key + '-' + Object.keys(parsed.errors)[0])?.focus();
      return;
    }

    if (await run(signal => addExtraSet(workoutId, exercise.id, parsed.result, signal))) {
      setExtraOpen(current => ({ ...current, [exercise.id]: false }));
      setDrafts(current => { const { [key]: _, ...remaining } = current; return remaining; });
      startRest(exercise);
    }
  }

  async function saveComment(): Promise<boolean> {
    const saved = await run(signal => saveWorkoutComment(workoutId, comment, signal));

    if (saved) {
      setComment(saved.comment ?? '');
      setCommentStatus('Comentario guardado.');
    }

    return saved !== null;
  }

  function openNote(exercise: WorkoutExercise) {
    setMenuFor(null);
    setNotes(current => ({ ...current, [exercise.id]: exercise.comment ?? '' }));
    requestAnimationFrame(() => document.getElementById('exercise-note-' + exercise.id)?.focus());
  }

  async function saveNote(exerciseId: number): Promise<boolean> {
    const saved = await run(signal => saveExerciseComment(workoutId, exerciseId, notes[exerciseId] ?? '', signal));

    if (saved) {
      setNotes(current => { const { [exerciseId]: _, ...remaining } = current; return remaining; });
    }

    return saved !== null;
  }

  async function finish() {
    // Un comentario escrito y no guardado se guarda antes de cerrar.
    if (workout && (comment.trim() || null) !== workout.comment && !await saveComment()) {
      setDialog(null);
      return;
    }

    for (const exercise of workout?.exercises ?? []) {
      const note = notes[exercise.id];

      if (note !== undefined && (note.trim() || null) !== exercise.comment && !await saveNote(exercise.id)) {
        setDialog(null);
        return;
      }
    }

    const closed = await run(signal => completeWorkout(workoutId, signal));

    if (closed) {
      setRest(null);
      window.scrollTo(0, 0);
      setReport(workoutReport(closed));
    }

    setDialog(null);
  }

  async function discard() {
    // run aporta el bloqueo y los mensajes de error; el entrenamiento deja de existir, así que se vuelve atrás.
    if (await run(async signal => { await discardWorkout(workoutId, signal); return workout!; })) {
      setRest(null);
      setDialog(null);
      onBack();
    }
  }

  const back = <button type="button" className="back" disabled={busy} onClick={onBack}><Icon name="back" />{backLabel}</button>;

  if (!workout) {
    return <section aria-label="Entrenamiento" className="student-planning" aria-busy={loading}>
      {back}
      <header className="page-head"><h1 id="page-title" tabIndex={-1}>{loadError?.status === 404 ? 'Entrenamiento no disponible' : 'Entrenamiento'}</h1></header>
      {loading && <p role="status" className="notice muted">Consultando entrenamiento…</p>}
      {loadError &&
        <div className="notice">
          <p role="alert" className="text-danger">{loadError.message}</p>
          {loadError.status !== 400 && loadError.status !== 404 &&
            <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>}
        </div>}
    </section>;
  }

  const progress = workoutProgress(workout);
  // Sin ninguna serie realizada, finalizar no está permitido: el diálogo ofrece descartar.
  const discarding = dialog === 'discard' || (dialog === 'complete' && !workout.exercises.some(exercise => exercise.sets.some(set => set.status === 'done')));
  const elapsed = (now - Date.parse(workout.startedAt)) / 1000;
  const restLeft = rest ? Math.max(0, Math.ceil((rest.endsAt - now) / 1000)) : 0;

  return <section aria-label="Entrenamiento" className="student-planning workout" aria-busy={busy || loading}>
    {back}
    <header className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>{workout.routineName}</h1>
        <p className="context">
          <time dateTime={workout.workoutDate}>{formatWorkoutDate(workout.workoutDate)}</time> · Día {workout.routinePosition} · {workoutStatusLabel[workout.status]}
          {inProgress
            ? <> · <span role="timer" aria-label="Tiempo de entrenamiento">{formatElapsed(elapsed)}</span></>
            : <> · Duración {formatElapsed(workout.durationSeconds ?? 0)}</>}
        </p>
      </div>
      <span className="status-label">{workoutStatusLabel[workout.status]}</span>
    </header>
    {workout.routineDescription && <p className="routine-description">{workout.routineDescription}</p>}
    <p className="workout-progress" role="status">
      {progress.registered} de {progress.prescribed} series registradas
      {inProgress && progress.pending > 0 && <span className="muted"> · {progress.pending} pendientes</span>}
    </p>
    {!inProgress &&
      <p className="notice muted">
        Entrenamiento finalizado. Las series sin registrar quedaron como no realizadas.
      </p>}
    {actionError && <p role="alert" className="notice text-danger">{actionError}</p>}

    <ol className="list" aria-label="Ejercicios del entrenamiento">
      {workout.exercises.map(exercise => <li key={exercise.id}>
        <article className="student-exercise" aria-labelledby={'workout-exercise-' + exercise.id}>
          <div className="exercise-head">
            <h2 id={'workout-exercise-' + exercise.id} className="row-title">{exercise.exerciseName}</h2>
            {inProgress &&
              <div className="exercise-menu-wrap">
                <button
                  type="button"
                  className="icon-button ghost"
                  aria-label={'Opciones de ' + exercise.exerciseName}
                  aria-expanded={menuFor === exercise.id}
                  aria-controls={'exercise-menu-' + exercise.id}
                  disabled={busy}
                  onClick={() => setMenuFor(current => current === exercise.id ? null : exercise.id)}
                ><Icon name="more" /></button>
                {menuFor === exercise.id &&
                  <div id={'exercise-menu-' + exercise.id} className="account-menu">
                    <button type="button" onClick={() => openNote(exercise)}>
                      <Icon name="edit" />{exercise.comment ? 'Editar comentario' : 'Agregar comentario'}
                    </button>
                  </div>}
              </div>}
          </div>
          <p className="row-meta">
            Indicado: {routineExerciseSummary(exercise)}
            {[exercise.restSeconds === null ? '' : ' · Descanso ' + formatRestTime(exercise.restSeconds), exercise.recommendedRir === null ? '' : ' · RIR ' + exercise.recommendedRir].join('')}
          </p>
          {notes[exercise.id] !== undefined && inProgress
            ? <div className="exercise-note">
              <label htmlFor={'exercise-note-' + exercise.id} className="sr-only">Comentario sobre {exercise.exerciseName}</label>
              <textarea
                id={'exercise-note-' + exercise.id}
                className="field"
                rows={2}
                maxLength={MAX_COMMENT_LENGTH}
                placeholder="Por ejemplo: molestia en el hombro"
                value={notes[exercise.id]}
                disabled={busy}
                onChange={event => setNotes(current => ({ ...current, [exercise.id]: event.target.value }))}
              />
              <div className="request-actions">
                <button type="button" className="text-button" disabled={busy} onClick={() => void saveNote(exercise.id)}>Guardar</button>
                <button type="button" className="text-button" disabled={busy} onClick={() => setNotes(current => { const { [exercise.id]: _, ...remaining } = current; return remaining; })}>Cancelar</button>
              </div>
            </div>
            : exercise.comment && <p className="exercise-note-text"><span className="muted">Comentario:</span> {exercise.comment}</p>}
          <ol className="workout-sets" aria-label={'Series de ' + exercise.exerciseName}>
            {exercise.sets.map(set => {
              const key = 'set-' + set.id;
              const draft = draftFor(key, exercise, set);
              const showForm = inProgress && (set.status === 'pending' || editing[set.id]);

              return <li key={set.id} className="workout-set" data-status={set.status}>
                <div className="workout-set-head">
                  <span className="workout-set-title">Serie {set.setNumber}{set.extra && <span className="muted"> · adicional</span>}</span>
                  <span className={'set-status ' + set.status}>{set.status === 'done' && !showForm ? setResultSummary(exercise, set) : setStatusLabel[set.status]}</span>
                </div>
                {showForm &&
                  <SetForm
                    id={key}
                    exercise={exercise}
                    draft={draft}
                    errors={errors[key] ?? {}}
                    busy={busy}
                    submitLabel={set.status === 'done' ? 'Guardar' : 'Registrar'}
                    onChange={(field, value) => changeDraft(key, field, value, draft)}
                    onSubmit={event => saveSet(event, exercise, set)}
                  >
                    {set.status === 'pending'
                      ? <button type="button" className="text-button" disabled={busy} onClick={() => run(signal => recordWorkoutSet(workoutId, set.id, { status: 'not_done' }, signal))}>No la hice</button>
                      : <button type="button" className="text-button" disabled={busy} onClick={() => setEditing(current => ({ ...current, [set.id]: false }))}>Cancelar</button>}
                  </SetForm>}
                {inProgress && !showForm &&
                  <div className="request-actions">
                    {set.status === 'done' &&
                      <button type="button" className="text-button" disabled={busy} onClick={() => setEditing(current => ({ ...current, [set.id]: true }))}>Corregir</button>}
                    {set.extra
                      ? <button type="button" className="text-button danger" disabled={busy} onClick={() => run(signal => removeExtraSet(workoutId, set.id, signal))}>Quitar</button>
                      : <button type="button" className="text-button" disabled={busy} onClick={() => run(signal => recordWorkoutSet(workoutId, set.id, { status: 'pending' }, signal))}>Marcar pendiente</button>}
                  </div>}
              </li>;
            })}
          </ol>
          {inProgress && (extraOpen[exercise.id]
            ? (() => {
              const key = 'extra-' + exercise.id;
              const draft = draftFor(key, exercise, exercise.sets.findLast(set => set.status === 'done'));

              return <div className="workout-set">
                <p className="workout-set-title">Serie adicional</p>
                <SetForm
                  id={key}
                  exercise={exercise}
                  draft={draft}
                  errors={errors[key] ?? {}}
                  busy={busy}
                  submitLabel="Agregar serie"
                  onChange={(field, value) => changeDraft(key, field, value, draft)}
                  onSubmit={event => addExtra(event, exercise)}
                >
                  <button type="button" className="text-button" disabled={busy} onClick={() => setExtraOpen(current => ({ ...current, [exercise.id]: false }))}>Cancelar</button>
                </SetForm>
              </div>;
            })()
            : <button type="button" className="text-button add-set" disabled={busy} onClick={() => setExtraOpen(current => ({ ...current, [exercise.id]: true }))}>
              <Icon name="plus" />Serie adicional
            </button>)}
        </article>
      </li>)}
    </ol>

    <section className="workout-comment" aria-labelledby="workout-comment-title">
      <h2 id="workout-comment-title" className="form-section-title">Comentario</h2>
      {inProgress
        ? <>
          <label htmlFor="workout-comment" className="sr-only">Comentario del entrenamiento</label>
          <textarea
            id="workout-comment"
            className="field"
            maxLength={MAX_COMMENT_LENGTH}
            placeholder="Opcional: cómo te sentiste, molestias, observaciones…"
            value={comment}
            disabled={busy}
            onChange={event => { setComment(event.target.value); setCommentStatus(''); }}
          />
          <div className="request-actions">
            <button type="button" className="text-button" disabled={busy || (comment.trim() || null) === workout.comment} onClick={() => void saveComment()}>Guardar comentario</button>
            {commentStatus && <p role="status" className="muted small">{commentStatus}</p>}
          </div>
        </>
        : <p className="objective">{workout.comment ?? <span className="muted">Sin comentario.</span>}</p>}
    </section>

    {rest &&
      <div className="rest-timer" role="region" aria-label="Temporizador de descanso">
        <div>
          <p className="small muted">Descanso · {rest.exerciseName}</p>
          {restLeft > 0
            ? <p className="rest-time" role="timer">{formatRestTime(restLeft)}</p>
            : <p className="rest-time" role="status">¡A la próxima serie!</p>}
        </div>
        <button type="button" className="secondary" onClick={() => setRest(null)}>{restLeft > 0 ? 'Saltar' : 'Cerrar'}</button>
      </div>}

    <div className="form-actions">
      {inProgress
        ? <>
          <button type="button" className="secondary" disabled={busy} onClick={() => setDialog('discard')}>Descartar</button>
          <button type="button" className="primary" disabled={busy} onClick={() => setDialog('complete')}>Finalizar entrenamiento</button>
        </>
        : <button type="button" className="primary" onClick={onBack}>Volver a {backLabel}</button>}
    </div>

    <Dialog
      open={dialog !== null || report !== null}
      title={report ? '¡Entrenamiento finalizado!' : discarding ? '¿Descartar el entrenamiento?' : '¿Finalizar el entrenamiento?'}
      busy={busy}
      onClose={report ? () => { setReport(null); onBack(); } : () => setDialog(null)}
    >
      {report ? <ReportBody report={report} onClose={() => { setReport(null); onBack(); }} /> : <>
      <p>
        {discarding
          ? (dialog === 'complete' ? 'Todavía no registraste ninguna serie realizada, así que no se puede finalizar. ' : '') +
            'Si lo descartás, se borra todo lo que cargaste y no queda registro. Podés volver a empezar esta rutina hoy.'
          : (progress.pending > 0 ? `Las ${progress.pending} series pendientes quedarán como no realizadas. ` : '') +
            'Después no vas a poder modificar los registros.'}
      </p>
      {actionError && <p role="alert" className="notice text-danger">{actionError}</p>}
      <div className="form-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => setDialog(null)}>Volver</button>
        <button
          type="button"
          className={discarding ? 'danger-button' : 'primary'}
          disabled={busy}
          onClick={() => void (discarding ? discard() : finish())}
        >
          {busy ? 'Guardando…' : discarding ? 'Descartar' : 'Finalizar'}
        </button>
      </div>
      </>}
    </Dialog>
  </section>;
}

/** Reporte al finalizar: duración, volumen, series y el resultado de cada serie por ejercicio. */
function ReportBody({ report, onClose }: { report: WorkoutReport; onClose: () => void }) {
  const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

  return <>
    <dl className="progress-stats report-stats">
      <div><dt>Duración</dt><dd>{report.minutes < 1 ? '< 1' : report.minutes} min</dd></div>
      <div><dt>Volumen</dt><dd>{number.format(report.volumeKg)} kg</dd></div>
      <div><dt>Series</dt><dd>{report.doneSets} / {report.totalSets}</dd></div>
    </dl>
    <ul className="report-exercises" aria-label="Resultado por ejercicio">
      {report.exercises.map(exercise => <li key={exercise.id}>
        <span className="report-exercise-name">{exercise.name}</span>
        {exercise.sets.length
          ? <span className="report-sets">{exercise.sets.map((set, index) => <span key={index}>{set}</span>)}</span>
          : <span className="muted small">Sin series realizadas</span>}
      </li>)}
    </ul>
    <div className="form-actions">
      <button type="button" className="primary" onClick={onClose}>Cerrar</button>
    </div>
  </>;
}

function SetForm({ id, exercise, draft, errors, busy, submitLabel, onChange, onSubmit, children }: {
  id: string;
  exercise: WorkoutExercise;
  draft: Draft;
  errors: SetResultErrors;
  busy: boolean;
  submitLabel: string;
  onChange: (field: keyof Draft, value: string) => void;
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
}) {
  const duration = exercise.measurementType === 'duration';

  return <form className="set-form" noValidate onSubmit={onSubmit}>
    <div className="set-fields">
      <div>
        <label htmlFor={id + '-amount'}>{duration ? 'Tiempo (min:seg)' : 'Repeticiones'}</label>
        <input
          id={id + '-amount'}
          className="field"
          inputMode={duration ? 'text' : 'numeric'}
          value={draft.amount}
          disabled={busy}
          onChange={event => onChange('amount', event.target.value)}
          aria-invalid={Boolean(errors.amount)}
          aria-describedby={errors.amount ? id + '-amount-error' : undefined}
        />
        {errors.amount && <p id={id + '-amount-error'} className="field-error">{errors.amount}</p>}
      </div>
      <div>
        <label htmlFor={id + '-weightKg'}>Peso (kg)</label>
        <input
          id={id + '-weightKg'}
          className="field"
          inputMode="decimal"
          placeholder="Sin peso"
          value={draft.weight}
          disabled={busy}
          onChange={event => onChange('weight', event.target.value)}
          aria-invalid={Boolean(errors.weightKg)}
          aria-describedby={errors.weightKg ? id + '-weightKg-error' : undefined}
        />
        {errors.weightKg && <p id={id + '-weightKg-error'} className="field-error">{errors.weightKg}</p>}
      </div>
    </div>
    <div className="request-actions">
      <button type="submit" className="primary" disabled={busy}>{submitLabel}</button>
      {children}
    </div>
  </form>;
}
