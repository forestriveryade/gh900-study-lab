import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { correct, dailyPool, domains, metrics, percent, reviewPool, score, shiftDay, shuffle } from '../js/quiz.js';
import { exportHistory, importHistory, initial, KEY, storage } from '../js/storage.js';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8'));
const single = bank[0];
const multi = bank.find(q => q.answers.length > 1);
const today = '2027-01-04';
const wrong = q => [q.options.find(option => !q.answers.includes(option.id)).id];
const trial = (q, selected = q.answers, day = today) => ({
  id: q.id, selected, day, at: day + 'T12:00:00.000Z', mode: 'daily',
});

test('100問の分野配分、固定ID、重複、全選択肢の解説と公式URL', () => {
  assert.equal(bank.length, 100);
  const distribution = Object.keys(domains).map(key => bank.filter(q => q.domain === key).length);
  assert.deepEqual(distribution, [28, 13, 13, 13, 9, 15, 9]);
  assert.deepEqual(bank.map(q => q.id), Array.from({ length: 100 }, (_, i) =>
    'gh' + String(i + 1).padStart(3, '0')));
  const normalized = prompt => prompt.normalize('NFKC').replace(/[\s\p{P}]/gu, '').toLowerCase();
  assert.equal(new Set(bank.map(q => normalized(q.prompt))).size, bank.length);
  assert.deepEqual(Object.keys(domains).map(key => bank.slice(0, 30).filter(q => q.domain === key).length), [8,4,4,4,3,4,3]);
  assert.deepEqual(new Set(bank.map(q => q.level)), new Set(['初級', '中級', '上級']));
  for (const q of bank) {
    assert.match(q.id, /^gh\d+$/);
    assert.ok(Object.hasOwn(domains, q.domain));
    assert.ok(q.prompt.length > 8);
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options.map(o => o.id)).size, 4);
    assert.equal(new Set(q.options.map(o => o.text)).size, 4);
    assert.ok(q.options.every(o => o.text.trim() && o.explanation.trim().length > 8), q.id);
    assert.equal(new Set(q.options.map(o => o.explanation.trim())).size, 4, q.id);
    assert.equal(new Set(q.answers).size, q.answers.length);
    assert.ok(q.answers.length > 0 && q.answers.length < 4);
    assert.ok(q.answers.every(id => q.options.some(o => o.id === id)));
    assert.ok(['https://docs.github.com', 'https://git-scm.com'].includes(new URL(q.reference).origin), q.id);
    const choiceCount = q.prompt.match(/([234])つ選んでください/);
    assert.equal(q.answers.length, choiceCount ? Number(choiceCount[1]) : 1, q.id);
  }
});

test('単一・複数選択の完全一致、重複と余分な選択の拒否', () => {
  assert.equal(correct(single, single.answers), true);
  assert.equal(correct(single, wrong(single)), false);
  assert.equal(correct(multi, [...multi.answers].reverse()), true);
  assert.equal(correct(multi, multi.answers.slice(1)), false);
  assert.equal(correct(multi, [...multi.answers, ...wrong(multi)]), false);
  assert.equal(correct(multi, [multi.answers[0], multi.answers[0]]), false);
  assert.equal(correct(single), false);
});

test('累計と分野別集計、習得、当日重複排除と連続日数', () => {
  const history = initial();
  history.attempts = [trial(single, wrong(single), '2027-01-02'), trial(single, single.answers, '2027-01-03'),
    trial(single), trial(single), trial(multi, wrong(multi))];
  const s = metrics(bank, history, today);
  assert.equal(percent(s.hits, s.attempted), 60);
  assert.equal(s.mastered, 1);
  assert.equal(s.records.size, 2);
  assert.equal(s.streak, 3);
  assert.equal(s.todayCount, 2);
  assert.equal(s.groups.basics.hits, 3);
  assert.equal(metrics(bank, history, '2027-01-05').streak, 3);
  assert.equal(metrics(bank, history, '2027-01-06').streak, 0);
});

