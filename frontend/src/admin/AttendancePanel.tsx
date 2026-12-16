import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import {
  formatMinutes, formatShortDate, formatSlot, getAttendanceFieldErrors, getAttendanceReport, intensity, shiftDays, WEEKDAY_NAMES,
  AttendanceError, type AttendanceFieldErrors, type AttendancePeriod, type AttendanceReport, type HeatMode,
} from './attendance.ts';
import { formatWorkoutDate } from '../workouts/workouts.ts';
import { Icon } from '../ui/Icon.tsx';
import { OccupancyChart } from './OccupancyChart.tsx';

/** US-022 y US-027: asistencia por semana y mapa de calor por día y franja (llegadas u ocupación), para el administrador. */
export function AttendancePanel() {
  const [period, setPeriod] = useState<AttendancePeriod | null>(null);
  const [draft, setDraft] = useState<AttendancePeriod>({ from: '', to: '' });
  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [fieldErrors, setFieldErrors] = useState<AttendanceFieldErrors>({}),
    [attempt, setAttempt] = useState(0),
    [mode, setMode] = useState<HeatMode>('occupancy');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getAttendanceReport(period, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) {
          setReport(value);
          setDraft(value.period);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : 'No se pudo consultar la asistencia.');
          setFieldErrors(failure instanceof AttendanceError ? failure.fieldErrors : {});
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, [period, attempt]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const errors = getAttendanceFieldErrors(draft);
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) setPeriod({ ...draft });
  };
  // Los atajos toman como fin el último día consultado (por defecto, hoy según el servidor).
  const end = report?.period.to;
  const quick = (days: number) => end && setPeriod({ from: shiftDays(end, 1 - days), to: end });

  const maxWeek = Math.max(0, ...(report?.weeks.map(week => week.attendances) ?? []));
  const maxCell = Math.max(0, ...(report?.weekdays.flatMap(day => day[mode]) ?? []));

  return <section aria-label="Asistencia" aria-busy={loading}>
    <header className="page-head">
      <div>
        <h1 id="page-title" tabIndex={-1}>Asistencia</h1>
        <p className="context">Alumnos que iniciaron al menos un entrenamiento, una vez por día</p>
      </div>
    </header>
    <form className="attendance-period" onSubmit={submit} noValidate>
      {(['from', 'to'] as const).map(field => <div key={field}>
        <label htmlFor={'attendance-' + field}>{field === 'from' ? 'Desde' : 'Hasta'}</label>
        <input
          id={'attendance-' + field}
          type="date"
          className="field"
          value={draft[field]}
          disabled={loading}
          aria-invalid={Boolean(fieldErrors[field])}
          aria-describedby={fieldErrors[field] ? 'attendance-' + field + '-error' : undefined}
          onChange={event => setDraft(value => ({ ...value, [field]: event.target.value }))}
        />
        {fieldErrors[field] && <p id={'attendance-' + field + '-error'} className="field-error">{fieldErrors[field]}</p>}
      </div>)}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={loading}>Consultar</button>
        <button type="button" className="secondary" disabled={loading || !end} onClick={() => quick(28)}>Últimas 4 semanas</button>
        <button type="button" className="secondary" disabled={loading || !end} onClick={() => quick(91)}>Últimos 3 meses</button>
      </div>
    </form>
    {loading && <p role="status" className="notice muted">Consultando asistencia…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        {Object.keys(fieldErrors).length === 0 &&
          <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>}
      </div>}
    {!error && report && report.attendances === 0 &&
      <div className="empty">
        <h2>Sin asistencias en el período</h2>
        <p>Ningún alumno inició entrenamientos entre el {formatWorkoutDate(report.period.from)} y el {formatWorkoutDate(report.period.to)}. Probá con otro período.</p>
      </div>}
    {!error && report && report.attendances > 0 &&
      <>
        <dl className="progress-stats">
          <div><dt>Asistencias</dt><dd>{report.attendances}</dd></div>
          <div><dt>Alumnos distintos</dt><dd>{report.students}</dd></div>
          <div><dt>Promedio semanal</dt><dd>{Math.round(report.attendances / report.weeks.length * 10) / 10}</dd></div>
          {report.averageMinutes !== null && <div><dt>Duración promedio</dt><dd>{formatMinutes(report.averageMinutes)}</dd></div>}
        </dl>

        <h2 className="attendance-title">Ocupación por hora</h2>
        <OccupancyChart key={report.period.from + report.period.to} report={report} />

        <h2 className="attendance-title">Por semana</h2>
        <div className="table-scroll">
          <table className="progress-table">
            <caption className="sr-only">Asistencias por semana</caption>
            <thead><tr><th scope="col">Semana</th><th scope="col">Asistencias</th><th scope="col">Alumnos</th><th scope="col"><span className="sr-only">Proporción</span></th></tr></thead>
            <tbody>
              {report.weeks.map(week => <tr key={week.from}>
                <th scope="row">{formatShortDate(week.from)} al {formatShortDate(week.to)}</th>
                <td>{week.attendances}</td>
                <td>{week.students}</td>
                <td className="bar-cell" aria-hidden="true"><span className="bar" style={{ width: intensity(week.attendances, maxWeek) * 100 + '%' }} /></td>
              </tr>)}
            </tbody>
          </table>
        </div>

        <details className="filters attendance-details">
        <summary><Icon name="down" />Ver tabla por día y franja horaria</summary>
        <div className="attendance-heat-head">
          <div className="tabs chart-metrics" role="group" aria-label="Qué se cuenta">
            {([['occupancy', 'Ocupación'], ['slots', 'Llegadas']] as const).map(([value, label]) =>
              <button key={value} type="button" aria-current={mode === value ? 'true' : undefined} onClick={() => setMode(value)}>{label}</button>)}
          </div>
        </div>
        <div className="table-scroll">
          <table className="progress-table heat-table">
            <caption className="sr-only">{mode === 'occupancy'
              ? 'Promedio de alumnos entrenando por día de la semana y franja horaria'
              : 'Llegadas por día de la semana y franja horaria del primer inicio'}</caption>
            <thead>
              <tr>
                <th scope="col">Día</th>
                {report.slots.map(slot => <th key={slot.from} scope="col">{formatSlot(slot)}</th>)}
                {mode === 'slots' && <th scope="col">Total</th>}
              </tr>
            </thead>
            <tbody>
              {report.weekdays.map(day => <tr key={day.weekday}>
                <th scope="row">{WEEKDAY_NAMES[day.weekday - 1]}</th>
                {day[mode].map((count, slot) => <td
                  key={slot}
                  className={'heat-cell' + (intensity(count, maxCell) >= 0.6 ? ' heat-strong' : '')}
                  style={{ '--heat': intensity(count, maxCell) } as CSSProperties}
                >{count ? count.toLocaleString('es-AR') : '·'}</td>)}
                {mode === 'slots' && <td>{day.attendances}</td>}
              </tr>)}
            </tbody>
          </table>
        </div>
        </details>
        <p className="small muted footnote">
          {mode === 'occupancy'
            ? 'Ocupación: cuántos alumnos entrenan en esa franja en un día así, en promedio, según el inicio y el fin de cada entrenamiento.'
            : 'Llegadas: cada alumno cuenta una vez por día, en la franja de su primer inicio.'}{' '}
          Horario del gimnasio: 8 a 22 h. Solo cuentan los entrenamientos finalizados. La asistencia de entrenadores no se registra todavía.
        </p>
      </>}
  </section>;
}
