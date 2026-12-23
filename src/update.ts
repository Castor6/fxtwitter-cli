import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { mkdir, stat, utimes, writeFile } from 'node:fs/promises';
import { CliError, object } from './client.js';
import { defaultStatePath } from './watch.js';

export const current: string = createRequire(import.meta.url)('../package.json').version;
const registry = 'https://registry.npmjs.org';
const day = 24 * 60 * 60 * 1000;

function stable(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,14})(\.(0|[1-9]\d{0,14})){2}$/.test(value);
}

export function newer(latest: string, installed: string) {
  if (!stable(latest) || !stable(installed)) throw new Error('Expected a stable npm version');
  const parts = installed.split('.');
  for (const [i, part] of latest.split('.').entries()) {
    if (part !== parts[i]) return Number(part) > Number(parts[i]);
  }
  return false;
}

export async function lookup(timeout = 10000) {
  try {
    const response = await fetch(registry + '/fxtwitter-cli/latest', {
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data: unknown = await response.json();
    if (!object(data) || data.name !== 'fxtwitter-cli' || !stable(data.version))
      throw new Error('Invalid package metadata');
    return data.version;
  } catch (err) {
    throw new CliError('npm update check failed: ' + (err instanceof Error ? err.message : err), 5);
  }
}

async function install(version: string) {
  // Only the validated numeric version varies in the Windows command.
  const args = [
    'install',
    '-g',
    'fxtwitter-cli@' + version,
    '--ignore-scripts',
    '--registry=' + registry,
  ];
  const windows = process.platform === 'win32';
  try {
    await promisify(execFile)(
      windows ? 'cmd.exe' : 'npm',
      windows ? ['/d', '/s', '/c', 'npm', ...args] : args,
      { windowsHide: true, cwd: homedir() },
    );
  } catch {
    throw new Error(
      'Global installation failed. Check npm permissions and run: npm ' + args.join(' '),
    );
  }
}

export async function update(check: boolean, timeout?: number, query = lookup, upgrade = install) {
  const latest = await query(timeout);
  const available = newer(latest, current);
  if (available && !check) await upgrade(latest);
  const updated = available && !check;
  const message = updated
    ? `Installed fxtwitter-cli ${latest} globally. Check fxt --version.`
    : available
      ? `fxt ${current} → ${latest} available. Run "fxt update" to upgrade.`
      : `fxt ${current} is up to date.`;
  return { current, latest, available, updated, message };
}

export async function notify(
  path = join(dirname(defaultStatePath()), 'update-check'),
  query = lookup,
) {
  try {
    const now = Date.now();
    const last = await stat(path).then(
      (s) => s.mtimeMs,
      () => 0,
    );
    if (now - last < day) return;
    await mkdir(dirname(path), { recursive: true });
    if (last) await utimes(path, new Date(now), new Date(now));
    else await writeFile(path, '', { flag: 'wx' });
    const latest = await query(1500);
    if (newer(latest, current))
      console.error(`fxt ${current} → ${latest} available. Run "fxt update" to upgrade.`);
  } catch {
    // Optional notifications must never break the requested command.
  }
}
