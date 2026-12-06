export const KEY = 'gh900-study-lab:v1';
const modes = ['daily', 'domain', 'review', 'exam'];
const themes = ['system', 'light', 'dark'];
const idValid = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);

export const initial = () => ({
  version: 1, attempts: [], bookmarks: [], settings: { examDate: '', minutes: 30, theme: 'system' },
});

function validDay(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function importHistory(text, bank = []) {
  const data = JSON.parse(text);
  const questions = new Map(bank.map(q => [q.id, q]));
  const invalid = () => { throw new Error('学習履歴JSONの形式が正しくありません。'); };
  if (!data || data.version !== 1 || !Array.isArray(data.attempts) || !Array.isArray(data.bookmarks)) invalid();
  const { examDate, minutes, theme } = data.settings ?? {};
  if ((examDate !== '' && !validDay(examDate)) || !Number.isInteger(minutes) ||
      minutes < 1 || minutes > 180 || !themes.includes(theme) || !data.bookmarks.every(idValid)) invalid();
  const attempts = data.attempts.map(trial => {
    const { id, selected, at, day, mode } = trial ?? {};
    if (!idValid(id) || !Array.isArray(selected) || !selected.length || selected.length > 4 ||
        !selected.every(idValid) || new Set(selected).size !== selected.length ||
        typeof at !== 'string' || !Number.isFinite(Date.parse(at)) ||
        new Date(at).toISOString() !== at || !validDay(day) || !modes.includes(mode)) invalid();
    const q = questions.get(id);
    if (q && (selected.some(choice => !q.options.some(option => option.id === choice)) ||
        (q.answers.length === 1 && selected.length !== 1))) invalid();
    return { id, selected, at, day, mode };
  });
  return { version: 1, attempts, bookmarks: [...new Set(data.bookmarks)], settings: { examDate, minutes, theme } };
}

export const exportHistory = history => JSON.stringify(history, null, 2);

export function storage(bank, onError, access = () => globalThis.localStorage) {
  return {
    load() {
      try {
        const backend = access();
        const saved = backend.getItem(KEY);
        return saved === null ? initial() : importHistory(saved, bank);
      } catch {
        onError('保存済みの履歴を読み込めません。');
        return initial();
      }
    },
    save(history) {
      try {
        access().setItem(KEY, exportHistory(history));
        return true;
      } catch {
        onError('端末に保存できません。ページを閉じる前に履歴をエクスポートしてください。');
        return false;
      }
    },
    reset() {
      try {
        access().removeItem(KEY);
        return true;
      } catch {
        onError('端末上の履歴を削除できません。');
        return false;
      }
    },
  };
}
