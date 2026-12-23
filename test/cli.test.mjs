import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { download } from '../dist/download.js';
import { watchOnce } from '../dist/watch.js';
import { query } from '../dist/client.js';

const bin = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const execute = promisify(execFile);
const post = (id) => ({
  id,
  created_timestamp: Number(id),
  text: '你好 🌕\n' + id,
  url: 'https://x.com/test/status/' + id,
  author: { screen_name: 'test', description: 'full bio' },
  raw_text: { text: 'large' },
});
let temp, base;
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const q = url.searchParams;
  const send = (data, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (!req.headers['user-agent']) return send({ message: 'User agent required' }, 400);
  switch (url.pathname) {
    case '/2/status/20':
      return send({ code: 200, status: post('20') });
    case '/2/status/21':
      return send({ code: 404, message: 'Not found' });
    case '/2/status/22':
      res.setHeader('retry-after', '60');
      return send({ message: 'slow down' }, 429);
    case '/2/status/23':
      return send({ code: 500 }, 500);
    case '/2/status/24':
      return send({ code: 200 });
    case '/2/status/25':
      return res.end('<html>');
    case '/2/status/26':
      return send({ status: { ...post('26'), text: '\u001b[31mBad\u0007' } });
    case '/2/thread/20':
      return send({ thread: [post('20'), post('21')] });
    case '/2/conversation/20':
      return send({
        replies: [{ ...post('21'), text: q.get('ranking_mode') }],
        status: post('20'),
      });
    case '/2/profile/NASA':
      return send({ user: { name: 'NASA', screen_name: 'NASA', description: 'space' } });
    case '/2/profile/NASA/statuses':
    case '/2/profile/nasa/statuses':
    case '/2/profile/moon/statuses':
      if (q.get('since') === '1704067200') return send({}, 204);
      if (q.get('cursor') === 'next?&')
        return send({ results: [post('2'), post('1')], cursor: { bottom: 'next?&' } });
      return send({ results: [post('3'), post('2')], cursor: { bottom: 'next?&' } });
    case '/2/search':
      if (q.get('q') === 'NASA') return send({ message: 'Search unavailable' }, 503);
      return send({ results: [{ ...post('20'), text: q.get('q') + ':' + q.get('feed') }] });
    case '/2/trends':
      return send({ trends: [{ rank: '1', name: 'Moon' }] });
    default:
      return send({ message: 'unknown route' }, 404);
  }
});
before(async () => {
  temp = await mkdtemp(join(tmpdir(), 'fxt 测试 '));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  server.close();
  await rm(temp, { recursive: true, force: true });
});
async function run(...args) {
  try {
    const result = await execute(process.execPath, [bin, ...args], {
      cwd: temp,
      env: { ...process.env, FXT_BASE_URL: base },
      timeout: 10000,
    });
    return { ...result, code: 0 };
  } catch (err) {
    return err;
  }
}
async function json(...args) {
  const r = await run(...args, '--json');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stderr, '');
  return JSON.parse(r.stdout);
}

