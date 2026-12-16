import { useEffect, useState } from 'react';
import { getTrainerDetail, type TrainerDetail } from '../trainers/trainer-accounts.ts';
import { studentStatus } from '../trainers/assigned-students.ts';
import { localToday } from '../plans/training-programs.ts';
import { Icon } from '../ui/Icon.tsx';

/** US-028: ficha del entrenador para el administrador: su carga y los alumnos que necesitan atención. Solo consulta. */
export function TrainerDetailPanel({ trainerId, onBack }: { trainerId: number; onBack: () => void }) {
  const [detail, setDetail] = useState<TrainerDetail | null>(null);
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getTrainerDetail(trainerId, controller.signal).then(
      value => { if (!controller.signal.aborted) setDetail(value); },
      (failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo consultar el entrenador.'); },
    );
    return () => controller.abort();
  }, [trainerId, attempt]);

  const today = localToday();
  const students = (detail?.students ?? []).map(student => ({ student, status: studentStatus(student, today) }));
  const attention = students.filter(entry => entry.status.attention);
  const row = ({ student, status }: typeof students[number]) => <li key={student.id}>
    <span className="row-title">{student.firstName} {student.lastName}</span>
    <span className={'row-meta' + (status.attention ? ' student-attention' : '')}>{status.program} · {status.workout}</span>
  </li>;

  return <section aria-busy={!detail && !error}>
    <button type="button" className="back" onClick={onBack}><Icon name="back" />Entrenadores</button>
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
    {!detail && !error && <p role="status" className="notice muted">Consultando entrenador…</p>}
    {detail && <>
      <header className="page-head">
        <div>
          <h1 id="page-title" tabIndex={-1}>{detail.firstName} {detail.lastName}{detail.disabled && <span className="status-label"> Dado de baja</span>}</h1>
          <p className="context">{detail.email}{detail.availability ? ' · ' + detail.availability : ''}</p>
        </div>
      </header>
      <dl className="progress-stats">
        <div><dt>Alumnos</dt><dd>{detail.studentCount}</dd></div>
        <div><dt>Activos</dt><dd>{detail.activeStudents}</dd></div>
        <div><dt>Inactivos</dt><dd>{detail.studentCount - detail.activeStudents}</dd></div>
        <div><dt>Programas vencidos</dt><dd>{detail.expiredPrograms}</dd></div>
        <div><dt>Solicitudes pendientes</dt><dd>{detail.pendingRequests}</dd></div>
      </dl>
      <p className="small muted">Activo: entrenó en los últimos 7 días.</p>
      {detail.studentCount === 0
        ? <p className="notice muted">No tiene alumnos vinculados.</p>
        : <>
          <h2 className="attendance-title">Necesitan atención ({attention.length})</h2>
          {attention.length === 0
            ? <p className="muted">Todos sus alumnos están al día.</p>
            : <ul className="compact-list">{attention.map(row)}</ul>}
          <details className="filters attendance-details">
            <summary><Icon name="down" />Ver todos los alumnos ({detail.studentCount})</summary>
            <ul className="compact-list">{students.map(row)}</ul>
          </details>
        </>}
    </>}
  </section>;
}
