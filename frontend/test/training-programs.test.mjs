import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createTrainingProgram, updateTrainingProgram, finishTrainingProgram, renewTrainingProgram, copyTrainingProgram, deleteTrainingProgram, getTrainingPrograms,
  getProgramHistory, getProgramHistoryDetail, getTrainingProgramFieldErrors, parseProgramDate, formatProgramDate, programStatusLabel, historyLabel,
} from '../src/plans/training-programs.ts';

const input = { name: 'Programa 1', startDate: '2026-05-11', endDate: '2026-06-05' };
const saved = { id: 4, planId: 2, ...input, status: 'inactive', finishedOn: null };
const active = { ...saved, status: 'active' };
const finished = { ...saved, status: 'finished', finishedOn: '2026-05-20' };
const exercise = { id: 6, name: 'Press', bodyPart: 'chest', equipment: 'barbell', target: 'pectorals', instructions: 'Instrucciones' };
const entry = { id: 7, routineId: 5, exerciseId: 6, setCount: 3, measurementType: 'repetitions', recommendedRepetitions: 8, recommendedDurationSeconds: null, recommendedWeightKg: 20.5, restSeconds: 60, recommendedRir: 2, exercise };
const historyEntry = { ...finished, planName: 'Plan anterior', deleted: false };

test('las fechas del formulario se interpretan como día, mes y año sin depender del idioma del navegador', () => {
  for (const [text, iso] of [['27/10/2026', '2026-10-27'], ['05/11/2026', '2026-11-05'], [' 29/02/2024 ', '2024-02-29'], ['27102026', '2026-10-27'], ['01/01/1000', '1000-01-01'], ['31/12/9999', '9999-12-31']]) {
    assert.equal(parseProgramDate(text), iso);
    assert.equal(parseProgramDate(formatProgramDate(iso)), iso);
  }
  assert.equal(formatProgramDate('2026-10-27'), '27/10/2026');
  for (const value of ['', '10/27/2026', '29/02/2026', '31/04/2026', '00/10/2026', '27/00/2026', '27/13/2026', '27/10/0000', '2026-10-27', '27/10/26', '27/10/2026extra', '2710202']) assert.equal(parseProgramDate(value), '');
  for (const value of ['', '2026-02-29', '2026-04-31', '27/10/2026']) assert.equal(formatProgramDate(value), '');
  assert.equal(getTrainingProgramFieldErrors({ ...input, startDate: parseProgramDate('05/11/2026'), endDate: parseProgramDate('04/11/2026') }).endDate, 'La fecha de fin no puede ser anterior a la de inicio.');
});

test('los estados se muestran como Inactivo, Activo y Finalizado, y el historial distingue los eliminados', () => {
  assert.deepEqual(programStatusLabel, { inactive: 'Inactivo', active: 'Activo', finished: 'Finalizado' });
  assert.equal(historyLabel(historyEntry), 'Finalizado');
  assert.equal(historyLabel({ ...historyEntry, deleted: true }), 'Eliminado');
  assert.equal(historyLabel({ ...active, planName: 'Plan', deleted: true }), 'Eliminado');
});

test('valida nombre, calendario y orden de fechas antes de enviar, sin imponer duración', async (t) => {
  for (const [startDate, endDate] of [['2024-02-29', '2024-02-29'], ['1000-01-01', '9999-12-31']]) assert.deepEqual(getTrainingProgramFieldErrors({ ...input, startDate, endDate }), {});
  for (const [field, value] of [['name', ' '], ['name', 'x'.repeat(201)], ['startDate', '2026-02-29'], ['startDate', '11/05/2026'], ['endDate', ''], ['endDate', '2026-05-10']]) assert.ok(getTrainingProgramFieldErrors({ ...input, [field]: value })[field]);
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No debería enviar'); });
  await assert.rejects(createTrainingProgram(1, 2, { ...input, endDate: '' }, t.signal), /Revisá los datos/);
  await assert.rejects(updateTrainingProgram(1, 2, 4, { ...input, name: ' ' }, t.signal), /Revisá los datos/);
  await assert.rejects(renewTrainingProgram(1, 2, 4, { name: 'R', endDate: '31/12/2026', copyRoutines: true }, t.signal), /Revisá los datos/);
  for (const [studentId, planId] of [[0, 2], [1, -1], [1, 4294967296]]) await assert.rejects(getTrainingPrograms(studentId, planId, t.signal), /válidos/);
  await assert.rejects(deleteTrainingProgram(1, 2, 0, t.signal), /válidos/);
  await assert.rejects(getProgramHistoryDetail(1, 1.5, t.signal), /válidos/);
  assert.equal(mock.mock.callCount(), 0);
});

