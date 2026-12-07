import assert from 'node:assert/strict';
import { attemptEvent } from '../js/sync-model.js';

const project = 'demo-gh900';
const auth = 'http://127.0.0.1:9099';
const api = 'http://127.0.0.1:8086/v1/projects/' + project + '/databases/(default)/documents';

async function makeUser() {
  const response = await fetch(auth + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: crypto.randomUUID() + '@example.test', password: 'test-only-password', returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  return response.json();
}

function request(method, path, token, fields) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch(api + '/' + path, { method, headers, body: fields && JSON.stringify({ fields }) });
}

const learner = await makeUser();
const other = await makeUser();
const event = attemptEvent({ id: 'gh001', selected: ['a'], at: '2027-01-04T12:00:00.000Z',
  day: '2027-01-04', mode: 'daily' });
const fields = Object.fromEntries(Object.entries(event.value).map(([key, value]) =>
  [key, Array.isArray(value) ? { arrayValue: { values: value.map(stringValue => ({ stringValue })) } } : { stringValue: value }]));
const path = 'users/' + learner.localId + '/studyEvents';
const document = path + '/' + event.key;

assert.equal((await request('PATCH', document, learner.idToken, fields)).status, 200, '本人が作成');
assert.equal((await request('PATCH', document, learner.idToken, fields)).status, 200, '同一データの再送');
assert.equal((await request('GET', document, learner.idToken)).status, 200, '本人が取得');
assert.equal((await request('GET', path, learner.idToken)).status, 200, '本人の一覧');
assert.equal((await request('GET', document, other.idToken)).status, 403, '他人による読み取り拒否');
assert.equal((await request('GET', path, other.idToken)).status, 403, '他人による一覧取得拒否');
assert.equal((await request('PATCH', document, other.idToken, fields)).status, 403, '他人による書き込み拒否');
assert.equal((await request('PATCH', path + '/a_new', other.idToken, fields)).status, 403, '他人のパスへの新規作成拒否');
assert.equal((await request('GET', document)).status, 403, '未認証読み取り拒否');
assert.equal((await request('PATCH', document, learner.idToken, { ...fields, mode: { stringValue: 'exam' } })).status, 403, '既存回答の改変拒否');
assert.equal((await request('DELETE', document, learner.idToken)).status, 403, '既存回答の削除拒否');
assert.equal((await request('PATCH', path + '/a_bad', learner.idToken, { ...fields, id: { stringValue: 'invalid/id' } })).status, 403, '不正データの作成拒否');

const bookmark = { kind: { stringValue: 'bookmark' }, id: { stringValue: 'gh001' },
  saved: { booleanValue: true }, clock: { integerValue: '0' } };
assert.equal((await request('PATCH', path + '/s_gh001', learner.idToken, bookmark)).status, 200, '移行したブックマーク');
const operation = path + '/b_00000000-0000-0000-0000-000000000001';
assert.equal((await request('PATCH', operation, learner.idToken, { ...bookmark,
  saved: { booleanValue: false }, clock: { integerValue: '2027' } })).status, 200, '取り消しの保存');
console.log('Firebase Emulator: 本人アクセス、再送、ブックマーク、第三者・未認証・改変・削除の拒否を確認');
