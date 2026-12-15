export type StudentRoute =
  | { screen: 'home' | 'trainers' | 'settings' }
  | { screen: 'routine'; routineId: number }
  | { screen: 'history'; programId?: number }
  | { screen: 'workout'; workoutId: number }
  | { screen: 'workouts'; workoutId?: number }
  | { screen: 'progress'; exerciseId?: number };

const id = (value: string | undefined) => value && /^[1-9]\d*$/.test(value) && Number(value) <= 4_294_967_295 ? Number(value) : undefined;

export function parseStudentRoute(hash: string): StudentRoute {
  const [screen, value, extra] = hash.replace(/^#/, '').split('/');
  if (['home', 'trainers', 'settings'].includes(screen) && value === undefined) return { screen: screen as 'home' | 'trainers' | 'settings' };
  if (screen === 'my-routine' && id(value) && extra === undefined) return { screen: 'routine', routineId: Number(value) };
  if (screen === 'my-history' && value === undefined) return { screen: 'history' };
  if (screen === 'my-history' && id(value) && extra === undefined) return { screen: 'history', programId: Number(value) };
  // US-015: el entrenamiento se retoma desde su dirección aunque se recargue la página.
  if (screen === 'my-workout' && id(value) && extra === undefined) return { screen: 'workout', workoutId: Number(value) };
  // US-016: historial de entrenamientos, como listado o detalle de uno cerrado.
  if (screen === 'my-workouts' && value === undefined) return { screen: 'workouts' };
  if (screen === 'my-workouts' && id(value) && extra === undefined) return { screen: 'workouts', workoutId: Number(value) };
  // US-017: progreso, como listado de ejercicios o evolución de uno.
  if (screen === 'my-progress' && value === undefined) return { screen: 'progress' };
  if (screen === 'my-progress' && id(value) && extra === undefined) return { screen: 'progress', exerciseId: Number(value) };
  return { screen: 'home' };
}

export function studentHref(route: StudentRoute): string {
  if (route.screen === 'routine') return '#my-routine/' + route.routineId;
  if (route.screen === 'history') return route.programId === undefined ? '#my-history' : '#my-history/' + route.programId;
  if (route.screen === 'workout') return '#my-workout/' + route.workoutId;
  if (route.screen === 'workouts') return route.workoutId === undefined ? '#my-workouts' : '#my-workouts/' + route.workoutId;
  if (route.screen === 'progress') return route.exerciseId === undefined ? '#my-progress' : '#my-progress/' + route.exerciseId;
  return '#' + route.screen;
}
