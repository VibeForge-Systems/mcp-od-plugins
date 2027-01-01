// Reads the durations and times a caller writes. Each value is read once from left to right, because
// this code shares one thread with every session on the server.

const MAX_LENGTH = 64;
const MAX_WINDOW_SECONDS = 366 * 86400;
/** The last instant a Date can hold. */
const MAX_EPOCH_SECONDS = 8.64e12;
const UNIT_SECONDS: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400, w: 604800, y: 31536000 };

/** Seconds in a duration as Prometheus writes it (90s, 5m, 1h30m, 2d), or in a plain number of seconds. */
export function parseDurationSeconds(text: string): number {
  if (text.length > MAX_LENGTH) throw new Error(`Not a duration: longer than ${MAX_LENGTH} characters`);
  const source = text.trim();
  if (/^\d+(\.\d+)?$/.test(source)) return Number(source);
  // Sticky: each part has to start where the last one ended.
  const part = /(\d+(?:\.\d+)?)(ms|[smhdwy])/y;
  let total = 0;
  let read = 0;
  for (let match = part.exec(source); match; match = part.exec(source)) {
    total += Number(match[1]) * (UNIT_SECONDS[match[2] ?? ''] ?? NaN);
    read = part.lastIndex;
  }
  if (source === '' || read < source.length) {
    throw new Error(`Not a duration: ${JSON.stringify(source)} (use e.g. 30s, 5m, 1h30m)`);
  }
  return total;
}

/** Unix seconds of now, now-1h, an RFC 3339 time or a number of Unix seconds. */
export function parseTimeSeconds(text: string, nowSeconds: number): number {
  if (text.length > MAX_LENGTH) throw new Error(`Not a time: longer than ${MAX_LENGTH} characters`);
  const source = text.trim();
  const offset = /^now/i.test(source) ? source.slice(3).trim() : undefined;
  let seconds: number;
  if (offset === '') seconds = nowSeconds;
  else if (offset?.startsWith('-')) seconds = nowSeconds - parseDurationSeconds(offset.slice(1));
  else if (/^\d+(\.\d+)?$/.test(source)) seconds = Number(source);
  else seconds = Date.parse(source) / 1000;
  if (!(Math.abs(seconds) <= MAX_EPOCH_SECONDS)) {
    throw new Error(`Not a time: ${JSON.stringify(source)} (use now, now-1h, RFC 3339 or Unix seconds)`);
  }
  return seconds;
}

/** How long Prometheus may work on one query. */
export function parseTimeoutSeconds(text: string): number {
  const seconds = parseDurationSeconds(text);
  if (seconds < 1 || seconds > 120) throw new Error('timeout must be from 1s to 120s.');
  return seconds;
}

/** The window from start to end in Unix seconds. */
export function parseWindow(start: string, end: string): { start: number; end: number } {
  const now = Date.now() / 1000;
  const window = { start: parseTimeSeconds(start, now), end: parseTimeSeconds(end, now) };
  if (!(window.end > window.start)) throw new Error('end must be later than start.');
  if (window.end - window.start > MAX_WINDOW_SECONDS) {
    throw new Error('The time range is longer than 366 days. Ask for a shorter one.');
  }
  return window;
}

export function isoTime(seconds: unknown): string {
  const ms = Number(seconds) * 1000;
  return Math.abs(ms) <= MAX_EPOCH_SECONDS * 1000 ? new Date(ms).toISOString() : String(seconds);
}
