import { useEffect, useState } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { formatWorkoutDate } from '../workouts/workouts.ts';
import { expiryAction, expiryLabel, getExpiryAlerts, type ExpiryAlert } from './expiry-alerts.ts';
import { getFollowUp, inactiveLabel, type FollowUp } from './follow-up.ts';

/**
 * US-023 y US-024: avisos del entrenador en su inicio, de lo más urgente a lo menos: solicitudes pendientes,
 * programas vencidos o por vencer, alumnos inactivos y alumnos sin programa activo. Se consultan al entrar.
 */
export function TrainerAlertsPanel({ onOpenRequests, onOpenProgram, onOpenStudent, onOpenWorkouts }: {
  onOpenRequests: () => void;
  onOpenProgram: (alert: ExpiryAlert) => void;
  onOpenStudent: (studentId: number) => void;
  onOpenWorkouts: (studentId: number) => void;
}) {
  const [data, setData] = useState<{ expiry: ExpiryAlert[]; followUp: FollowUp } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    Promise.all([getExpiryAlerts(controller.signal), getFollowUp(controller.signal)])
      .then(([expiry, followUp]) => { if (!controller.signal.aborted) setData({ expiry, followUp }); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });

    return () => controller.abort();
  }, [attempt]);

  if (error) {
    return <div className="notice">
      <p role="alert" className="text-danger">No se pudieron consultar los avisos.</p>
      <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
    </div>;
  }

  if (!data) {
    return <p role="status" className="notice muted">Consultando avisos…</p>;
  }

  const { expiry, followUp } = data;
  const total = (followUp.pendingRequests > 0 ? 1 : 0) + expiry.length + followUp.inactive.length + followUp.withoutProgram.length;
  const row = (key: string, kind: string, label: string, title: string, meta: string, onClick: () => void) =>
    <li key={key}>
      <button type="button" className={'routine-row expiry-row ' + kind} onClick={onClick}>
        <span className="row-copy">
          <span className="row-meta expiry-label">{label}</span>
          <span className="row-title">{title}</span>
          <span className="row-meta">{meta}</span>
        </span>
        <Icon name="chevron" />
      </button>
    </li>;

  return <section className="expiry-alerts" aria-labelledby="trainer-alerts-title">
    <h2 id="trainer-alerts-title" className="attendance-title">Avisos {total > 0 && <span className="badge">{total}</span>}</h2>
    {total === 0
      ? <p className="notice muted">No hay avisos: tus alumnos están al día.</p>
      : <ul className="list">
        {followUp.pendingRequests > 0 &&
          row('requests', 'requests', 'Solicitudes', followUp.pendingRequests === 1 ? '1 solicitud pendiente' : `${followUp.pendingRequests} solicitudes pendientes`,
            'Aceptalas o rechazalas.', onOpenRequests)}
        {expiry.map(alert => row('program-' + alert.programId, alert.kind, `${expiryLabel(alert)} · ${formatWorkoutDate(alert.endDate)}`,
          `${alert.firstName} ${alert.lastName}`, `${alert.programName} · ${expiryAction(alert)}`, () => onOpenProgram(alert)))}
        {followUp.inactive.map(entry => row('inactive-' + entry.studentId, 'inactive', inactiveLabel(entry), `${entry.firstName} ${entry.lastName}`,
          entry.lastWorkoutDate === null ? 'Todavía no entrenó con su programa actual.' : `Último entrenamiento: ${formatWorkoutDate(entry.lastWorkoutDate)}.`,
          () => onOpenWorkouts(entry.studentId)))}
        {followUp.withoutProgram.map(entry => row('without-' + entry.studentId, 'without', 'Sin programa activo', `${entry.firstName} ${entry.lastName}`,
          'Armale un programa para que pueda entrenar.', () => onOpenStudent(entry.studentId)))}
      </ul>}
  </section>;
}
