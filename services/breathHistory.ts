export interface PastSession {
  at: string; // Date and time, ISO
  percent: number;
}

const STORAGE_KEY = 'breathing-history';
const MAX_SESSIONS = 500;

export const loadHistory = (): PastSession[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter(s => typeof s?.percent === 'number' && !isNaN(Date.parse(s?.at)));
  } catch {
    return []; // Storage can be turned off in the browser
  }
};

export const addToHistory = (percent: number): PastSession[] => {
  const history = [...loadHistory(), { at: new Date().toISOString(), percent }].slice(-MAX_SESSIONS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch (e) {
    console.error('Could not save this session:', e);
  }
  return history;
};
