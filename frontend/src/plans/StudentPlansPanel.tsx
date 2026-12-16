import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AssignedStudent } from '../trainers/assigned-students.ts';
import type { TrainerRoute, NavigateTrainer } from '../trainers/trainer-navigation.ts';
import { Icon } from '../ui/Icon.tsx';
import { createTrainingPlan, updateTrainingPlan, deleteTrainingPlan, getTrainingPlans, getTrainingPlanFieldErrors, type TrainingPlan, type TrainingPlanFieldErrors } from './training-plans.ts';
import { TrainingProgramPanel } from './TrainingProgramPanel.tsx';
import { ProgramHistoryPanel } from './ProgramHistoryPanel.tsx';
import { getProgramHistory, getProgramHistoryDetail } from './training-programs.ts';
import { WorkoutHistoryPanel } from '../workouts/WorkoutHistoryPanel.tsx';
import { WorkoutPanel } from '../workouts/WorkoutPanel.tsx';
import { ProgressPanel } from '../workouts/ProgressPanel.tsx';
import { getStudentProgress, getStudentWorkout, getStudentWorkouts } from '../trainers/student-tracking.ts';
import { CompliancePanel } from '../trainers/CompliancePanel.tsx';
import { StudentNotesPanel } from '../trainers/StudentNotesPanel.tsx';

type StudentTab = 'plan' | 'tracking' | 'notes';
const studentTabs: [StudentTab, string][] = [['plan', 'Plan'], ['tracking', 'Seguimiento'], ['notes', 'Notas']];
/** Pestaña elegida por alumno: al volver de una pantalla de seguimiento se mantiene. */
const lastTab = new Map<number, StudentTab>();

