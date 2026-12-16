import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  createTrainingProgram, updateTrainingProgram, finishTrainingProgram, renewTrainingProgram, copyTrainingProgram, deleteTrainingProgram, getTrainingPrograms,
  getTrainingProgramFieldErrors, parseProgramDate, formatProgramDate, programStatusLabel, TrainingProgramError, localToday, remainingLabel,
  type TrainingProgram, type TrainingProgramFieldErrors,
} from './training-programs.ts';
import { TrainingRoutinesPanel } from './TrainingRoutinesPanel.tsx';
import type { TrainerRoute, NavigateTrainer } from '../trainers/trainer-navigation.ts';
import { Icon } from '../ui/Icon.tsx';
import { Dialog } from '../ui/Dialog.tsx';

type DateFieldName = 'startDate' | 'endDate';

function DateField({ id, field, value, min, error, disabled, onChange }: {
  id: string; field: DateFieldName; value: string; min?: string; error?: string; disabled?: boolean; onChange: (value: string) => void;
}) {
  return <div className="date-field">
    <input
      id={id}
      name={field}
      type="text"
      inputMode="numeric"
      placeholder="dd/mm/aaaa"
      required
      value={value}
      maxLength={10}
      disabled={disabled}
      onChange={event => onChange(event.target.value)}
      onBlur={() => {
        const date = parseProgramDate(value);

        if (date) {
          onChange(formatProgramDate(date));
        }
      }}
      className="field"
      aria-invalid={Boolean(error)}
      aria-describedby={error ? id + '-error' : undefined}
    />
    <span className="date-picker">
      <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 11h18" />
      </svg>
    </span>
    <input
      className="date-calendar"
      type="date"
      value={parseProgramDate(value)}
      min={min || '1000-01-01'}
      max="9999-12-31"
      disabled={disabled}
      aria-label={field === 'startDate' ? 'Elegir fecha de inicio en el calendario' : 'Elegir fecha de fin en el calendario'}
      onChange={event => onChange(formatProgramDate(event.target.value))}
      onClick={event => event.currentTarget.showPicker?.()}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.currentTarget.showPicker?.();
        }
      }}
    />
  </div>;
}

function ProgramDates({ program }: { program: TrainingProgram }) {
  return <>
    <time dateTime={program.startDate}>{formatProgramDate(program.startDate)}</time> — <time dateTime={program.endDate}>{formatProgramDate(program.endDate)}</time>
    {program.finishedOn && <> · Finalizado el <time dateTime={program.finishedOn}>{formatProgramDate(program.finishedOn)}</time></>}
  </>;
}

const labels: Record<'name' | DateFieldName, string> = { name: 'Nombre del programa', startDate: 'Fecha de inicio', endDate: 'Fecha de fin' };