test('間隔反復1・3・7・14日と誤答による短縮、期限・誤答・保存抽出', () => {
  const history = initial();
  const intervals = [1, 3, 7, 14, 14];
  for (const [index, interval] of intervals.entries()) {
    const date = shiftDay(today, index);
    history.attempts.push(trial(single, single.answers, date));
    assert.equal(metrics(bank, history, date).records.get(single.id).due, shiftDay(date, interval));
  }
  history.attempts.push(trial(single, wrong(single), '2027-01-09'));
  const s = metrics(bank, history, '2027-01-10');
  assert.deepEqual(s.records.get(single.id), { streak: 0, mistakes: 1, due: '2027-01-10' });
  assert.deepEqual(reviewPool(bank, s, [], 'due', '2027-01-09'), []);
  assert.deepEqual(reviewPool(bank, s, [], 'due', '2027-01-10'), [single]);
  assert.deepEqual(reviewPool(bank, s, [], 'mistakes'), [single]);
  assert.deepEqual(reviewPool(bank, s, [multi.id], 'saved'), [multi]);
});

test('今日の問題は未回答を優先し期限到来も取り入れ、回答済みの当日分を除外', () => {
  const history = initial();
  history.attempts = [trial(single, wrong(single), '2027-01-03'), trial(multi)];
  const s = metrics(bank, history, today);
  const pool = dailyPool(bank, s, today, () => 0);
  assert.equal(pool.length, 9);
  assert.equal(new Set(pool).size, 9);
  assert.ok(pool.includes(single));
  assert.ok(!pool.includes(multi));
  assert.ok(pool.slice(0, 8).every(q => !s.records.has(q.id)));
  assert.equal(dailyPool(bank, metrics(bank, { ...history, attempts: bank.slice(0, 10).map(q => trial(q)) }, today), today).length, 0);
});

test('模擬試験は重複なし、未回答を含む採点と分野別内訳', () => {
  const shuffled = shuffle(bank, () => 0).slice(0, 30);
  assert.equal(new Set(shuffled).size, 30);
  assert.notDeepEqual(shuffled, bank.slice(0, 30));
  assert.ok(shuffled.some(q => Number(q.id.slice(2)) > 30));
  const answers = new Map(shuffled.slice(0, 24).map(q => [q.id, q.answers]));
  const result = score(shuffled, answers);
  assert.equal(result.rate, 80);
  assert.equal(result.hits, 24);
  assert.equal(Object.values(result.groups).reduce((sum, group) => sum + group.total, 0), 30);
});

test('JSONの往復、未知ID維持、不正データの拒否', () => {
  const history = initial();
  history.attempts = [trial(multi), trial({ ...single, id: 'future-001' })];
  history.bookmarks = [single.id];
  assert.deepEqual(importHistory(exportHistory(history), bank), history);
  assert.throws(() => importHistory('{', bank));
  assert.throws(() => importHistory(exportHistory({ ...history, version: 2 }), bank));
  assert.throws(() => importHistory(exportHistory({ ...history, attempts: [trial(single, ['x'])] }), bank));
  assert.throws(() => importHistory(exportHistory({ ...history, settings: { ...history.settings, examDate: '2027-02-30' } }), bank));
});

test('保存・再読込・リセットとストレージ使用不可、破損時の通知', () => {
  const backend = new Map();
  const messages = [];
  const driver = () => ({ getItem: k => backend.get(k) ?? null, setItem: (k, v) => backend.set(k, v), removeItem: k => backend.delete(k) });
  const store = storage(bank, msg => messages.push(msg), driver);
  const history = initial();
  history.attempts.push(trial(single));
  assert.equal(store.save(history), true);
  assert.deepEqual(storage(bank, assert.fail, driver).load(), history);
  assert.equal(store.reset(), true);
  assert.deepEqual(store.load(), initial());
  backend.set(KEY, '{');
  assert.deepEqual(store.load(), initial());
  const blocked = storage(bank, msg => messages.push(msg), () => { throw new Error('denied'); });
  assert.equal(blocked.save(history), false);
  assert.deepEqual(blocked.load(), initial());
  assert.equal(blocked.reset(), false);
  assert.equal(messages.length, 4);
});