export function StudentPlansPanel({ student, route, onNavigate, onBusyChange, headerAction }: {
  student: AssignedStudent;
  route: TrainerRoute;
  onNavigate: NavigateTrainer;
  onBusyChange: (busy: boolean) => void;
  /** Acción adicional en la ficha del alumno (US-019: finalizar la vinculación). */
  headerAction?: ReactNode;
}) {
  const [plans, setPlans] = useState<TrainingPlan[] | null>(null);
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [attempt, setAttempt] = useState(0);
  const [input, setInput] = useState({ name: '', objective: '' });
  const [fieldErrors, setFieldErrors] = useState<TrainingPlanFieldErrors>({});
  const [saving, setSaving] = useState(false),
    [message, setMessage] = useState(''),
    [failed, setFailed] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null),
    [deletingId, setDeletingId] = useState<number | null>(null);
  const opened = useRef('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => {
    operation.current?.abort();
    onBusyChange(false);
  }, [onBusyChange]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    getTrainingPlans(student.id, controller.signal).then(
      value => {
        if (!controller.signal.aborted) {
          setPlans(value);
        }
      },
      error => {
        if (!controller.signal.aborted) {
          setPlans(null);
          setLoadError(error instanceof Error ? error.message : 'No se pudieron consultar los planes.');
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
  }, [student.id, attempt]);
  useEffect(() => {
    const form = route.screen === 'plan-form' || route.screen === 'delete-plan';

    if (!form) {
      opened.current = '';

      return;
    }

    if (plans === null || opened.current === route.screen) {
      return;
    }

    opened.current = route.screen;
    setMessage('');
    setFieldErrors({});
    setFailed(false);

    if (route.screen === 'plan-form') {
      setEditingId(plans[0]?.id ?? null);
      setInput({ name: plans[0]?.name ?? '', objective: plans[0]?.objective ?? '' });
    } else {
      setDeletingId(plans[0]?.id ?? null);
    }
  }, [route.screen, plans]);

  const back = () => onNavigate({ screen: 'student', studentId: student.id });
  const loadHistory = useCallback((signal: AbortSignal) => getProgramHistory(student.id, signal), [student.id]);
  const loadHistoryDetail = useCallback((programId: number, signal: AbortSignal) => getProgramHistoryDetail(student.id, programId, signal), [student.id]);
  const loadWorkouts = useCallback((signal: AbortSignal) => getStudentWorkouts(student.id, signal), [student.id]);
  const loadWorkout = useCallback((workoutId: number, signal: AbortSignal) => getStudentWorkout(student.id, workoutId, signal), [student.id]);
  const loadProgress = useCallback((signal: AbortSignal) => getStudentProgress(student.id, signal), [student.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (operation.current || loading || loadError || plans === null || (editingId === null && plans.length !== 0)) {
      return;
    }

    const errors = getTrainingPlanFieldErrors(input);
    setFieldErrors(errors);
    setMessage('');

    if (Object.keys(errors).length) {
      document.getElementById('plan-' + Object.keys(errors)[0])?.focus();

      return;
    }

    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    onBusyChange(true);
    setFailed(false);

    try {
      const saved = editingId === null ? await createTrainingPlan(student.id, input, controller.signal) : await updateTrainingPlan(student.id, editingId, input, controller.signal);

      if (!controller.signal.aborted) {
        setPlans([saved]);
        setMessage(editingId === null ? 'Plan creado.' : 'Plan actualizado.');
        onBusyChange(false);
        back();
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : 'No se pudo confirmar el guardado del plan.');
      }
    } finally {
      operation.current = null;

      if (!controller.signal.aborted) {
        setSaving(false);
        onBusyChange(false);
        setLoading(true);
        setAttempt(value => value + 1);
      }
    }
  }

  async function remove() {
    if (operation.current || loading || loadError || deletingId === null || plans?.[0]?.id !== deletingId) {
      return;
    }

    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    onBusyChange(true);
    setMessage('');
    setFailed(false);

    try {
      await deleteTrainingPlan(student.id, deletingId, controller.signal);

      if (!controller.signal.aborted) {
        setPlans([]);
        setMessage('Plan eliminado.');
        onBusyChange(false);
        back();
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : 'No se pudo confirmar la eliminación del plan.');
      }
    } finally {
      operation.current = null;

      if (!controller.signal.aborted) {
        setSaving(false);
        onBusyChange(false);
        setLoading(true);
        setAttempt(value => value + 1);
      }
    }
  }

  const plan = plans?.[0],
    form = route.screen === 'plan-form',
    deleting = route.screen === 'delete-plan',
    overview = route.screen === 'student';
  const studentName = student.firstName + ' ' + student.lastName;
  const [tab, setTab] = useState<StudentTab>(() => lastTab.get(student.id) ?? 'plan');
  const planTab = !overview || tab === 'plan';
  const chooseTab = (next: StudentTab) => { lastTab.set(student.id, next); setTab(next); };

  // US-008: entrenamientos realizados y progreso del alumno, en solo lectura. No dependen del plan actual.
  if (route.screen === 'workouts') {
    return route.workoutId === undefined
      ? <WorkoutHistoryPanel
        title="Entrenamientos realizados"
        context={studentName}
        load={loadWorkouts}
        onOpen={workoutId => onNavigate({ screen: 'workouts', studentId: student.id, workoutId })}
        onBack={() => onNavigate({ screen: 'student', studentId: student.id })}
        backLabel={studentName}
      />
      : <WorkoutPanel
        key={route.workoutId}
        workoutId={route.workoutId}
        load={loadWorkout}
        onBack={() => onNavigate({ screen: 'workouts', studentId: student.id })}
        onBusyChange={onBusyChange}
        backLabel="Entrenamientos realizados"
      />;
  }

  if (route.screen === 'progress') {
    return <ProgressPanel
      title="Progreso"
      context={studentName}
      exerciseId={route.exerciseId}
      load={loadProgress}
      onOpen={exerciseId => onNavigate({ screen: 'progress', studentId: student.id, exerciseId })}
      onBack={() => onNavigate(route.exerciseId === undefined ? { screen: 'student', studentId: student.id } : { screen: 'progress', studentId: student.id })}
      backLabel={route.exerciseId === undefined ? studentName : 'Progreso'}
    />;
  }

  if (route.screen === 'compliance') {
    return <CompliancePanel
      studentId={student.id}
      studentName={studentName}
      onOpenStudent={() => undefined}
      onOpenWorkout={workoutId => onNavigate({ screen: 'workouts', studentId: student.id, workoutId })}
      onBack={() => onNavigate({ screen: 'compliance' })}
      backLabel="Cumplimiento"
    />;
  }

  // El historial no depende del plan actual: incluye programas de planes eliminados.
  if (route.screen === 'history') {
    return <ProgramHistoryPanel
      title="Historial de programas"
      context={studentName}
      programId={route.programId}
      loadList={loadHistory}
      loadDetail={loadHistoryDetail}
      onOpen={programId => onNavigate({ screen: 'history', studentId: student.id, programId })}
      onBack={() => onNavigate(route.programId === undefined ? { screen: 'student', studentId: student.id } : { screen: 'history', studentId: student.id })}
      backLabel={route.programId === undefined ? studentName : 'Historial'}
    />;
  }

  return <section aria-busy={saving}>
    {(overview || form || deleting || !plan) &&
      <>
        <button
          type="button"
          className="back"
          disabled={saving}
          onClick={overview || !plan && !form && !deleting ? () => onNavigate({ screen: 'students' }) : back}
        >
          <Icon name="back" />
          {overview || !plan && !form && !deleting ? 'Alumnos' : studentName}
        </button>
        <header className="page-head">
          <div>
            <h1 id="page-title" tabIndex={-1}>{form ? editingId === null ? 'Crear plan' : 'Editar plan' : deleting ? 'Eliminar plan' : studentName}</h1>
            {(form || deleting) && <p className="context">{studentName}</p>}
          </div>
        </header>
        {overview &&
          <nav className="tabs student-tabs" aria-label="Secciones del alumno">
            {studentTabs.map(([value, label]) =>
              <button key={value} type="button" aria-current={tab === value ? 'page' : undefined} onClick={() => chooseTab(value)}>{label}</button>)}
          </nav>}
      </>}
    {loading && plans === null && <p role="status" className="notice muted">Consultando plan…</p>}
    {loadError &&
      <div className="notice">
        <p role="alert" className="text-danger">{loadError}</p>
        <button
          type="button"
          className="secondary"
          disabled={loading || saving}
          onClick={() => setAttempt(value => value + 1)}
        >Reintentar</button>
      </div>}
    {message && (overview || form || deleting) &&
      <p role={failed ? 'alert' : 'status'} className={'notice ' + (failed ? 'text-danger' : 'text-brand')}>{message}</p>}
    {overview && planTab && plan &&
      <div className="plan-summary">
        <p className="section-label">Plan de entrenamiento</p>
        <div className="plan-heading">
          <h2>{plan.name}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Editar plan"
            disabled={loading}
            onClick={() => onNavigate({ screen: 'plan-form', studentId: student.id })}
          >
            <Icon name="edit" />
          </button>
        </div>
        <p className="objective">{plan.objective}</p>
        <details className="plan-options">
          <summary><Icon name="down" />Más opciones del plan</summary>
          <button
            type="button"
            className="text-button danger"
            disabled={loading}
            onClick={() => onNavigate({ screen: 'delete-plan', studentId: student.id })}
          >Eliminar plan</button>
        </details>
      </div>}
    {planTab && !form && !deleting && !loading && plans?.length === 0 &&
      <div className="empty">
        <h2>Sin plan de entrenamiento</h2>
        <p>Creá un plan para organizar el programa y sus rutinas.</p>
        <button
          type="button"
          className="primary"
          onClick={() => onNavigate({ screen: 'plan-form', studentId: student.id })}
        ><Icon name="plus" />Crear plan</button>
      </div>}
    {form && plans !== null &&
      <form onSubmit={submit} noValidate className="edit-form">
        <fieldset disabled={saving || loading || Boolean(loadError)} className="form-fields">
          <legend className="sr-only">Datos del plan</legend>
          {(['name', 'objective'] as const).map(field => <div key={field}>
            <label htmlFor={'plan-' + field}>{field === 'name' ? 'Nombre del plan' : 'Objetivo'}</label>
            {field === 'name'
              ? <input
                id="plan-name"
                name={field}
                value={input.name}
                required
                maxLength={200}
                onChange={event => setInput(value => ({ ...value, name: event.target.value }))}
                className="field"
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'plan-name-error' : undefined}
              />
              :
              <textarea
                id="plan-objective"
                name={field}
                value={input.objective}
                required
                maxLength={5000}
                rows={4}
                onChange={event => setInput(value => ({ ...value, objective: event.target.value }))}
                className="field"
                aria-invalid={Boolean(fieldErrors.objective)}
                aria-describedby={fieldErrors.objective ? 'plan-objective-error' : undefined}
              />}
            {fieldErrors[field] && <p id={'plan-' + field + '-error'} className="field-error">{fieldErrors[field]}</p>}
          </div>)}
        </fieldset>
        {editingId === null && plans.length > 0 &&
          <p role="alert" className="notice text-danger">Ya hay un plan. Volvé al alumno para consultar el resultado antes de guardar otra vez.</p>}
        <div className="form-actions">
          <button type="button" className="secondary" disabled={saving} onClick={back}>Cancelar</button>
          <button
            type="submit"
            className="primary"
            disabled={saving || loading || Boolean(loadError) || editingId === null && plans.length > 0}
          >
            {saving ? 'Guardando…' : 'Guardar plan'}
          </button>
        </div>
      </form>}
    {deleting &&
      <div className="edit-form">
        <h2>¿Eliminar {plan?.name ?? 'este plan'}?</h2>
        <p className="notice muted">Se eliminarán el plan y todos sus programas, incluido el activo, sin finalizarlos. Los programas que llegaron a usarse quedarán en el historial del alumno y podrás asignarle un plan nuevo.</p>
        <div className="form-actions">
          <button type="button" className="secondary" disabled={saving} onClick={back}>Cancelar</button>
          <button
            type="button"
            className="danger-button"
            disabled={saving || loading || Boolean(loadError) || deletingId === null || plan?.id !== deletingId}
            onClick={remove}
          >
            {saving ? 'Eliminando…' : 'Eliminar plan'}
          </button>
        </div>
      </div>}
    {planTab && !form && !deleting && plan &&
      <TrainingProgramPanel
        key={plan.id}
        studentId={student.id}
        studentName={studentName}
        planId={plan.id}
        disabled={loading || saving || Boolean(loadError)}
        route={route}
        onNavigate={onNavigate}
        onSavingChange={onBusyChange}
      />}
    {overview && tab === 'tracking' &&
      <ul className="list" aria-label="Seguimiento del alumno">
        {([
          ['workouts', 'Entrenamientos realizados', 'Lo que registró en cada sesión, con sus comentarios'],
          ['progress', 'Progreso', 'Evolución del peso y las repeticiones por ejercicio'],
          ['compliance', 'Cumplimiento', 'Lo realizado frente a lo prescrito'],
          ['history', 'Historial de programas', 'Programas anteriores, incluso de planes eliminados'],
        ] as const).map(([screen, title, meta]) => <li key={screen}>
          <button type="button" className="routine-row" onClick={() => onNavigate({ screen, studentId: student.id })}>
            <span className="row-copy">
              <span className="row-title">{title}</span>
              <span className="row-meta">{meta}</span>
            </span>
            <Icon name="chevron" />
          </button>
        </li>)}
      </ul>}
    {overview && tab === 'notes' && <StudentNotesPanel studentId={student.id} onBusyChange={onBusyChange} />}
    {overview && headerAction && <div className="danger-zone">{headerAction}</div>}
  </section>;
}
