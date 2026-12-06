export const domains = {
  basics: ['Git・GitHubの基礎', '25–30%', 'git'],
  repos: ['リポジトリ', '10–15%', 'box'],
  collaboration: ['コラボレーション', '10–15%', 'users'],
  development: ['最新の開発プラクティス', '10–15%', 'code'],
  projects: ['プロジェクト管理', '5–10%', 'grid'],
  security: ['プライバシー・セキュリティ・管理', '10–15%', 'shield'],
  community: ['GitHubコミュニティ', '5–10%', 'heart'],
};

export function day(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function shiftDay(value, amount) {
  const date = new Date(value + 'T12:00:00');
  date.setDate(date.getDate() + amount);
  return day(date);
}

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function correct(question, selected = []) {
  const ids = new Set(selected);
  return ids.size === selected.length && ids.size === question.answers.length &&
    question.answers.every(id => ids.has(id));
}

export function percent(value, total) {
  return total ? Math.round(100 * value / total) : 0;
}

export function metrics(bank, history, today = day()) {
  const questions = new Map(bank.map(q => [q.id, q]));
  const records = new Map();
  const dates = new Map();
  const groups = Object.fromEntries(Object.keys(domains).map(key =>
    [key, { total: 0, attempted: 0, hits: 0, mastered: 0, answered: 0 }]));
  let attempted = 0;
  let hits = 0;
  for (const trial of [...history.attempts].sort((a, b) => a.at.localeCompare(b.at))) {
    const q = questions.get(trial.id);
    if (!q) continue;
    const ok = correct(q, trial.selected);
    const record = records.get(q.id) ?? { streak: 0, mistakes: 0 };
    record.streak = ok ? record.streak + 1 : 0;
    record.mistakes += Number(!ok);
    const interval = [1, 1, 3, 7, 14][Math.min(record.streak, 4)];
    record.due = shiftDay(trial.day, interval);
    records.set(q.id, record);
    const date = dates.get(trial.day) ?? { ids: new Set(), attempted: 0, hits: 0 };
    date.ids.add(q.id);
    date.hits += Number(ok);
    date.attempted++;
    dates.set(trial.day, date);
    groups[q.domain].hits += Number(ok);
    groups[q.domain].attempted++;
    hits += Number(ok);
    attempted++;
  }
  let mastered = 0;
  for (const q of bank) {
    const group = groups[q.domain];
    const record = records.get(q.id);
    group.total++;
    group.answered += Number(Boolean(record));
    if (record?.streak >= 2) {
      group.mastered++;
      mastered++;
    }
  }
  let streak = 0;
  let cursor = dates.has(today) ? today : shiftDay(today, -1);
  while (dates.has(cursor)) {
    streak++;
    cursor = shiftDay(cursor, -1);
  }
  return { records, dates, groups, attempted, hits, mastered, streak, todayCount: dates.get(today)?.ids.size ?? 0 };
}

export function reviewPool(bank, summary, bookmarks, filter, today = day()) {
  return bank.filter(q => {
    const record = summary.records.get(q.id);
    if (filter === 'saved') return bookmarks.includes(q.id);
    if (filter === 'mistakes') return record?.mistakes > 0;
    return record && record.due <= today;
  });
}

export function dailyPool(bank, summary, today = day(), random = Math.random) {
  const seen = summary.dates.get(today)?.ids ?? new Set();
  const pool = shuffle(bank.filter(q => !seen.has(q.id)), random);
  const weakness = q => {
    const stats = summary.groups[q.domain];
    return stats.attempted ? stats.hits / stats.attempted : 0.5;
  };
  pool.sort((a, b) => weakness(a) - weakness(b));
  const overdue = reviewPool(pool, summary, [], 'due', today).slice(0, 3);
  const unanswered = pool.filter(q => !summary.records.has(q.id));
  const remaining = Math.max(0, 10 - seen.size);
  const lead = Math.max(0, remaining - overdue.length);
  const ordered = [...unanswered.slice(0, lead), ...overdue, ...unanswered.slice(lead), ...pool];
  return [...new Set(ordered)].slice(0, remaining);
}

export function score(questions, selections) {
  const groups = {};
  let hits = 0;
  for (const q of questions) {
    const group = groups[q.domain] ??= { hits: 0, total: 0 };
    const ok = correct(q, selections.get(q.id));
    group.hits += Number(ok);
    group.total++;
    hits += Number(ok);
  }
  return { hits, total: questions.length, rate: percent(hits, questions.length), groups };
}
