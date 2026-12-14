export type StudentRoute =
  | { screen: 'home' | 'trainers' | 'settings' }
  | { screen: 'routine'; routineId: number }
  | { screen: 'history'; programId?: number };

const id = (value: string | undefined) => value && /^[1-9]\d*$/.test(value) && Number(value) <= 4_294_967_295 ? Number(value) : undefined;

export function parseStudentRoute(hash: string): StudentRoute {
  const [screen, value, extra] = hash.replace(/^#/, '').split('/');
  if (['home', 'trainers', 'settings'].includes(screen) && value === undefined) return { screen: screen as 'home' | 'trainers' | 'settings' };
  if (screen === 'my-routine' && id(value) && extra === undefined) return { screen: 'routine', routineId: Number(value) };
  if (screen === 'my-history' && value === undefined) return { screen: 'history' };
  if (screen === 'my-history' && id(value) && extra === undefined) return { screen: 'history', programId: Number(value) };
  return { screen: 'home' };
}

export function studentHref(route: StudentRoute): string {
  if (route.screen === 'routine') return '#my-routine/' + route.routineId;
  if (route.screen === 'history') return route.programId === undefined ? '#my-history' : '#my-history/' + route.programId;
  return '#' + route.screen;
}
