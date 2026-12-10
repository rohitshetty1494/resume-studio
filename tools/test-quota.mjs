// Tests for the client-side quota tracker. Usage: node tools/test-quota.mjs
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
const { quota, WINDOWS } = await import('../js/quota.js');
const reset = () => mem.clear();
let passed = 0;
const test = (name, fn) => { reset(); fn(); passed++; console.log('ok -', name); };

const T0 = Date.UTC(2026, 11, 10, 7, 0, 0); // Thursday 07:00:00 UTC

test('windows are calendar aligned (UTC), week starts Monday', () => {
  const t = Date.UTC(2026, 11, 10, 7, 34, 56, 789);
  const s = Object.fromEntries(WINDOWS.map((w) => [w.name, new Date(w.start(t)).toISOString()]));
  assert.equal(s.second, '2026-12-10T07:34:56.000Z');
  assert.equal(s.minute, '2026-12-10T07:34:00.000Z');
  assert.equal(s.hour, '2026-12-10T07:00:00.000Z');
  assert.equal(s.day, '2026-12-10T00:00:00.000Z');
  assert.equal(s.week, '2026-12-07T00:00:00.000Z');
  assert.equal(new Date(s.week).getUTCDay(), 1);
});

test('fresh browser: first automatic compile can go right away', () => {
  assert.equal(quota.nextAllowed({ auto: true }, T0).wait, 0);
  assert.equal(quota.nextAllowed({ auto: false }, T0).wait, 0);
});

test('automatic compiles are paced, manual ones are not', () => {
  quota.record(T0);
  const auto = quota.nextAllowed({ auto: true }, T0 + 1000);
  assert.equal(auto.reason, 'pace');
  assert.ok(auto.wait > 45e3 && auto.wait <= 52e3, String(auto.wait)); // 35 spare over the hour, at twice the even rate
  assert.equal(quota.nextAllowed({ auto: false }, T0 + 1000).wait, 0);
});

test('never more than 6 a minute, even manually; automatic keeps one back', () => {
  for (let i = 0; i < 5; i++) quota.record(T0 + i * 2000);
  assert.equal(quota.nextAllowed({ auto: true }, T0 + 11e3).reason, 'minute');
  assert.equal(quota.nextAllowed({ auto: false }, T0 + 11e3).wait, 0);
  quota.record(T0 + 12e3);
  const m = quota.nextAllowed({ auto: false }, T0 + 13e3);
  assert.equal(m.reason, 'minute');
  assert.equal(m.at, T0 + 60e3);
});

test('hourly limit: automatic stops 4 short, manual may use the last ones', () => {
  for (let i = 0; i < 36; i++) quota.record(T0 + i * 61e3);
  const t = T0 + 37 * 61e3;
  const a = quota.nextAllowed({ auto: true }, t);
  assert.equal(a.reason, 'hour');
  assert.equal(a.at, T0 + 3600e3);
  assert.equal(quota.nextAllowed({ auto: false }, t).wait, 0);
  for (let i = 0; i < 4; i++) quota.record(t + i * 11e3);
  assert.equal(quota.nextAllowed({ auto: false }, t + 50e3).reason, 'hour');
});

test('a 429 from the service blocks every compile until Retry-After', () => {
  quota.block(812, T0);
  const n = quota.nextAllowed({ auto: false }, T0 + 1000);
  assert.equal(n.reason, 'blocked');
  assert.equal(n.at, T0 + 812e3);
  assert.equal(quota.nextAllowed({ auto: false }, T0 + 813e3).wait, 0);
});

test('pacing speeds up near the end of the hour', () => {
  quota.record(T0 + 3540e3); // 07:59:00
  const n = quota.nextAllowed({ auto: true }, T0 + 3541e3);
  assert.equal(n.at, T0 + 3540e3 + 10e3); // only the 10 s floor applies
});

test('old stamps are pruned and storage errors are ignored', () => {
  quota.record(T0 - 9 * 86400e3);
  quota.record(T0);
  assert.equal(JSON.parse(mem.get('resume-studio:quota')).stamps.length, 1);
  mem.set('resume-studio:quota', '{not json');
  assert.equal(quota.nextAllowed({ auto: true }, T0).wait, 0);
});

console.log(`\n${passed} tests passed`);
