import { useEffect, useState } from 'react';
import { formatProgramDate, historyLabel, type ProgramHistoryDetail, type ProgramHistoryEntry } from './training-programs.ts';
import { formatRestTime, routineExerciseSummary } from './routine-exercises.ts';
import { routineDay } from './training-routines.ts';
import { Icon } from '../ui/Icon.tsx';

function Period({ entry }: { entry: ProgramHistoryEntry }) {
  return <>
    <time dateTime={entry.startDate}>{formatProgramDate(entry.startDate)}</time> — <time dateTime={entry.endDate}>{formatProgramDate(entry.endDate)}</time>
    {entry.finishedOn && <> · Finalizado el <time dateTime={entry.finishedOn}>{formatProgramDate(entry.finishedOn)}</time></>}
  </>;
}

/**
 * Historial de programas, de solo lectura. Sirve al entrenador vinculado y al alumno: cada uno indica cómo consultar.
 */
export function ProgramHistoryPanel({ title, context, programId, loadList, loadDetail, onOpen, onBack, backLabel }: {
  title: string;
  context: string;
  programId?: number;
  loadList: (signal: AbortSignal) => Promise<ProgramHistoryEntry[]>;
  loadDetail: (programId: number, signal: AbortSignal) => Promise<ProgramHistoryDetail>;
  onOpen: (programId: number) => void;
  onBack: () => void;
  backLabel: string;
}) {
  const [entries, setEntries] = useState<ProgramHistoryEntry[] | null>(null),
    [detail, setDetail] = useState<ProgramHistoryDetail | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setDetail(null);
    const request = programId === undefined
      ? loadList(controller.signal).then(value => { if (!controller.signal.aborted) setEntries(value); })
      : loadDetail(programId, controller.signal).then(value => { if (!controller.signal.aborted) setDetail(value); });
    request.catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo consultar el historial.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [programId, attempt, loadList, loadDetail]);

  const status = <>
    {loading && <p role="status" className="notice muted">Consultando historial…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
  </>;

  if (programId !== undefined) {
    const program = detail?.program;

    return <section aria-label="Programa del historial" aria-busy={loading}>
      <button type="button" className="back" onClick={onBack}><Icon name="back" />{backLabel}</button>
      <header className="page-head">
        <div>
          <h1 id="page-title" tabIndex={-1}>{program?.name ?? 'Programa'}</h1>
          <p className="context">{context}{program && ' · ' + program.planName}</p>
        </div>
      </header>
      {status}
      {program &&
        <>
          <div className="program-line">
            <div>
              <p className="section-label">Período</p>
              <p><Period entry={program} /></p>
            </div>
            <span className="status-label">{historyLabel(program)}</span>
          </div>
          <p className="notice muted">Programa del historial: se consulta en modo de solo lectura.</p>
          <h2>Rutinas<span className="muted small"> · {detail.routines.length}</span></h2>
          {detail.routines.length === 0 && <div className="empty"><p>Este programa no tenía rutinas.</p></div>}
          {detail.routines.map(routine => <section key={routine.id} aria-label={routine.name} className="history-routine">
            <h3>{routineDay(routine)} · {routine.name}</h3>
            {routine.description && <p className="routine-description">{routine.description}</p>}
            {routine.exercises.length === 0
              ? <p className="muted small">Sin ejercicios.</p>
              : <ul aria-label={'Ejercicios de ' + routine.name} className="list">
                {routine.exercises.map(entry => <li key={entry.id} className="exercise-row">
                  <span className="row-copy">
                    <span className="row-title">{entry.exercise.name}</span>
                    <span className="row-meta">{routineExerciseSummary(entry)}</span>
                    {(entry.restSeconds !== null || entry.recommendedRir !== null) &&
                      <span className="row-meta">
                        {[entry.restSeconds === null ? '' : 'Descanso ' + formatRestTime(entry.restSeconds), entry.recommendedRir === null ? '' : 'RIR ' + entry.recommendedRir].filter(Boolean).join(' · ')}
                      </span>}
                  </span>
                </li>)}
              </ul>}
          </section>)}
        </>}
    </section>;
  }

  return <section aria-label="Historial de programas" aria-busy={loading}>
    <button type="button" className="back" onClick={onBack}><Icon name="back" />{backLabel}</button>
    <header className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>{title}</h1>
        <p className="context">{context}</p>
      </div>
    </header>
    {status}
    {!loading && !error && entries?.length === 0 &&
      <div className="empty">
        <h2>Sin historial</h2>
        <p>Acá aparecerán los programas finalizados y los eliminados después de haberse usado.</p>
      </div>}
    {entries && entries.length > 0 &&
      <ul aria-label="Programas anteriores" className="list">
        {entries.map(entry => <li key={entry.id}>
          <button type="button" className="routine-row" onClick={() => onOpen(entry.id)}>
            <span className="row-copy">
              <span className="row-title">{entry.name}</span>
              <span className="row-meta">{entry.planName}</span>
              <span className="row-meta"><Period entry={entry} /></span>
            </span>
            <span className="status-label">{historyLabel(entry)}</span>
            <Icon name="chevron" />
          </button>
        </li>)}
      </ul>}
  </section>;
}
