import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endOwnTrainerAssignment, endStudentAssignment } from '../src/trainers/trainer-assignment.ts';
import { disableTrainer, getTrainerAccounts, getTrainerDetail, isTrainerAccount } from '../src/trainers/trainer-accounts.ts';
import { signIn } from '../src/auth/session.ts';

const account = { id: 3, firstName: 'Ana', lastName: 'López', email: 'ana@example.test', availability: 'Mañanas', disabled: false, studentCount: 2, activeStudents: 1, expiredPrograms: 0 };

test('US-019: el alumno y el entrenador finalizan la vinculación con DELETE', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  await endOwnTrainerAssignment(t.signal);
  await endStudentAssignment(8, t.signal);
  const [[ownUrl, ownOptions], [studentUrl, studentOptions]] = mock.mock.calls.map(call => call.arguments);
  assert.equal(ownUrl, 'http://127.0.0.1:3000/users/trainer-assignments/current');
  assert.equal(studentUrl, 'http://127.0.0.1:3000/users/trainer-assignments/8');
  for (const options of [ownOptions, studentOptions]) {
    assert.equal(options.method, 'DELETE');
    assert.equal(options.credentials, 'include');
  }
});

test('US-019: informa vínculos inexistentes, respuestas inválidas e ids inválidos', async t => {
  for (const [status, message] of [[404, /ya no está vigente/], [401, /sesión venció/], [403, /permiso/], [500, /No se pudo finalizar/]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status }));
    await assert.rejects(endOwnTrainerAssignment(t.signal), error => message.test(error.message) && error.status === status);
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(endOwnTrainerAssignment(t.signal), /respuesta del servidor no es válida/);
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
  await assert.rejects(endStudentAssignment(8, t.signal), /Actualizá el estado/);
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  for (const id of [0, -1, 1.5, Number.NaN]) await assert.rejects(endStudentAssignment(id, t.signal), /alumno válido/);
  assert.equal(mock.mock.callCount(), 0);
});

test('US-020: valida estrictamente el listado de entrenadores del administrador', async t => {
  assert.ok(isTrainerAccount(account));
  assert.ok(isTrainerAccount({ ...account, availability: null, disabled: true, studentCount: 0, activeStudents: 0 }));
  for (const invalid of [{ ...account, extra: 1 }, { ...account, disabled: 'no' }, { ...account, studentCount: -1 }, { ...account, activeStudents: 3 }, { ...account, expiredPrograms: undefined }, { ...account, email: ' ' }, { ...account, id: 0 }, null, []]) {
    assert.equal(isTrainerAccount(invalid), false);
  }
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([account]));
  assert.deepEqual(await getTrainerAccounts(t.signal), [account]);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/trainer-accounts');
  assert.equal(mock.mock.calls[0].arguments[1].method, 'GET');
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ ...account, password: 'x' }]));
  await assert.rejects(getTrainerAccounts(t.signal), /no es válida/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 403 }));
  await assert.rejects(getTrainerAccounts(t.signal), /permiso/);
});

test('US-020: da de baja con POST e informa las vinculaciones finalizadas', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ endedAssignments: 2 }));
  assert.deepEqual(await disableTrainer(3, t.signal), { endedAssignments: 2 });
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/trainer-accounts/3/disable');
  assert.equal(mock.mock.calls[0].arguments[1].method, 'POST');
  for (const [status, message] of [[404, /ya no está disponible/], [409, /ya fue dado de baja/]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status }));
    await assert.rejects(disableTrainer(3, t.signal), message);
  }
  for (const body of [{}, { endedAssignments: -1 }, { endedAssignments: 1, extra: true }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    await assert.rejects(disableTrainer(3, t.signal), /no es válida/);
  }
  const unused = t.mock.method(globalThis, 'fetch', async () => Response.json({ endedAssignments: 0 }));
  await assert.rejects(disableTrainer(0, t.signal), /entrenador válido/);
  assert.equal(unused.mock.callCount(), 0);
});

test('US-020: una cuenta dada de baja recibe un mensaje propio al iniciar sesión', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'x' }, { status: 403 }));
  await assert.rejects(signIn('ana@example.test', 'Clave123', t.signal), /dada de baja/);
});

test('US-028: consulta la ficha del entrenador y valida que traiga a todos sus alumnos', async t => {
  const students = [
    { id: 7, firstName: 'Bruno', lastName: 'Díaz', activeProgramEnd: '2026-12-01', lastWorkoutDate: '2026-12-15' },
    { id: 8, firstName: 'Carla', lastName: 'Ruiz', activeProgramEnd: null, lastWorkoutDate: null },
  ];
  const detail = { ...account, pendingRequests: 1, students };
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(detail));
  assert.deepEqual(await getTrainerDetail(3, t.signal), detail);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/trainer-accounts/3');
  for (const value of [{ ...detail, id: 4 }, { ...detail, students: students.slice(1) }, { ...detail, pendingRequests: -1 }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(value));
    await assert.rejects(getTrainerDetail(3, t.signal), /no es válida/);
  }
  await assert.rejects(getTrainerDetail(0, t.signal), /válido/);
});
