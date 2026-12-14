import { useEffect, useRef, useState } from 'react';
import { createTrainingRoutine, updateTrainingRoutine, getTrainingRoutines, markTrainingRoutineReady, deleteTrainingRoutine, routineDay, TrainingRoutineError, type TrainingRoutine, type TrainingRoutineInput } from './training-routines.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { TrainingRoutineEditor } from './TrainingRoutineEditor.tsx';
import { RoutineExercisesPanel } from './RoutineExercisesPanel.tsx';
import type { TrainerRoute, NavigateTrainer } from '../trainers/trainer-navigation.ts';
import { Icon } from '../ui/Icon.tsx';

export function TrainingRoutinesPanel({ studentId, studentName, planId, programId, programName, readOnly, disabled, route, onNavigate, onSavingChange }: {
  studentId: number;
  studentName: string;
  planId: number;
  programId: number;
  programName: string;
  /** Programa finalizado: se consultan las rutinas y sus ejercicios sin poder modificarlos. */
  readOnly: boolean;
  disabled: boolean;
  route: TrainerRoute;
  onNavigate: NavigateTrainer;
  onSavingChange: (saving: boolean) => void;
}) {
  const [routines, setRoutines] = useState<TrainingRoutine[] | null>(null);
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false),
    [message, setMessage] = useState(''),
    [uncertain, setUncertain] = useState(false),
    [actionError, setActionError] = useState(''),
    [warning, setWarning] = useState(''),
    [deleting, setDeleting] = useState(false);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => {
    operation.current?.abort();
    onSavingChange(false);
  }, [onSavingChange]);
  useEffect(() => {
    if (route.screen !== 'routine-form') {
      setUncertain(false);
    }

    setActionError('');
    setDeleting(false);
  }, [route.screen, route.routineId]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    getTrainingRoutines(studentId, planId, programId, controller.signal).then(
      value => {
        if (!controller.signal.aborted) {
          setRoutines(value);
        }
      },
      error => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : 'No se pudieron consultar las rutinas.');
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
  }, [studentId, planId, programId, attempt]);

  const selected = routines?.find(routine => routine.id === route.routineId);
  const programRoute = { screen: 'program', studentId, programId } as const;
  const back = () => onNavigate(route.routineId ? { screen: 'routine', studentId, programId, routineId: route.routineId } : programRoute);

  async function save(input: TrainingRoutineInput) {
    if (operation.current || readOnly || disabled || loading || loadError || routines === null || uncertain || route.routineId && !selected) {
      return;
    }

    const controller = new AbortController(),
      id = selected?.id;
    operation.current = controller;
    setSaving(true);
    onSavingChange(true);

    try {
      const saved = id === undefined
        ? await createTrainingRoutine(studentId, planId, programId, input, controller.signal)
        : await updateTrainingRoutine(studentId, planId, programId, id, input, controller.signal);

      if (!controller.signal.aborted) {
        setRoutines(value => id === undefined ? [...(value || []), saved] : (value || []).map(routine => routine.id === id ? saved : routine));
        setMessage(id === undefined ? 'Rutina creada.' : 'Rutina actualizada.');
        onSavingChange(false);
        onNavigate({ screen: 'routine', studentId, programId, routineId: saved.id });
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        setUncertain(error instanceof TrainingRoutineError && (error.status === 0 || error.status >= 500));
      }

      throw error;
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

  /** Marca la rutina como lista o la elimina; ambas acciones recargan el listado, porque eliminar renumera los días. */
  async function act(kind: 'ready' | 'delete') {
    if (!selected || operation.current || readOnly || disabled || loading || loadError) {
      return;
    }

    const controller = new AbortController(),
      id = selected.id;
    operation.current = controller;
    setSaving(true);
    onSavingChange(true);
    setActionError('');
    setWarning('');

    try {
      if (kind === 'ready') {
        const saved = await markTrainingRoutineReady(studentId, planId, programId, id, controller.signal);

        if (!controller.signal.aborted) {
          setRoutines(value => (value || []).map(routine => routine.id === id ? saved : routine));
          setMessage('Rutina marcada como lista.');
        }
      } else {
        await deleteTrainingRoutine(studentId, planId, programId, id, controller.signal);

        if (!controller.signal.aborted) {
          setDeleting(false);
          setMessage('Rutina eliminada. Los días siguientes se renumeraron.');
          onSavingChange(false);
          onNavigate(programRoute);
        }
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        setActionError(error instanceof Error ? error.message : 'No se pudo completar la operación con la rutina.');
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

  const unavailable = disabled || loading || Boolean(loadError),
    overview = route.screen === 'program',
    form = route.screen === 'routine-form' && !readOnly;

  return <section aria-label="Rutinas" aria-busy={loading || saving}>
    {overview &&
      <div className="section-head">
        <h2>Rutinas{routines && <span className="muted small"> · {routines.length}</span>}</h2>
        {!readOnly &&
          <button
            type="button"
            className="primary"
            disabled={unavailable || routines === null}
            onClick={() => {
              setMessage('');
              onNavigate({ screen: 'routine-form', studentId, programId });
            }}
          ><Icon name="plus" />Crear rutina</button>}
      </div>}
    {loading && routines === null && <p role="status" className="notice muted">Consultando rutinas…</p>}
    {loadError &&
      <div className="notice">
        <p role="alert" className="text-danger">{loadError}</p>
        <button
          type="button"
          className="secondary"
          disabled={loading || disabled}
          onClick={() => setAttempt(value => value + 1)}
        >Reintentar</button>
      </div>}
    {overview && message && <p role="status" className="notice text-brand">{message}</p>}
    {overview && !loading && !loadError && routines?.length === 0 && <div className="empty"><p>Todavía no hay rutinas en este programa.</p></div>}
    {overview && routines &&
      <ul aria-label="Rutinas del programa" className="list">
        {routines.map(routine => <li key={routine.id}>
          <button
            type="button"
            className="routine-row"
            disabled={unavailable}
            onClick={() => {
              setMessage('');
              onNavigate({ screen: 'routine', studentId, programId, routineId: routine.id });
            }}
          >
            <span className="row-copy">
              <span className="row-meta">{routineDay(routine)}</span>
              <span className="row-title">{routine.name}</span>
              {routine.description && <span className="row-meta">{routine.description}</span>}
            </span>
            <span className="status-label">{routine.ready ? 'Lista' : 'No lista'}</span>
            <Icon name="chevron" />
          </button>
        </li>)}
      </ul>}
    {form && (!route.routineId || selected) &&
      <>
        <button type="button" className="back" disabled={saving} onClick={back}>
          <Icon name="back" />
          {selected ? selected.name : 'Rutinas'}
        </button>
        <header className="page-head">
          <div>
            <h1 id="page-title" tabIndex={-1}>{selected ? 'Editar rutina' : 'Crear rutina'}</h1>
            {!selected && routines && <p className="context">Se agregará como {routineDay({ position: routines.length + 1 })}.</p>}
            <p className="context">{studentName} · {programName}</p>
          </div>
        </header>
        <TrainingRoutineEditor
          key={selected?.id ?? 'new'}
          routine={selected ?? null}
          saving={saving}
          canSave={!unavailable && routines !== null && !uncertain}
          onSave={save}
          onClose={back}
        />
        {uncertain && <p role="alert" className="notice text-danger">Volvé a las rutinas y revisá el resultado antes de guardar otra vez.</p>}
      </>}
    {!overview && route.routineId && !selected && !loading && !loadError &&
      <div className="empty">
        <h1 id="page-title" tabIndex={-1}>Rutina no disponible</h1>
        <button type="button" className="secondary" onClick={() => onNavigate(programRoute)}>Volver a las rutinas</button>
      </div>}
    {readOnly && route.screen === 'routine-form' && <p role="alert" className="notice text-danger">El programa está finalizado: sus rutinas son de solo lectura.</p>}
    {!overview && !form && selected &&
      <>
        <button type="button" className="back" onClick={() => onNavigate(programRoute)}><Icon name="back" />{programName}</button>
        <header className="page-head">
          <div>
            <h1 id="page-title" tabIndex={-1}>{selected.name}</h1>
            <p className="context">{routineDay(selected)} · {studentName} · {selected.ready ? 'Lista' : 'No lista'}</p>
          </div>
          {!readOnly &&
            <button
              type="button"
              className="icon-button"
              aria-label="Editar rutina"
              disabled={unavailable}
              onClick={() => onNavigate({ screen: 'routine-form', studentId, programId, routineId: selected.id })}
            >
              <Icon name="edit" />
            </button>}
        </header>
        {selected.description && <p className="routine-description">{selected.description}</p>}
        {message && <p role="status" className="notice text-brand">{message}</p>}
        {warning && <p role="alert" className="notice text-danger">{warning}</p>}
        {actionError && !deleting && <p role="alert" className="notice text-danger">{actionError}</p>}
        {!readOnly &&
          <div className="form-actions">
            {!selected.ready &&
              <button type="button" className="primary" disabled={unavailable || saving} onClick={() => act('ready')}>
                {saving ? 'Guardando…' : 'Marcar como lista'}
              </button>}
            <button type="button" className="text-button danger" disabled={unavailable || saving} onClick={() => { setActionError(''); setDeleting(true); }}>Eliminar rutina</button>
          </div>}
        <Dialog open={deleting} title="Eliminar rutina" busy={saving} onClose={() => setDeleting(false)}>
          <p>¿Eliminar {routineDay(selected)} · {selected.name}? Se quitarán sus ejercicios de la planificación (el catálogo no cambia) y los días siguientes se renumerarán.</p>
          {actionError && <p role="alert" className="notice text-danger">{actionError}</p>}
          <div className="form-actions">
            <button type="button" className="secondary" disabled={saving} onClick={() => setDeleting(false)}>Cancelar</button>
            <button type="button" className="danger-button" disabled={saving || unavailable} onClick={() => act('delete')}>{saving ? 'Eliminando…' : 'Eliminar rutina'}</button>
          </div>
        </Dialog>
        <RoutineExercisesPanel
          key={selected.id}
          context={{ studentId, planId, programId, routineId: selected.id }}
          studentName={studentName}
          routineName={selected.name}
          readOnly={readOnly}
          disabled={unavailable || saving}
          onRoutineChanged={notice => {
            setMessage('');
            setWarning(notice ?? '');
            setAttempt(value => value + 1);
          }}
          route={route}
          onNavigate={onNavigate}
          onBusyChange={onSavingChange}
        />
      </>}
  </section>;
}
