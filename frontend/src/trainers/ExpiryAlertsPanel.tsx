import { useEffect, useState } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { formatWorkoutDate } from '../workouts/workouts.ts';
import { expiryAction, expiryLabel, getExpiryAlerts, type ExpiryAlert } from './expiry-alerts.ts';

/**
 * US-023: avisos de vencimiento en el inicio del entrenador. Se consultan al entrar, así reflejan el día
 * actual; si no hay avisos no se muestra nada.
 */
export function ExpiryAlertsPanel({ onOpen }: { onOpen: (alert: ExpiryAlert) => void }) {
  const [alerts, setAlerts] = useState<ExpiryAlert[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getExpiryAlerts(controller.signal)
      .then(value => { if (!controller.signal.aborted) setAlerts(value); })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudieron consultar los avisos.');
      });

    return () => controller.abort();
  }, [attempt]);

  if (error) {
    return <div className="notice">
      <p role="alert" className="text-danger">No se pudieron consultar los avisos de vencimiento.</p>
      <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
    </div>;
  }

  if (!alerts || alerts.length === 0) {
    return null;
  }

  return <section className="expiry-alerts" aria-labelledby="expiry-alerts-title">
    <h2 id="expiry-alerts-title" className="attendance-title">Avisos de vencimiento <span className="badge">{alerts.length}</span></h2>
    <ul className="list">
      {alerts.map(alert => <li key={alert.programId}>
        <button type="button" className={'routine-row expiry-row ' + alert.kind} onClick={() => onOpen(alert)}>
          <span className="row-copy">
            <span className="row-meta expiry-label">{expiryLabel(alert)} · {formatWorkoutDate(alert.endDate)}</span>
            <span className="row-title">{alert.firstName} {alert.lastName}</span>
            <span className="row-meta">{alert.programName} · {expiryAction(alert)}</span>
          </span>
          <Icon name="chevron" />
        </button>
      </li>)}
    </ul>
  </section>;
}
