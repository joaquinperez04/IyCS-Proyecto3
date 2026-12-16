import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { NOTE_MAX_LENGTH, deleteStudentNote, getStudentNotes, noteTextError, saveStudentNote, type StudentNote } from './student-notes.ts';

const VISIBLE = 3;
const formatDate = (instant: string) => new Date(instant).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** US-026: notas privadas del entrenador en la ficha del alumno. Solo las ve quien las escribió. */
export function StudentNotesPanel({ studentId, onBusyChange }: { studentId: number; onBusyChange: (busy: boolean) => void }) {
  const [notes, setNotes] = useState<StudentNote[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  /** null: sin formulario; 'new': nota nueva; un id: edición de esa nota. */
  const [editing, setEditing] = useState<'new' | number | null>(null);
  const [draft, setDraft] = useState('');
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => onBusyChange(saving), [saving, onBusyChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    getStudentNotes(studentId, controller.signal)
      .then(value => { if (!controller.signal.aborted) setNotes(value); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setLoadError(failure instanceof Error ? failure.message : 'No se pudieron consultar las notas.'); });

    return () => controller.abort();
  }, [studentId, attempt]);

  useEffect(() => {
    if (menuFor === null) return;
    const outside = (event: PointerEvent) => { if (!(event.target as Element).closest?.('.exercise-menu-wrap')) setMenuFor(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuFor(null); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);

    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuFor]);

  function open(target: 'new' | StudentNote) {
    setMenuFor(null);
    setDeleting(null);
    setError('');
    setEditing(target === 'new' ? 'new' : target.id);
    setDraft(target === 'new' ? '' : target.text);
    requestAnimationFrame(() => document.getElementById('student-note-text')?.focus());
  }

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError('');
    try {
      await action(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'No se pudo completar la operación.');
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = noteTextError(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const id = editing === 'new' ? null : editing;
    void run(async signal => {
      const saved = await saveStudentNote(studentId, id, draft, signal);
      setNotes(current => id === null ? [saved, ...(current ?? [])] : (current ?? []).map(note => note.id === id ? saved : note));
      setEditing(null);
    });
  }

  function remove(id: number) {
    void run(async signal => {
      await deleteStudentNote(studentId, id, signal);
      setNotes(current => (current ?? []).filter(note => note.id !== id));
      setDeleting(null);
    });
  }

  const form = <form className="note-form" onSubmit={submit} noValidate>
    <label htmlFor="student-note-text" className="sr-only">{editing === 'new' ? 'Nueva nota' : 'Editar nota'}</label>
    <textarea
      id="student-note-text"
      className="field"
      rows={3}
      maxLength={NOTE_MAX_LENGTH}
      value={draft}
      disabled={saving}
      placeholder="Por ejemplo: molestia en el hombro derecho, evitar press militar."
      onChange={event => setDraft(event.target.value)}
    />
    <div className="note-form-foot">
      <span className="muted small">{[...draft].length}/{NOTE_MAX_LENGTH}</span>
      <div className="request-actions">
        <button type="button" className="text-button" disabled={saving} onClick={() => { setEditing(null); setError(''); }}>Cancelar</button>
        <button type="submit" className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar nota'}</button>
      </div>
    </div>
  </form>;

  const visible = notes && !showAll ? notes.slice(0, VISIBLE) : notes;

  return <section className="student-notes" aria-labelledby="student-notes-title" aria-busy={saving || notes === null}>
    <div className="section-head">
      <h2 id="student-notes-title">Notas{notes && notes.length > 0 && <span className="muted small"> · {notes.length}</span>}</h2>
      {notes && editing !== 'new' && <button type="button" className="secondary" disabled={saving} onClick={() => open('new')}><Icon name="plus" />Agregar nota</button>}
    </div>
    <p className="muted small">Privadas: solo vos las ves, el alumno no.</p>
    {loadError &&
      <div className="notice">
        <p role="alert" className="text-danger">{loadError}</p>
        <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
    {error && <p role="alert" className="notice text-danger">{error}</p>}
    {editing === 'new' && form}
    {notes && notes.length === 0 && editing !== 'new' && <p className="notice muted">Todavía no hay notas sobre este alumno.</p>}
    {visible && visible.length > 0 &&
      <ul className="note-list" aria-label="Notas del alumno">
        {visible.map(note => <li key={note.id} className="note">
          {editing === note.id ? form : <>
            <div className="note-head">
              <span className="muted small">{formatDate(note.createdAt)}{note.updatedAt && ' · editada'}</span>
              <div className="exercise-menu-wrap">
                <button
                  type="button"
                  className="icon-button ghost"
                  aria-label="Opciones de la nota"
                  aria-expanded={menuFor === note.id}
                  disabled={saving}
                  onClick={() => setMenuFor(current => current === note.id ? null : note.id)}
                ><Icon name="more" /></button>
                {menuFor === note.id &&
                  <div className="account-menu">
                    <button type="button" onClick={() => open(note)}><Icon name="edit" />Editar</button>
                    <button type="button" className="danger" onClick={() => { setMenuFor(null); setEditing(null); setDeleting(note.id); }}><Icon name="exit" />Eliminar</button>
                  </div>}
              </div>
            </div>
            <p className="note-text">{note.text}</p>
            {deleting === note.id &&
              <div className="note-confirm">
                <p>¿Eliminar esta nota? No se puede deshacer.</p>
                <div className="request-actions">
                  <button type="button" className="text-button" disabled={saving} onClick={() => setDeleting(null)}>No</button>
                  <button type="button" className="danger-button" disabled={saving} onClick={() => remove(note.id)}>{saving ? 'Eliminando…' : 'Sí, eliminar'}</button>
                </div>
              </div>}
          </>}
        </li>)}
      </ul>}
    {notes && notes.length > VISIBLE &&
      <button type="button" className="text-button" onClick={() => setShowAll(value => !value)}>
        {showAll ? 'Ver menos' : `Ver todas (${notes.length})`}
      </button>}
  </section>;
}
