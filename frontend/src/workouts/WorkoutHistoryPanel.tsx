import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { formatElapsed, formatWorkoutDate, workoutStatusLabel, type WorkoutSummary } from './workouts.ts';

/**
 * US-016: historial de entrenamientos cerrados, de solo lectura. Sirve al alumno y al entrenador
 * vinculado (US-008): cada uno indica cómo consultar.
 */
export function WorkoutHistoryPanel({ title, context, load, onOpen, onBack, backLabel, tabs }: {
  title: string;
  context: string;
  load: (signal: AbortSignal) => Promise<WorkoutSummary[]>;
  onOpen: (workoutId: number) => void;
  onBack?: () => void;
  backLabel?: string;
  /** Pestañas de la sección, debajo del título. */
  tabs?: ReactNode;
}) {
  const [entries, setEntries] = useState<WorkoutSummary[] | null>(null);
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
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo consultar el historial.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, [load, attempt]);

  return <section aria-label="Historial de entrenamientos" aria-busy={loading}>
    {onBack && <button type="button" className="back" onClick={onBack}><Icon name="back" />{backLabel}</button>}
    <header className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>{title}</h1>
        <p className="context">{context}</p>
      </div>
    </header>
    {tabs}
    {loading && <p role="status" className="notice muted">Consultando entrenamientos…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
    {!loading && !error && entries?.length === 0 &&
      <div className="empty">
        <h2>Sin entrenamientos registrados</h2>
        <p>Acá aparecerán los entrenamientos finalizados.</p>
      </div>}
    {entries && entries.length > 0 &&
      <ul aria-label="Entrenamientos realizados" className="list">
        {entries.map(entry => <li key={entry.id}>
          <button type="button" className="routine-row" onClick={() => onOpen(entry.id)}>
            <span className="row-copy">
              <span className="row-meta"><time dateTime={entry.workoutDate}>{formatWorkoutDate(entry.workoutDate)}</time> · Día {entry.routinePosition}</span>
              <span className="row-title">{entry.routineName}</span>
              <span className="row-meta">
                {entry.doneSets} de {entry.prescribedSets} series
                {entry.extraSets > 0 && ` · ${entry.extraSets} ${entry.extraSets === 1 ? 'adicional' : 'adicionales'}`} · Duración {formatElapsed(entry.durationSeconds)}
                {entry.personalRecords > 0 && <> · <span className="pr-badge">{entry.personalRecords} PR</span></>}
                {entry.comments > 0 && <> · <span className="comment-badge"><Icon name="comment" />{entry.comments === 1 ? '1 comentario' : `${entry.comments} comentarios`}</span></>}
              </span>
            </span>
            <span className="status-label">{workoutStatusLabel[entry.status]}</span>
            <Icon name="chevron" />
          </button>
        </li>)}
      </ul>}
  </section>;
}
