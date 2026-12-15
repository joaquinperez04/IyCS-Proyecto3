import { isRecordWithKeys } from '../validation.ts';
import { getJson, invalid, isId, trackingRequest } from './student-tracking.ts';

/** US-021: períodos que puede elegir el entrenador, en días hasta hoy inclusive. */
export const COMPLIANCE_PERIODS = [7, 30, 90] as const;
export type CompliancePeriod = typeof COMPLIANCE_PERIODS[number];

export interface CompliancePeriodRange { days: CompliancePeriod; from: string; to: string }

export interface StudentComplianceSummary {
  studentId: number;
  firstName: string;
  lastName: string;
  compliance: number | null;
  workouts: number;
}

export interface ComplianceSummary {
  period: CompliancePeriodRange;
  students: StudentComplianceSummary[];
}

export interface ExerciseCompliance { position: number; exerciseName: string; prescribedSets: number; compliance: number }

export interface WorkoutCompliance {
  workoutId: number;
  workoutDate: string;
  routineName: string;
  status: 'completed' | 'abandoned';
  prescribedSets: number;
  compliance: number;
  exercises: ExerciseCompliance[];
}

export interface StudentCompliance {
  period: CompliancePeriodRange;
  compliance: number | null;
  workouts: WorkoutCompliance[];
}

const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isPercent = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
const isTotal = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function isPeriod(value: unknown, days: CompliancePeriod): value is CompliancePeriodRange {
  return isRecordWithKeys(value, ['days', 'from', 'to']) && value.days === days && isDate(value.from) && isDate(value.to) && value.from <= value.to;
}

function isStudentSummary(value: unknown): value is StudentComplianceSummary {
  return isRecordWithKeys(value, ['studentId', 'firstName', 'lastName', 'compliance', 'workouts']) &&
    isId(value.studentId) && typeof value.firstName === 'string' && typeof value.lastName === 'string' &&
    (value.compliance === null ? value.workouts === 0 : isPercent(value.compliance) && isTotal(value.workouts) && value.workouts > 0);
}

function isExercise(value: unknown): value is ExerciseCompliance {
  return isRecordWithKeys(value, ['position', 'exerciseName', 'prescribedSets', 'compliance']) &&
    isId(value.position) && typeof value.exerciseName === 'string' && isId(value.prescribedSets) && isPercent(value.compliance);
}

function isWorkout(value: unknown): value is WorkoutCompliance {
  return isRecordWithKeys(value, ['workoutId', 'workoutDate', 'routineName', 'status', 'prescribedSets', 'compliance', 'exercises']) &&
    isId(value.workoutId) && isDate(value.workoutDate) && typeof value.routineName === 'string' &&
    (value.status === 'completed' || value.status === 'abandoned') && isId(value.prescribedSets) && isPercent(value.compliance) &&
    Array.isArray(value.exercises) && value.exercises.length > 0 && value.exercises.every(isExercise);
}

export function isCompliancePeriod(value: unknown): value is CompliancePeriod {
  return (COMPLIANCE_PERIODS as readonly unknown[]).includes(value);
}

/** Cumplimiento de todos los alumnos vinculados en el período. */
export async function getComplianceSummary(days: CompliancePeriod, signal: AbortSignal): Promise<ComplianceSummary> {
  const value = await getJson('me/compliance?days=' + days, signal);
  if (!isRecordWithKeys(value, ['period', 'students']) || !isPeriod(value.period, days) ||
    !Array.isArray(value.students) || !value.students.every(isStudentSummary)) invalid();
  return value as unknown as ComplianceSummary;
}

/** Cumplimiento de un alumno vinculado, por entrenamiento y ejercicio. */
export async function getStudentCompliance(studentId: number, days: CompliancePeriod, signal: AbortSignal): Promise<StudentCompliance> {
  const value = await trackingRequest(studentId, 'workouts/compliance?days=' + days, signal);
  if (!isRecordWithKeys(value, ['period', 'compliance', 'workouts']) || !isPeriod(value.period, days) ||
    !(value.compliance === null || isPercent(value.compliance)) || !Array.isArray(value.workouts) || !value.workouts.every(isWorkout) ||
    (value.compliance === null) !== (value.workouts.length === 0)) invalid();
  return value as unknown as StudentCompliance;
}

export function formatCompliance(value: number | null): string {
  return value === null ? 'Sin entrenamientos' : value + ' %';
}

/** Nivel para destacar visualmente: alto desde 80 %, medio desde 50 %. */
export function complianceLevel(value: number | null): 'high' | 'medium' | 'low' | 'none' {
  return value === null ? 'none' : value >= 80 ? 'high' : value >= 50 ? 'medium' : 'low';
}

/** Ordena de menor a mayor cumplimiento para mostrar primero a quien necesita atención; sin entrenamientos, al principio. */
export function sortByAttention(students: StudentComplianceSummary[]): StudentComplianceSummary[] {
  return [...students].sort((a, b) => (a.compliance ?? -1) - (b.compliance ?? -1) ||
    (a.lastName + ' ' + a.firstName).localeCompare(b.lastName + ' ' + b.firstName, 'es'));
}
