import { mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { CliError, postId, query, type Get, type Result, type Row } from './client.js';
import { attachments } from './output.js';

export async function download(
  get: Get,
  input: string,
  dir: string,
  timeout: number,
  request = fetch,
): Promise<Result> {
  const id = postId(input);
  const post = (await query(get, 'tweet', id)).items[0]!;
  const media = attachments(post);
  if (!media.length) throw new CliError('Post has no downloadable attachments', 3);
  const items: Row[] = [];
  await mkdir(dir, { recursive: true });
  for (const [index, entry] of media.entries()) {
    const url = new URL(String(entry.url));
    if (
      url.protocol !== 'https:' ||
      !['pbs.twimg.com', 'video.twimg.com'].includes(url.host) ||
      url.username ||
      url.password
    )
      throw new CliError('Unsupported media URL', 5);
    const ext = /\.(jpg|jpeg|png|webp|gif|mp4)$/i.exec(url.pathname)?.[1]?.toLowerCase();
    if (!ext) throw new CliError('Unsupported media format', 5);
    const file = join(dir, `${id}-${index + 1}.${ext}`);
    const signal = AbortSignal.timeout(timeout);
    const response = await request(url, { redirect: 'error', signal });
    const mime = response.headers.get('content-type')?.split(';')[0] ?? '';
    if (
      !response.ok ||
      !response.body ||
      !/^(?:image\/(?:jpeg|png|gif|webp)|video\/mp4)$/i.test(mime)
    ) {
      await response.body?.cancel();
      throw new CliError(`Unexpected media response (${response.status} ${mime})`, 5);
    }
    const stream = response.body;
    const handle = await open(file, 'wx').catch(async (err) => {
      await stream.cancel();
      throw err;
    });
    try {
      try {
        // Stream to disk so large videos do not have to fit in memory.
        await handle.writeFile(stream, { signal });
      } finally {
        await handle.close();
      }
    } catch (err) {
      await unlink(file).catch(() => {});
      throw err;
    }
    items.push({ file, url: url.href, type: entry.type });
  }
  return { items };
}
