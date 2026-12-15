import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStudentRoute, studentHref } from '../src/plans/student-navigation.ts';

test('el recorrido del alumno conserva la rutina propia al volver o recargar', () => {
  for (const hash of ['#home', '#trainers', '#settings', '#my-routine/5', '#my-routine/4294967295', '#my-history', '#my-history/7', '#my-workout/30']) assert.equal(studentHref(parseStudentRoute(hash)), hash);
});

test('US-015: el entrenamiento en curso se retoma desde su dirección', () => {
  assert.deepEqual(parseStudentRoute('#my-workout/30'), { screen: 'workout', workoutId: 30 });
  for (const hash of ['#my-workout', '#my-workout/', '#my-workout/0', '#my-workout/x', '#my-workout/30/1', '#workout/30']) assert.deepEqual(parseStudentRoute(hash), { screen: 'home' }, hash);
});

test('las rutas ajenas al recorrido del alumno o con identificadores inválidos regresan a Inicio', () => {
  for (const hash of ['', '#unknown', '#home/1', '#trainers/', '#settings/1', '#my-routine', '#my-routine/', '#my-routine/0', '#my-routine/-1', '#my-routine/01', '#my-routine/1.5', '#my-routine/NaN', '#my-routine/4294967296', '#my-routine/5/6', '#my-history/', '#my-history/0', '#my-history/x', '#my-history/7/8', '#history/21', '#history/21/7', '#student/21', '#routine/21/51', '#exercise/21/51/71']) assert.deepEqual(parseStudentRoute(hash), { screen: 'home' }, hash);
});

test('el historial propio se abre como listado o como detalle de un programa', () => {
  assert.deepEqual(parseStudentRoute('#my-history'), { screen: 'history' });
  assert.deepEqual(parseStudentRoute('#my-history/7'), { screen: 'history', programId: 7 });
});
