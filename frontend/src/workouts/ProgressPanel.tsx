import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { formatDuration } from '../plans/routine-exercises.ts';
import { formatWorkoutDate } from './workouts.ts';
import { formatKg, progressChange, progressHeadline, type ExerciseProgress } from './progress.ts';
import { ProgressChart } from './ProgressChart.tsx';

/**
 * US-017: progreso por ejercicio, de solo lectura. Sirve al alumno y al entrenador vinculado (US-008):
 * cada uno indica cómo consultar. Sin `exerciseId` lista los ejercicios; con él muestra su evolución.
 */
export function ProgressPanel({ title, context, exerciseId, load, onOpen, onBack, backLabel, tabs }: {
  title: string;
  context: string;
  exerciseId?: number;
  load: (signal: AbortSignal) => Promise<ExerciseProgress[]>;
  onOpen: (exerciseId: number) => void;
  onBack?: () => void;
  backLabel?: string;
  /** Pestañas de la sección, debajo del título. */
  tabs?: ReactNode;
}) {
  const [entries, setEntries] = useState<ExerciseProgress[] | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    load(controller.signal)
      .then(value => { if (!controller.signal.aborted) setEntries(value); })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo consultar el progreso.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, [load, attempt]);

  const selected = exerciseId === undefined ? undefined : entries?.find(entry => entry.exerciseId === exerciseId);
  const change = selected ? progressChange(selected) : null;

  return <section aria-label="Progreso" aria-busy={loading}>
    {onBack && <button type="button" className="back" onClick={onBack}><Icon name="back" />{backLabel}</button>}
    <header className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>{selected ? selected.exerciseName : title}</h1>
        <p className="context">{selected ? title + ' · ' + context : context}</p>
      </div>
    </header>
    {exerciseId === undefined && tabs}
    {loading && <p role="status" className="notice muted">Consultando progreso…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
    {!loading && !error && exerciseId === undefined && entries?.length === 0 &&
      <div className="empty">
        <h2>Todavía no hay progreso</h2>
        <p>El progreso se calcula con las series realizadas en entrenamientos finalizados.</p>
      </div>}
    {!loading && !error && exerciseId !== undefined && entries && !selected &&
      <div className="empty">
        <h2>Ejercicio sin registros</h2>
        <p>No hay series realizadas de este ejercicio.</p>
      </div>}
    {exerciseId === undefined && entries && entries.length > 0 &&
      <ul aria-label="Ejercicios realizados" className="list">
        {entries.map(entry => {
          const entryChange = progressChange(entry);
          return <li key={entry.exerciseId}>
            <button type="button" className="routine-row" onClick={() => onOpen(entry.exerciseId)}>
              <span className="row-copy">
                <span className="row-title">{entry.exerciseName}</span>
                <span className="row-meta">{progressHeadline(entry)}</span>
                <span className="row-meta">
                  {entry.sessions.length} {entry.sessions.length === 1 ? 'entrenamiento' : 'entrenamientos'}
                  {entryChange && ' · ' + entryChange.label}
                </span>
              </span>
              <Icon name="chevron" />
            </button>
          </li>;
        })}
      </ul>}
    {selected &&
      <>
        <dl className="progress-stats">
          {selected.measurementType === 'duration'
            ? <div><dt>Mejor tiempo</dt><dd>{selected.bestDurationSeconds === null ? '—' : formatDuration(selected.bestDurationSeconds)}</dd></div>
            : <>
              <div><dt>PR · peso máximo</dt><dd>{formatKg(selected.bestWeightKg)}</dd></div>
              <div><dt>1RM estimado</dt><dd>{formatKg(selected.bestEstimatedOneRepMaxKg)}</dd></div>
              <div><dt>Mayor volumen</dt><dd>{formatKg(selected.bestVolumeKg)}</dd></div>
            </>}
        </dl>
        {change && <p className={'notice ' + (change.value > 0 ? 'text-brand' : 'muted')}>{change.label}</p>}
        <ProgressChart key={selected.exerciseId} entry={selected} />
        <div className="table-scroll">
          <table className="progress-table">
            <caption className="sr-only">Evolución de {selected.exerciseName} por entrenamiento</caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Series</th>
                {selected.measurementType === 'duration'
                  ? <th scope="col">Mejor tiempo</th>
                  : <>
                    <th scope="col">Repeticiones</th>
                    <th scope="col">Peso máximo</th>
                    <th scope="col">1RM estimado</th>
                    <th scope="col">Volumen</th>
                  </>}
              </tr>
            </thead>
            <tbody>
              {[...selected.sessions].reverse().map(session => <tr key={session.workoutId}>
                <th scope="row"><time dateTime={session.workoutDate}>{formatWorkoutDate(session.workoutDate)}</time></th>
                <td>{session.sets}</td>
                {selected.measurementType === 'duration'
                  ? <td>{session.maxDurationSeconds === null ? '—' : formatDuration(session.maxDurationSeconds)}</td>
                  : <>
                    <td>{session.repetitions}</td>
                    <td>{formatKg(session.maxWeightKg)}</td>
                    <td>{formatKg(session.estimatedOneRepMaxKg)}</td>
                    <td>{formatKg(session.volumeKg)}</td>
                  </>}
              </tr>)}
            </tbody>
          </table>
        </div>
        <p className="small muted footnote">El 1RM se estima con la fórmula de Epley a partir de cada serie con peso; el volumen es repeticiones × peso.</p>
      </>}
  </section>;
}
