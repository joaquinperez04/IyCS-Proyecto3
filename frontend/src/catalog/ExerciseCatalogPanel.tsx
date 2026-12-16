import { useEffect, useRef, useState, type FormEvent } from 'react';
import { searchExercises, type Exercise, type ExerciseFilters, type ExercisePage } from '../plans/routine-exercises.ts';
import {
  CatalogError, deleteExercise, emptyExercise, exerciseFields, getExerciseFieldErrors, saveExercise,
  type ExerciseFieldErrors, type ExerciseInput,
} from './exercise-catalog.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Icon } from '../ui/Icon.tsx';

type Editing = { exercise: Exercise | null } | null;

/** Gestión del catálogo por el administrador: consulta, alta, modificación y baja. */
/** US-018: gestión del catálogo (administrador). Con `readOnly`, US-025: el entrenador lo consulta y ve cómo se hace cada ejercicio. */
export function ExerciseCatalogPanel({ onBusyChange, readOnly = false }: { onBusyChange: (busy: boolean) => void; readOnly?: boolean }) {
  const [filters, setFilters] = useState<ExerciseFilters>({ q: '', bodyPart: '', equipment: '', offset: 0 });
  const [page, setPage] = useState<ExercisePage | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0),
    [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [form, setForm] = useState<ExerciseInput>(emptyExercise);
  const [fieldErrors, setFieldErrors] = useState<ExerciseFieldErrors>({});
  const [formError, setFormError] = useState(''),
    [saving, setSaving] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => onBusyChange(saving), [saving, onBusyChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    // La espera agrupa las pulsaciones antes de consultar el catálogo.
    const timer = setTimeout(() => {
      searchExercises(filters, controller.signal).then(
        value => {
          if (!controller.signal.aborted) {
            setPage(value);
          }
        },
        failure => {
          if (!controller.signal.aborted) {
            setError(failure instanceof Error ? failure.message : 'No se pudo consultar el catálogo.');
          }
        },
      ).finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters, attempt]);

  function open(exercise: Exercise | null) {
    setEditing({ exercise });
    setForm(exercise ? { name: exercise.name, bodyPart: exercise.bodyPart, equipment: exercise.equipment, target: exercise.target, instructions: exercise.instructions } : emptyExercise);
    setFieldErrors({});
    setFormError('');
    setConfirmDelete(false);
    setNotice('');
  }

  function closeDialog() {
    if (!saving) {
      setEditing(null);
    }
  }

  async function run(action: (signal: AbortSignal) => Promise<string>) {
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setFormError('');

    try {
      const message = await action(controller.signal);

      if (!controller.signal.aborted) {
        setEditing(null);
        setNotice(message);
        setAttempt(value => value + 1);
      }
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        setFormError(failure instanceof Error ? failure.message : 'No se pudo guardar el catálogo.');
        setFieldErrors(failure instanceof CatalogError ? failure.fieldErrors : {});

        if (failure instanceof CatalogError && failure.uncertain) {
          setAttempt(value => value + 1);
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setSaving(false);
      }
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const errors = getExerciseFieldErrors(form);
    setFieldErrors(errors);

    if (Object.keys(errors).length || !editing) {
      return;
    }

    const id = editing.exercise?.id;
    void run(async signal => {
      const saved = await saveExercise(form, signal, id);

      return id === undefined ? `Se agregó «${saved.name}» al catálogo.` : `Se guardaron los cambios de «${saved.name}».`;
    });
  }

  function remove() {
    const exercise = editing?.exercise;

    if (!exercise) {
      return;
    }

    void run(async signal => {
      await deleteExercise(exercise.id, signal);

      return `Se eliminó «${exercise.name}» del catálogo.`;
    });
  }

  const unavailable = saving || loading || Boolean(error);

  return <section>
    <header className="page-head">
      <h1 id="page-title" tabIndex={-1}>Catálogo de ejercicios</h1>
      {!readOnly && <button type="button" className="primary" disabled={saving} onClick={() => open(null)}><Icon name="plus" />Nuevo ejercicio</button>}
    </header>
    {notice && <p role="status" className="notice text-brand">{notice}</p>}
    <section aria-label="Catálogo de ejercicios" aria-busy={loading}>
      <label htmlFor="admin-catalog-search">Buscar ejercicio</label>
      <div className="search-field">
        <Icon name="search" />
        <input
          id="admin-catalog-search"
          type="search"
          maxLength={100}
          value={filters.q}
          onChange={event => setFilters(value => ({ ...value, q: event.target.value, offset: 0 }))}
          className="field"
          placeholder="Nombre, músculo o equipamiento"
        />
      </div>
      <details className="filters">
        <summary><Icon name="down" />Filtros{(filters.bodyPart || filters.equipment) && <span className="badge">Activos</span>}</summary>
        <div className="filters-grid">
          {(['bodyPart', 'equipment'] as const).map(field => <div key={field}>
            <label htmlFor={'admin-catalog-' + field}>{field === 'bodyPart' ? 'Grupo muscular' : 'Equipamiento'}</label>
            <select
              id={'admin-catalog-' + field}
              value={filters[field]}
              onChange={event => setFilters(value => ({ ...value, [field]: event.target.value, offset: 0 }))}
              className="field"
            >
              <option value="">Todos</option>
              {(field === 'bodyPart' ? page?.bodyParts : page?.equipment)?.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>)}
        </div>
      </details>
      {loading && <p role="status" className="notice muted">Buscando ejercicios…</p>}
      {error &&
        <div className="notice">
          <p role="alert" className="text-danger">{error}</p>
          <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
        </div>}
      {!loading && !error && page &&
        <p role="status" className="result-count">
          {page.total === 0
            ? 'No se encontraron ejercicios.'
            : page.total + ' ejercicios · ' + (filters.offset + 1) + '–' + (filters.offset + page.items.length)}
        </p>}
      {page &&
        <ul className="list" aria-label="Ejercicios del catálogo">
          {page.items.map(exercise => <li key={exercise.id}>
            <button type="button" className="catalog-row" disabled={unavailable} onClick={() => open(exercise)}>
              <span className="row-copy">
                <span className="row-title">{exercise.name}</span>
                <span className="row-meta">{exercise.bodyPart} · {exercise.target} · {exercise.equipment}</span>
              </span>
              <span className="catalog-add" aria-label={readOnly ? 'Ver cómo se hace' : 'Editar'}><Icon name={readOnly ? 'info' : 'edit'} /></span>
            </button>
          </li>)}
        </ul>}
      {page && page.total > 20 &&
        <nav aria-label="Páginas de ejercicios" className="pagination">
          <button
            type="button"
            className="secondary"
            disabled={unavailable || filters.offset === 0}
            onClick={() => setFilters(value => ({ ...value, offset: Math.max(0, value.offset - 20) }))}
          >Anterior</button>
          <button
            type="button"
            className="secondary"
            disabled={unavailable || filters.offset + page.items.length >= page.total}
            onClick={() => setFilters(value => ({ ...value, offset: value.offset + 20 }))}
          >Siguiente</button>
        </nav>}
    </section>
    <Dialog
      open={editing !== null}
      title={readOnly ? editing?.exercise?.name ?? '' : editing?.exercise ? 'Editar ejercicio' : 'Nuevo ejercicio'}
      busy={saving}
      onClose={closeDialog}
    >
      {readOnly && editing?.exercise ? <>
        <p className="exercise-tags">{[editing.exercise.bodyPart, editing.exercise.target, editing.exercise.equipment].filter(Boolean).join(' · ')}</p>
        <p className="how-to">{editing.exercise.instructions || 'Este ejercicio no tiene instrucciones cargadas.'}</p>
        <div className="form-actions">
          <button type="button" className="primary" onClick={closeDialog}>Cerrar</button>
        </div>
      </> : <>
      <form noValidate onSubmit={submit}>
        <div className="form-fields">
        {exerciseFields.map(field => {
          const id = 'exercise-' + field.name;
          const describedBy = fieldErrors[field.name] ? id + '-error' : undefined;
          const props = {
            id,
            name: field.name,
            className: 'field',
            maxLength: field.limit,
            value: form[field.name],
            disabled: saving,
            'aria-invalid': Boolean(fieldErrors[field.name]),
            'aria-describedby': describedBy,
          };

          return <div key={field.name}>
            <label htmlFor={id}>{field.label}</label>
            {field.name === 'instructions'
              ? <textarea {...props} rows={6} onChange={event => setForm(value => ({ ...value, instructions: event.target.value }))} />
              : <input {...props} type="text" onChange={event => setForm(value => ({ ...value, [field.name]: event.target.value }))} />}
            {fieldErrors[field.name] && <p className="field-error" id={id + '-error'}>{fieldErrors[field.name]}</p>}
          </div>;
        })}
        </div>
        {formError && <p role="alert" className="notice text-danger">{formError}</p>}
        <div className="form-actions">
          <button type="submit" className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" className="secondary" disabled={saving} onClick={closeDialog}>Cancelar</button>
        </div>
      </form>
      {editing?.exercise &&
        <div className="notice">
          {confirmDelete
            ? <>
              <p>¿Eliminar «{editing.exercise.name}» del catálogo? Esta acción no se puede deshacer.</p>
              <div className="form-actions">
                <button type="button" className="danger-button" disabled={saving} onClick={remove}>Sí, eliminar</button>
                <button type="button" className="secondary" disabled={saving} onClick={() => setConfirmDelete(false)}>No</button>
              </div>
            </>
            : <button type="button" className="text-button danger" disabled={saving} onClick={() => setConfirmDelete(true)}>Eliminar ejercicio</button>}
        </div>}
      </>}
    </Dialog>
  </section>;
}
