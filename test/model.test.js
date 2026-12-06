// Unit tests of model.js (data format, cleaning, dates, service reminder). Run: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../app/src/main/assets/www/model.js');

test('norm() keeps good lines, drops unusable ones, sorts by date', () => {
  const d = M.norm({
    cars: [{ id: 'a', name: '  Clio  ', fuel: 'Gazole' }],
    cur: 'a',
    fuel: [
      { id: 1, car: 'a', d: '2025-01-01', k: 500, l: 30, e: 50 },
      { id: 2, car: 'a', d: '2025-03-01', k: 400, l: 25, e: 45 },
      { id: 3, car: 'a', d: '2025-02-01', k: 0, l: 25, e: 45 }, // no distance: dropped
      null,
      'junk',
    ],
    buys: [
      { id: 4, car: 'a', d: '2025-02-10', e: 20, c: 'Filtres' },
      { id: 5, car: 'a', e: 0 },
    ],
  });
  assert.equal(d.cars[0].name, 'Clio');
  assert.deepEqual(
    d.fuel.map(f => f.id),
    [2, 1],
  );
  assert.deepEqual(
    d.buys.map(b => b.id),
    [4],
  );
  assert.deepEqual(d.plan, M.planDefault());
  assert.deepEqual(d.stations, []);
});

test('norm() accepts the old format without cars and repairs ids and links', () => {
  const d = M.norm({
    fuel: [
      { id: 7, car: 'ghost', d: 'bad', k: 1, l: 1, e: 1 },
      { id: 7, d: '2025-01-01', k: 1, l: 1, e: 1 },
    ],
    buys: [],
  });
  assert.equal(d.cars.length, 1);
  assert.equal(d.cur, d.cars[0].id);
  assert.ok(d.fuel.every(f => f.car === d.cars[0].id));
  assert.equal(new Set(d.fuel.map(f => f.id)).size, 2, 'duplicate ids are renumbered');
  assert.ok(
    d.fuel.some(f => f.d === M.today()),
    'an invalid date becomes today',
  );
});

test('norm() cuts long texts and cleans the stations', () => {
  const d = M.norm({
    fuel: [{ id: 1, d: '2025-01-01', k: 1, l: 1, e: 1, s: 'x'.repeat(500) }],
    buys: [],
    stations: [
      {
        id: 12,
        adr: 'A',
        h: {
          e10: [
            ['2025-01-02T08:00', 1.7],
            ['2025-01-01T08:00', 1.6],
            ['bad', 2],
          ],
        },
        lat: 45,
        lon: 4,
      },
      { id: 12, adr: 'duplicate' },
      { id: -1 },
    ],
  });
  assert.equal(d.fuel[0].s.length, 80);
  assert.equal(d.stations.length, 1);
  assert.deepEqual(d.stations[0].h.e10, [
    ['2025-01-01T08:00', 1.6],
    ['2025-01-02T08:00', 1.7],
  ]);
  assert.equal(d.stations[0].lat, 45);
});

test('normPlan() keeps km null until the user typed it', () => {
  assert.equal(M.normPlan({ km: '' }).km, null);
  assert.equal(M.normPlan({ km: 12000 }).km, 12000);
  assert.equal(M.normPlan({ price: -5, insPer: 'm' }).price, 0);
  assert.equal(M.normPlan({ insPer: 'm' }).insPer, 'm');
});

test('validData() recognises Konso data only', () => {
  assert.ok(M.validData({ fuel: [], buys: [] }));
  assert.ok(!M.validData({ hello: 1 }));
  assert.ok(!M.validData(null));
});

test('dates: addYear, isoDay, daysAgo', () => {
  assert.equal(M.addYear('2024-02-29'), '2025-03-01');
  assert.equal(M.addYear('2025-06-15'), '2026-06-15');
  assert.equal(M.isoDay(new Date(2025, 0, 5)), '2025-01-05');
  assert.equal(M.daysAgo(0), M.today());
});

test('svcStatus(): due by distance since the last service purchase', () => {
  const car = { id: 'a', svcKm: 1000 };
  const S = {
    fuel: [
      { car: 'a', d: '2025-05-01', k: 600 },
      { car: 'a', d: '2025-04-01', k: 500 },
      { car: 'a', d: '2025-01-01', k: 9999 }, // before the service: not counted
    ],
    buys: [{ car: 'a', d: '2025-02-01', c: M.SVC_CAT }],
  };
  const i = M.svcStatus(S, car, '2025-06-01');
  assert.equal(i.ref, '2025-02-01');
  assert.equal(i.km, 1100);
  assert.equal(i.overKm, true);
  assert.equal(i.due, true);
});

test('svcStatus(): from the first fill-up when no service is known, due after a year', () => {
  const car = { id: 'a' };
  const S = {
    fuel: [
      { car: 'a', d: '2025-03-01', k: 300 },
      { car: 'a', d: '2025-01-01', k: 400 },
    ],
    buys: [],
  };
  const i = M.svcStatus(S, car, '2025-06-01');
  assert.equal(i.start, true);
  assert.equal(i.km, 300, 'the first fill-up distance was driven before tracking started');
  assert.equal(i.left, 9700);
  assert.equal(i.due, false);
  assert.equal(M.svcStatus(S, car, '2026-01-01').overDate, true);
  assert.equal(M.svcStatus({ fuel: [], buys: [] }, car), null);
});

test('svcStatus(): a service confirmed from the banner counts too', () => {
  const car = { id: 'a', svcDone: '2025-05-02' };
  const S = { fuel: [{ car: 'a', d: '2025-05-10', k: 200 }], buys: [{ car: 'a', d: '2025-02-01', c: M.SVC_CAT }] };
  assert.equal(M.svcStatus(S, car, '2025-06-01').ref, '2025-05-02');
});
