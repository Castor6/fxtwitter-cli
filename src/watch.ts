import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  CliError,
  handle,
  object,
  query,
  usage,
  type Get,
  type Query,
  type Result,
  type Row,
} from './client.js';

export function defaultStatePath() {
  const home = homedir();
  const root =
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
      : process.platform === 'darwin'
        ? join(home, 'Library', 'Application Support')
        : process.env.XDG_STATE_HOME || join(home, '.local', 'state');
  return join(root, 'fxt', 'watch.json');
}

async function readState(path: string): Promise<Map<string, string[]>> {
  let content: string;
  try {
    content = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw err;
  }
  const state: unknown = JSON.parse(content);
  const fail = () =>
    new CliError(`Invalid fxt watch state at ${path}. Choose a different --state file.`);
  if (!object(state) || state.version !== 1 || !object(state.seen)) throw fail();
  const seen = new Map<string, string[]>();
  for (const [name, ids] of Object.entries(state.seen)) {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw fail();
    seen.set(name, ids);
  }
  return seen;
}

export async function watchOnce(
  get: Get,
  input: string,
  path: string,
  opts: Query,
  emit: (result: Result) => Promise<void>,
) {
  const accounts = [...new Set(input.split(',').map((s) => handle(s.trim()).toLowerCase()))];
  if (accounts.length > 50) usage('Watch at most 50 accounts at a time');
  await mkdir(dirname(path), { recursive: true });
  const lockPath = path + '.lock';
  const lock = await open(lockPath, 'wx', 0o600).catch((err) => {
    if (err.code === 'EEXIST') throw new CliError(`Watch state locked: ${lockPath}`);
    throw err;
  });
  try {
    const seen = await readState(path);
    const items: Row[] = [];
    for (const account of accounts) {
      const previous = new Set(seen.get(account));
      const result = await query(get, 'timeline', account, { ...opts, limit: opts.limit ?? 20 });
      const latest: string[] = [];
      for (const item of result.items) {
        if (typeof item.id !== 'string') throw new CliError('Timeline item missing a post ID', 5);
        latest.push(item.id);
        if (!previous.has(item.id)) items.push({ ...item, account });
      }
      seen.set(account, [...new Set([...latest, ...previous])].slice(0, 2000));
    }
    const temp = path + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify({ version: 1, seen: Object.fromEntries(seen) }), {
      flag: 'wx',
      mode: 0o600,
    });
    try {
      // Never mark rows as seen if writing to the consumer failed.
      await emit({ items });
      await rename(temp, path);
    } finally {
      await unlink(temp).catch(() => {});
    }
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