test('consulta todos los programas del plan, con un solo activo como máximo', async (t) => {
  const list = [finished, { ...active, id: 5 }, { ...saved, id: 6 }];
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(list));
  assert.deepEqual(await getTrainingPrograms(1, 2, t.signal), list);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:3000/users/students/1/plans/2/programs');
  assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'include');
  t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  assert.deepEqual(await getTrainingPrograms(1, 2, t.signal), []);
  for (const body of [[active, { ...active, id: 5 }], [saved, saved]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    await assert.rejects(getTrainingPrograms(1, 2, t.signal), /no es válida/);
  }
});

test('crear y editar envían únicamente nombre y fechas y confirman los datos guardados', async (t) => {
  let mock = t.mock.method(globalThis, 'fetch', async () => Response.json(saved, { status: 201 }));
  assert.deepEqual(await createTrainingProgram(1, 2, { ...input, name: ' Programa 1 ', planId: 99, status: 'active' }, t.signal), saved);
  let [url, options] = mock.mock.calls[0].arguments;
  assert.ok(url.endsWith('/1/plans/2/programs')); assert.equal(options.method, 'POST');
  assert.deepEqual(JSON.parse(options.body), { ...input, name: ' Programa 1 ' });
  t.mock.method(globalThis, 'fetch', async () => Response.json(active, { status: 201 }));
  assert.equal((await createTrainingProgram(1, 2, input, t.signal)).status, 'active');
  for (const body of [{ ...saved, planId: 3 }, { ...saved, name: 'Otro' }, { ...saved, startDate: '2026-05-12' }, finished]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body, { status: 201 }));
    await assert.rejects(createTrainingProgram(1, 2, input, t.signal), /no es válida/);
  }
  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(active));
  assert.deepEqual(await updateTrainingProgram(1, 2, 4, input, t.signal), active);
  [url, options] = mock.mock.calls[0].arguments;
  assert.ok(url.endsWith('/1/plans/2/programs/4')); assert.equal(options.method, 'PUT');
  assert.deepEqual(JSON.parse(options.body), input);
  for (const body of [{ ...active, id: 5 }, { ...active, endDate: '2026-06-06' }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    await assert.rejects(updateTrainingProgram(1, 2, 4, input, t.signal), /no es válida/);
  }
});

test('finalizar, renovar y eliminar usan sus rutas y confirman el estado resultante', async (t) => {
  let mock = t.mock.method(globalThis, 'fetch', async () => Response.json(finished));
  assert.deepEqual(await finishTrainingProgram(1, 2, 4, t.signal), finished);
  assert.ok(mock.mock.calls[0].arguments[0].endsWith('/programs/4/finish')); assert.equal(mock.mock.calls[0].arguments[1].method, 'POST');
  t.mock.method(globalThis, 'fetch', async () => Response.json(active));
  await assert.rejects(finishTrainingProgram(1, 2, 4, t.signal), /no es válida/);

  const renewed = { previous: finished, program: { ...active, id: 9, name: 'Nuevo', startDate: '2026-05-20', endDate: '2026-07-01' }, routinesWithoutExercises: ['Día B'] };
  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(renewed, { status: 201 }));
  assert.deepEqual(await renewTrainingProgram(1, 2, 4, { name: ' Nuevo ', endDate: '2026-07-01', copyRoutines: true }, t.signal), renewed);
  assert.ok(mock.mock.calls[0].arguments[0].endsWith('/programs/4/renew'));
  assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body), { name: ' Nuevo ', endDate: '2026-07-01', copyRoutines: true });
  for (const [body, copyRoutines] of [[{ ...renewed, previous: active }, true], [{ ...renewed, program: { ...renewed.program, status: 'inactive' } }, true], [{ ...renewed, routinesWithoutExercises: [1] }, true], [renewed, false], [{ ...renewed, extra: 1 }, true]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body, { status: 201 }));
    await assert.rejects(renewTrainingProgram(1, 2, 4, { name: 'Nuevo', endDate: '2026-07-01', copyRoutines }, t.signal), /no es válida/);
  }

  // US-010: la copia es un programa nuevo con los datos pedidos; nunca el original ni uno finalizado.
  const copied = { program: { ...saved, id: 10 }, routinesWithoutExercises: [] };
  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(copied, { status: 201 }));
  assert.deepEqual(await copyTrainingProgram(1, 2, 4, input, t.signal), copied);
  assert.ok(mock.mock.calls[0].arguments[0].endsWith('/programs/4/copy'));
  assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body), input);
  for (const body of [{ ...copied, program: saved }, { ...copied, program: { ...copied.program, status: 'finished' } }, { ...copied, program: { ...copied.program, name: 'Otro' } }, { program: copied.program }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body, { status: 201 }));
    await assert.rejects(copyTrainingProgram(1, 2, 4, input, t.signal), /no es válida/);
  }
  await assert.rejects(copyTrainingProgram(1, 2, 4, { ...input, endDate: '' }, t.signal), /Revisá los datos/);

  mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  assert.equal(await deleteTrainingProgram(1, 2, 4, t.signal), undefined);
  assert.equal(mock.mock.calls[0].arguments[1].method, 'DELETE');
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(deleteTrainingProgram(1, 2, 4, t.signal), /no es válida/);
});

