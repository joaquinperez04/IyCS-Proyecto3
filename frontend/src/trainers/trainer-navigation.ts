import type { Exercise } from '../plans/routine-exercises.ts';

export type TrainerScreen = 'home' | 'settings' | 'students' | 'requests' | 'student' | 'plan-form' | 'delete-plan' | 'history' | 'program' | 'program-form' |
  'renew-program' | 'copy-program' | 'delete-program' | 'routine' | 'routine-form' | 'catalog' | 'exercise' | 'workouts' | 'progress' | 'compliance' | 'exercises';
export interface TrainerRoute { screen: TrainerScreen; studentId?: number; programId?: number; routineId?: number; entryId?: number; exerciseId?: number; workoutId?: number }
export type NavigateTrainer = (route: TrainerRoute, exercise?: Exercise) => void;

const id = (value: string | undefined) => value && /^[1-9]\d*$/.test(value) && Number(value) <= 4294967295 ? Number(value) : undefined;

export function parseTrainerRoute(hash: string): TrainerRoute {
  const [screen, student, program, routine, entry, exercise, extra] = hash.replace(/^#/, '').split('/');
  const studentId = id(student), programId = id(program), routineId = id(routine), entryId = id(entry), exerciseId = id(exercise);
  // US-025: «exercises» es el catálogo de consulta; «catalog» es elegir un ejercicio para una rutina.
  if (['home', 'settings', 'students', 'requests', 'exercises'].includes(screen) && student === undefined) return { screen: screen as TrainerScreen };
  if (['student', 'plan-form', 'delete-plan'].includes(screen) && studentId && program === undefined) return { screen: screen as TrainerScreen, studentId };
  // El historial y el formulario de programa admiten el programa como opcional: listado o detalle, creación o edición.
  if (['history', 'program-form'].includes(screen) && studentId && routine === undefined && (program === undefined || programId)) {
    return { screen: screen as TrainerScreen, studentId, ...(programId ? { programId } : {}) };
  }
  if (['program', 'renew-program', 'copy-program', 'delete-program'].includes(screen) && studentId && programId && routine === undefined) return { screen: screen as TrainerScreen, studentId, programId };
  if (screen === 'routine-form' && studentId && programId && entry === undefined && (routine === undefined || routineId)) {
    return { screen, studentId, programId, ...(routineId ? { routineId } : {}) };
  }
  if (['routine', 'catalog'].includes(screen) && studentId && programId && routineId && entry === undefined) return { screen: screen as TrainerScreen, studentId, programId, routineId };
  if (screen === 'exercise' && studentId && programId && routineId && extra === undefined) {
    if (entryId && exercise === undefined) return { screen, studentId, programId, routineId, entryId };
    if (entry === '' && exerciseId) return { screen, studentId, programId, routineId, exerciseId };
  }
  // US-008: entrenamientos realizados (listado o detalle) y progreso (listado o evolución de un ejercicio).
  if (screen === 'workouts' && studentId && routine === undefined && (program === undefined || programId)) {
    return { screen, studentId, ...(programId ? { workoutId: programId } : {}) };
  }
  if (screen === 'progress' && studentId && routine === undefined && (program === undefined || programId)) {
    return { screen, studentId, ...(programId ? { exerciseId: programId } : {}) };
  }
  // US-021: cumplimiento de todos los alumnos o de uno.
  if (screen === 'compliance' && program === undefined && (student === undefined || studentId)) return { screen, ...(studentId ? { studentId } : {}) };
  return { screen: 'students' };
}

export function trainerHref(route: TrainerRoute): string {
  if (route.screen === 'workouts' || route.screen === 'progress') {
    const detail = route.screen === 'workouts' ? route.workoutId : route.exerciseId;
    return `#${route.screen}/${route.studentId}` + (detail === undefined ? '' : '/' + detail);
  }
  let hash = '#' + route.screen;
  if (route.studentId !== undefined) hash += '/' + route.studentId;
  if (route.programId !== undefined) hash += '/' + route.programId;
  if (route.routineId !== undefined) hash += '/' + route.routineId;
  if (route.screen === 'exercise') hash += route.entryId !== undefined ? '/' + route.entryId : '//' + route.exerciseId;
  return hash;
}

export function isTrainerForm(route: TrainerRoute) {
  return ['plan-form', 'delete-plan', 'program-form', 'renew-program', 'copy-program', 'delete-program', 'routine-form'].includes(route.screen);
}
