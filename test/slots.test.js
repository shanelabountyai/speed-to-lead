const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/slots');
const hours = { days: [1, 2, 3, 4, 5], open: '08:00', close: '17:00' };
const cal = [
  { slot_id: 'late', date: '2027-07-14', start: '13:00', end: '15:00', job_type: 'repair', status: 'open' },
  { slot_id: 'soon', date: '2027-07-12', start: '10:00', end: '12:00', job_type: 'repair', status: 'open' },
  { slot_id: 'am', date: '2027-07-13', start: '08:00', end: '10:30', job_type: 'repair', status: 'open' },
  { slot_id: 'taken', date: '2027-07-12', start: '13:00', end: '15:00', job_type: 'repair', status: 'booked' },
  { slot_id: 'other', date: '2027-07-12', start: '13:00', end: '15:00', job_type: 'estimate', status: 'open' },
  { slot_id: 'far', date: '2027-09-01', start: '08:00', end: '10:00', job_type: 'repair', status: 'open' },
];
const ids = (o) => S.proposeSlots(cal, { nowIso: '2027-07-12T08:00:00.000-05:00', jobType: 'repair', count: 9, ...o }).map((s) => s.slot_id);

test('isOpen: opening time is open, closing time and weekends are not', () => {
  const at = (t) => S.isOpen(t, hours);
  assert.deepStrictEqual(['2027-07-12T07:59', '2027-07-12T08:00', '2027-07-12T16:59', '2027-07-12T17:00', '2027-07-17T10:00'].map(at), [false, true, true, false, false]);
  assert.throws(() => at('July 12'), /not a local ISO time/);
});

test('nextOpen: same morning, next day, over a weekend; offset kept', () => {
  assert.strictEqual(S.nextOpen('2027-07-12T06:00:00.000-05:00', hours), '2027-07-12T08:00:00-05:00');
  assert.strictEqual(S.nextOpen('2027-07-12T20:00:00.000-05:00', hours), '2027-07-13T08:00:00-05:00');
  assert.strictEqual(S.nextOpen('2027-07-16T18:00:00Z', hours), '2027-07-19T08:00:00Z');
  assert.throws(() => S.nextOpen('2027-07-16T18:00:00Z', { ...hours, days: [] }));
});

test('proposeSlots: open windows of the job type, in order, inside the notice and the horizon', () => {
  assert.deepStrictEqual(ids(), ['soon', 'am', 'late']);
  assert.deepStrictEqual(ids({ count: 1 }), ['soon']);
  assert.deepStrictEqual(ids({ minNoticeMin: 120 }), ['soon', 'am', 'late']);
  assert.deepStrictEqual(ids({ minNoticeMin: 121 }), ['am', 'late']);
  assert.deepStrictEqual(ids({ maxDays: 1 }), ['soon', 'am']);
  assert.deepStrictEqual(ids({ jobType: '' }), []);
  assert.deepStrictEqual(ids({ jobType: 'maintenance' }), []);
});

test('proposeSlots: a stated preference comes first, topped up with the rest, shown in date order', () => {
  assert.deepStrictEqual(ids({ preferred: 'afternoon', count: 1 }), ['late']);
  assert.deepStrictEqual(ids({ preferred: 'afternoon', count: 2 }), ['soon', 'late']);
});

test('beforeSlot and slotLabel', () => {
  assert.strictEqual(S.beforeSlot(cal[2], 120, '2027-07-12T08:00:00.000-05:00'), '2027-07-13T06:00:00-05:00');
  assert.strictEqual(S.slotLabel(cal[2]), 'Tuesday, July 13, 8 AM to 10:30 AM');
  assert.strictEqual(S.slotLabel({ date: '2027-01-01', start: '00:00', end: '12:00' }), 'Friday, January 1, 12 AM to 12 PM');
});
