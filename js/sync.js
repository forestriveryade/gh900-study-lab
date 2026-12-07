import { attemptEvent, bookmarkEvent, materialize, migrationEvents, validEvent } from './sync-model.js';

export const accountPrefix = 'gh900-study-lab:cloud:v1:';
const chunkSize = 100;

export function createSync({ bank, changed, status, warn, online = () => navigator.onLine,
  access = () => globalThis.localStorage }) {
  let client;
  let account;
  let profile;
  let retry;
  let failure = '';
  let authReady = false;
  let waiting = false;
  const profiles = new Map();

  function report() {
    status({
      account, authReady, waiting, error: failure, last: profile?.last,
      pending: profile?.pending.size ?? 0, confirmed: profile?.confirmed ?? false, online: online(),
    });
  }

  function prefix(uid) {
    return accountPrefix + encodeURIComponent(uid) + ':';
  }

  function disk(operation) {
    try {
      return operation(access());
    } catch {
      warn('同期用の履歴を端末に保存できません。ページを閉じる前に同期を確認するか、JSONを書き出してください。');
    }
  }

  function persist(p, key, value, pending) {
    disk(storage => storage.setItem(prefix(p.uid) + key, JSON.stringify({ value, pending })));
  }

  function apply(p, key, value, pending, save) {
    if (!p.events.has(key) && !validEvent(key, value, bank)) return false;
    const fresh = !p.events.has(key);
    if (fresh) p.events.set(key, value);
    const wasPending = p.pending.has(key);
    if (pending) p.pending.add(key);
    else p.pending.delete(key);
    if (save && (fresh || wasPending !== pending)) persist(p, key, p.events.get(key), pending);
    return fresh;
  }

  function readDisk(p, key, raw) {
    if (!raw || key === 'last') return false;
    try {
      const { value, pending } = JSON.parse(raw);
      return typeof pending === 'boolean' && apply(p, key, value, pending, false);
    } catch {
      return false;
    }
  }

  function openProfile(uid) {
    let p = profiles.get(uid);
    if (p) return p;
    p = { uid, events: new Map(), pending: new Set(), confirmed: false, writing: false,
      last: null, stop: null, retries: 0 };
    profiles.set(uid, p);
    disk(storage => {
      const root = prefix(uid);
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(root)) readDisk(p, key.slice(root.length), storage.getItem(key));
      }
      p.last = storage.getItem(root + 'last');
    });
    return p;
  }

  function publish(p, replaced = false) {
    if (profile !== p) return;
    const data = p ? materialize(p.events) : null;
    changed(data, replaced);
    report();
  }

  function confirmed(p) {
    if (p.confirmed && !p.pending.size && online()) {
      p.last = new Date().toISOString();
      disk(storage => storage.setItem(prefix(p.uid) + 'last', p.last));
    }
    report();
  }

  function errorText(error) {
    return error?.code ? '同期できませんでした（' + error.code + '）。未送信の履歴は端末に保持します。' :
      '同期できませんでした。未送信の履歴は端末に保持します。';
  }

  function listen(p) {
    p.stop?.();
    p.confirmed = false;
    p.stop = client.listen(p.uid, (entries, server) => {
      if (profile !== p) return;
      let updated = false;
      for (const { key, value } of entries) {
        if (!server && p.pending.has(key)) continue;
        updated = apply(p, key, value, false, true) || updated;
      }
      p.confirmed = server;
      if (server && !p.pending.size) failure = '';
      if (updated) publish(p);
      if (server) confirmed(p);
      else report();
    }, error => {
      if (profile !== p) return;
      p.confirmed = false;
      failure = errorText(error);
      report();
    });
  }

  async function flush(p) {
    if (!p || profile !== p || !online() || p.writing || !p.pending.size) return;
    clearTimeout(retry);
    p.writing = true;
    try {
      while (profile === p && online() && p.pending.size) {
        const entries = [...p.pending].slice(0, chunkSize).map(key => ({ key, value: p.events.get(key) }));
        await client.write(p.uid, entries);
        for (const { key, value } of entries) apply(p, key, value, false, true);
        p.retries = 0;
        if (profile === p) {
          failure = '';
          confirmed(p);
        }
      }
    } catch (error) {
      if (profile !== p) return;
      failure = errorText(error);
      report();
      if (++p.retries <= 5) retry = setTimeout(() => flush(p), 1000 * 2 ** (p.retries - 1));
    } finally {
      p.writing = false;
      if (profile === p && !failure && online() && p.pending.size) void flush(p);
    }
  }

  function enqueue(entries) {
    const p = profile;
    if (!p) return 0;
    let count = 0;
    for (const { key, value } of entries) {
      if (p.events.has(key)) continue;
      count += Number(apply(p, key, value, true, true));
    }
    if (count) publish(p);
    void flush(p);
    return count;
  }

  return {
    attach(connection) {
      client = connection;
      client.observeAuth(user => {
        const initialAuth = !authReady;
        authReady = true;
        const previous = account?.uid;
        account = user;
        if (!initialAuth && previous === user?.uid) return report();
        clearTimeout(retry);
        profile?.stop?.();
        if (profile) profile.stop = null;
        failure = '';
        profile = user ? openProfile(user.uid) : undefined;
        if (profile) {
          profile.retries = 0;
          listen(profile);
        }
        publish(profile, previous !== user?.uid);
        void flush(profile);
      }, error => {
        authReady = true;
        failure = errorText(error);
        report();
      });
    },
    async authenticate(login) {
      if (!client || waiting) return;
      waiting = true;
      failure = '';
      report();
      try {
        await (login ? client.login() : client.logout());
      } catch (error) {
        failure = (login ? 'ログイン' : 'ログアウト') + 'できませんでした' +
          (error?.code ? '（' + error.code + '）' : '') + '。';
      } finally {
        waiting = false;
        report();
      }
    },
    addAttempts(attempts) {
      return enqueue(attempts.map(attemptEvent));
    },
    migrate(history) {
      return enqueue(migrationEvents(history));
    },
    setBookmark(id, saved) {
      if (profile) enqueue([bookmarkEvent(id, saved, materialize(profile.events).clock)]);
    },
    async reconnect() {
      report();
      const p = profile;
      if (!client) return;
      try {
        await client.network(online());
        if (profile === p && p && online()) {
          p.retries = 0;
          listen(p);
          void flush(p);
        }
      } catch (error) {
        if (profile === p) {
          failure = errorText(error);
          report();
        }
      }
    },
    storageChanged(key, raw) {
      const p = profile;
      if (!p || !key?.startsWith(prefix(p.uid))) return;
      if (readDisk(p, key.slice(prefix(p.uid).length), raw)) publish(p);
      else report();
      void flush(p);
    },
  };
}
