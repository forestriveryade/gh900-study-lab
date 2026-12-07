import { correct, dailyPool, day, domains, metrics, percent, reviewPool, score, shuffle } from './quiz.js';
import { exportHistory, importHistory, initial, storage } from './storage.js';
import { firebaseConfig } from './firebase-config.js';
import { createSync } from './sync.js';

const view = document.querySelector('#view');
const notice = document.querySelector('#notice');
const nav = document.querySelector('#nav');
const theme = document.querySelector('#theme');
const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  book: '<path d="M12 5c-4-3-8-2-10-1v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-2-1-6-2-10 1zm0 0v16"/>',
  repeat: '<path d="M20 7H6a3 3 0 0 0-3 3m14-6 3 3-3 3M4 17h14a3 3 0 0 0 3-3M7 14l-3 3 3 3"/>',
  file: '<path d="M6 3h9l4 4v14H6zM9 11h7m-7 5h7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  git: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10m0-3c7 0 12-1 12-6"/>',
  box: '<path d="m12 3 9 5-9 5-9-5zm9 5v8l-9 5-9-5V8m9 5v8"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2c0-5 14-5 14 0v2M17 5a3 3 0 0 1 0 6m1 3q4 1 4 4v2"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16"/>',
  shield: '<path d="m12 2 8 4v6c0 5-8 10-8 10s-8-5-8-10V6z"/><path d="m8 12 3 3 5-6"/>',
  heart: '<path d="M12 21 3 12C-2 6 6 1 12 7c6-6 14-1 9 5z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[char]);
const header = (title, description = '') => `<div class="page-head"><h1 tabindex="-1">${title}</h1>${description ? `<p>${description}</p>` : ''}</div>`;
const link = (href, label, style = '') => `<a class="button ${style}" href="${href}">${label}</a>`;
const button = (action, label, style = 'secondary', extra = '') => `<button type="button" class="button ${style}" data-action="${action}" ${extra}>${label}</button>`;
const meter = (value, max, label) => `<meter min="0" max="${Math.max(1, max)}" value="${value}" aria-label="${label}"></meter>`;
const domainIcon = key => `<span class="domain-marker">${icon(domains[key][2])}</span>`;
const modes = { daily: '今日の10問', domain: '分野別学習', review: '復習', exam: '模擬試験' };
const bankResponse = fetch('./data/questions.json');
let bank;
let history;
let store;
let guest;
let sync;
let signedIn = false;
const syncPanel = document.querySelector('#sync-panel');
const syncControls = Object.fromEntries(['login', 'logout', 'copy', 'status', 'last', 'copy-info']
  .map(id => [id, document.querySelector('#sync-' + id)]));
let session;
let examResult;
let route = 'dashboard';

function alertUser(message) {
  notice.textContent = message;
  notice.hidden = false;
}

