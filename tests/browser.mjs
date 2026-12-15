import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const base = process.env.STUDY_LAB_URL ?? 'http://127.0.0.1:3000/gh900-study-lab/';
const endpoint = process.env.STUDY_LAB_CDP ?? 'http://127.0.0.1:9333';
const target = await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' }).then(r => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
const errors = [];
const pending = new Map();
let request = 0;

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
});

async function call(method, params = {}) {
  const id = ++request;
  const response = await new Promise(resolve => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  if (response.error) throw new Error(response.error.message);
  return response.result;
}

async function evaluate(expression) {
  const response = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  assert.equal(response.exceptionDetails, undefined, JSON.stringify(response.exceptionDetails));
  return response.result.value;
}

async function until(expression) {
  for (let i = 0; i < 60; i++) {
    if (await evaluate(expression)) return;
    await wait(50);
  }
  assert.fail('画面状態を待機: ' + expression);
}

const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const action = name => click(`[data-action="${name}"]`);
const onPage = title => until(`document.querySelector('h1')?.textContent === ${JSON.stringify(title)}`);

async function dimensions(width, height) {
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'ビューポート幅 ' + width);
}

try {
  await call('Runtime.enable');
  await call('Page.enable');
  await call('Network.enable');
  await call('Page.navigate', { url: base });
  await onPage('ダッシュボード');
  await evaluate("localStorage.removeItem('gh900-study-lab:v1')");
  await call('Page.navigate', { url: base });
  await onPage('ダッシュボード');
  for (const width of [320, 390, 768, 1440]) await dimensions(width, 850);
  await dimensions(390, 844);

  await click('nav a[href="#daily"]');
  await onPage('今日の10問');
  await action('daily');
  assert.match(await evaluate("document.querySelector('.quiz-meta').textContent"), /1 \/ 10/);
  await dimensions(320, 700);
  await action('bookmark');
  await evaluate(`{
    const inputs = [...document.querySelectorAll('#answer input')];
    for (const input of inputs.slice(0, inputs[0].type === 'radio' ? 1 : 2)) input.click();
  }`);
  await click('#answer button[type=submit]');
  await until("Boolean(document.querySelector('.feedback'))");
  assert.equal(await evaluate("document.querySelectorAll('.explanations li').length"), 4);

  await click('nav a[href="#review"]');
  await onPage('復習');
  await click('a[href="#review/saved"]');
  await until("Boolean(document.querySelector('.history-item'))");

  await click('nav a[href="#domains"]');
  await onPage('分野別学習');
  assert.equal(await evaluate("document.querySelectorAll('.domain-tile').length"), 7);

  await click('nav a[href="#exam"]');
  await onPage('模擬試験');
  await action('exam');
  await until("document.querySelector('#timer')?.textContent.includes('残り')");
  assert.equal(await evaluate("document.querySelectorAll('.number-grid button').length"), 30);
  await click('#answer input');
  const choice = await evaluate("document.querySelector('#answer input:checked').value");
  await action('next');
  await action('prev');
  assert.equal(await evaluate("document.querySelector('#answer input:checked').value"), choice);
  assert.equal(await evaluate("document.querySelectorAll('.explanations').length"), 0);
  await evaluate("window.confirm = () => true");
  await action('finish');
  await onPage('模擬試験の結果');
  assert.equal(await evaluate("document.querySelectorAll('details').length"), 30);
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('gh900-study-lab:v1')).attempts.length"), 2);

  await click('nav a[href="#history"]');
  await onPage('履歴・設定');
  await dimensions(320, 700);
  await evaluate(`{
    const input = document.querySelector('#import-file');
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify({
      version:1, attempts:[], bookmarks:[], settings:{ examDate:'2027-02-01', minutes: 1, theme:'dark' }
    })], 'import.json', { type: 'application/json' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles:true }));
  }`);
  await until("document.documentElement.dataset.theme === 'dark'");
  assert.equal(await evaluate("document.querySelector('[name=minutes]').value"), '1');

  await click('nav a[href="#exam"]');
  await onPage('模擬試験');
  await action('exam');
  await evaluate('{ const now = Date.now(); Date.now = () => now + 61000; }');
  await onPage('模擬試験の結果');
  assert.match(await evaluate("document.querySelector('#view').textContent"), /制限時間に達しました/);

  await evaluate('navigator.serviceWorker.ready.then(() => true)');
  await call('Page.navigate', { url: base });
  await onPage('ダッシュボード');
  await until('Boolean(navigator.serviceWorker.controller)');
  await call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await call('Page.navigate', { url: base });
  await onPage('ダッシュボード');
  assert.match(await evaluate("document.querySelector('#view').textContent"), /100 問/);
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark');
  assert.deepEqual(errors, []);
  console.log('Chromium: レスポンシブ・サブパス・通常学習・復習・模試・履歴・オフライン・実行時例外を検証');
} finally {
  ws.close();
  await fetch(endpoint + '/json/close/' + target.id);
}
