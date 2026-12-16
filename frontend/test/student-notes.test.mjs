import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteStudentNote, getStudentNotes, isStudentNote, noteTextError, saveStudentNote } from '../src/trainers/student-notes.ts';

const note = { id: 5, text: 'Lesión de hombro', createdAt: '2026-12-15T15:00:00.000Z', updatedAt: null };

test('US-026: valida el texto y las notas recibidas', () => {
  assert.equal(noteTextError('  hola '), '');
  assert.match(noteTextError('   '), /Escribí/);
  assert.match(noteTextError('a'.repeat(1001)), /hasta 1000/);
  assert.equal(noteTextError('💪'.repeat(1000)), '');
  assert.equal(isStudentNote(note), true);
  for (const bad of [{ ...note, id: 0 }, { ...note, text: 1 }, { ...note, updatedAt: 'ayer' }, { ...note, trainerId: 1 }]) assert.equal(isStudentNote(bad), false);
});

test('US-026: consulta, crea, edita y elimina usando la ruta del alumno', async t => {
  let mock = t.mock.method(globalThis, 'fetch', async () => Response.json([note]));
  assert.deepEqual(await getStudentNotes(3, t.signal), [note]);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/students/3/notes');

  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(note, { status: 201 }));
  assert.deepEqual(await saveStudentNote(3, null, ' Lesión de hombro ', t.signal), note);
  assert.equal(mock.mock.calls[0].arguments[1].method, 'POST');
  assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body), { text: ' Lesión de hombro ' });

  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(note));
  await saveStudentNote(3, 5, 'Lesión de hombro', t.signal);
  assert.ok(mock.mock.calls[0].arguments[0].endsWith('/students/3/notes/5')); assert.equal(mock.mock.calls[0].arguments[1].method, 'PUT');
  await assert.rejects(saveStudentNote(3, 6, 'Lesión de hombro', t.signal), /no es válida/);
  await assert.rejects(saveStudentNote(3, 5, 'Otro texto', t.signal), /no es válida/);
  await assert.rejects(saveStudentNote(3, 5, ' ', t.signal), /Revisá/);

  mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  assert.equal(await deleteStudentNote(3, 5, t.signal), undefined);
  assert.equal(mock.mock.calls[0].arguments[1].method, 'DELETE');
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getStudentNotes(3, t.signal), /Solo el entrenador vinculado/);
});