test('el historial acepta finalizados y eliminados que llegaron a usarse, con sus rutinas en solo lectura', async (t) => {
  const deletedActive = { ...active, id: 8, planName: 'Plan eliminado', deleted: true };
  let mock = t.mock.method(globalThis, 'fetch', async () => Response.json([historyEntry, deletedActive]));
  assert.deepEqual(await getProgramHistory(1, t.signal), [historyEntry, deletedActive]);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/students/1/program-history');
  for (const body of [[{ ...saved, planName: 'P', deleted: true }], [{ ...active, planName: 'P', deleted: false }], [{ ...historyEntry, deleted: 'no' }], [{ ...historyEntry, finishedOn: null }], [{ ...historyEntry, email: 'x' }]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    await assert.rejects(getProgramHistory(1, t.signal), /no es válida/);
  }
  const detail = { program: historyEntry, routines: [{ id: 5, programId: 4, name: 'Día A', description: null, position: 1, ready: true, exercises: [entry] }, { id: 9, programId: 4, name: 'Vacía', description: 'Sin nada', position: 2, ready: false, exercises: [] }] };
  mock = t.mock.method(globalThis, 'fetch', async () => Response.json(detail));
  assert.deepEqual(await getProgramHistoryDetail(1, 4, t.signal), detail);
  assert.ok(mock.mock.calls[0].arguments[0].endsWith('/students/1/program-history/4'));
  for (const body of [{ ...detail, program: { ...historyEntry, id: 5 } }, { ...detail, routines: [{ ...detail.routines[0], programId: 3 }] }, { ...detail, routines: [{ ...detail.routines[0], exercises: [{ ...entry, routineId: 9 }] }] }, { ...detail, routines: [{ ...detail.routines[1], exercises: undefined }] }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    await assert.rejects(getProgramHistoryDetail(1, 4, t.signal), /no es válida/);
  }
});

test('rechaza respuestas incompletas, estados incoherentes y datos privados', async (t) => {
  for (const body of [null, {}, [{}], [{ ...saved, id: '4' }], [{ ...saved, planId: 3 }], [{ ...saved, name: '' }], [{ ...saved, endDate: '2026-02-30' }], [{ ...saved, status: 'paused' }],
    [{ ...saved, finishedOn: '2026-05-20' }], [{ ...finished, finishedOn: null }], [input], ...['email', 'activatedAt', 'deletedAt', 'trainerId'].map((field) => [{ ...saved, [field]: 'privado' }])]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    await assert.rejects(getTrainingPrograms(1, 2, t.signal), /no es válida/);
  }
});

test('muestra el motivo de los conflictos del servidor y no filtra errores internos', async (t) => {
  for (const [status, message] of [[400, /Revisá/], [401, /sesión venció/], [403, /No tenés permiso/], [404, /ya no está disponible/], [409, /cambió de estado/], [500, /No se pudo completar/]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ stack: 'SQL y credenciales' }, { status }));
    await assert.rejects(getTrainingPrograms(1, 2, t.signal), (error) => error.status === status && message.test(error.message) && !error.message.includes('SQL'));
  }
  const overlap = 'El período se superpone con el programa «Base».';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: overlap, fieldErrors: { startDate: overlap, other: 'x' } }, { status: 409 }));
  await assert.rejects(createTrainingProgram(1, 2, input, t.signal), (error) => error.message === overlap && error.status === 409 && error.fieldErrors.startDate === overlap && !('other' in error.fieldErrors));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Datos', fieldErrors: { startDate: 'No se puede modificar la fecha de inicio de un programa activo.' } }, { status: 400 }));
  await assert.rejects(updateTrainingProgram(1, 2, 4, input, t.signal), (error) => error.fieldErrors.startDate.includes('fecha de inicio'));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'x'.repeat(301) }, { status: 409 }));
  await assert.rejects(finishTrainingProgram(1, 2, 4, t.signal), /cambió de estado/);
  t.mock.method(globalThis, 'fetch', async () => new Response('HTML'));
  await assert.rejects(getTrainingPrograms(1, 2, t.signal), /no es válida/);
  t.mock.method(globalThis, 'fetch', async () => Response.json(saved));
  await assert.rejects(createTrainingProgram(1, 2, input, t.signal), /no es válida/);
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Sin red'); });
  await assert.rejects(createTrainingProgram(1, 2, input, t.signal), /No se pudo confirmar/);
  await assert.rejects(getTrainingPrograms(1, 2, t.signal), /Revisá la conexión/);
});