export function TrainingProgramPanel({ studentId, studentName, planId, disabled, route, onNavigate, onSavingChange }: {
  studentId: number;
  studentName: string;
  planId: number;
  disabled: boolean;
  route: TrainerRoute;
  onNavigate: NavigateTrainer;
  onSavingChange: (saving: boolean) => void;
}) {
  const [programs, setPrograms] = useState<TrainingProgram[] | null>(null);
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [attempt, setAttempt] = useState(0);
  const [input, setInput] = useState({ name: '', startDate: '', endDate: '' }),
    [copyRoutines, setCopyRoutines] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<TrainingProgramFieldErrors>({});
  const [saving, setSaving] = useState(false),
    [message, setMessage] = useState(''),
    [warning, setWarning] = useState(''),
    [failed, setFailed] = useState(false),
    [finishing, setFinishing] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const opened = useRef('');
  useEffect(() => () => {
    operation.current?.abort();
    onSavingChange(false);
  }, [onSavingChange]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    getTrainingPrograms(studentId, planId, controller.signal).then(
      value => {
        if (!controller.signal.aborted) {
          setPrograms(value);
        }
      },
      error => {
        if (!controller.signal.aborted) {
          setPrograms(null);
          setLoadError(error instanceof Error ? error.message : 'No se pudieron consultar los programas.');
        }
      },
    ).finally(() => {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    });
    const resume = () => {
      if (document.visibilityState === 'visible') {
        setAttempt(value => value + 1);
      }
    };
    document.addEventListener('visibilitychange', resume);

    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', resume);
    };
  }, [studentId, planId, attempt]);

  const program = route.programId === undefined ? undefined : programs?.find(item => item.id === route.programId);
  const editing = route.screen === 'program-form' && route.programId !== undefined;
  const formKey = route.screen + '/' + (route.programId ?? '');

  // Al abrir un formulario se cargan los datos una sola vez, para no pisar lo que se está escribiendo al recargar.
  useEffect(() => {
    if (!['program-form', 'renew-program', 'copy-program', 'delete-program'].includes(route.screen)) {
      opened.current = '';
      setFinishing(false);

      return;
    }

    if (programs === null || opened.current === formKey) {
      return;
    }

    opened.current = formKey;
    setFieldErrors({});
    setFailed(false);
    setMessage('');
    setWarning('');
    setCopyRoutines(true);
    setInput(route.screen === 'program-form' && program
      ? { name: program.name, startDate: formatProgramDate(program.startDate), endDate: formatProgramDate(program.endDate) }
      : route.screen === 'copy-program' && program ? { name: program.name + ' (copia)', startDate: '', endDate: '' }
      : { name: '', startDate: '', endDate: '' });
  }, [route.screen, formKey, programs, program]);

  const overview = () => onNavigate({ screen: 'student', studentId });
  const detail = (programId: number) => onNavigate({ screen: 'program', studentId, programId });
  const back = () => route.programId !== undefined && program ? detail(program.id) : overview();

  /** Ejecuta una operación de escritura y, al terminar, vuelve a consultar: puede haber activado otro programa. */
  async function run<T>(action: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) {
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    onSavingChange(true);
    setFailed(false);
    setMessage('');
    setWarning('');

    try {
      const result = await action(controller.signal);

      if (!controller.signal.aborted) {
        onSavingChange(false);
        done(result);
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : 'No se pudo confirmar el resultado.');

        if (error instanceof TrainingProgramError && Object.keys(error.fieldErrors).length) {
          setFieldErrors(error.fieldErrors);
        }
      }
    } finally {
      operation.current = null;

      if (!controller.signal.aborted) {
        setSaving(false);
        onSavingChange(false);
        setLoading(true);
        setAttempt(value => value + 1);
      }
    }
  }

  const blocked = operation.current !== null || disabled || loading || Boolean(loadError) || programs === null;

  function submitProgram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (blocked || (editing && (!program || program.status === 'finished'))) {
      return;
    }

    // La fecha de inicio de un programa activo no cambia: se envía la guardada.
    const startDate = editing && program?.status === 'active' ? program.startDate : parseProgramDate(input.startDate);
    const values = { name: input.name, startDate, endDate: parseProgramDate(input.endDate) };
    const errors = getTrainingProgramFieldErrors(values);
    setFieldErrors(errors);
    setMessage('');

    if (Object.keys(errors).length) {
      document.getElementById('program-' + Object.keys(errors)[0])?.focus();

      return;
    }

    if (route.screen === 'copy-program' && program) {
      void run(signal => copyTrainingProgram(studentId, planId, program.id, values, signal), result => {
        setMessage(result.program.status === 'active' ? 'Programa copiado y activado.' : 'Programa copiado. Se activará al llegar su fecha de inicio.');
        if (result.routinesWithoutExercises.length) {
          setWarning('Estas rutinas se copiaron sin ejercicios y todavía no están listas para entrenar: ' + result.routinesWithoutExercises.join(', ') + '.');
        }
        detail(result.program.id);
      });

      return;
    }

    void run(
      signal => editing ? updateTrainingProgram(studentId, planId, program!.id, values, signal) : createTrainingProgram(studentId, planId, values, signal),
      saved => {
        setMessage(editing ? 'Programa actualizado.' : saved.status === 'active' ? 'Programa creado y activado.' : 'Programa creado. Se activará al llegar su fecha de inicio.');
        detail(saved.id);
      },
    );
  }

  function submitRenewal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (blocked || program?.status !== 'active') {
      return;
    }

    const values = { name: input.name, endDate: parseProgramDate(input.endDate), copyRoutines };
    const errors: TrainingProgramFieldErrors = {};

    if ([...values.name.trim()].length < 1 || [...values.name.trim()].length > 200) errors.name = 'Ingresá entre 1 y 200 caracteres.';
    if (!values.endDate) errors.endDate = 'Ingresá una fecha de fin válida.';
    setFieldErrors(errors);
    setMessage('');

    if (Object.keys(errors).length) {
      document.getElementById('program-' + Object.keys(errors)[0])?.focus();

      return;
    }

    void run(signal => renewTrainingProgram(studentId, planId, program.id, values, signal), result => {
      setMessage(`Programa renovado. «${result.previous.name}» quedó finalizado.`);

      if (result.routinesWithoutExercises.length) {
        setWarning('Estas rutinas se copiaron sin ejercicios y todavía no están listas para entrenar: ' + result.routinesWithoutExercises.join(', ') + '.');
      }

      detail(result.program.id);
    });
  }

  function finish() {
    if (blocked || program?.status !== 'active') {
      return;
    }

    void run(signal => finishTrainingProgram(studentId, planId, program.id, signal), () => {
      setFinishing(false);
      setMessage('Programa finalizado. Si otro programa ya estaba en fecha, quedó activo.');
    });
  }

  function remove() {
    if (blocked || !program || program.status === 'finished') {
      return;
    }

    void run(signal => deleteTrainingProgram(studentId, planId, program.id, signal), () => {
      setMessage('Programa eliminado.');
      overview();
    });
  }

  const screen = route.screen;
  const programScreen = ['program', 'routine', 'routine-form', 'catalog', 'exercise'].includes(screen);
  const formScreen = ['program-form', 'renew-program', 'copy-program', 'delete-program'].includes(screen);
  const missing = route.programId !== undefined && programs !== null && !program && !loading;
  const notice = message && <p role={failed ? 'alert' : 'status'} className={'notice ' + (failed ? 'text-danger' : 'text-brand')}>{message}</p>;
  const loadNotice = <>
    {loading && programs === null && <p role="status" className="notice muted">Consultando programas…</p>}
    {loadError &&
      <div className="notice">
        <p role="alert" className="text-danger">{loadError}</p>
        <button type="button" className="secondary" disabled={loading || disabled} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
  </>;

  if (missing && (programScreen || formScreen)) {
    return <section aria-label="Programa de entrenamiento">
      <button type="button" className="back" onClick={overview}><Icon name="back" />{studentName}</button>
      <div className="empty">
        <h1 id="page-title" tabIndex={-1}>Programa no disponible</h1>
        <p>Puede haberse eliminado. Volvé al alumno para ver sus programas.</p>
        <button type="button" className="secondary" onClick={overview}>Volver al alumno</button>
      </div>
    </section>;
  }

  if (screen === 'student') {
    // Lo vigente primero y destacado; los próximos por fecha; los finalizados, del más reciente al más viejo y plegados.
    const active = programs?.find(item => item.status === 'active');
    const upcoming = programs?.filter(item => item.status === 'inactive') ?? [];
    const finished = programs?.filter(item => item.status === 'finished').reverse() ?? [];
    const createButton = (className: string) =>
      <button type="button" className={className} disabled={disabled || loading || programs === null} onClick={() => onNavigate({ screen: 'program-form', studentId })}>
        <Icon name="plus" />Crear programa
      </button>;
    const rows = (items: TrainingProgram[], label: string) =>
      <ul aria-label={label} className="list">
        {items.map(item => <li key={item.id}>
          <button type="button" className="routine-row" disabled={disabled} onClick={() => { setMessage(''); detail(item.id); }}>
            <span className="row-copy">
              <span className="row-title">{item.name}</span>
              <span className="row-meta"><ProgramDates program={item} /></span>
            </span>
            <Icon name="chevron" />
          </button>
        </li>)}
      </ul>;

    return <section aria-label="Programas de entrenamiento" aria-busy={loading || saving}>
      {loadNotice}
      {notice}
      {programs && (active
        ? <button type="button" className="current-program" disabled={disabled} onClick={() => { setMessage(''); detail(active.id); }}>
          <span className="section-label">Programa actual</span>
          <span className="current-program-name">{active.name}</span>
          <span className="row-meta"><ProgramDates program={active} /></span>
          <span className={'current-program-remaining' + (active.endDate < localToday() ? ' late' : '')}>{remainingLabel(active.endDate, localToday())}</span>
          <span className="current-program-open">Ver rutinas <Icon name="chevron" /></span>
        </button>
        : <div className="current-program empty-current">
          <span className="section-label">Programa actual</span>
          <p>No tiene un programa activo{upcoming.length > 0 && ': el próximo empieza el ' + formatProgramDate(upcoming[0].startDate)}.</p>
          {upcoming.length === 0 && createButton('primary')}
        </div>)}
      <div className="section-head">
        <h2>Próximos{upcoming.length > 0 && <span className="muted small"> · {upcoming.length}</span>}</h2>
        {(active || upcoming.length > 0) && createButton('secondary')}
      </div>
      {programs && upcoming.length === 0 && <p className="muted small">No hay programas programados.</p>}
      {upcoming.length > 0 && rows(upcoming, 'Programas próximos')}
      {finished.length > 0 &&
        <details className="finished-programs">
          <summary><Icon name="down" />Finalizados <span className="muted small">· {finished.length}</span></summary>
          {rows(finished, 'Programas finalizados')}
        </details>}
    </section>;
  }

  if (formScreen) {
    const renewing = screen === 'renew-program', deleting = screen === 'delete-program', copying = screen === 'copy-program';
    const title = renewing ? 'Renovar programa' : deleting ? 'Eliminar programa' : copying ? 'Copiar programa' : editing ? 'Editar programa' : 'Crear programa';
    // Las acciones solo se ofrecen en el estado que las admite; si cambió, se informa en lugar del formulario.
    const allowed = !program ? !editing && !renewing && !deleting && !copying
      : renewing ? program.status === 'active' : copying ? program.status !== 'inactive' : program.status !== 'finished';

    return <section aria-label="Programa de entrenamiento" aria-busy={loading || saving}>
      <button type="button" className="back" disabled={saving} onClick={back}><Icon name="back" />{program ? program.name : studentName}</button>
      <header className="page-head">
        <div>
          <h1 id="page-title" tabIndex={-1}>{title}</h1>
          <p className="context">{studentName}{program && ' · ' + programStatusLabel[program.status]}</p>
        </div>
      </header>
      {loadNotice}
      {programs !== null && !allowed &&
        <div className="notice">
          <p role="alert" className="text-danger">
            {copying ? 'Solo se puede copiar un programa activo o finalizado.' : program?.status === 'finished' ? 'El programa está finalizado y es de solo lectura.' : 'Solo se puede renovar el programa activo.'}
          </p>
          <button type="button" className="secondary" onClick={back}>Volver al programa</button>
        </div>}
      {notice}
      {deleting && program && allowed &&
        <div className="edit-form">
          <h2>¿Eliminar {program.name}?</h2>
          <p className="notice muted">
            {program.status === 'active'
              ? 'El programa activo se eliminará sin finalizarse y quedará en el historial del alumno. Si otro programa ya llegó a su fecha de inicio, se activará.'
              : 'El programa se eliminará. Como nunca estuvo activo, no aparecerá en el historial.'}
          </p>
          <div className="form-actions">
            <button type="button" className="secondary" disabled={saving} onClick={back}>Cancelar</button>
            <button type="button" className="danger-button" disabled={saving || blocked} onClick={remove}>{saving ? 'Eliminando…' : 'Eliminar programa'}</button>
          </div>
        </div>}
      {!deleting && programs !== null && allowed &&
        <form onSubmit={renewing ? submitRenewal : submitProgram} noValidate className="edit-form">
          <fieldset disabled={saving || loading || disabled} className="form-fields">
            <legend className="sr-only">Datos del programa</legend>
            {(renewing ? ['name', 'endDate'] as const : ['name', 'startDate', 'endDate'] as const).map(field => {
              const fixedStart = field === 'startDate' && editing && program?.status === 'active';

              return <div key={field}>
                <label htmlFor={'program-' + field}>{labels[field]}</label>
                {field === 'name'
                  ? <input
                    id="program-name"
                    name="name"
                    required
                    value={input.name}
                    maxLength={200}
                    onChange={event => setInput(value => ({ ...value, name: event.target.value }))}
                    className="field"
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'program-name-error' : undefined}
                  />
                  : <DateField
                    id={'program-' + field}
                    field={field}
                    value={input[field]}
                    min={field === 'endDate' ? renewing ? undefined : parseProgramDate(input.startDate) : undefined}
                    error={fieldErrors[field]}
                    disabled={fixedStart}
                    onChange={next => setInput(value => ({ ...value, [field]: next }))}
                  />}
                {fixedStart && <p className="field-hint">La fecha de inicio de un programa activo no se puede modificar.</p>}
                {fieldErrors[field] && <p id={'program-' + field + '-error'} className="field-error">{fieldErrors[field]}</p>}
              </div>;
            })}
            {renewing &&
              <div>
                <label>
                  <input type="checkbox" name="copyRoutines" checked={copyRoutines} onChange={event => setCopyRoutines(event.target.checked)} /> Copiar rutinas
                </label>
                <p className="field-hint">Copia las rutinas del programa actual con sus ejercicios, orden y recomendaciones.</p>
              </div>}
          </fieldset>
          {renewing && <p className="notice muted small">«{program?.name}» se finalizará hoy y el nuevo programa comenzará hoy, ya activo.</p>}
          {copying && <p className="notice muted small">Se copian las rutinas de «{program?.name}» con sus ejercicios, orden y recomendaciones. «{program?.name}» no cambia.</p>}
          {!renewing && !editing && <p className="notice muted small">Se activará al llegar su fecha de inicio, si el plan no tiene otro programa activo.</p>}
          <div className="form-actions">
            <button type="button" className="secondary" disabled={saving} onClick={back}>Cancelar</button>
            <button type="submit" className="primary" disabled={saving || blocked}>
              {saving ? 'Guardando…' : renewing ? 'Renovar programa' : copying ? 'Copiar programa' : 'Guardar programa'}
            </button>
          </div>
        </form>}
    </section>;
  }

  if (!programScreen) {
    return null;
  }

  const readOnly = program?.status === 'finished';

  return <section aria-label="Programa de entrenamiento" aria-busy={loading || saving}>
    {screen === 'program' &&
      <>
        <button type="button" className="back" disabled={saving} onClick={overview}><Icon name="back" />{studentName}</button>
        <header className="page-head">
          <div>
            <h1 id="page-title" tabIndex={-1}>{program?.name ?? 'Programa'}</h1>
            <p className="context">{studentName}</p>
          </div>
          {program && program.status !== 'finished' &&
            <button
              type="button"
              className="icon-button"
              aria-label="Editar programa"
              disabled={blocked || saving}
              onClick={() => onNavigate({ screen: 'program-form', studentId, programId: program.id })}
            ><Icon name="edit" /></button>}
        </header>
        {loadNotice}
        {notice}
        {warning && <p role="alert" className="notice text-danger">{warning}</p>}
        {program &&
          <div className="program-line">
            <div>
              <p className="section-label">Período</p>
              <p><ProgramDates program={program} /></p>
            </div>
            <span className="status-label">{programStatusLabel[program.status]}</span>
          </div>}
        {readOnly && <p className="notice muted">El programa está finalizado: sus rutinas y ejercicios son de solo lectura.</p>}
        {program?.status === 'active' &&
          <div className="form-actions">
            <button type="button" className="secondary" disabled={blocked || saving} onClick={() => setFinishing(true)}>Finalizar</button>
            <button type="button" className="primary" disabled={blocked || saving} onClick={() => onNavigate({ screen: 'renew-program', studentId, programId: program.id })}>Renovar</button>
          </div>}
        {program && program.status !== 'inactive' &&
          <button type="button" className="text-button" disabled={blocked || saving} onClick={() => onNavigate({ screen: 'copy-program', studentId, programId: program.id })}>
            Copiar como programa nuevo
          </button>}
        {program && program.status !== 'finished' &&
          <details className="plan-options">
            <summary><Icon name="down" />Más opciones del programa</summary>
            <button
              type="button"
              className="text-button danger"
              disabled={blocked || saving}
              onClick={() => onNavigate({ screen: 'delete-program', studentId, programId: program.id })}
            >Eliminar programa</button>
          </details>}
        <Dialog open={finishing && program?.status === 'active'} title="Finalizar programa" busy={saving} onClose={() => setFinishing(false)}>
          <p>«{program?.name}» quedará finalizado hoy y será de solo lectura. Si otro programa ya llegó a su fecha de inicio, se activará.</p>
          {failed && message && <p role="alert" className="notice text-danger">{message}</p>}
          <div className="form-actions">
            <button type="button" className="secondary" disabled={saving} onClick={() => setFinishing(false)}>Cancelar</button>
            <button type="button" className="danger-button" disabled={saving || blocked} onClick={finish}>{saving ? 'Finalizando…' : 'Finalizar programa'}</button>
          </div>
        </Dialog>
      </>}
    {screen !== 'program' && loadNotice}
    {program &&
      <TrainingRoutinesPanel
        key={program.id}
        studentId={studentId}
        studentName={studentName}
        planId={planId}
        programId={program.id}
        programName={program.name}
        readOnly={readOnly}
        disabled={disabled || loading || saving || Boolean(loadError)}
        route={route}
        onNavigate={onNavigate}
        onSavingChange={onSavingChange}
      />}
  </section>;
}
