#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { current, notify, update } from './update.js';
import { setTimeout as delay } from 'node:timers/promises';
import {
  apiBase,
  CliError,
  createClient,
  query,
  routes,
  usage,
  type Get,
  type Result,
  type Row,
} from './client.js';
import { clean, format } from './output.js';
import { download } from './download.js';
import { defaultStatePath, watchOnce } from './watch.js';

const help = `fxt — unofficial FxTwitter client · public X data

Usage: fxt <command> [target] [options]

  tweet <id|url>          Read one post
  thread <id|url>         Unroll an author's thread
  replies <id|url>        Read replies [--ranking likes|recency]
  reposts <id|url>        List reposting accounts
  quotes <id|url>         Find quote posts (requires search)
  user <handle>           Show a profile
  timeline <handle>       List posts [--since <time>] [--with-replies]
  media <handle>          List posts containing media
  articles <handle>       List articles
  followers <handle>      List followers
  following <handle>      List followed accounts
  trends                  List current trends
  search <query>          Search posts [--feed latest|top|media]
  search-users <query>    Search profiles
  download <id|url>       Save photos/videos [--dir <folder>] without overwriting
  watch <a,b,...>         Report unseen posts once [--state <file>] [--interval <seconds>]
  doctor                  Probe post, timeline, and search availability
  update [--check]        Upgrade the global npm CLI or only check for updates

  -n, --limit <n>         Maximum rows (per account for watch), 1-1000
  --pages <n>             Page cap 1-20 (default 1, or 5 with --limit)
  --cursor <value>        Resume a paged query using a returned cursor
  --since <time>          ISO date/time or Unix seconds/milliseconds
  --lang <code>           Request a translation on supported endpoints
  -f, --format <format>   text (default), table, md, json or jsonl
  --json                  Alias for --format json
  --compact               Select essential fields; default to compact JSON
  --timeout <seconds>     Per request, 1-600 (default 20, media 120)
  -v, --version           Print version
  -h, --help              Show usage

Examples:
  fxt tweet https://x.com/jack/status/20 --compact
  fxt timeline NASA --limit 5 --format jsonl
  fxt watch NASA,OpenAI --interval 300 --compact

Set FXT_BASE_URL to a self-hosted origin without /2. Search can be unavailable.
`;
function integer(value: string | undefined, name: string, max: number, min = 1) {
  if (value === undefined) return;
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max)
    usage(`--${name} expects an integer from ${min} to ${max}`);
  return n;
}

function since(value: string | undefined) {
  if (value === undefined) return;
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    if (!Number.isSafeInteger(n)) usage('Invalid Unix timestamp');
    return n >= 1e12 ? Math.floor(n / 1000) : n;
  }
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*(?:Z|[+-]\d\d:\d\d))?$/.test(value))
    usage('Use an ISO date or a timestamp with a timezone');
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms < 0) usage('Invalid --since date');
  return Math.floor(ms / 1000);
}

async function doctor(get: Get): Promise<Result> {
  const items: Row[] = [];
  for (const [endpoint, target] of [
    ['tweet', '20'],
    ['timeline', 'NASA'],
    ['search', 'NASA'],
  ] as const) {
    try {
      await query(get, endpoint, target, { limit: 1, pages: 1 });
      items.push({ endpoint, ok: true });
    } catch (err) {
      items.push({
        endpoint,
        ok: false,
        status: err instanceof CliError ? err.status : undefined,
        error: err instanceof Error ? err.message : String(err),
      });
      process.exitCode = 5;
    }
  }
  return { items };
}