test('CLI help and packaged version', async () => {
  assert.match((await run('--help')).stdout, /timeline/);
  assert.match((await run('--help')).stdout, /update \[--check\]/);
  assert.match((await run('-v')).stdout, /^\d+\.\d+\.\d+/);
});
test('reject invalid update options before contacting npm', async () => {
  for (const args of [
    ['update', 'extra'],
    ['tweet', '20', '--check'],
    ['update', '--limit', '5'],
    ['update', '-f', 'md'],
  ])
    assert.equal((await run(...args)).code, 2);
});
test('X links, UTF-8, compact mode and full JSON', async () => {
  const result = await run('tweet', 'https://x.com/jack/status/20?s=20&abc=yes', '--compact');
  const item = JSON.parse(result.stdout).items[0];
  assert.equal(item.author, 'test');
  assert.equal(item.text, '你好 🌕\n20');
  assert.ok(!('raw_text' in item));
  assert.equal((await json('tweet', '20')).items[0].author.description, 'full bio');
});
test('posts, profiles, replies, threads and trends use the right response fields', async () => {
  assert.equal((await json('user', '@NASA')).items[0].name, 'NASA');
  assert.equal((await json('replies', '20', '--ranking', 'recency')).items[0].text, 'recency');
  assert.equal((await json('trends')).items[0].name, 'Moon');
  assert.equal((await json('thread', 'https://fxtwitter.com/i/status/20')).items.length, 2);
});
test('readable formats and JSONL preserve boundaries', async () => {
  const lines = (await run('thread', '20', '-f', 'jsonl')).stdout.trim().split('\n');
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).id),
    ['20', '21'],
  );
  assert.match((await run('tweet', '20', '-f', 'md')).stdout, /### @test/);
  assert.match((await run('trends', '-f', 'table')).stdout, /Source\tContent/);
  assert.doesNotMatch((await run('tweet', '26')).stdout, /[\u001b\u0007]/);
});
test('page cap, strict local limits, escaped cursors and duplicate IDs', async () => {
  const first = await json('timeline', 'NASA');
  assert.equal(first.cursor, 'next?&');
  const next = await json('timeline', 'NASA', '--cursor', first.cursor);
  assert.deepEqual(
    next.items.map((row) => row.id),
    ['2', '1'],
  );
  assert.equal(next.cursor, undefined);
  const all = await json('timeline', 'NASA', '--pages', '4');
  assert.deepEqual(
    all.items.map((row) => row.id),
    ['3', '2', '1'],
  );
  const one = await json('timeline', 'NASA', '--limit', '1');
  assert.equal(one.items.length, 1);
  assert.equal(one.truncated, true);
  assert.equal(one.cursor, undefined);
});
test('204 and local since filtering', async () => {
  assert.deepEqual(await json('timeline', 'NASA', '--since', '2024-01-01'), { items: [] });
  assert.deepEqual(
    (await json('timeline', 'NASA', '--since', '2')).items.map((row) => row.id),
    ['3'],
  );
});
test('search encodes the full expression', async () => {
  const q = 'from:NASA #space & moon + 月亮';
  assert.equal((await json('search', q, '--feed', 'latest')).items[0].text, q + ':latest');
});
test('unavailable endpoint is distinct from zero matches', async () => {
  const result = await run('search', 'NASA', '--compact');
  assert.equal(result.code, 5);
  assert.equal(result.stdout, '');
  assert.equal(JSON.parse(result.stderr).status, 503);
  const d = await run('doctor', '--json');
  assert.equal(d.code, 5);
  assert.deepEqual(
    JSON.parse(d.stdout).items.map((x) => x.ok),
    [true, true, false],
  );
});
test('embedded errors, 429, HTTP errors and malformed responses', async () => {
  for (const [id, exit] of [
    ['21', 3],
    ['22', 4],
    ['23', 5],
    ['24', 5],
    ['25', 5],
  ]) {
    const result = await run('tweet', id, '--json');
    assert.equal(result.code, exit);
    assert.equal(result.stdout, '');
    assert.equal(JSON.parse(result.stderr).exit, exit);
    if (id === '22') assert.match(result.stderr, /Retry-After: 60/);
  }
});
test('invalid inputs fail before issuing requests', async () => {
  for (const args of [
    ['tweet', 'https://example.com/status/20'],
    ['tweet', '0'],
    ['timeline', '../'],
    ['tweet', '20', '--pages', '3'],
    ['trends', '-n', '0'],
    ['watch', 'NASA', '--interval', '1'],
    ['timeline', 'NASA', '--since', 'soon'],
    ['__proto__'],
    ['tweet', '20', '--invalid'],
  ]) {
    const r = await run(...args);
    assert.equal(r.code, 2, r.stderr);
  }
});
test('watch state works across processes, spaces, case and multiple accounts', async () => {
  const path = join(temp, 'state 空格.json');
  const first = await json('watch', 'NASA,moon,nasa', '--state', path, '-n', '2');
  assert.deepEqual(
    first.items.map((i) => i.account),
    ['nasa', 'nasa', 'moon', 'moon'],
  );
  const second = await json('watch', 'NASA,moon', '--state', path, '-n', '2', '--once');
  assert.deepEqual(second.items, []);
  const third = await json('watch', 'NASA', '--state', path, '-n', '3');
  assert.deepEqual(
    third.items.map((i) => i.id),
    ['1'],
  );
});
test('watch protects existing files and does not advance after failed output', async () => {
  const path = join(temp, 'state.json');
  const get = async () => ({ results: [post('23')] });
  await assert.rejects(
    watchOnce(get, 'NASA', path, {}, async () => {
      throw new Error('broken pipe');
    }),
    /broken pipe/,
  );
  let observed;
  await watchOnce(get, 'NASA', path, {}, async (r) => {
    observed = r.items;
  });
  assert.equal(observed[0].id, '23');
  await writeFile(path, '{}');
  await assert.rejects(
    watchOnce(get, 'NASA', path, {}, async () => {}),
    /Invalid fxt/,
  );
  assert.equal(await readFile(path, 'utf8'), '{}');
});
test('download restricts hosts, streams files, prevents overwrites and cleans up errors', async () => {
  const data = (url) => async () => ({ status: { media: { all: [{ type: 'photo', url }] } } });
  const ok = data('https://pbs.twimg.com/media/file.jpg?name=orig');
  const media = async () => new Response('fixture', { headers: { 'content-type': 'image/jpeg' } });
  const result = await download(ok, '20', temp, 2000, media);
  assert.equal(await readFile(result.items[0].file, 'utf8'), 'fixture');
  await assert.rejects(download(ok, '20', temp, 2000, media), { code: 'EEXIST' });
  await assert.rejects(
    download(data('https://example.org/file.jpg'), '21', temp, 2000, media),
    /Unsupported/,
  );
  const broken = async () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.error(new Error('broken'));
        },
      }),
      { headers: { 'content-type': 'image/jpeg' } },
    );
  await assert.rejects(download(ok, '21', temp, 2000, broken), /broken/);
  await assert.rejects(readFile(join(temp, '21-1.jpg')), { code: 'ENOENT' });
});
test('all profile list endpoints preserve exact IDs and query parameters', async () => {
  for (const name of ['articles', 'media', 'followers', 'following']) {
    const result = await query(
      async (path, params) => {
        assert.equal(path, 'profile/NASA/' + name);
        assert.equal(params.get('count'), '3');
        return { results: [{ id: '1234567890123456789' }] };
      },
      name,
      'https://x.com/NASA',
      { limit: 3 },
    );
    assert.equal(result.items[0].id, '1234567890123456789');
  }
});
