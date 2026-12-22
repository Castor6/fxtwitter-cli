import { object, type Result, type Row } from './client.js';

export function clean(text: string) {
  // Keep user-generated text from controlling the terminal.
  return text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '');
}

export function attachments(row: Row): Row[] {
  if (!object(row.media)) return [];
  const media = row.media;
  const entries =
    Array.isArray(media.all) && media.all.length
      ? media.all
      : [media.photos, media.videos].flatMap((v) => (Array.isArray(v) ? v : []));
  return entries.filter(object).filter((entry) => typeof entry.url === 'string');
}

function pick(row: Row, fields: string[]): Row {
  return Object.fromEntries(fields.filter((k) => row[k] != null).map((k) => [k, row[k]]));
}

function compact(row: Row): Row {
  const out = pick(row, [
    'id',
    'type',
    'screen_name',
    'name',
    'url',
    'description',
    'followers',
    'following',
    'created_timestamp',
    'text',
    'lang',
    'likes',
    'reposts',
    'replies',
    'views',
    'rank',
    'context',
    'message',
    'reason',
    'file',
    'account',
    'endpoint',
    'ok',
    'status',
    'error',
  ]);
  if (object(row.author)) out.author = row.author.screen_name;
  if (object(row.reposted_by)) out.reposted_by = row.reposted_by.screen_name;
  if (object(row.translation)) out.translation = row.translation.text;
  if (object(row.quote)) out.quote = pick(row.quote, ['id', 'url', 'text']);
  const media = attachments(row);
  if (media.length) out.media = media.map((m) => pick(m, ['type', 'url', 'altText']));
  return out;
}

function fields(row: Row) {
  const author = object(row.author) ? row.author.screen_name : row.author;
  const date =
    typeof row.created_timestamp === 'number' && Math.abs(row.created_timestamp) < 8.64e12
      ? new Date(row.created_timestamp * 1000).toISOString()
      : '';
  const title = [
    row.account ? `[${row.account}]` : '',
    row.endpoint,
    row.endpoint ? (row.ok ? 'OK' : 'FAILED') : '',
    row.rank,
    row.name,
    author || row.screen_name ? `@${author || row.screen_name}` : '',
    date,
    row.file,
    row.status,
  ]
    .filter(Boolean)
    .join(' ');
  const translation = object(row.translation) ? row.translation.text : row.translation;
  const body = [
    row.text ?? row.description ?? row.context ?? row.message ?? row.error,
    translation,
    typeof row.followers === 'number'
      ? `${row.followers} followers · ${row.following} following`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
  return [title, body, String(row.url ?? '')];
}

export function format(result: Result, mode: string, slim = false): string {
  const items = slim ? result.items.map(compact) : result.items;
  if (mode === 'json') return JSON.stringify({ ...result, items }, null, slim ? 0 : 2) + '\n';
  if (!items.length) return '';
  if (mode === 'jsonl') return items.map((row) => JSON.stringify(row)).join('\n') + '\n';
  if (mode === 'table') {
    const lines = items.map((row) =>
      fields(row)
        .map((s) => s.replace(/\s+/g, ' '))
        .join('\t'),
    );
    return clean(['Source\tContent\tURL', ...lines].join('\n')) + '\n';
  }
  return (
    clean(
      items
        .map((row) => {
          const [title, body, url] = fields(row);
          const header = mode === 'md' && title ? `### ${title}` : title;
          const text = mode === 'md' && body ? '> ' + body.replaceAll('\n', '\n> ') : body;
          return [header, text, url].filter(Boolean).join(mode === 'md' ? '\n\n' : '\n');
        })
        .join('\n\n'),
    ) + '\n'
  );
}
