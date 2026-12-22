export type Row = Record<string, unknown>;
export const object = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export class CliError extends Error {
  constructor(
    message: string,
    readonly exit = 1,
    readonly status?: number,
  ) {
    super(message);
  }
}

export function usage(message: string): never {
  throw new CliError(message, 2);
}

export function apiBase(input = process.env.FXT_BASE_URL || 'https://api.fxtwitter.com'): string {
  const url = URL.canParse(input) ? new URL(input) : usage('Invalid FXT_BASE_URL');
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    usage('FXT_BASE_URL must be an HTTP(S) base URL without credentials, query or fragment');
  return url.href.replace(/\/+$/, '');
}

export type Get = (path: string, params?: URLSearchParams) => Promise<Row>;

export function createClient(base: string, timeoutMs: number): Get {
  return async (path, params) => {
    const url = new URL(base + '/2/' + path);
    if (params) url.search = params.toString();
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetch(url, {
        signal,
        headers: { 'user-agent': 'fxtwitter-cli/0.1', accept: 'application/json' },
        redirect: 'error',
      });
      if (response.status === 204) return { code: 204, results: [] };
      const data: unknown = await response.json().catch(() => null);
      const body = object(data) ? data : {};
      const status = response.ok && typeof body.code === 'number' ? body.code : response.status;
      if (status < 200 || status >= 300) {
        const reason = typeof body.message === 'string' ? body.message : response.statusText;
        const retry = response.headers.get('retry-after');
        const hint = status === 429 ? (retry ? ` Retry-After: ${retry}` : ' Try later.') : '';
        throw new CliError(
          `FxTwitter ${status}: ${reason}${hint}`,
          status === 404 ? 3 : status === 429 ? 4 : 5,
          status,
        );
      }
      if (!object(data)) throw new CliError('Invalid JSON response from FxTwitter', 5);
      return data;
    } catch (err) {
      if (err instanceof CliError) throw err;
      throw new CliError(
        signal.aborted
          ? 'FxTwitter request timed out'
          : `FxTwitter connection failed: ${String(err)}`,
        5,
      );
    }
  };
}

function linkParts(input: string): string[] | undefined {
  if (!/^https?:\/\//i.test(input)) return;
  const url = URL.canParse(input) ? new URL(input) : usage('Invalid URL');
  if (
    !/^(?:(?:mobile|www)\.)?(?:x\.com|twitter\.com|fxtwitter\.com|fixupx\.com|vxtwitter\.com)$/i.test(
      url.hostname,
    )
  )
    usage('Expected an X, Twitter, FxTwitter, FixupX or VxTwitter URL');
  return url.pathname.split('/').filter(Boolean);
}

export function handle(input: string): string {
  const value = linkParts(input)?.[0] ?? input.replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{1,15}$/.test(value)) usage('Expected a handle such as NASA or a profile URL');
  return value;
}

export function postId(input: string): string {
  const parts = linkParts(input);
  const value = parts
    ? parts[parts.findIndex((k) => k === 'status' || k === 'statuses') + 1]
    : input;
  if (
    !value ||
    !/^[1-9]\d{0,19}$/.test(value) ||
    (parts && !parts.some((k) => k === 'status' || k === 'statuses'))
  )
    usage('Expected a numeric post ID or status URL');
  return value;
}

type Route = {
  input: 'post' | 'user' | 'query' | 'none';
  path: string;
  field: string;
  count?: number;
  cursor?: boolean;
  lang?: boolean;
};

