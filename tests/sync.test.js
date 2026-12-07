import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { metrics } from '../js/quiz.js';
import { KEY, initial } from '../js/storage.js';
import { attemptEvent, bookmarkEvent, materialize, migrationEvents, validEvent } from '../js/sync-model.js';
import { accountPrefix, createSync } from '../js/sync.js';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8'));
const q = bank[0];
const trial = (index = 0, selected = q.answers) =>
  ({ id: q.id, selected, mode: 'daily', at: `2027-01-04T12:00:${String(index).padStart(2, '0')}.000Z`, day: '2027-01-04' });
const legacy = { ...initial(), attempts: Array.from({ length: 10 }, (_, index) => trial(index)), bookmarks: [q.id] };

function sharedCloud() {
  const accounts = new Map();
  const watchers = new Set();
  const rows = uid => {
    if (!accounts.has(uid)) accounts.set(uid, new Map());
    return accounts.get(uid);
  };
  function send(watcher) {
    if (!watcher.online()) return;
    watcher.update([...rows(watcher.uid)].map(([key, value]) => ({ key, value })), true);
  }
  return {
    rows,
    connect(online, deferred) {
      let onAuth;
      return {
        select: uid => onAuth(uid ? { uid, email: uid + '@example.test' } : null),
        observeAuth: update => { onAuth = update; },
        logout: async () => onAuth(null),
        network: async () => {},
        listen(uid, update) {
          const watcher = { uid, update, online };
          watchers.add(watcher);
          queueMicrotask(() => { if (watchers.has(watcher)) send(watcher); });
          return () => watchers.delete(watcher);
        },
        async write(uid, entries) {
          if (deferred) await deferred();
          assert.ok(online());
          for (const { key, value } of entries) rows(uid).set(key, value);
          for (const watcher of watchers) if (watcher.uid === uid) send(watcher);
        },
      };
    },
  };
}

const disk = () => {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index],
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
};

function device(server, { storage = disk(), deferred } = {}) {
  const state = { online: true };
  const online = () => state.online;
  const transport = server.connect(online, deferred);
  const controller = createSync({ bank, changed: value => { state.history = value; },
    status: value => { state.status = value; }, warn: assert.fail, online, access: () => storage });
  controller.attach(transport);
  return { controller, transport, state, storage };
}

test('回答IDは選択順に依存せず、異なる日時・回答は別のイベントになる', () => {
  const multi = bank.find(item => item.answers.length > 1);
  const attempt = { ...trial(), id: multi.id, selected: multi.answers };
  const event = attemptEvent(attempt);
  assert.equal(attemptEvent({ ...attempt, selected: [...multi.answers].reverse() }).key, event.key);
  assert.notEqual(attemptEvent({ ...attempt, selected: ['d'] }).key, event.key);
  assert.notEqual(attemptEvent({ ...attempt, at: trial(1).at }).key, event.key);
  assert.equal(validEvent(event.key, event.value, bank), true);
  assert.equal(validEvent(event.key, { ...event.value, id: q.id }, bank), false);
});

test('同時のブックマーク更新・取り消し・順序が逆の配送でも同じ結果に収束する', () => {
  const seed = migrationEvents(legacy).at(-1);
  const add = bookmarkEvent(q.id, true, 0, 100, '00000000-0000-0000-0000-000000000001');
  const remove = bookmarkEvent(q.id, false, 0, 100, '00000000-0000-0000-0000-000000000002');
  for (const events of [[seed, add, remove], [remove, add, seed], [remove, seed, add]]) {
    assert.deepEqual(materialize(events.map(({ key, value }) => [key, value])).bookmarks, []);
  }
  const restore = bookmarkEvent(q.id, true, 100, 10);
  assert.equal(restore.value.clock, 101);
  assert.deepEqual(materialize([remove, restore].map(({ key, value }) => [key, value])).bookmarks, [q.id]);
});

test('既存10問を非破壊コピーし、別端末で集計・復習予定を復元、リトライ時は重複しない', async () => {
  const server = sharedCloud();
  const pc = device(server);
  const phone = device(server);
  const original = JSON.stringify(legacy);
  pc.storage.setItem(KEY, original);
  pc.transport.select('learner');
  phone.transport.select('learner');
  assert.equal(pc.controller.migrate(legacy), 11);
  assert.equal(pc.controller.migrate(legacy), 0);
  await tick();
  assert.equal(pc.storage.getItem(KEY), original);
  assert.equal(phone.state.history.attempts.length, 10);
  assert.equal(pc.state.status.pending, 0);
  assert.ok(pc.state.status.last);
  const summary = metrics(bank, phone.state.history, '2027-01-04');
  assert.equal(summary.hits, 10);
  assert.equal(summary.groups.basics.hits, 10);
  assert.equal(summary.records.get(q.id).due, '2027-01-18');
  assert.deepEqual(phone.state.history.bookmarks, [q.id]);
  assert.equal(phone.controller.migrate(legacy), 0);
});

test('オフラインの回答は再読み込み後も保持され、別端末の回答を失わずに再送する', async () => {
  const server = sharedCloud();
  const laptop = device(server);
  const phone = device(server);
  laptop.transport.select('learner');
  phone.transport.select('learner');
  await tick();
  phone.state.online = false;
  phone.controller.addAttempts([trial(1)]);
  laptop.controller.addAttempts([trial(2)]);
  const restored = device(server, { storage: phone.storage });
  restored.state.online = false;
  restored.transport.select('learner');
  assert.deepEqual(restored.state.history.attempts, [trial(1)]);
  assert.equal(restored.state.status.pending, 1);
  await tick();
  restored.state.online = true;
  await restored.controller.reconnect();
  await tick();
  assert.equal(restored.state.status.pending, 0);
  assert.deepEqual(laptop.state.history.attempts.map(item => item.at).sort(), [trial(1).at, trial(2).at]);
});

test('ログアウトとアカウント切り替え時に未送信の回答が混入しない', async () => {
  const server = sharedCloud();
  let release;
  const app = device(server, { deferred: () => new Promise(resolve => { release = resolve; }) });
  app.transport.select('first');
  app.controller.addAttempts([trial()]);
  await app.controller.authenticate(false);
  assert.equal(app.state.history, null);
  app.transport.select('second');
  assert.deepEqual(app.state.history.attempts, []);
  release();
  await tick();
  assert.equal(server.rows('second').size, 0);
  assert.ok(app.storage.getItem(accountPrefix + 'first:' + attemptEvent(trial()).key));
  app.transport.select('first');
  assert.equal(app.state.history.attempts.length, 1);
});
