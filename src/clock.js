// 서버가 쓰는 현재 시각. 고정 시각이 있으면 그 값을, 없으면 실제 시각을 쓴다.
let fixedMs = null;

export function now() {
  return fixedMs ?? Date.now();
}

export function setFixed(ms) {
  fixedMs = ms;
}

export function isFixed() {
  return fixedMs !== null;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

// KST 기준 날짜·시각 문자열
export function kstParts(ms) {
  const iso = new Date(ms + KST_OFFSET_MS).toISOString();
  return {
    date: iso.slice(0, 10), // YYYY-MM-DD
    time: iso.slice(11, 19), // HH:mm:ss
  };
}

export function kstDateTime(ms) {
  const p = kstParts(ms);
  return `${p.date} ${p.time}`;
}

// YYYY-MM-DD(KST)의 다음 날 0시(KST) 시각. 이 시각 전까지가 그 날짜에 속한다.
export function kstNextDayStartMs(dateStr) {
  return Date.parse(`${dateStr}T00:00:00+09:00`) + DAY_MS;
}
