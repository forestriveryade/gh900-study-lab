import { importHistory, initial } from './storage.js';

export const attemptEvent = attempt => {
  const value = { id: attempt.id, selected: [...attempt.selected].sort(),
    at: attempt.at, day: attempt.day, mode: attempt.mode };
  return { key: 'a_' + btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    value: { kind: 'attempt', ...value } };
};

export function migrationEvents(history) {
  return [
    ...history.attempts.map(attemptEvent),
    ...history.bookmarks.map(id => ({ key: 's_' + id, value: { kind: 'bookmark', id, saved: true, clock: 0 } })),
  ];
}

export function bookmarkEvent(id, saved, previousClock, now = Date.now(), nonce = crypto.randomUUID()) {
  return { key: 'b_' + nonce, value: { kind: 'bookmark', id, saved, clock: Math.max(now, previousClock + 1) } };
}

export function validEvent(key, value, bank) {
  if (!value || typeof value !== 'object') return false;
  if (value.kind === 'attempt') {
    try {
      const trial = importHistory(JSON.stringify({ ...initial(), attempts: [value] }), bank).attempts[0];
      return attemptEvent(trial).key === key;
    } catch {
      return false;
    }
  }
  return value.kind === 'bookmark' && typeof value.id === 'string' &&
    /^[A-Za-z0-9_-]{1,80}$/.test(value.id) && typeof value.saved === 'boolean' &&
    Number.isSafeInteger(value.clock) && (value.clock === 0 ?
      key === 's_' + value.id && value.saved :
      value.clock > 0 && /^b_[a-f0-9-]{36}$/.test(key));
}

export function materialize(events) {
  const attempts = [];
  const bookmarks = new Map();
  let clock = 0;
  for (const [key, value] of events) {
    const { kind, ...data } = value;
    if (kind === 'attempt') {
      attempts.push([key, data]);
      continue;
    }
    const previous = bookmarks.get(data.id);
    if (!previous || data.clock > previous.clock ||
        (data.clock === previous.clock && key > previous.key)) bookmarks.set(data.id, { ...data, key });
    clock = Math.max(clock, data.clock);
  }
  attempts.sort(([a, x], [b, y]) => x.at.localeCompare(y.at) || (a < b ? -1 : Number(a !== b)));
  return { attempts: attempts.map(([, data]) => data), bookmarks: [...bookmarks].filter(([, value]) => value.saved).map(([id]) => id).sort(), clock };
}
