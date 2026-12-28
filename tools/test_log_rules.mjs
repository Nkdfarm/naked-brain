// Tests of the Log's pure rules (src/js/cloud/log/rules.js), and of the outbox pass that sends its records (flushPass in
// src/js/cloud/device-log.js, with the phone's database and the server replaced). Run: node tools/test_log_rules.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), src = p => readFileSync(join(root, 'src/js/cloud', p), 'utf8');
const NAMES = ['logNum', 'logFmt', 'logBay', 'logAvg', 'logOff', 'logDrainPct', 'logHolds', 'logRepeat', 'logFind', 'logArgs', 'logPayload', 'logFate', 'logWhy', 'logWords', 'logNoDrain', 'logGone', 'logSprayed', 'logAgain', 'logOwn'];
const R = new Function(src('log/rules.js') + `;return { ${NAMES.join(', ')} };`)();
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log('ok   ' + name); };
const now = Date.parse('2026-12-28T12:00:00Z');
const c = (x = {}) => ({ farm_id: 'F', ref: 'ref-00000001', today: '2026-12-28', now, ...x });
const pg = (st, code, message = 'x') => new Error(`${st} ${JSON.stringify({ code, details: null, hint: null, message }).slice(0, 160)}`);

await test('numbers: comma, point, empty, nonsense', () => {
  assert.equal(R.logNum('12,5'), 12.5); assert.equal(R.logNum(' 12.5 '), 12.5); assert.equal(R.logNum(',5'), 0.5); assert.equal(R.logNum('0'), 0);
  assert.equal(R.logNum(''), null); assert.equal(R.logNum(null), null);
  for (const bad of ['1,234.5', '-3', 'abc', '1e5', '.']) assert.ok(Number.isNaN(R.logNum(bad)), bad);
});
await test('average a piece, and 30 % off', () => {
  assert.equal(R.logAvg('27,2', '50'), 544); assert.equal(R.logAvg('27', ''), null); assert.equal(R.logAvg('', '5'), null); assert.equal(R.logAvg('27', '0'), null);
  assert.equal(R.logOff(544, 543), false); assert.equal(R.logOff(130, 100), false); assert.equal(R.logOff(131, 100), true); assert.equal(R.logOff(69, 100), true);
  assert.equal(R.logOff(500, null), false); assert.equal(R.logOff(null, 100), false);
});
await test('drain %: each side by its drippers', () => {
  const v = { inlet_ml: '100', drain_ml: '84', drippers_in: '1', drippers_out: '1' };
  assert.equal(R.logDrainPct(v), 84); assert.equal(R.logDrainPct({ ...v, drain_ml: '336', drippers_out: '4' }), 84);
  assert.equal(R.logDrainPct({ ...v, drain_ml: '336' }), 336); assert.equal(R.logDrainPct({ ...v, drain_ml: '0' }), 0);
  assert.equal(R.logDrainPct({ ...v, drain_ml: '' }), null); assert.equal(R.logDrainPct({ ...v, inlet_ml: '0' }), null); assert.equal(R.logDrainPct({ ...v, drippers_out: '0' }), null);
});
await test('holds: this crop, still standing, or not known', () => {
  const z = { holds: [{ crop_id: 'A', until: '2026-12-30', done_on: '2026-12-27' }, { crop_id: 'A', until: null, unknown: true, done_on: '2026-12-27' }, { crop_id: 'B', until: '2026-12-30', done_on: '2026-12-27' }] };
  assert.equal(R.logHolds(z, 'A', '2026-12-28').length, 2); assert.equal(R.logHolds(z, 'A', '2026-12-30').length, 1);
  assert.equal(R.logHolds(z, 'A', '2026-12-26').length, 0); assert.equal(R.logHolds(null, 'A', '2026-12-28').length, 0);
});
await test('harvest: a batch by cultivar', () => {
  const { args, miss } = R.logArgs('harvest', { zone: 'Z', crop: 'C', plan: 'P', names: ['Tintero', 'Buque'], q: { Tintero: { kg: '27,2', pieces: '50' }, Buque: { kg: '', pieces: '' }, Old: { kg: '9' } }, waste: '1,5', src: 'average', final: true }, c());
  assert.deepEqual(miss, []);
  assert.deepEqual(args, { farm_id: 'F', client_ref: 'ref-00000001', day: '2026-12-28', crop_plan_id: 'P', lines: [{ cultivar: 'Tintero', kg: 27.2, pieces: 50, reject_pieces: null }], waste_kg: 1.5, weight_source: 'average', final: true });
});
await test('harvest: a bay and a crop with one weight; never final without a batch', () => {
  const { args, miss } = R.logArgs('harvest', { zone: 'Z', crop: 'C', plan: null, names: [''], q: { '': { kg: '12', pieces: '30' } }, waste: '', src: 'weighed', final: true, day: '2026-12-26' }, c());
  assert.deepEqual(miss, []);
  assert.deepEqual(args, { farm_id: 'F', client_ref: 'ref-00000001', day: '2026-12-26', zone_id: 'Z', crop_id: 'C', kg: 12, pieces: 30, lines: [], weight_source: 'weighed', final: false });
});
await test('harvest: what is missing is said; rejects alone are a harvest', () => {
  const v = { zone: 'Z', crop: 'C', names: [''], q: {}, waste: '' }, miss = x => R.logArgs('harvest', { ...v, ...x }, c()).miss;
  assert.deepEqual(miss({}), ['Write a weight']); assert.deepEqual(miss({ waste: '3' }), []); assert.deepEqual(miss({ crop: null, waste: '3' }), ['Choose the crop']);
  assert.deepEqual(miss({ q: { '': { pieces: '4' } } }), ['Write the kg']); assert.equal(miss({ q: { '': { kg: 'a' } } }).length, 1);
  assert.equal(miss({ q: { '': { kg: '3', pieces: '2,5' } } }).length, 1); assert.equal(miss({ waste: '3', day: '2026-12-29' }).length, 1);
});
await test('harvest corrected: the id, no client_ref, what the form does not show is kept', () => {
  const orig = { day: '2026-12-27', pieces: 40, crop_id: 'C', lines: [{ cultivar: 'X', kg: 5, pieces: null }] };
  const { args } = R.logArgs('harvest', { zone: 'Z', crop: 'C', plan: 'P', names: ['X'], q: { X: { kg: '5', pieces: '', reject_pieces: 3 } }, day: '2026-12-27', final: true }, c({ id: 'H1', orig }));
  assert.equal(args.id, 'H1'); assert.ok(!('client_ref' in args)); assert.equal(args.day, '2026-12-27'); assert.equal(args.final, false); assert.equal(args.pieces, 40); assert.equal(args.lines[0].reject_pieces, 3);
});
await test('harvest corrected: a piece count that was cleared is gone (6)', () => {
  const v = { zone: 'Z', crop: 'C', plan: 'P', names: ['X', 'Y'], day: '2026-12-27' }, orig = { day: '2026-12-27', pieces: 40, crop_id: 'C', lines: [{ cultivar: 'X', kg: 5, pieces: 40 }, { cultivar: 'Y', kg: 2, pieces: null }] };
  const of = (q, o = orig, x = {}) => R.logArgs('harvest', { ...v, q, ...x }, c({ id: 'H1', orig: o })).args;
  assert.ok(!('pieces' in of({ X: { kg: '5', pieces: '' }, Y: { kg: '2', pieces: '' } })));
  assert.equal(of({ X: { kg: '5', pieces: '38' } }).lines[0].pieces, 38);
  assert.ok(!('pieces' in of({ '': { kg: '5', pieces: '' } }, { ...orig, lines: [] }, { names: [''] })));      // one weight: the count was in the form
  assert.ok(!('pieces' in of({ X: { kg: '5', pieces: '' } }, { ...orig, crop_id: 'other', lines: [{ cultivar: 'X', kg: 5 }] })));
});
await test('a refused record corrected on a later day keeps its day, or moves when today is picked (1)', () => {
  const later = x => c({ today: '2026-12-29', now: now + 86400000, at: '2026-12-28T06:00:00.000Z', at_day: '2026-12-28', ...x });
  const d = { zone: 'Z', inlet_ml: '100', drippers_in: '1', drippers_out: '1', day: '2026-12-28' }, s = { zones: ['Z'], products: [{ name: 'Soap' }], day: '2026-12-28' };
  for (const [kind, v] of [['drain', d], ['spray', s]]) {
    const kept = R.logArgs(kind, v, later()).args; assert.equal(kept.at, '2026-12-28T06:00:00.000Z'); assert.ok(!('day' in kept));
    const today = R.logArgs(kind, { ...v, day: '2026-12-29' }, later()).args; assert.equal(today.at, '2026-12-29T12:00:00.000Z'); assert.ok(!('day' in today));
    const other = R.logArgs(kind, { ...v, day: '2026-12-26' }, later()).args; assert.equal(other.day, '2026-12-26'); assert.ok(!('at' in other));
    // a sent one: moved to today without its hour, which may not have come yet
    const sent = R.logArgs(kind, { ...v, day: '2026-12-29' }, c({ id: 'D', today: '2026-12-29', now: now + 86400000, orig: { day: '2026-12-28', time: '23:00' } })).args;
    assert.equal(sent.day, '2026-12-29'); assert.ok(!('time' in sent) && !('at' in sent));
  }
  const h = R.logAgain('harvest', { zone: 'Z', crop: 'C', plan: 'P', q: { '': { kg: '3' } }, day: '2026-12-28' }, { zones: [{ id: 'Z', crops: [{ crop_id: 'C', plan_id: 'P' }] }] }, '2026-12-29');
  assert.equal(R.logArgs('harvest', h, later()).args.day, '2026-12-28');
});
await test('a kept draft: the day it was started, and the batch of the board as it is now (2)', () => {
  const board = { zones: [{ id: 'Z', crops: [{ crop_id: 'C', plan_id: 'new' }], positions: [{ id: 'P1' }] }] }, v = { zone: 'Z', crop: 'C', plan: 'old', final: true };
  const a = R.logAgain('harvest', v, board, '2026-12-27'); assert.equal(a.day, '2026-12-27'); assert.equal(a.plan, 'new'); assert.equal(a.final, false); assert.equal(v.plan, 'old');
  const same = R.logAgain('harvest', { ...v, plan: 'new', day: '2026-12-26' }, board, '2026-12-27'); assert.equal(same.day, '2026-12-26'); assert.equal(same.final, true);
  const gone = R.logAgain('harvest', { ...v, crop: 'X' }, board, '2026-12-27'); assert.equal(gone.plan, null); assert.equal(gone.other, true);
  assert.equal(R.logAgain('drain', { zone: 'gone' }, board, '2026-12-27').zone, null);
  assert.equal(R.logAgain('planting', { zone: 'Z', position: 'P2' }, board, '2026-12-27').position, null); assert.equal(R.logAgain('planting', { zone: 'Z', position: 'P1' }, board, '2026-12-27').position, 'P1');
});
await test('a spray still on this phone, or just sent, is said in the harvest of its bay (4)', () => {
  const z = { id: 'Z', holds: [{ crop_id: 'C', product: 'Karate', done_on: '2026-12-28' }] }, row = (ids, day, names) => ({ __log: true, kind: 'spray', args: { zone_ids: ids, products: names.map(name => ({ name })) }, view: { day } });
  const rows = [row(['Z', 'Y'], '2026-12-28', ['Karate', 'Soap', 'Amistar']), row(['Y'], '2026-12-28', ['Other']), row(['Z'], '2026-12-29', ['Later'])];
  assert.deepEqual(R.logSprayed({}, rows, z, 'C', '2026-12-28'), [{ product: 'Soap + Amistar', done_on: '2026-12-28' }]);
  assert.deepEqual(R.logSprayed({ new_sprays: [{ zone_ids: ['Z'], day: '2026-12-28', products: [{ name: 'Soap' }] }] }, [], z, 'C', '2026-12-28'), [{ product: 'Soap', done_on: '2026-12-28' }]);
  assert.equal(R.logSprayed({ new_sprays: [{ zone_ids: ['Z'], day: '2026-12-28', products: [{ name: 'Amistar' }] }] }, rows, z, 'C', '2026-12-28').length, 1);       // said once
  assert.deepEqual(R.logSprayed(null, rows, null, 'C', '2026-12-28'), []);
});
await test('rows of another person are not shown; the bays gone from the board are kept (5, 9)', () => {
  const rows = [{ id: 1, p: { user: 'a' } }, { id: 2, p: { user: 'b' } }, { id: 3, p: {} }];
  assert.deepEqual(R.logOwn(rows, 'a').map(r => r.id), [1, 3]); assert.equal(R.logPayload('drain', {}, {}, {}, c({ user: 'a' })).user, 'a');
  assert.deepEqual(R.logGone(['i6', 'iX'], ['T1', 'Z6'], [{ id: 'i6', code: 'Z6' }]), { ids: ['iX'], label: 'T1' }); assert.equal(R.logGone(['i6'], ['Z6'], [{ id: 'i6', code: 'Z6' }]), null);
  assert.equal(R.logGone(['iX'], [], []).label, 'A bay no longer listed'); assert.ok(!('operator' in R.logRepeat({ operator: 'Somebody' }, [])));
});
await test('drain: now, another day, corrected, limits', () => {
  const v = { zone: 'Z', inlet_ml: '100', inlet_ec: '2,1', inlet_ph: '5.8', drain_ml: '84', drain_ec: '3,2', drain_ph: '6,2', drippers_in: '1', drippers_out: '2' };
  const a = R.logArgs('drain', v, c());
  assert.deepEqual(a, { args: { farm_id: 'F', client_ref: 'ref-00000001', zone_id: 'Z', at: '2026-12-28T12:00:00.000Z', inlet_ml: 100, inlet_ec: 2.1, inlet_ph: 5.8, drain_ml: 84, drain_ec: 3.2, drain_ph: 6.2, drippers_in: 1, drippers_out: 2 }, miss: [] });
  const b = R.logArgs('drain', { ...v, day: '2026-12-27' }, c()).args; assert.equal(b.day, '2026-12-27'); assert.ok(!('at' in b));
  const orig = { day: '2026-12-26', time: '14:00' };
  const same = R.logArgs('drain', { ...v, day: '2026-12-26' }, c({ id: 'D', orig })).args; assert.ok(!('at' in same) && !('day' in same));
  const moved = R.logArgs('drain', { ...v, day: '2026-12-25' }, c({ id: 'D', orig })).args; assert.equal(moved.day, '2026-12-25'); assert.equal(moved.time, '14:00');
  assert.equal(R.logArgs('drain', { ...v, inlet_ec: '21' }, c()).miss.length, 1); assert.equal(R.logArgs('drain', { ...v, drain_ph: '15' }, c()).miss.length, 1);
  assert.equal(R.logArgs('drain', { ...v, drippers_out: '' }, c()).miss.length, 1); assert.equal(R.logArgs('drain', { zone: 'Z', drippers_in: '1', drippers_out: '1' }, c()).miss.length, 1);
  // a refused record keeps its own moment, except one in the future (the phone's clock was wrong)
  assert.equal(R.logArgs('drain', v, c({ at: '2026-12-28T06:00:00.000Z', at_day: '2026-12-28' })).args.at, '2026-12-28T06:00:00.000Z');
  assert.equal(R.logArgs('drain', v, c({ at: '2026-12-29T06:00:00.000Z', at_day: '2026-12-28' })).args.at, '2026-12-28T12:00:00.000Z');
});
await test('spray: the last one again, and as it is sent', () => {
  const last = { zone_ids: ['Z6', 'gone'], tanks: 3, tank_l: 13, method: 'spray', reason: 'Thrips', products: [{ product_id: 'K', name: 'Karate', dose: 10, unit: 'ml', phi_days: 1 }] };
  const v = { ...R.logRepeat(last, [{ id: 'Z6' }]), operator: ' Me ' };
  assert.deepEqual(v.zones, ['Z6']);
  const { args, miss } = R.logArgs('spray', { ...v, products: [...v.products, { product_id: null, name: 'Soap', dose: '0,5', unit: 'L' }] }, c());
  assert.deepEqual(miss, []);
  assert.deepEqual(args, { farm_id: 'F', client_ref: 'ref-00000001', at: '2026-12-28T12:00:00.000Z', zone_ids: ['Z6'], method: 'spray', tanks: 3, tank_l: 13,
    products: [{ product_id: 'K', name: 'Karate', dose: 10, unit: 'ml' }, { name: 'Soap', dose: 0.5, unit: 'L' }], operator: 'Me', reason: 'Thrips' });
  assert.deepEqual(R.logArgs('spray', { zones: [], products: [] }, c()).miss, ['Choose the bays']);
  assert.equal(R.logArgs('spray', { zones: ['a'], products: [] }, c()).miss.length, 1);
});
await test('products: used first, one per name, any part of the name', () => {
  const ps = [{ id: 1, name: 'Amistar' }, { id: 2, name: 'Amistar' }, { id: 3, name: 'Karate', used: true }, { id: 4, name: 'Amistar Top', used: true }];
  assert.deepEqual(R.logFind(ps, '').map(p => p.id), [3, 4]); assert.deepEqual(R.logFind(ps, 'AMI').map(p => p.id), [4, 1]); assert.deepEqual(R.logFind(ps, 'zz'), []);
});
await test('planting: rows', () => {
  const v = { zone: 'Z', position: 'P', crop: 'C', rows: [{ cultivar: 'A', plants: '72' }, { cultivar: '', plants: '' }, { cultivar: 'B', plants: '70' }] };
  const { args, miss } = R.logArgs('planting', v, c());
  assert.deepEqual(miss, []); assert.deepEqual(args.rows, [{ row_no: 1, cultivar: 'A', plants: 72 }, { row_no: 2, cultivar: 'B', plants: 70 }]); assert.equal(args.day, '2026-12-28');
  assert.equal(R.logArgs('planting', { ...v, rows: [{ cultivar: '', plants: '5' }] }, c()).miss.length, 1); assert.equal(R.logArgs('planting', { ...v, rows: [{ cultivar: 'A', plants: '' }] }, c()).miss.length, 1);
  assert.deepEqual(R.logArgs('planting', { ...v, position: null }, c()).miss, ['Choose the position']);
});
await test('the payload: one id, the call, the form kept apart', () => {
  const v = { zone: 'Z', drippers_in: '1' }, p = R.logPayload('drain', { a: 1 }, v, { bay: 'Zone 6' }, c()); v.zone = 'other';
  assert.equal(p.client_run_id, 'ref-00000001'); assert.equal(p.rpc, 'log_drain'); assert.equal(p.__log, true); assert.equal(p.form.zone, 'Z'); assert.ok(!p.task_id && !p.status);
  assert.equal(R.logPayload('spray', {}, {}, {}, c()).rpc, 'log_treatment');
});
await test('retry or set aside', () => {
  for (const e of [new Error('Failed to fetch'), new Error('no answer in time'), new Error('signed out'), pg(500, 'XX000'), pg(503, 'PGRST002'), new Error('429 slow'), new Error('408 x'), pg(401, 'PGRST301'), pg(401, '42501'), pg(404, 'PGRST202')]) assert.equal(R.logFate(e), 'wait', e.message);
  for (const e of [pg(403, '42501'), pg(400, '22023'), pg(500, 'P0002'), pg(400, '23P01'), pg(400, '22P02'), pg(400, '23514')]) assert.equal(R.logFate(e), 'aside', e.message);
  assert.equal(R.logFate(pg(500, 'P0002').message), 'aside');       // as kept on the row
  assert.equal(R.logWhy(pg(400, '23P01', 'Tomato already stands "there"')), 'Tomato already stands "there"'); assert.equal(R.logWhy(''), 'No reason given');
  assert.ok(R.logWhy(pg(400, '22023', 'y'.repeat(300))).startsWith('Yyy'));
});
await test('the offer after a walk', () => {
  const z = { id: 'Z', drain: true, last_drain: { day: '2026-12-27' } }, row = (day, id = 'Z') => ({ __log: true, kind: 'drain', view: { zone_id: id, day } });
  assert.equal(R.logNoDrain(z, '2026-12-28', []), true); assert.equal(R.logNoDrain(z, '2026-12-27', []), false); assert.equal(R.logNoDrain({ ...z, drain: false }, '2026-12-28', []), false);
  assert.equal(R.logNoDrain(z, '2026-12-28', [row('2026-12-28')]), false); assert.equal(R.logNoDrain(z, '2026-12-28', [row('2026-12-27'), row('2026-12-28', 'Y')]), true);
  assert.equal(R.logNoDrain({ ...z, last_drain: null }, '2026-12-28'), true);
});
await test('words: a bay, a line', () => {
  assert.equal(R.logBay({ name: 'Zone 6 · Grow bags · cucumbers' }), 'Zone 6'); assert.equal(R.logBay({ code: 'Z1' }), 'Z1');
  assert.deepEqual(R.logWords({ kind: 'harvest', bay: 'Zone 6', crop: 'Cucumber', kg: 27.25, pieces: 50 }), { title: 'Harvest · Zone 6', meta: 'Cucumber · 27.25 kg · 50 pieces' });
});

