import { useEffect, useRef, useState } from 'react';
import { disableTrainer, getTrainerAccounts, type TrainerAccount } from './trainer-accounts.ts';
import { Dialog } from '../ui/Dialog.tsx';

/** US-020: el administrador consulta los entrenadores y los da de baja. */
export function TrainerAccountsPanel({ onBusyChange, onCreate, onOpen }: {
  onBusyChange: (busy: boolean) => void;
  onCreate: () => void;
  /** US-028: abre la ficha del entrenador. */
  onOpen: (id: number) => void;
}) {
  const [accounts, setAccounts] = useState<TrainerAccount[] | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0),
    [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<TrainerAccount | null>(null),
    [saving, setSaving] = useState(false),
    [actionError, setActionError] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => onBusyChange(saving), [saving, onBusyChange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getTrainerAccounts(controller.signal).then(
      value => {
        if (!controller.signal.aborted) {
          setAccounts(value);
        }
      },
      failure => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : 'No se pudo consultar el listado.');
        }
      },
    ).finally(() => {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    });

    return () => controller.abort();
  }, [attempt]);

  async function confirm() {
    if (!selected || operation.current) {
      return;
    }

    const trainer = selected;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    setActionError('');

    try {
      const { endedAssignments } = await disableTrainer(trainer.id, controller.signal);

      if (!controller.signal.aborted) {
        setSelected(null);
        setNotice(`Se dio de baja a ${trainer.firstName} ${trainer.lastName}. ` + (endedAssignments === 0
          ? 'No tenía alumnos vinculados.'
          : `Se finalizaron ${endedAssignments} ${endedAssignments === 1 ? 'vinculación' : 'vinculaciones'}; los alumnos conservan su información.`));
      }
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        setActionError(failure instanceof Error ? failure.message : 'No se pudo dar de baja al entrenador.');
      }
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null;
        setSaving(false);
        setAttempt(value => value + 1);
      }
    }
  }

  return <section aria-busy={loading || saving}>
    <header className="page-head">
      <h1 id="page-title" tabIndex={-1}>Entrenadores</h1>
      <button type="button" className="primary" disabled={saving} onClick={onCreate}>Crear entrenador</button>
    </header>
    {notice && <p role="status" className="notice text-brand">{notice}</p>}
    {loading && accounts === null && <p role="status" className="notice muted">Consultando entrenadores…</p>}
    {error &&
      <div className="notice">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="secondary" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
      </div>}
    {accounts?.length === 0 &&
      <div className="empty">
        <h2>Todavía no hay entrenadores</h2>
        <p>Creá la primera cuenta de entrenador.</p>
      </div>}
    {accounts && accounts.length > 0 &&
      <ul className="list" aria-label="Entrenadores">
        {accounts.map(account => <li key={account.id}>
          <div className="routine-row">
            <button type="button" className="row-copy row-open" disabled={saving} onClick={() => onOpen(account.id)}>
              <span className="row-title">{account.firstName} {account.lastName}{account.disabled && <span className="status-label"> Dado de baja</span>}</span>
              <span className="row-meta">
                {account.email}{account.availability ? ' · ' + account.availability : ''}
              </span>
              <span className="row-meta">
                {account.studentCount === 1 ? '1 alumno' : account.studentCount + ' alumnos'}
                {account.studentCount > 0 && ` · ${account.activeStudents} ${account.activeStudents === 1 ? 'activo' : 'activos'}`}
                {account.expiredPrograms > 0 && <span className="student-attention"> · {account.expiredPrograms} {account.expiredPrograms === 1 ? 'programa vencido' : 'programas vencidos'}</span>}
              </span>
            </button>
            {!account.disabled &&
              <button
                type="button"
                className="text-button danger"
                disabled={saving || loading}
                onClick={() => { setActionError(''); setNotice(''); setSelected(account); }}
              >Dar de baja</button>}
          </div>
        </li>)}
      </ul>}
    <Dialog open={selected !== null} title="Dar de baja" busy={saving} onClose={() => setSelected(null)}>
      {selected && <>
        <p>¿Dar de baja a {selected.firstName} {selected.lastName}?</p>
        <p className="muted small">
          No va a poder volver a iniciar sesión ni aparecer en el listado de entrenadores.
          {selected.studentCount > 0 && (selected.studentCount === 1
            ? ' Se va a finalizar su vinculación con 1 alumno, que conserva su plan, programas y rutinas.'
            : ` Se van a finalizar sus vinculaciones con ${selected.studentCount} alumnos, que conservan su plan, programas y rutinas.`)}
        </p>
      </>}
      {actionError && <p role="alert" className="notice text-danger">{actionError}</p>}
      <div className="form-actions">
        <button type="button" className="danger-button" disabled={saving} onClick={confirm}>{saving ? 'Dando de baja…' : 'Sí, dar de baja'}</button>
        <button type="button" className="secondary" disabled={saving} onClick={() => setSelected(null)}>Cancelar</button>
      </div>
    </Dialog>
  </section>;
}