let machine = false;
async function run() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      format: { type: 'string', short: 'f' },
      json: { type: 'boolean' },
      compact: { type: 'boolean' },
      limit: { type: 'string', short: 'n' },
      pages: { type: 'string' },
      cursor: { type: 'string' },
      timeout: { type: 'string' },
      lang: { type: 'string' },
      since: { type: 'string' },
      'with-replies': { type: 'boolean' },
      ranking: { type: 'string' },
      feed: { type: 'string' },
      dir: { type: 'string' },
      interval: { type: 'string' },
      state: { type: 'string' },
      once: { type: 'boolean' },
      check: { type: 'boolean' },
    },
  });
  if (v.version) {
    console.log(current);
    return;
  }
  if (v.help || !process.argv.slice(2).length) {
    process.stdout.write(help);
    return;
  }
  const mode = v.format ?? (v.json || v.compact ? 'json' : 'text');
  machine = mode === 'json' || mode === 'jsonl';
  if (!['text', 'table', 'md', 'json', 'jsonl'].includes(mode)) usage('Unknown output format');
  if (v.json && mode !== 'json') usage('Choose either --json or --format');
  const [command = '', input = '', ...extra] = positionals;
  const watch = command === 'watch',
    save = command === 'download';
  const route = Object.hasOwn(routes, command) ? routes[command] : undefined;
  const upgrading = command === 'update';
  if (!route && !watch && !save && command !== 'doctor' && !upgrading)
    usage(`Unknown command "${command}". Try fxt --help`);
  const target = !upgrading && command !== 'doctor' && route?.input !== 'none';
  if (extra.length || (target ? !input.trim() : positionals.length > 1))
    usage(`${command} expects ${target ? 'one target' : 'no target'}. Try fxt --help`);
  const valid: Record<string, boolean | undefined> = {
    check: upgrading,
    limit: watch || !!(route && !['tweet', 'user'].includes(command)),
    pages: watch || route?.cursor,
    cursor: route?.cursor,
    lang: route?.lang,
    ranking: command === 'replies',
    feed: command === 'search',
    since: command === 'timeline',
    'with-replies': command === 'timeline' || watch,
    dir: save,
    state: watch,
    interval: watch,
    once: watch,
  };
  for (const [key, value] of Object.entries(v)) {
    if (Object.hasOwn(valid, key) && !valid[key]) usage(`--${key} cannot be used with ${command}`);
    if (typeof value === 'string' && !value.trim()) usage(`Missing value for --${key}`);
  }
  if (v.feed && !['latest', 'top', 'media'].includes(v.feed))
    usage('Expected --feed latest, top or media');
  if (v.ranking && !['likes', 'recency'].includes(v.ranking))
    usage('Expected --ranking likes or recency');
  if (v.once && v.interval) usage('Choose --once or --interval');
  const options = {
    limit: integer(v.limit, 'limit', 1000),
    pages: integer(v.pages, 'pages', 20),
    cursor: v.cursor,
    lang: v.lang,
    feed: v.feed,
    ranking: v.ranking,
    since: since(v.since),
    withReplies: v['with-replies'],
  };
  const timeout = integer(v.timeout, 'timeout', 600);
  if (upgrading) {
    if (!machine && mode !== 'text') usage('Use text, json, or jsonl with update');
    const result = await update(!!v.check, (timeout ?? 10) * 1000);
    console.log(machine ? JSON.stringify(result) : result.message);
    return;
  }
  const get = createClient(apiBase(), (timeout ?? 20) * 1000);
  if (
    process.stdout.isTTY &&
    process.stderr.isTTY &&
    !machine &&
    !v.compact &&
    !process.env.CI &&
    !process.env.FXT_NO_UPDATE_CHECK &&
    !process.env.FXT_BASE_URL
  )
    void notify();
  async function emit(result: Result) {
    const output = format(result, mode, v.compact);
    if (output)
      await new Promise<void>((resolve, reject) =>
        process.stdout.write(output, (err) => (err ? reject(err) : resolve())),
      );
    else if (!machine) console.error('No results.');
  }
  if (command === 'doctor') return emit(await doctor(get));
  if (save) return emit(await download(get, input, v.dir ?? 'downloads', (timeout ?? 120) * 1000));
  if (!watch) return emit(await query(get, command, input, options));
  const seconds = integer(v.interval, 'interval', 86400, 30);
  const path = v.state ?? defaultStatePath();
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  do {
    await watchOnce(get, input, path, options, emit);
    if (!seconds || stop.signal.aborted) break;
    await delay(seconds * 1000, undefined, { signal: stop.signal }).catch((err) => {
      if (!stop.signal.aborted) throw err;
    });
  } while (!stop.signal.aborted);
}

process.stdout.on('error', (err) => {
  if (err.code !== 'EPIPE') process.exitCode = 1;
});
run().catch((err) => {
  const message = clean(err instanceof Error ? err.message : String(err));
  const isUsage = typeof err.code === 'string' && err.code.startsWith('ERR_PARSE_ARGS');
  const exit = err instanceof CliError ? err.exit : isUsage ? 2 : 1;
  const status = err instanceof CliError ? err.status : undefined;
  console.error(machine ? JSON.stringify({ error: message, exit, status }) : `fxt: ${message}`);
  process.exitCode = exit;
});
