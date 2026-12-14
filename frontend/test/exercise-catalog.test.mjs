import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteExercise, getExerciseFieldErrors, saveExercise } from '../src/catalog/exercise-catalog.ts';

const input = { name: 'Press militar', bodyPart: 'shoulders', equipment: 'barbell', target: 'delts', instructions: 'Empujar la barra.' };
const saved = { id: 7, ...input };

test('US-018: valida campos obligatorios y límites sin consultar al servidor', async t => {
  assert.deepEqual(getExerciseFieldErrors(input), {});
  for (const field of Object.keys(input)) assert.ok(getExerciseFieldErrors({ ...input, [field]: '   ' })[field]);
  assert.ok(getExerciseFieldErrors({ ...input, name: 'x'.repeat(301) }).name);
  assert.ok(getExerciseFieldErrors({ ...input, instructions: 'x'.repeat(5001) }).instructions);
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No debe consultar'); });
  await assert.rejects(saveExercise({ ...input, name: '' }, t.signal), error => Boolean(error.fieldErrors.name));
  await assert.rejects(saveExercise(input, t.signal, 0));
  await assert.rejects(deleteExercise(-1, t.signal));
  assert.equal(mock.mock.callCount(), 0);
});

test('US-018: crea con POST y modifica con PUT enviando los textos recortados', async t => {
  let mock = t.mock.method(globalThis, 'fetch', async () => Response.json(saved, { status: 201 }));
  assert.deepEqual(await saveExercise({ ...input, name: '  Press militar ' }, t.signal), saved);
  let [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:3000/users/exercises');
  assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'include');
  assert.deepEqual(JSON.parse(options.body), input);
  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(saved));
  assert.deepEqual(await saveExercise(input, t.signal, 7), saved);
  [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:3000/users/exercises/7');
  assert.equal(options.method, 'PUT');
});

test('US-018: una respuesta que no coincide con lo guardado no se da por confirmada', async t => {
  for (const response of [{ ...saved, name: 'Otro' }, { ...saved, id: 8 }, { ...saved, source: 'admin' }, null]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(response));
    await assert.rejects(saveExercise(input, t.signal, 7), error => error.uncertain);
  }
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('red'); });
  await assert.rejects(saveExercise(input, t.signal), error => error.uncertain);
});

test('US-018: informa errores de campo, permisos y ejercicios usados en rutinas', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Revisá', fieldErrors: { bodyPart: 'Completá este campo.', extra: 'x' } }, { status: 400 }));
  await assert.rejects(saveExercise(input, t.signal), error => error.status === 400 && error.fieldErrors.bodyPart === 'Completá este campo.' && !('extra' in error.fieldErrors));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'x' }, { status: 403 }));
  await assert.rejects(saveExercise(input, t.signal), /permiso/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'x' }, { status: 409 }));
  await assert.rejects(deleteExercise(7, t.signal), /rutinas/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'x' }, { status: 404 }));
  await assert.rejects(deleteExercise(7, t.signal), /ya no está disponible/);
});

test('US-018: eliminar usa DELETE y solo confirma con 204', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  await deleteExercise(7, t.signal);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/exercises/7');
  assert.equal(mock.mock.calls[0].arguments[1].method, 'DELETE');
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(deleteExercise(7, t.signal), error => error.uncertain);
});
