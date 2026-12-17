/** Pantallas del administrador. Se guardan en la dirección (`#…`) para que recargar no vuelva al inicio. */
export type AdminView = 'home' | 'create-trainer' | 'catalog' | 'trainers' | 'attendance' | 'student-activity' | 'equipment-usage' | `trainers/${number}`;

const views: readonly AdminView[] = ['create-trainer', 'catalog', 'trainers', 'attendance', 'student-activity', 'equipment-usage'];

export function parseAdminView(hash: string): AdminView {
  const value = hash.replace(/^#/, '');
  const id = trainerIdOf(value);
  return id !== null ? `trainers/${id}` : views.find(view => view === value) ?? 'home';
}

/** US-028: `trainers/5` es la ficha del entrenador 5. */
export function trainerIdOf(view: string): number | null {
  const match = /^trainers\/([1-9]\d{0,9})$/.exec(view);
  return match && Number(match[1]) <= 4_294_967_295 ? Number(match[1]) : null;
}
