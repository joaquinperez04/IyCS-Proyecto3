import { useEffect, useRef, useState } from 'react';
import { endStudentAssignment } from './trainer-assignment.ts';
import type { AssignedStudent } from './assigned-students.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Icon } from '../ui/Icon.tsx';

/** US-019: el entrenador finaliza la vinculación con un alumno y pierde el acceso a sus datos. */
export function EndStudentAssignment({ student, onEnded, onBusyChange }: {
  student: AssignedStudent;
  onEnded: (message: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  const name = student.firstName + ' ' + student.lastName;

  async function confirm() {
    if (operation.current) {
      return;
    }

    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');

    try {
      await endStudentAssignment(student.id, controller.signal);

      if (!controller.signal.aborted) {
        operation.current = null;
        setBusy(false);
        setOpen(false);
        // Liberar la navegación antes de volver al listado de alumnos.
        onBusyChange(false);
        onEnded(`Finalizaste la vinculación con ${name}.`);
      }
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        operation.current = null;
        setBusy(false);
        setError(failure instanceof Error ? failure.message : 'No se pudo finalizar la vinculación.');
      }
    }
  }

  return <>
    <button type="button" className="text-button danger" onClick={() => { setError(''); setOpen(true); }}><Icon name="exit" />Finalizar vinculación</button>
    <Dialog open={open} title="Finalizar vinculación" busy={busy} onClose={() => setOpen(false)}>
      <p>¿Finalizar la vinculación con {name}?</p>
      <p className="muted small">Vas a dejar de ver su plan, sus programas y su progreso. El alumno conserva toda su información.</p>
      {error && <p role="alert" className="notice text-danger">{error}</p>}
      <div className="form-actions">
        <button type="button" className="danger-button" disabled={busy} onClick={confirm}>{busy ? 'Finalizando…' : 'Sí, finalizar'}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </Dialog>
  </>;
}
