// Talks to the Prometheus HTTP API.
//
// PROMETHEUS_URL is the server, and the credentials set beside it go to that server alone. A caller may
// name another one only when PROMETHEUS_ALLOWED_URLS lists it, or when PROMETHEUS_ALLOW_ANY_URL is on and
// there is no list. Without that rule, any caller could read whatever answers HTTP on this network.

import { boundedFetch, trimTrailingSlashes, type BoundedReply } from './bounded-fetch';
import { parseEnvFlag } from './env-flag';

const MAX_URL_LENGTH = 2048;
const TRACE_HEADERS = ['traceparent', 'tracestate'];
const MIB = 1024 * 1024;

/** What the server hands a tool besides its arguments. */
export interface CallExtra {
  signal?: AbortSignal;
  requestInfo?: { headers?: Record<string, unknown> };
  authInfo?: { token?: unknown; clientId?: unknown; scopes?: unknown; extra?: Record<string, unknown> };
}

interface Target {
  base: string;
  /** PROMETHEUS_URL itself, so the only one that is sent its credentials. */
  isConfigured: boolean;
  /** The operator named this server, so its answers may be quoted in an error. */
  isTrusted: boolean;
}

export interface PrometheusAnswer<T> {
  base: string;
  data: T;
  warnings: unknown[];
}

/** A server's address for comparison: no query, no fragment, no slash at the end. Undefined when it is not a URL. */
export function serverAddress(value: string): string | undefined {
  if (value.length > MAX_URL_LENGTH) return undefined;
  try {
    const url = new URL(value);
    url.search = '';
    url.hash = '';
    return trimTrailingSlashes(url.href);
  } catch {
    return undefined;
  }
}