function applyTheme() {
  const value = history.settings.theme;
  if (value === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = value;
  const labels = { system: '端末に合わせる', light: 'ライト', dark: 'ダーク' };
  theme.title = `テーマを切り替える（現在: ${labels[value]}）`;
  theme.setAttribute('aria-label', theme.title);
}

function setTheme(value) {
  history.settings.theme = value;
  store.save(guest);
  applyTheme();
}

function record(answers, mode, date = new Date()) {
  const attempts = answers.map(([q, selected]) =>
    ({ id: q.id, selected, mode, day: day(date), at: date.toISOString() }));
  if (signedIn) sync.addAttempts(attempts);
  else {
    guest.attempts.push(...attempts);
    store.save(guest);
  }
}

function syncStatus(state) {
  const { account, authReady, pending, confirmed, online, error, waiting, last } = state;
  const label = account ? (account.email || 'Googleアカウント') + ' · ' : '';
  let message;
  if (error) message = error;
  else if (!authReady) message = 'Googleログインを準備しています。';
  else if (!online) message = pending ? `オフライン · ${pending}件を送信待ち` : 'オフライン · このブラウザで学習できます。';
  else if (!account) message = 'ログアウト中 · 端末内の履歴を表示しています。';
  else if (pending) message = `同期中 · ${pending}件を送信待ち`;
  else message = confirmed ? '同期済み' : 'クラウドの履歴を確認しています。';
  if (syncControls.status.textContent !== label + message) syncControls.status.textContent = label + message;
  syncControls.login.hidden = !authReady || Boolean(account);
  syncControls.logout.hidden = !account;
  syncControls.copy.hidden = !account;
  syncControls['copy-info'].hidden = !account;
  syncControls.login.disabled = waiting || !online;
  syncControls.logout.disabled = waiting;
  syncControls.copy.disabled = waiting || !(guest.attempts.length || guest.bookmarks.length);
  const time = last && new Date(last);
  syncControls.last.hidden = !time || !Number.isFinite(time.getTime());
  if (!syncControls.last.hidden) syncControls.last.textContent = '最終同期 ' + time.toLocaleString('ja-JP');
}

function applyCloudHistory(data, profileChanged) {
  if (!data && !signedIn) return;
  signedIn = Boolean(data);
  history = data ? { ...initial(), attempts: data.attempts, bookmarks: data.bookmarks, settings: guest.settings } : guest;
  if (profileChanged) {
    session = null;
    examResult = null;
  }
  // Never replace question controls or in-progress settings edits on a remote update.
  if (profileChanged || (!session && !examResult && !document.activeElement?.closest('#settings'))) render();
  else {
    for (const control of view.querySelectorAll('[data-action="bookmark"]')) {
      const saved = history.bookmarks.includes(control.dataset.key);
      control.setAttribute('aria-pressed', String(saved));
      control.textContent = saved ? '★ ブックマーク済み' : '☆ ブックマーク';
    }
  }
}

function setupSync() {
  if (!firebaseConfig?.projectId || !firebaseConfig.apiKey || !firebaseConfig.authDomain || !firebaseConfig.appId) {
    syncControls.status.textContent = 'クラウド同期の設定待ちです。端末内の学習とJSONの入出力を利用できます。';
    return;
  }
  sync = createSync({ bank, changed: applyCloudHistory, status: syncStatus, warn: alertUser });
  syncControls.login.onclick = () => sync.authenticate(true);
  syncControls.logout.onclick = () => sync.authenticate(false);
  syncControls.copy.onclick = () => {
    if (!confirm(`このブラウザの回答${guest.attempts.length}件とブックマークを、現在のGoogleアカウントにコピーしますか？`)) return;
    const added = sync.migrate(guest);
    alertUser(added ? `${added}件を同期に追加しました。元の端末履歴は保持されます。` : 'この端末の履歴はすでに追加されています。');
  };
  window.addEventListener('storage', event => sync.storageChanged(event.key, event.newValue));
  let initializing = false;
  let ready = false;
  async function initialize() {
    if (initializing || ready) return;
    initializing = true;
    try {
      const { connectFirebase } = await import('./firebase-client.js');
      sync.attach(await connectFirebase(firebaseConfig));
      ready = true;
    } catch {
      syncControls.status.textContent = '同期サービスを読み込めません。端末内で学習できます。接続を確認して再度開いてください。';
    } finally {
      initializing = false;
    }
  }
  window.addEventListener('online', () => ready ? sync.reconnect() : initialize());
  window.addEventListener('offline', () => sync.reconnect());
  void initialize();
}

function domainRows(summary, keys = Object.keys(domains)) {
  return `<div class="domain-list">${keys.map(key => {
    const [name, weight] = domains[key];
    const stats = summary.groups[key];
    const rate = percent(stats.hits, stats.attempted);
    return `<a class="domain-row" href="#domains/${key}">
      ${domainIcon(key)}<span><b>${name}</b><small>出題比率 ${weight} · 習得 ${stats.mastered}/${stats.total}</small>
      ${meter(rate, 100, name + 'の正答率')}</span><strong>${stats.attempted ? rate + '%' : '未学習'}</strong>
    </a>`;
  }).join('')}</div>`;
}

function dashboard(summary) {
  const total = bank.length;
  const progress = Math.min(10, summary.todayCount);
  const target = history.settings.examDate;
  const days = target ? Math.round((Date.parse(target) - Date.parse(day())) / 86400000) : null;
  const stats = [
    ['book', '総問題数', total + ' 問', '公式試験範囲 7分野'],
    ['file', '回答済み', summary.records.size + ' 問', `全${total}問中`],
    ['target', '累計正答率', summary.attempted ? percent(summary.hits, summary.attempted) + '%' : '—', `全${summary.attempted}回答`],
    ['check', '問題習得率', percent(summary.mastered, total) + '%', `${summary.mastered}問で連続2回正解`],
    ['bolt', '連続学習', summary.streak + ' 日', '学習を続けた日数'],
    ['clock', '受験まで', days === null ? '未設定' : days < 0 ? '経過' : days + ' 日', target || '<a href="#history">受験日を設定</a>'],
  ];
  const weak = Object.keys(domains).filter(key => {
    const stats = summary.groups[key];
    return stats.attempted && stats.hits / stats.attempted < .8;
  }).sort((a, b) => {
    const x = summary.groups[a], y = summary.groups[b];
    return x.hits / x.attempted - y.hits / y.attempted;
  });
  const due = reviewPool(bank, summary, [], 'due').length;
  return header('ダッシュボード', 'GitHub Foundations の学習進捗を確認しましょう。') +
    `<section class="hero"><div><div class="hero-kicker">${icon('bolt')} 今日の学習</div>
      <h2>${progress === 10 ? '今日の目標を達成しました' : '今日の10問'}</h2>
      <p>目安15分 · 本日の進捗 <b>${progress} / 10 問</b></p>${meter(progress, 10, '本日の進捗')}</div>
      ${link(progress === 10 ? '#review' : '#daily', progress === 10 ? '復習を確認 →' : '学習を始める →')}
    </section><div class="stats">${stats.map(([symbol, label, value, caption]) =>
      `<section class="stat"><div class="stat-label">${icon(symbol)}${label}</div><strong>${value}</strong><small>${caption}</small></section>`).join('')}</div>
    <div class="dashboard-grid"><section class="panel"><div class="section-head"><h2>分野別の成績</h2><a href="#domains">分野別学習 →</a></div>${domainRows(summary)}</section>
    <div class="side-stack"><section class="panel"><h2>苦手分野</h2><div class="callout">${weak.length ?
      domainRows(summary, weak) : '<p class="muted">学習を進めると、正答率80%未満の分野がここに表示されます。</p>'}</div></section>
    <section class="panel"><h2>復習のタイミング</h2><div class="callout"><p class="muted">期限到来の問題 <strong>${due} 問</strong></p><a href="#review">復習リストを開く →</a></div></section></div></div>`;
}

function domainsPage(summary, key) {
  if (Object.hasOwn(domains, key)) {
    const [name, weight] = domains[key];
    const stats = summary.groups[key];
    return header(name, '公式試験の出題比率 ' + weight) +
      `<section class="panel"><h2>分野の進捗</h2><p>習得 ${stats.mastered} / ${stats.total}問 · 正答率 ${stats.attempted ? percent(stats.hits, stats.attempted) + '%' : '未学習'}</p>
      <div class="actions">${button('domain', 'この分野を学習', '', `data-key="${key}"`)}${link('#domains', '分野一覧', 'secondary')}</div></section>`;
  }
  return header('分野別学習', '7分野から選び、習得状況を確認できます。') +
    `<div class="domain-grid">${Object.entries(domains).map(([id, [name, weight]]) => {
      const stats = summary.groups[id];
      return `<section class="domain-tile">${domainIcon(id)}<h2>${name}</h2><p class="muted">試験比率 ${weight} · 全${stats.total}問</p>
        ${meter(stats.mastered, stats.total, '習得済み')}${link('#domains/' + id, `習得 ${stats.mastered}/${stats.total}問 →`, 'secondary')}</section>`;
    }).join('')}</div>`;
}

function reviewPage(summary, filter = 'due') {
  const filters = { due: '期限到来', mistakes: '過去の誤答', saved: 'ブックマーク' };
  if (!Object.hasOwn(filters, filter)) filter = 'due';
  const questions = reviewPool(bank, summary, history.bookmarks, filter);
  return header('復習', '復習間隔は1日、3日、7日、14日。間違えた問題は翌日から復習できます。') +
    `<div class="actions">${Object.entries(filters).map(([key, label]) =>
      link('#review/' + key, label, key === filter ? '' : 'secondary')).join('')}</div>
      <section class="panel"><div class="section-head"><h2>${filters[filter]} · ${questions.length} 問</h2>
      ${questions.length ? button('review', '復習を始める', '', `data-key="${filter}"`) : ''}</div>
      ${questions.length ? questions.map(q => {
        const record = summary.records.get(q.id);
        return `<div class="history-item"><b>${escape(q.prompt)}</b><span class="muted">誤答 ${record?.mistakes ?? 0} 回 · 次回 ${record?.due ?? '未回答'}</span></div>`;
      }).join('') : '<p class="muted">このリストの対象問題はありません。</p>'}</section>`;
}

function historyPage(summary) {
  const byId = new Map(bank.map(q => [q.id, q]));
  const dates = [...summary.dates.keys()].sort().slice(-14);
  const trials = [...history.attempts].sort((a, b) => b.at.localeCompare(a.at));
  return header('履歴・設定', '学習の記録を確認し、端末間でデータを移行できます。') +
    `<section class="panel"><h2>学習設定</h2>
      <form id="settings" class="settings-row"><label>受験予定日<input type="date" name="examDate" value="${history.settings.examDate}"></label>
      <label>模試の制限時間（分）<input type="number" name="minutes" min="1" max="180" required value="${history.settings.minutes}"></label>
      <label>表示テーマ<select name="theme">${[['system','端末に合わせる'],['light','ライト'],['dark','ダーク']].map(([id,label]) =>
        `<option value="${id}" ${id === history.settings.theme ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <button class="button" type="submit">設定を保存</button></form></section>
    <section class="panel"><h2>正答率の推移</h2>${dates.length ? `<div class="trend">${dates.map(date => {
      const stats = summary.dates.get(date);
      const rate = percent(stats.hits, stats.attempted);
      return `<div><b>${rate}%</b><svg viewBox="0 0 30 100" preserveAspectRatio="none" aria-hidden="true"><rect x="5" y="${100-rate}" width="20" height="${rate}" rx="2"/></svg><span>${date.slice(5)}</span></div>`;
    }).join('')}</div>` : '<p class="muted">回答すると日ごとの正答率が表示されます。</p>'}</section>
    <section class="panel"><h2>分野別成績</h2>${domainRows(summary)}</section>
    <section class="panel"><h2>回答履歴</h2><p class="muted">${trials.length} 件 · <a href="#review">復習対象</a> · <a href="#review/saved">ブックマーク ${history.bookmarks.length} 件</a></p>
      ${trials.map(trial => {
        const q = byId.get(trial.id);
        const ok = q && correct(q, trial.selected);
        return `<div class="history-item"><b>${escape(q?.prompt ?? trial.id)}</b><span class="muted"><time datetime="${trial.day}">${trial.day}</time> · ${modes[trial.mode]} · ${q ? (ok ? '正解' : '不正解') : '問題データなし'}</span>${q ? `<span class="muted">回答 · ${q.options.filter(option => trial.selected.includes(option.id)).map(option => escape(option.text)).join(' / ')}</span>` : ''}</div>`;
      }).join('')}</section>
    <section class="panel"><h2>データ管理</h2><p class="muted">${signedIn ?
      'インポートした回答とブックマークをアカウントに追加します。' :
      'インポートすると端末内の履歴と設定が置き換わります。'}</p>
      <div class="actions">${button('export', 'JSONをエクスポート')}${button('import', 'JSONをインポート')}${signedIn ? '' : button('reset', '履歴をリセット')}</div>
      <input id="import-file" type="file" accept=".json,application/json" hidden></section>`;
}

const examNote = '学習目標は正答率80%です。実際の認定試験の換算スコアや合格判定とは異なります。';

function examPage() {
  if (examResult) {
    const { questions, selected, timedOut } = examResult;
    const result = score(questions, selected);
    return header('模擬試験の結果', examNote) +
      `<section class="panel"><h2>${result.rate}% · ${result.hits} / ${result.total} 問正解</h2>
      <p>${timedOut ? '制限時間に達しました。' : ''}${result.hits / result.total >= .8 ? '学習目標に到達しました。' : '学習目標まで、解説を読みながら復習しましょう。'}</p>
      ${Object.entries(result.groups).map(([key, stats]) => `<div class="history-item">${domains[key][0]} · ${stats.hits}/${stats.total} · ${percent(stats.hits, stats.total)}%</div>`).join('')}</section>
      <section class="panel"><h2>全問題の解説</h2>${questions.map((q, i) => {
        const answer = selected.get(q.id);
        const outcome = answer ? (correct(q, answer) ? '正解' : '不正解') : '未回答';
        return `<details class="result-item"><summary>${i+1}. ${outcome} · ${escape(q.prompt)}</summary>
         ${explanation(q, answer)}${bookmark(q)}</details>`;
      }).join('')}</section>${button('exam', 'もう一度受ける', '')}`;
  }
  return header('模擬試験', examNote) +
    `<section class="panel"><h2>30問の模擬試験</h2><p>制限時間 ${history.settings.minutes} 分 · ${link('#history', '時間を設定', 'secondary')}</p>
    <p class="muted">終了まで正解は表示されません。問題番号から回答を見直せます。</p>
    ${button('exam', '模擬試験を始める', '')}</section>`;
}

function bookmark(q) {
  const saved = history.bookmarks.includes(q.id);
  return button('bookmark', saved ? '★ ブックマーク済み' : '☆ ブックマーク', 'secondary',
    `data-key="${escape(q.id)}" aria-pressed="${saved}"`);
}

function explanation(q, selected = []) {
  return `<ul class="explanations">${q.options.map(option => {
    const isAnswer = q.answers.includes(option.id);
    return `<li><b class="${isAnswer ? 'good' : 'muted'}">${isAnswer ? '正解の選択肢' : '不正解の選択肢'}</b>
      ${escape(option.text)}${selected.includes(option.id) ? '（あなたの回答）' : ''}<br>${escape(option.explanation)}</li>`;
  }).join('')}</ul><p><a href="${escape(q.reference)}" target="_blank" rel="noopener">公式ドキュメントを読む ↗</a></p>`;
}

function studyPage() {
  const { questions, index, mode, selected, graded, orders, deadline } = session;
  const exam = mode === 'exam';
  if (index >= questions.length) {
    const result = score(questions, selected);
    return header('学習セッション完了', `${result.total}問中${result.hits}問正解（${result.rate}%）`) +
      link('#dashboard', 'ダッシュボードへ') + ' ' + link('#review', '復習リストへ', 'secondary') + ' ' +
      button('leave', '学習メニューへ', 'secondary');
  }
  const q = questions[index];
  const answer = selected.get(q.id) ?? [];
  const locked = graded.has(q.id);
  const type = q.answers.length === 1 ? 'radio' : 'checkbox';
  return `<div class="quiz-wrap">${header(modes[mode])}
    <section class="panel">
    <div class="quiz-meta"><p>問題 ${index + 1} / ${questions.length}</p>${exam ?
      `<p id="timer" role="timer" data-deadline="${deadline}"></p>` : bookmark(q)}</div>
    ${meter(exam ? selected.size : index + Number(locked), questions.length, '回答済みの問題数')}
    <p class="muted">${domains[q.domain][0]} · ${escape(q.level)} · ${type === 'radio' ? '1つ選択' : `${q.answers.length}つ選択`}</p>
    <form id="answer"><fieldset ${locked ? 'disabled' : ''}><legend>${escape(q.prompt)}</legend>
      <div class="choices">${orders.get(q.id).map(option => `<label class="choice"><input type="${type}" name="answer"
        value="${escape(option.id)}" ${answer.includes(option.id) ? 'checked' : ''}>${escape(option.text)}</label>`).join('')}</div>
    </fieldset>
    ${exam ? `<div class="actions">${button('prev', '前の問題', 'secondary', index === 0 ? 'disabled' : '')}
      ${button('next', '次の問題', 'secondary', index >= questions.length - 1 ? 'disabled' : '')}</div>` :
      locked ? '' : '<button class="button" type="submit">回答を確認</button>'}
    </form>
    ${locked ? `<div class="feedback ${correct(q, answer) ? 'good' : 'bad'}" role="status" tabindex="-1">
      <h2>${correct(q, answer) ? '正解' : '不正解'}</h2></div>${explanation(q, answer)}${button('next', index + 1 === questions.length ? '学習結果を見る' : '次の問題', '')}` : ''}
    </section>
    ${exam ? `<section class="panel"><h2>見直し · ${selected.size}/${questions.length}問回答済み</h2>
      <div class="number-grid">${questions.map((item, i) => button('jump', String(i+1), 'secondary ' + (selected.has(item.id) ? 'answered' : ''),
        `data-key="${i}" ${index === i ? 'aria-current="step"' : ''} aria-label="問題${i+1}、${selected.has(item.id) ? '回答済み' : '未回答'}"`)).join('')}</div>
      ${button('finish', '試験を終了して採点', '')}</section>` : ''}
    </div>`;
}

function start(mode, questions, minutes = 0) {
  if (!questions.length) return;
  if (session?.mode === 'exam' && !confirm('進行中の模試を破棄して、新しい学習を始めますか？')) return;
  session = {
    mode, route, questions, index: 0, selected: new Map(), graded: new Set(),
    orders: new Map(questions.map(q => [q.id, shuffle(q.options)])),
    deadline: Date.now() + minutes * 60000,
  };
  examResult = null;
  render(true);
}

function finishExam(timedOut = false) {
  const { questions, selected } = session;
  const date = new Date();
  record(questions.filter(q => selected.has(q.id)).map(q => [q, selected.get(q.id)]), 'exam', date);
  examResult = { questions, selected, timedOut };
  session = null;
  if (route !== 'exam') location.hash = 'exam';
  else render(true);
}

function updateTimer() {
  if (session?.mode !== 'exam') return;
  const seconds = Math.max(0, Math.ceil((session.deadline - Date.now()) / 1000));
  const timer = document.querySelector('#timer');
  if (timer) timer.textContent = `残り ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  if (!seconds) finishExam(true);
}

function render(focus = false) {
  const parts = location.hash.slice(1).split('/');
  const [page, key] = parts;
  route = ['dashboard', 'daily', 'domains', 'review', 'exam', 'history'].includes(page) ? page : 'dashboard';
  if ((page === 'domains' && Object.hasOwn(domains, key)) ||
      (page === 'review' && ['due', 'mistakes', 'saved'].includes(key))) route += '/' + key;
  const current = route.split('/')[0];
  syncPanel.hidden = current !== 'history';
  for (const a of nav.querySelectorAll('a')) {
    if (a.hash === '#' + current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const summary = metrics(bank, history);
  if (session?.route === route) view.innerHTML = studyPage();
  else if (current === 'daily') {
    const pool = dailyPool(bank, summary);
    view.innerHTML = header('今日の10問', '約15分。未回答の問題を中心に、復習が必要な問題にも取り組みます。') +
      `<section class="panel"><h2>本日の進捗 ${Math.min(10, summary.todayCount)} / 10 問</h2>
      ${pool.length ? button('daily', '今日の学習を始める', '') : '<p>今日の目標を達成しました。</p>'}</section>`;
  } else if (current === 'domains') view.innerHTML = domainsPage(summary, key);
  else if (current === 'review') view.innerHTML = reviewPage(summary, key);
  else if (current === 'exam') view.innerHTML = examPage();
  else if (current === 'history') view.innerHTML = historyPage(summary);
  else view.innerHTML = dashboard(summary);
  if (session?.mode === 'exam' && session.route !== route) {
    view.insertAdjacentHTML('afterbegin', `<p class="panel"><a href="#exam">進行中の模擬試験に戻る →</a></p>`);
  }
  if (focus) view.querySelector('h1')?.focus();
  updateTimer();
}

view.addEventListener('click', event => {
  const control = event.target.closest('button[data-action]');
  if (!control) return;
  const { action, key } = control.dataset;
  const summary = metrics(bank, history);
  if (action === 'leave') {
    session = null;
    render(true);
  }
  if (action === 'daily') start('daily', dailyPool(bank, summary));
  if (action === 'domain') start('domain', shuffle(bank.filter(q => q.domain === key)));
  if (action === 'review') start('review', shuffle(reviewPool(bank, summary, history.bookmarks, key)));
  if (action === 'exam') start('exam', shuffle(bank).slice(0, 30), history.settings.minutes);
  if (action === 'bookmark') {
    const existing = history.bookmarks.includes(key);
    if (signedIn) sync.setBookmark(key, !existing);
    else {
      guest.bookmarks = existing ? guest.bookmarks.filter(id => id !== key) : [...guest.bookmarks, key];
      store.save(guest);
    }
    control.setAttribute('aria-pressed', String(!existing));
    control.textContent = existing ? '☆ ブックマーク' : '★ ブックマーク済み';
  }
  if (['next', 'prev', 'jump'].includes(action)) {
    if (action === 'jump') session.index = Number(key);
    else session.index += action === 'next' ? 1 : -1;
    render(true);
    view.querySelector('legend')?.scrollIntoView({ block: 'nearest' });
  }
  if (action === 'finish' && confirm(`回答済み ${session.selected.size}/${session.questions.length}問。試験を終了して採点しますか？`)) finishExam();
  if (action === 'export') {
    const url = URL.createObjectURL(new Blob([exportHistory(history)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'gh900-history-' + day() + '.json';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (action === 'import') view.querySelector('#import-file').click();
  if (action === 'reset' && !signedIn && confirm('この端末の学習履歴、ブックマーク、設定を削除しますか？') && store.reset()) {
    guest = history = initial();
    session = null;
    examResult = null;
    applyTheme();
    alertUser('履歴をリセットしました。');
    render();
  }
});

view.addEventListener('change', async event => {
  if (event.target.id === 'import-file') {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const candidate = importHistory(await file.text(), bank);
      if (signedIn) {
        if (confirm('このファイルの回答とブックマークを現在のGoogleアカウントに追加しますか？')) {
          const count = sync.migrate(candidate);
          alertUser(`${count}件を同期に追加しました。`);
        }
      } else if (confirm('インポートしたデータで現在の端末履歴と設定を置き換えますか？')) {
        guest = history = candidate;
        session = null;
        examResult = null;
        if (store.save(guest)) alertUser('学習履歴をインポートしました。');
        applyTheme();
        render();
      }
    } catch {
      alertUser('インポートできません。学習履歴JSONの形式を確認してください。');
    } finally {
      event.target.value = '';
    }
  } else if (session?.mode === 'exam' && event.target.name === 'answer') {
    if (Date.now() >= session.deadline) {
      finishExam(true);
      return;
    }
    const q = session.questions[session.index];
    const selected = new FormData(event.target.form).getAll('answer');
    if (selected.length) session.selected.set(q.id, selected);
    else session.selected.delete(q.id);
    const answered = document.querySelector('.number-grid [aria-current="step"]');
    answered.classList.toggle('answered', selected.length > 0);
    answered.setAttribute('aria-label', `問題${session.index + 1}、${selected.length ? '回答済み' : '未回答'}`);
    document.querySelector('.number-grid').previousElementSibling.textContent =
      `見直し · ${session.selected.size}/${session.questions.length}問回答済み`;
    document.querySelector('.quiz-wrap meter').value = session.selected.size;
  }
});

view.addEventListener('submit', event => {
  event.preventDefault();
  const values = new FormData(event.target);
  if (event.target.id === 'settings') {
    history.settings.examDate = values.get('examDate');
    history.settings.minutes = Number(values.get('minutes'));
    history.settings.theme = values.get('theme');
    if (store.save(guest)) alertUser('設定を保存しました。');
    applyTheme();
    render();
    return;
  }
  if (event.target.id !== 'answer' || !session || session.mode === 'exam') return;
  const q = session.questions[session.index];
  const selected = values.getAll('answer');
  if (session.graded.has(q.id)) return;
  if (selected.length !== q.answers.length) {
    alertUser(`選択肢を${q.answers.length}つ選んでください。`);
    return;
  }
  notice.hidden = true;
  session.selected.set(q.id, selected);
  session.graded.add(q.id);
  record([[q, selected]], session.mode);
  render();
  view.querySelector('.feedback')?.focus();
});

try {
  const response = await bankResponse;
  if (!response.ok) throw new Error('問題を取得できません');
  bank = await response.json();
  store = storage(bank, alertUser);
  guest = history = store.load();
  applyTheme();
  for (const a of nav.querySelectorAll('[data-icon]')) a.insertAdjacentHTML('afterbegin', icon(a.dataset.icon));
  theme.addEventListener('click', () => {
    const themes = ['system', 'light', 'dark'];
    setTheme(themes[(themes.indexOf(history.settings.theme) + 1) % themes.length]);
    if (route === 'history') render();
  });
  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    document.querySelector('#main').focus();
  });
  window.addEventListener('hashchange', () => render(true));
  render();
  setInterval(updateTimer, 250);
  setupSync();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then(async () => {
      if (firebaseConfig) (await navigator.serviceWorker.ready).active?.postMessage('cache-firebase-sdk');
    }).catch(() => alertUser('オフライン学習の準備に失敗しました。'));
  }
} catch {
  view.innerHTML = header('問題を読み込めませんでした', 'ページを再読み込みしてください。ローカルではHTTPサーバーから開いてください。');
}
