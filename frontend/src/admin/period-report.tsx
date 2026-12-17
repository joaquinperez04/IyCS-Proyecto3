import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AttendanceError, getAttendanceFieldErrors, shiftDays, type AttendanceFieldErrors, type AttendancePeriod } from './attendance.ts';

/**
 * Reporte con período del administrador (Asistencia y Equipamiento): consulta, selector de fechas con atajos
 * y avisos de carga o error. \`load\` debe ser estable (una función del módulo).
 */
export function usePeriodReport<T extends { period: AttendancePeriod }>(
  id: string, subject: string, load: (period: AttendancePeriod | null, signal: AbortSignal) => Promise<T>,
): { report: T | null; loading: boolean; failed: boolean; controls: ReactNode } {
  const [period, setPeriod] = useState<AttendancePeriod | null>(null);
  const [draft, setDraft] = useState<AttendancePeriod>({ from: '', to: '' });
  const [report, setReport] = useState<T | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [fieldErrors, setFieldErrors] = useState<AttendanceFieldErrors>({}),
    [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    load(period, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) {
          setReport(value);
          setDraft(value.period);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : `No se pudo consultar ${subject}.`);
          setFieldErrors(failure instanceof AttendanceError ? failure.fieldErrors : {});
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, [period, attempt, load, subject]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const errors = getAttendanceFieldErrors(draft);
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) setPeriod({ ...draft });
  };
  // Los atajos toman como fin el último día consultado (por defecto, hoy según el servidor).
  const end = report?.period.to;
  const quick = (days: number) => end && setPeriod({ from: shiftDays(end, 1 - days), to: end });

  const controls = <>
    <form className="attendance-period" onSubmit={submit} noValidate>
      {(['from', 'to'] as const).map(field => <div key={field}>
        <label htmlFor={id + '-' + field}>{field === 'from' ? 'Desde' : 'Hasta'}</label>
        <input
          id={id + '-' + field}
          type="date"
          className="field"
          value={draft[field]}
          disabled={loading}
          aria-invalid={Boolean(fieldErrors[field])}
          aria-describedby={fieldErrors[field] ? id + '-' + field + '-error' : undefined}
          onChange={event => setDraft(value => ({ ...value, [field]: event.target.value }))}
        />
        {fieldErrors[field] && <p id={id + '-' + field + '-error'} className="field-error">{fieldErrors[field]}</p>}
      </div>)}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={loading}>Consultar</button>
        <button type="button" className="secondary" disabled={loading || !end} onClick={() => quick(28)}>Últimas 4 semanas</button>
        <button type="button" className="secondary" disabled={loading || !end} onClick={() => quick(91)}>Últimos 3 meses</button>
      </div>
    </form>
    {loading && <p role="status" className="notice muted">Consultando {subject}…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        {Object.keys(fieldErrors).length === 0 &&
          <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>}
      </div>}
  </>;

  return { report, loading, failed: Boolean(error), controls };
}
