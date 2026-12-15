export interface Exercise {
  id: number;
  source: string;
  sourceId: string;
  name: string;
  bodyPart: string;
  equipment: string;
  target: string;
  instructions: string;
}

export type PublicExercise = Omit<Exercise, 'source' | 'sourceId'>;
export interface ExerciseSearch { q: string; bodyPart: string; equipment: string; offset: number; }
export interface ExercisePage { items: PublicExercise[]; total: number; bodyParts: string[]; equipment: string[]; }
export class ExerciseNotFoundError extends Error {
  constructor() { super('El ejercicio ya no está disponible.'); }
}

export function publicExercise({ id, name, bodyPart, equipment, target, instructions }: Exercise): PublicExercise {
  return { id, name, bodyPart, equipment, target, instructions };
}

/** Información general que el administrador mantiene en el catálogo. */
export interface ExerciseInput { name: string; bodyPart: string; equipment: string; target: string; instructions: string; }
export type ExerciseFieldErrors = Partial<Record<keyof ExerciseInput, string>>;

/** Origen de los ejercicios cargados por el administrador; los importados conservan el suyo. */
export const ADMIN_EXERCISE_SOURCE = 'admin';

export class InvalidExerciseError extends Error {
  constructor(readonly fieldErrors: ExerciseFieldErrors) { super('Revisá los datos del ejercicio.'); }
}

export class ExerciseInUseError extends Error {
  constructor() { super('El ejercicio está incluido en rutinas o en entrenamientos registrados y no se puede eliminar.'); }
}

const exerciseLimits: Record<keyof ExerciseInput, number> = { name: 300, bodyPart: 100, equipment: 100, target: 100, instructions: 5000 };

/** Recorta los textos y exige todos los campos, igual que el catálogo importado. */
export function normalizeExerciseInput(input: ExerciseInput): ExerciseInput {
  const normalized = {} as ExerciseInput;
  const fieldErrors: ExerciseFieldErrors = {};
  for (const field of Object.keys(exerciseLimits) as (keyof ExerciseInput)[]) {
    const value = input[field].trim();
    if (!value) fieldErrors[field] = 'Completá este campo.';
    else if ([...value].length > exerciseLimits[field]) fieldErrors[field] = `Ingresá hasta ${exerciseLimits[field]} caracteres.`;
    normalized[field] = value;
  }
  if (Object.keys(fieldErrors).length > 0) throw new InvalidExerciseError(fieldErrors);
  return normalized;
}
