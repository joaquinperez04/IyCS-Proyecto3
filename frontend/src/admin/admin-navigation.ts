/** Pantallas del administrador. Se guardan en la dirección (`#…`) para que recargar no vuelva al inicio. */
export type AdminView = 'home' | 'create-trainer' | 'catalog' | 'trainers' | 'attendance';

const views: readonly AdminView[] = ['create-trainer', 'catalog', 'trainers', 'attendance'];

export function parseAdminView(hash: string): AdminView {
  const value = hash.replace(/^#/, '');
  return views.find(view => view === value) ?? 'home';
}