function resolveTarget(requested: string | undefined): Target {
  const configured = (process.env.PROMETHEUS_URL ?? '').trim();
  const raw = requested?.trim() || configured;
  if (!raw) {
    throw new Error('No Prometheus server: set PROMETHEUS_URL on the Open Discovery host, or pass prometheus_url.');
  }
  // The operator's setting is not quoted: it may hold a password in a form that is not a URL.
  const name = requested?.trim() ? 'prometheus_url' : 'PROMETHEUS_URL';
  const base = serverAddress(raw);
  if (!base) throw new Error(`${name} is not a URL of at most ${MAX_URL_LENGTH} characters.`);
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${name} must use http or https.`);
  if (url.username || url.password) {
    throw new Error(
      'Do not put credentials in the URL; set PROMETHEUS_BEARER_TOKEN or PROMETHEUS_USERNAME/PROMETHEUS_PASSWORD.',
    );
  }

  const isConfigured = configured !== '' && serverAddress(configured) === base;
  const listed = (process.env.PROMETHEUS_ALLOWED_URLS ?? '').split(/[\s,]+/).filter(Boolean);
  const isListed = listed.some((entry) => serverAddress(entry) === base);
  if (!isConfigured && !isListed) {
    // A list is the narrower answer, so it wins over "any".
    if (listed.length > 0) throw new Error(`${base} is not in PROMETHEUS_ALLOWED_URLS on the Open Discovery host.`);
    if (!parseEnvFlag('PROMETHEUS_ALLOW_ANY_URL', process.env.PROMETHEUS_ALLOW_ANY_URL, false)) {
      throw new Error(
        `${base} is not the server set in PROMETHEUS_URL. To allow it, list it in PROMETHEUS_ALLOWED_URLS on the Open Discovery host.`,
      );
    }
  }
  return { base, isConfigured, isTrusted: isConfigured || isListed };
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}

/** The configured credential as a header value. It crosses a network unencrypted only if the operator says so. */
function authorization(base: string): string | undefined {
  const token = process.env.PROMETHEUS_BEARER_TOKEN?.trim();
  const username = process.env.PROMETHEUS_USERNAME;
  if (!token && !username) return undefined;
  const { protocol, hostname } = new URL(base);
  if (
    protocol === 'http:' &&
    !isLoopback(hostname) &&
    !parseEnvFlag('PROMETHEUS_ALLOW_HTTP_CREDENTIALS', process.env.PROMETHEUS_ALLOW_HTTP_CREDENTIALS, false)
  ) {
    throw new Error(
      'PROMETHEUS_URL uses http, which would send the credential unencrypted. Use https, or set PROMETHEUS_ALLOW_HTTP_CREDENTIALS=true on the Open Discovery host.',
    );
  }
  // fetch quotes a header value that it cannot send, and its error goes to the caller.
  if (token && !/^[\x21-\x7e]+$/.test(token)) {
    throw new Error(
      'PROMETHEUS_BEARER_TOKEN on the Open Discovery host holds a space, a line break or another character that a token cannot have.',
    );
  }
  if (token) return `Bearer ${token}`;
  return `Basic ${Buffer.from(`${username}:${process.env.PROMETHEUS_PASSWORD ?? ''}`).toString('base64')}`;
}

/** A number from the environment, held between two limits. */
function setting(raw: string | undefined, fallback: number, lowest: number, highest: number): number {
  return Math.min(Math.max(Number(raw) || fallback, lowest), highest);
}

// An answer is held in memory and parsed on the server's only thread, so few are in hand at once.
const MAX_AT_ONCE = 4;
const MAX_WAITING = 50;
let running = 0;
/** What starts each call that waits, the one that waits longest first. */
const waiting = new Set<() => void>();

/** Waits for a place. A call that is cancelled, or has waited as long as a request may take, leaves the line. */
function takePlace(signal: AbortSignal | undefined, longestMs: number): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error('The call was cancelled.'));
  if (running < MAX_AT_ONCE) {
    running += 1;
    return Promise.resolve();
  }
  if (waiting.size >= MAX_WAITING) {
    return Promise.reject(new Error('Too many Prometheus requests are waiting. Try again shortly.'));
  }
  return new Promise((resolve, reject) => {
    const leave = () => {
      waiting.delete(start);
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancelled);
    };
    const start = () => {
      leave();
      resolve();
    };
    const cancelled = () => {
      leave();
      reject(new Error('The call was cancelled.'));
    };
    const timer = setTimeout(() => {
      leave();
      reject(new Error('Prometheus is busy with other requests. Try again shortly.'));
    }, longestMs);
    signal?.addEventListener('abort', cancelled, { once: true });
    waiting.add(start);
  });
}

/** Hands the place to the call that waits longest, or frees it. */
function leavePlace(): void {
  const [next] = waiting;
  if (next) next();
  else running -= 1;
}

function readAnswer<T>({ base, isTrusted }: Target, reply: BoundedReply): PrometheusAnswer<T> {
  if (reply.status >= 300 && reply.status < 400) {
    throw new Error(`Prometheus at ${base} answered with a redirect (HTTP ${reply.status}), which is not followed.`);
  }
  const text = reply.text();
  let body: {
    status?: unknown;
    data?: unknown;
    error?: unknown;
    errorType?: unknown;
    warnings?: unknown;
    infos?: unknown;
  };
  try {
    body = JSON.parse(text) ?? {};
  } catch {
    // From a server the operator did not name, a quote would hand the caller part of an internal page.
    const detail = isTrusted
      ? `: ${JSON.stringify(text.slice(0, 200))}`
      : ` (${reply.headers.get('content-type') ?? 'no content-type'})`;
    throw new Error(`Prometheus at ${base} answered HTTP ${reply.status} with a body that is not JSON${detail}`);
  }
  if (body.status !== 'success') {
    // The API's own errors have a type such as bad_data or timeout. Other JSON is quoted only from a named server.
    const errorType =
      body.status === 'error' && typeof body.errorType === 'string' && /^[a-z_]{1,40}$/.test(body.errorType)
        ? body.errorType
        : undefined;
    const message = (errorType || isTrusted) && typeof body.error === 'string' ? body.error.slice(0, 500) : '';
    throw new Error(
      `Prometheus at ${base} refused the request (${errorType ?? `HTTP ${reply.status}`}): ${message || 'no error message'}`,
    );
  }
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  return { base, data: body.data as T, warnings: [...list(body.warnings), ...list(body.infos)] };
}

/** Sends one GET request to the API and returns its `data`. */
export async function prometheusGet<T>(
  requested: string | undefined,
  extra: CallExtra | undefined,
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<PrometheusAnswer<T>> {
  const target = resolveTarget(requested);
  const headers: Record<string, string> = { accept: 'application/json' };
  const credential = target.isConfigured ? authorization(target.base) : undefined;
  if (credential) headers.authorization = credential;
  for (const name of TRACE_HEADERS) {
    const value = extra?.requestInfo?.headers?.[name];
    if (typeof value === 'string' && value.length <= 512) headers[name] = value;
  }

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.append(key, String(value));
  }
  const url = `${target.base}${path}${query.size > 0 ? `?${query}` : ''}`;
  const deadlineMs = setting(process.env.PROMETHEUS_TIMEOUT_MS, 20_000, 1000, 120_000);
  const maxBytes = setting(process.env.PROMETHEUS_MAX_RESPONSE_BYTES, 8 * MIB, 65_536, 256 * MIB);
  await takePlace(extra?.signal, deadlineMs);
  try {
    const reply = await boundedFetch(url, { headers }, { deadlineMs, maxBytes, signal: extra?.signal }).catch(
      (error: Error) => {
        const advice = error.message.includes('larger than')
          ? '. Ask for less, or raise PROMETHEUS_MAX_RESPONSE_BYTES on the Open Discovery host.'
          : '';
        throw new Error(`Prometheus at ${target.base} gave no usable answer: ${error.message}${advice}`, {
          cause: error,
        });
      },
    );
    return readAnswer<T>(target, reply);
  } finally {
    leavePlace();
  }
}