// ── the outbox pass itself: the real flushPass and its helpers, a Map for the database, a scripted server ──
const dl = src('device-log.js').replace(/\r\n/g, '\n'), so = src('sync-outbox.js').replace(/\r\n/g, '\n');
const cut = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return s.slice(a, b); };
const flusher = answers => {
  const box = new Map(), sent = [], failed = [], notes = [];
  const store = { get: id => { const q = {}; q.result = box.get(id); queueMicrotask(() => q.onsuccess && q.onsuccess()); return q; }, put: r => box.set(r.id, structuredClone(r)), delete: id => box.delete(id) };
  const env = { box, sent, failed, notes,
    session: {}, navigator: { onLine: true }, farm: { id: 'F' }, getKV: async () => null, setKV: async () => {},
    scan: async (s, pick) => [...box.values()].map(pick).filter(x => x !== undefined),
    tx: async (s, m, fn) => { const o = fn(store); await new Promise(r => setTimeout(r, 0)); return o; },
    api: async (path, o) => { const a = answers(path, JSON.parse(o.body)); sent.push(path); if (a instanceof Error) throw a; return a; },
    clientNote: (k, d) => notes.push([k, d]), liveSay() {}, paintFoot() {}, glSoon() {}, logRepaint() {}, logFailed: (p, e, dead) => failed.push([p.client_run_id, dead]),
    showToast() {}, timerCloseLocal() {}, firstName: x => x, uploadAllowed: () => true };
  const names = Object.keys(env).filter(k => !['box', 'sent', 'failed', 'notes'].includes(k));
  const body = src('log/rules.js') + '\nlet outboxDirty = false, cursorGen = 0;\n'
    + cut(dl, '  const sameRow =', '  // a photo kept on the phone that can no longer') + cut(dl, '  const PHOTO_GONE', '  // a row the server refuses') + cut(dl, '  const refusedForGood', '  // Something queued while')
    + `async function logSendRow(p) { await api('/rest/v1/rpc/' + p.rpc, { body: JSON.stringify({ p: p.args }) }); }\n`
    + dl.slice(dl.indexOf('  async function doFlush()')).replace(/\n  \/\/ ── [\s\S]*$/, '\n') + '\nreturn { doFlush };';
  return { ...env, ...new Function(...names, body)(...names.map(k => env[k])) };
};
await test('a record and its draft change places in one step, or not at all (8)', async () => {
  const phone = { outbox: new Map(), kv: new Map([['logdraft:u:F:harvest:', { v: {} }]]) }; let full = false; const asked = [];
  // one transaction: what it did counts only when it ends well
  const tx = async (stores, mode, fn) => {
    asked.push(stores); const next = { outbox: new Map(phone.outbox), kv: new Map(phone.kv) };
    const of = k => ({ put: r => next[k].set(r.id, r), delete: id => next[k].delete(id), transaction: { objectStore: of } });
    fn(of([].concat(stores)[0])); if (full) throw new Error('storage full'); Object.assign(phone, next);
  };
  const queueRows = new Function('tx', 'putAll', 'packRow', 'let outboxDirty = false;\n' + cut(so, '  let revN = 0;', '  async function queue(') + 'return queueRows;')(tx, (s, rows) => tx(s, 'readwrite', x => rows.forEach(r => x.put(r))), async () => {});
  full = true; await assert.rejects(queueRows([{ id: 'a', payload: {} }], 'logdraft:u:F:harvest:'));
  assert.equal(phone.outbox.size, 0); assert.equal(phone.kv.size, 1);
  full = false; await queueRows([{ id: 'a', payload: {} }], 'logdraft:u:F:harvest:');
  assert.equal(phone.outbox.size, 1); assert.equal(phone.kv.size, 0); assert.deepEqual(asked[1], ['outbox', 'kv']); assert.ok(phone.outbox.get('a').rev);
  await queueRows([{ id: 'b', payload: {} }]); assert.equal(phone.outbox.size, 2);
  assert.match(src('log/forms.js'), /outboxRow\(kept\.ref\)\) f\.ref = kept\.ref/);
});
const rowOf = (id, kind, at) => ({ id, tries: 0, at, rev: 'r' + at, payload: R.logPayload(kind, { client_ref: id }, {}, {}, { ...c(), ref: id }) });
await test('the outbox: sent in order; refused is set aside with its reason; the others still go', async () => {
  const F = flusher((path, b) => b.p.client_ref === 'b' ? pg(500, 'P0002', 'no such zone') : { id: 1 });
  [rowOf('c', 'spray', 3), rowOf('a', 'harvest', 1), rowOf('b', 'drain', 2)].forEach(r => F.box.set(r.id, r));
  await F.doFlush();
  assert.deepEqual(F.sent, ['/rest/v1/rpc/log_harvest', '/rest/v1/rpc/log_drain', '/rest/v1/rpc/log_treatment']);
  assert.deepEqual([...F.box.keys()], ['b']); assert.equal(F.box.get('b').dead, true); assert.match(F.box.get('b').error, /no such zone/); assert.deepEqual(F.failed, [['b', true]]);
  assert.match(F.notes[0][1], /^log drain/);
  await F.doFlush(); assert.equal(F.sent.length, 3);                // set aside: not tried again by itself, and still there
  assert.ok(F.box.has('b'));
});
await test('the outbox: a server without the Log, no signal or a 500 keep the record waiting', async () => {
  for (const e of [pg(404, 'PGRST202'), new Error('Failed to fetch'), pg(500, 'XX000')]) {
    let old = true; const F = flusher(() => (old ? e : { id: 1 }));
    F.box.set('a', rowOf('a', 'harvest', 1));
    await F.doFlush(); assert.equal(F.box.get('a').dead, false); assert.equal(F.box.get('a').tries, 1);
    old = false; await F.doFlush(); assert.equal(F.box.size, 0);
  }
});
await test('the sync and the lists know the new kind', () => {
  assert.match(cut(so, 'const outboxLight', 'const unsentTasks'), /!p\.__log/); assert.match(cut(so, 'async function queue(', '// the full photos'), /!p\.__log\) keepSent/);
  assert.match(src('force-send.js'), /logRowSaid\(r\)/); assert.match(src('session.js'), /'log_board:'/);
});
console.log(`${n} tests passed`);