export const routes: Record<string, Route> = {
  tweet: { input: 'post', path: 'status/{}', field: 'status', lang: true },
  thread: { input: 'post', path: 'thread/{}', field: 'thread', lang: true },
  replies: { input: 'post', path: 'conversation/{}', field: 'replies', cursor: true, lang: true },
  reposts: { input: 'post', path: 'status/{}/reposts', field: 'results', count: 100, cursor: true },
  quotes: {
    input: 'post',
    path: 'status/{}/quotes',
    field: 'results',
    count: 100,
    cursor: true,
    lang: true,
  },
  user: { input: 'user', path: 'profile/{}', field: 'user' },
  timeline: {
    input: 'user',
    path: 'profile/{}/statuses',
    field: 'results',
    count: 100,
    cursor: true,
    lang: true,
  },
  media: {
    input: 'user',
    path: 'profile/{}/media',
    field: 'results',
    count: 100,
    cursor: true,
    lang: true,
  },
  articles: {
    input: 'user',
    path: 'profile/{}/articles',
    field: 'results',
    count: 100,
    cursor: true,
    lang: true,
  },
  followers: {
    input: 'user',
    path: 'profile/{}/followers',
    field: 'results',
    count: 100,
    cursor: true,
  },
  following: {
    input: 'user',
    path: 'profile/{}/following',
    field: 'results',
    count: 100,
    cursor: true,
  },
  trends: { input: 'none', path: 'trends', field: 'trends', count: 50 },
  search: {
    input: 'query',
    path: 'search',
    field: 'results',
    count: 100,
    cursor: true,
    lang: true,
  },
  'search-users': {
    input: 'query',
    path: 'search/users',
    field: 'results',
    count: 100,
    cursor: true,
  },
};

export interface Query {
  limit?: number;
  pages?: number;
  cursor?: string;
  lang?: string;
  feed?: string;
  ranking?: string;
  since?: number;
  withReplies?: boolean;
}

export interface Result {
  items: Row[];
  cursor?: string;
  truncated?: boolean;
}

function extract(data: Row, field: string): Row[] {
  const value = data[field];
  if (object(value) && (field === 'status' || field === 'user')) return [value];
  if (Array.isArray(value) && value.every(object)) return value;
  if (field === 'thread' && value == null && object(data.status)) return [data.status];
  throw new CliError(`Unexpected FxTwitter response: missing or invalid ${field}`, 5);
}

export async function query(
  get: Get,
  command: string,
  input: string,
  options: Query = {},
): Promise<Result> {
  const route = routes[command];
  if (!route || !Object.hasOwn(routes, command)) usage(`Unknown command: ${command}`);
  const key = route.input === 'post' ? postId(input) : route.input === 'user' ? handle(input) : '';
  const path = route.path.replace('{}', key);
  const params = new URLSearchParams();
  if (route.input === 'query') params.set('q', input);
  if (options.lang) params.set('lang', options.lang);
  if (options.feed) params.set('feed', options.feed);
  if (options.ranking) params.set('ranking_mode', options.ranking);
  if (options.since !== undefined) params.set('since', String(options.since));
  if (options.withReplies) params.set('with_replies', '1');
  if (options.limit && route.count)
    params.set('count', String(Math.min(route.count, options.limit)));
  const items: Row[] = [];
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor = options.cursor;
  const pages = options.pages ?? (options.limit && route.cursor ? 5 : 1);
  for (let page = 0; page < pages; page++) {
    if (cursor) {
      cursors.add(cursor);
      params.set('cursor', cursor);
    }
    const data = await get(path, params);
    const rows = extract(data, route.field);
    for (const row of rows) {
      if (typeof row.id === 'string') {
        if (ids.has(row.id)) continue;
        ids.add(row.id);
      }
      if (
        options.since !== undefined &&
        typeof row.created_timestamp === 'number' &&
        row.created_timestamp <= options.since
      )
        continue;
      // A server cursor skips the entire page, including rows removed by the local limit.
      if (options.limit && items.length >= options.limit) return { items, truncated: true };
      items.push(row);
    }
    const next = object(data.cursor) ? data.cursor.bottom : undefined;
    if (
      !route.cursor ||
      typeof next !== 'string' ||
      !next ||
      cursors.has(next) ||
      rows.length === 0
    )
      return { items };
    cursor = next;
    if (options.limit && items.length >= options.limit) break;
  }
  return { items, cursor };
}
