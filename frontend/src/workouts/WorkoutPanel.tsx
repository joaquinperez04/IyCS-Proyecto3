import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { formatRestTime, routineExerciseSummary } from '../plans/routine-exercises.ts';
import { formatKg } from './progress.ts';
import {
  addExtraSet, completeWorkout, discardWorkout, formatElapsed, formatWorkoutDate, getWorkout, isPersonalRecord, MAX_COMMENT_LENGTH, parseSetResult, recordWorkoutSet, removeExtraSet,
  saveExerciseComment, saveWorkoutComment, setResultDraft, setResultSummary, stepSetValue, WorkoutError, workoutProgress, workoutReport, workoutStatusLabel,
  type SetResultErrors, type Workout, type WorkoutExercise, type WorkoutReport, type WorkoutSet, type WorkoutSetStatus,
} from './workouts.ts';

type Draft = { amount: string; weight: string };
type Rest = { exerciseName: string; endsAt: number; seconds: number };

/** US-015: ejecución de una rutina. Cada serie se guarda al marcarla, así se puede retomar sin perder datos. */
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
  const [extraOpen, setExtraOpen] = useState<Record<number, boolean>>({});
  // Estado que el alumno acaba de elegir para una serie, mostrado mientras se guarda.
  const [toggling, setToggling] = useState<Record<number, WorkoutSetStatus>>({});
  const [comment, setComment] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentStatus, setCommentStatus] = useState('');
  // Menú de tres puntos abierto: el del entrenamiento o el de un ejercicio (por id).
  const [menuFor, setMenuFor] = useState<number | 'workout' | null>(null);
  // Comentarios por ejercicio en edición (texto sin guardar).
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [dialog, setDialog] = useState<'complete' | 'discard' | null>(null);
  // Reporte que se muestra al finalizar; ocupa el mismo diálogo que la confirmación.
  const [report, setReport] = useState<WorkoutReport | null>(null);
  // «Cómo se hace»: ejercicio cuyas instrucciones se muestran en el diálogo.
  const [howTo, setHowTo] = useState<WorkoutExercise | null>(null);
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

  /**
   * Ejecuta una escritura por vez. `quiet` es para registrar series: no bloquea la pantalla ni la navegación (evita que
   * todo parpadee en cada serie) y no se cancela al salir, así lo marcado llega al servidor igual.
   */
  const run = useCallback(async (action: (signal: AbortSignal) => Promise<Workout>, quiet = false): Promise<Workout | null> => {
    if (busyRef.current) {
      return null;
    }

    const controller = new AbortController();
    busyRef.current = true;
    setActionError('');

    if (!quiet) {
      write.current = controller;
      setBusy(true);
    }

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

      if (!quiet) {
        write.current = null;

        if (!controller.signal.aborted) {
          setBusy(false);
        }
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

  function forget(key: string) {
    setDrafts(current => { const { [key]: _, ...remaining } = current; return remaining; });
  }

  function startRest(exercise: WorkoutExercise) {
    if (exercise.restSeconds) {
      setRest({ exerciseName: exercise.exerciseName, seconds: exercise.restSeconds, endsAt: Date.now() + exercise.restSeconds * 1000 });
      setNow(Date.now());
    }
  }

  /** Valida lo escrito en la fila; si hay errores, los muestra y enfoca el primer campo inválido. */
  function parsedDraft(key: string, exercise: WorkoutExercise, draft: Draft) {
    const parsed = parseSetResult(exercise.measurementType, draft.amount, draft.weight);
    setErrors(current => ({ ...current, [key]: parsed.errors }));

    if (Object.keys(parsed.errors).length) {
      document.getElementById(key + '-' + (parsed.errors.weightKg ? 'weight' : 'amount'))?.focus();
      return null;
    }

    return parsed.result;
  }

  /** Muestra el estado elegido al instante y lo guarda en segundo plano; si falla, vuelve al guardado. */
  async function withToggle(setId: number, status: WorkoutSetStatus, action: (signal: AbortSignal) => Promise<Workout>) {
    setToggling(current => ({ ...current, [setId]: status }));
    const saved = await run(action, true);
    setToggling(current => { const { [setId]: _, ...remaining } = current; return remaining; });
    return saved;
  }

  async function toggleSet(exercise: WorkoutExercise, set: WorkoutSet) {
    const key = 'set-' + set.id;

    if (busyRef.current) {
      return;
    }

    if (set.status === 'done') {
      if (set.extra) {
        await withToggle(set.id, 'pending', signal => removeExtraSet(workoutId, set.id, signal));
        return;
      }

      // Al desmarcar se conservan los valores para poder corregirlos.
      setDrafts(current => ({ ...current, [key]: setResultDraft(exercise, set) }));
      await withToggle(set.id, 'pending', signal => recordWorkoutSet(workoutId, set.id, { status: 'pending' }, signal));
      return;
    }

    const result = parsedDraft(key, exercise, draftFor(key, exercise, set));

    if (result && await withToggle(set.id, 'done', signal => recordWorkoutSet(workoutId, set.id, { status: 'done', result }, signal))) {
      forget(key);
      startRest(exercise);
    }
  }

  async function addExtra(exercise: WorkoutExercise) {
    const key = 'extra-' + exercise.id;
    const result = parsedDraft(key, exercise, draftFor(key, exercise, exercise.sets.findLast(set => set.status === 'done')));

    if (result && await run(signal => addExtraSet(workoutId, exercise.id, result, signal), true)) {
      setExtraOpen(current => ({ ...current, [exercise.id]: false }));
      forget(key);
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

  function openComment() {
    setMenuFor(null);
    setCommentOpen(true);
    requestAnimationFrame(() => document.getElementById('workout-comment')?.focus());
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
    <header className="workout-head">
      <div className="workout-head-row">
        <h1 id="page-title" tabIndex={-1}>{workout.routineName}</h1>
        {inProgress &&
          <div className="workout-head-actions">
            <div className="exercise-menu-wrap">
              <button
                type="button"
                className="icon-button ghost"
                aria-label="Opciones del entrenamiento"
                aria-expanded={menuFor === 'workout'}
                aria-controls="workout-menu"
                disabled={busy}
                onClick={() => setMenuFor(current => current === 'workout' ? null : 'workout')}
              ><Icon name="more" /></button>
              {menuFor === 'workout' &&
                <div id="workout-menu" className="account-menu">
                  <button type="button" onClick={openComment}><Icon name="edit" />{workout.comment ? 'Editar comentario' : 'Agregar comentario'}</button>
                  <button type="button" className="danger" onClick={() => { setMenuFor(null); setDialog('discard'); }}><Icon name="exit" />Descartar entrenamiento</button>
                </div>}
            </div>
            <button type="button" className="primary" disabled={busy} onClick={() => setDialog('complete')}>Finalizar</button>
          </div>}
      </div>
      <p className="context">
        <time dateTime={workout.workoutDate}>{formatWorkoutDate(workout.workoutDate)}</time> · Día {workout.routinePosition} · {workoutStatusLabel[workout.status]}
        {' · '}
        {inProgress
          ? <span role="timer" aria-label="Tiempo de entrenamiento">{formatElapsed(elapsed)}</span>
          : formatElapsed(workout.durationSeconds ?? 0)}
        {' · '}
        <strong className="workout-count" role="status">{progress.registered}/{progress.prescribed} series</strong>
      </p>
    </header>
    {workout.routineDescription && <p className="routine-description">{workout.routineDescription}</p>}
    {!inProgress && workout.comment &&
      <section className="comment-callout" aria-labelledby="workout-comment-title">
        <h2 id="workout-comment-title" className="comment-callout-title"><Icon name="comment" />Comentario del entrenamiento</h2>
        <p>{workout.comment}</p>
      </section>}
    {actionError && <p role="alert" className="notice text-danger">{actionError}</p>}

    <ol className="list workout-exercises" aria-label="Ejercicios del entrenamiento">
      {workout.exercises.map(exercise => {
        const duration = exercise.measurementType === 'duration';
        const tags = [exercise.target, exercise.equipment].filter(Boolean).join(' · ');
        const extraKey = 'extra-' + exercise.id;

        return <li key={exercise.id}>
          <article className="student-exercise" aria-labelledby={'workout-exercise-' + exercise.id}>
            <div className="exercise-head">
              <h2 id={'workout-exercise-' + exercise.id} className="exercise-title">{exercise.exerciseName}</h2>
              {(inProgress || exercise.instructions) &&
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
                      {exercise.instructions &&
                        <button type="button" onClick={() => { setMenuFor(null); setHowTo(exercise); }}><Icon name="info" />Cómo se hace</button>}
                      {inProgress &&
                        <button type="button" onClick={() => openNote(exercise)}>
                          <Icon name="edit" />{exercise.comment ? 'Editar comentario' : 'Agregar comentario'}
                        </button>}
                    </div>}
                </div>}
            </div>
            {tags && <p className="exercise-tags">{tags}</p>}
            <p className="exercise-plan">
              Plan {routineExerciseSummary(exercise)}
              {exercise.recommendedRir === null ? '' : ' · RIR ' + exercise.recommendedRir}
              {exercise.restSeconds === null ? '' : ' · Descanso ' + formatRestTime(exercise.restSeconds)}
              {exercise.previousBestWeightKg === null ? '' : ' · PR ' + formatKg(exercise.previousBestWeightKg)}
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
              : exercise.comment && <p className="exercise-note-text comment-callout"><Icon name="comment" /><span><span className="sr-only">Comentario: </span>{exercise.comment}</span></p>}

            <div className="set-table" role="group" aria-label={'Series de ' + exercise.exerciseName}>
              <div className="set-row set-row-head" aria-hidden="true">
                <span>#</span>
                {inProgress
                  ? <><span>Peso (kg)</span><span>{duration ? 'Tiempo' : 'Reps'}</span><span /></>
                  : <span className="set-span">Resultado</span>}
              </div>
              {exercise.sets.map(set => {
                const key = 'set-' + set.id;
                const label = `serie ${set.setNumber}${set.extra ? ' adicional' : ''}`;

                if (!inProgress) {
                  return <div key={set.id} className="set-row" data-status={set.status}>
                    <SetNumber number={set.setNumber} record={set.status === 'done' && isPersonalRecord(exercise, set.weightKg)} />
                    <span className="set-span">{setResultSummary(exercise, set)}</span>
                  </div>;
                }

                const done = (toggling[set.id] ?? set.status) === 'done';
                const draft = draftFor(key, exercise, set);

                return <SetRow
                  key={set.id}
                  id={key}
                  number={set.setNumber}
                  label={label}
                  exercise={exercise}
                  draft={set.status === 'done' ? setResultDraft(exercise, set) : draft}
                  errors={errors[key] ?? {}}
                  done={done}
                  record={set.status === 'done' && isPersonalRecord(exercise, set.weightKg)}
                  busy={busy}
                  checkLabel={done ? (set.extra ? 'Quitar la ' + label : 'Desmarcar la ' + label) : 'Marcar hecha la ' + label}
                  onChange={(field, value) => changeDraft(key, field, value, draft)}
                  onToggle={() => void toggleSet(exercise, set)}
                />;
              })}
              {inProgress && extraOpen[exercise.id] && (() => {
                const draft = draftFor(extraKey, exercise, exercise.sets.findLast(set => set.status === 'done'));

                return <SetRow
                  id={extraKey}
                  number={exercise.sets.length + 1}
                  label="serie adicional"
                  exercise={exercise}
                  draft={draft}
                  errors={errors[extraKey] ?? {}}
                  done={false}
                  record={false}
                  busy={busy}
                  checkLabel="Marcar hecha la serie adicional"
                  onChange={(field, value) => changeDraft(extraKey, field, value, draft)}
                  onToggle={() => void addExtra(exercise)}
                />;
              })()}
            </div>
            {inProgress && (extraOpen[exercise.id]
              ? <button type="button" className="text-button add-set" disabled={busy} onClick={() => { setExtraOpen(current => ({ ...current, [exercise.id]: false })); forget(extraKey); }}>
                Cancelar serie adicional
              </button>
              : <button type="button" className="text-button add-set" disabled={busy} onClick={() => setExtraOpen(current => ({ ...current, [exercise.id]: true }))}>
                <Icon name="plus" />Serie adicional
              </button>)}
          </article>
        </li>;
      })}
    </ol>

    {inProgress && (commentOpen || workout.comment || comment) &&
      <section className="workout-comment" aria-labelledby="workout-comment-title">
        <h2 id="workout-comment-title" className="form-section-title">Comentario del entrenamiento</h2>
        <label htmlFor="workout-comment" className="sr-only">Comentario del entrenamiento</label>
        <textarea
          id="workout-comment"
          className="field"
          rows={2}
          maxLength={MAX_COMMENT_LENGTH}
          placeholder="Cómo te sentiste, molestias, observaciones…"
          value={comment}
          disabled={busy}
          onChange={event => { setComment(event.target.value); setCommentStatus(''); }}
        />
        <div className="request-actions">
          <button type="button" className="text-button" disabled={busy || (comment.trim() || null) === workout.comment} onClick={() => void saveComment()}>Guardar comentario</button>
          {commentStatus && <p role="status" className="muted small">{commentStatus}</p>}
        </div>
      </section>}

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

    {!inProgress &&
      <div className="form-actions">
        <button type="button" className="primary" onClick={onBack}>Volver a {backLabel}</button>
      </div>}

    <Dialog
      open={dialog !== null || report !== null || howTo !== null}
      title={howTo ? howTo.exerciseName : report ? '¡Entrenamiento finalizado!' : discarding ? '¿Descartar el entrenamiento?' : '¿Finalizar el entrenamiento?'}
      className={report && !howTo ? 'report-dialog' : undefined}
      icon={report && !howTo ? <span className="report-trophy"><Icon name="trophy" /></span> : undefined}
      busy={busy}
      onClose={howTo ? () => setHowTo(null) : report ? () => { setReport(null); onBack(); } : () => setDialog(null)}
    >
      {howTo ? <>
        {[howTo.target, howTo.equipment].some(Boolean) && <p className="exercise-tags">{[howTo.target, howTo.equipment].filter(Boolean).join(' · ')}</p>}
        <p className="how-to">{howTo.instructions}</p>
        <div className="form-actions">
          <button type="button" className="primary" onClick={() => setHowTo(null)}>Cerrar</button>
        </div>
      </> : report ? <ReportBody report={report} onClose={() => { setReport(null); onBack(); }} /> : <>
      <p>
        {discarding
          ? (dialog === 'complete' ? 'Todavía no marcaste ninguna serie como hecha, así que no se puede finalizar. ' : '') +
            'Si lo descartás, se borra todo lo que cargaste y no queda registro. Podés volver a empezar esta rutina hoy.'
          : (progress.pending > 0 ? `Las ${progress.pending} series sin marcar quedarán como no realizadas. ` : '') +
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
  const records = report.exercises.filter(exercise => exercise.record !== null);

  return <>
    <dl className="progress-stats report-stats">
      <div><dt>Duración</dt><dd>{report.minutes < 1 ? '< 1' : report.minutes} min</dd></div>
      <div><dt>Volumen</dt><dd>{number.format(report.volumeKg)} kg</dd></div>
      <div><dt>Series</dt><dd>{report.doneSets} / {report.totalSets}</dd></div>
      <div><dt>PR</dt><dd>{records.length}</dd></div>
    </dl>
    {records.map(exercise => <p key={exercise.id} className="report-record">
      <Icon name="trophy" />Nuevo PR: <span className="report-exercise-name">{exercise.name}</span> · {formatKg(exercise.record)}
    </p>)}
    <h3 className="report-heading">Lo que entrenaste</h3>
    <ul className="report-exercises" aria-label="Resultado por ejercicio">
      {report.exercises.map(exercise => <li key={exercise.id}>
        <span className="report-exercise-name">{exercise.name}</span>
        {exercise.sets.length
          ? <span className="report-sets">{exercise.sets.join(' · ')}</span>
          : <span className="muted small">Sin series realizadas</span>}
      </li>)}
    </ul>
    <div className="form-actions">
      <button type="button" className="primary" onClick={onClose}>Cerrar</button>
    </div>
  </>;
}

/** Una serie en curso: peso y cantidad con botones − y +, y la casilla que la marca como hecha. Hecha, queda fija. */
/** Número de serie; si la serie superó el PR lo indica debajo. */
function SetNumber({ number, record }: { number: number; record: boolean }) {
  return <span className="set-number">{number}{record && <span className="pr-badge" title="Récord personal: superó el mayor peso anterior">PR</span>}</span>;
}

function SetRow({ id, number, label, exercise, draft, errors, done, record, busy, checkLabel, onChange, onToggle }: {
  id: string;
  number: number;
  label: string;
  exercise: WorkoutExercise;
  draft: Draft;
  errors: SetResultErrors;
  done: boolean;
  record: boolean;
  busy: boolean;
  checkLabel: string;
  onChange: (field: keyof Draft, value: string) => void;
  onToggle: () => void;
}) {
  const duration = exercise.measurementType === 'duration';
  const error = errors.weightKg ?? errors.amount;
  // Mientras se guarda otra serie los controles siguen visibles: solo una serie hecha queda fija.
  const fixed = done || busy;
  const step = (field: keyof Draft, direction: 1 | -1) => onChange(field, stepSetValue(exercise.measurementType, field, draft[field], direction));

  return <div className="set-row" data-status={done ? 'done' : 'pending'}>
    <SetNumber number={number} record={record} />
    <Stepper
      id={id + '-weight'}
      label={'Peso en kg, ' + label}
      value={draft.weight}
      placeholder="—"
      inputMode="decimal"
      invalid={Boolean(errors.weightKg)}
      disabled={fixed}
      errorId={error ? id + '-error' : undefined}
      onChange={value => onChange('weight', value)}
      onStep={direction => step('weight', direction)}
    />
    <Stepper
      id={id + '-amount'}
      label={(duration ? 'Tiempo en minutos:segundos, ' : 'Repeticiones, ') + label}
      value={draft.amount}
      placeholder={duration ? '0:00' : '0'}
      inputMode={duration ? 'text' : 'numeric'}
      invalid={Boolean(errors.amount)}
      disabled={fixed}
      errorId={error ? id + '-error' : undefined}
      onChange={value => onChange('amount', value)}
      onStep={direction => step('amount', direction)}
    />
    <input type="checkbox" className="set-check" checked={done} disabled={busy} aria-label={checkLabel} onChange={onToggle} />
    {error && <p id={id + '-error'} className="field-error set-error">{error}</p>}
  </div>;
}

function Stepper({ id, label, value, placeholder, inputMode, invalid, disabled, errorId, onChange, onStep }: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  inputMode: 'decimal' | 'numeric' | 'text';
  invalid: boolean;
  disabled: boolean;
  errorId: string | undefined;
  onChange: (value: string) => void;
  onStep: (direction: 1 | -1) => void;
}) {
  return <div className="stepper" data-invalid={invalid || undefined}>
    <button type="button" aria-label={'Restar · ' + label} disabled={disabled} onClick={() => onStep(-1)}>−</button>
    <input
      id={id}
      aria-label={label}
      inputMode={inputMode}
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      aria-invalid={invalid}
      aria-describedby={invalid ? errorId : undefined}
      onChange={event => onChange(event.target.value)}
    />
    <button type="button" aria-label={'Sumar · ' + label} disabled={disabled} onClick={() => onStep(1)}>+</button>
  </div>;
}
