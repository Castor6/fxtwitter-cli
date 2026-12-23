import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { current, newer, notify, update, lookup } from '../dist/update.js';

test('compare stable versions numerically and reject unsafe tags', () => {
  assert.equal(newer('0.10.0', '0.9.9'), true);
  assert.equal(newer('1.0.0', '0.99.99'), true);
  assert.equal(newer('1.0.9', '1.0.10'), false);
  for (const tag of ['latest', '1.2.3-beta', '1.2.3 & echo', '01.2.3'])
    assert.throws(() => newer(tag, current));
});

test('install only on explicit upgrade to a newer version', async () => {
  const calls = [];
  const install = async (v) => calls.push(v);
  const latest = async () => '999.0.0';
  const check = await update(true, 1000, latest, install);
  assert.equal(check.available, true);
  assert.equal(check.updated, false);
  for (const v of [current, '0.0.0'])
    assert.equal((await update(false, 1000, async () => v, install)).available, false);
  assert.deepEqual(calls, []);
  assert.equal((await update(false, 1000, latest, install)).updated, true);
  assert.deepEqual(calls, ['999.0.0']);
});

test('registry checks reject malformed responses and surface network failures', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ name: 'fxtwitter-cli', version: '1.2.3' }),
  );
  assert.equal(await lookup(), '1.2.3');
  fetch.mock.mockImplementation(async () => Response.json({ name: 'other', version: '2.0.0' }));
  await assert.rejects(lookup(), { exit: 5 });
  fetch.mock.mockImplementation(async () => {
    throw new Error('offline');
  });
  await assert.rejects(lookup(), /offline/);
});

test('daily checks throttle failures and only report newer versions to stderr', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fxt-update-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'state', 'update-check');
  const stderr = t.mock.method(console, 'error', () => {});
  const query = t.mock.fn(async () => {
    throw new Error('offline');
  });
  await notify(path, query);
  await notify(path, query);
  assert.equal(query.mock.callCount(), 1);
  assert.equal(stderr.mock.callCount(), 0);
  await utimes(path, 1, 1);
  await notify(path, async () => '999.0.0');
  assert.match(stderr.mock.calls[0].arguments[0], /fxt update/);
});
