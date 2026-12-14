const assert = require('node:assert/strict');
const { test } = require('node:test');

test('el día de calendario usa la zona del gimnasio y no la de UTC', async () => {
  const { calendarDateIn, SystemClock, DEFAULT_TIME_ZONE } = await import('../dist/shared/clock.js');
  assert.equal(DEFAULT_TIME_ZONE, 'America/Argentina/Buenos_Aires');
  // 02:30 UTC del 15/3 todavía es el 14/3 a las 23:30 en Buenos Aires (UTC−3).
  assert.equal(calendarDateIn(new Date('2026-03-15T02:30:00Z'), DEFAULT_TIME_ZONE), '2026-03-14');
  assert.equal(calendarDateIn(new Date('2026-03-15T03:00:00Z'), DEFAULT_TIME_ZONE), '2026-03-15');
  assert.equal(calendarDateIn(new Date('2026-12-31T23:59:59Z'), DEFAULT_TIME_ZONE), '2026-12-31');
  assert.equal(calendarDateIn(new Date('2027-01-01T02:59:59Z'), DEFAULT_TIME_ZONE), '2026-12-31');
  const clock = new SystemClock();
  assert.equal(clock.today(), calendarDateIn(clock.now(), DEFAULT_TIME_ZONE));
  assert.throws(() => new SystemClock('Marte/Olympus'), /APP_TIME_ZONE/);
  assert.throws(() => new SystemClock(' '), /APP_TIME_ZONE/);
});

test('las fechas de calendario se validan y se desplazan sin errores de zona ni de mes', async () => {
  const { addDays, isCalendarDate } = await import('../dist/shared/clock.js');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-05-10', 0), '2026-05-10');
  for (const value of ['2026-05-10', '2024-02-29', '9999-12-31']) assert.equal(isCalendarDate(value), true, value);
  for (const value of ['2026-02-29', '2026-13-01', '0999-01-01', '10/05/2026', '2026-5-1', '']) assert.equal(isCalendarDate(value), false, value);
});

test('el módulo usa Buenos Aires por defecto y respeta APP_TIME_ZONE', async () => {
  const { NestFactory } = await import('@nestjs/core');
  const { ClockModule } = await import('../dist/infrastructure/clock/clock.module.js');
  const { Clock } = await import('../dist/shared/clock.js');
  const previous = process.env.APP_TIME_ZONE;
  try {
    delete process.env.APP_TIME_ZONE;
    const app = await NestFactory.createApplicationContext(ClockModule, { logger: false });
    const clock = app.get(Clock);
    assert.match(clock.today(), /^\d{4}-\d{2}-\d{2}$/u);
    await app.close();
    process.env.APP_TIME_ZONE = 'Marte/Olympus';
    await assert.rejects(NestFactory.createApplicationContext(ClockModule, { logger: false, abortOnError: false }), /APP_TIME_ZONE/);
  } finally {
    if (previous === undefined) delete process.env.APP_TIME_ZONE; else process.env.APP_TIME_ZONE = previous;
  }
});
