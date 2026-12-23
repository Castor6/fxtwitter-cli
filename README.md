# fxtwitter-cli

**English** | [简体中文](README.zh-CN.md)

`fxt` is an unofficial [FxTwitter API v2](https://docs.fxembed.com/api/introduction/) client for terminals, scripts, and AI agents. Read public X / Twitter posts, track accounts, and export results without an X account, cookies, or an API key.

## Quick install

**If your agent supports Agent Skills, install both the `fxt` CLI and the `fxtwitter` skill for that agent by default.** npm installs only the CLI. For terminal-only use, run just the first command.

You can paste this request into your agent:

> Install https://github.com/Castor6/fxtwitter-cli including the CLI and the fxtwitter skill for this agent. Verify both installations separately.

Windows, macOS, and Linux require Node.js 20.19 or later. We recommend Node.js 22 or 24. The CLI has no third-party runtime dependencies.

The examples below use Codex and apply across all projects for the current user. For other agents, replace `-a codex` in both installation and verification commands with the appropriate [Skills CLI](https://github.com/vercel-labs/skills) flag, such as `-a claude-code` for Claude Code or `-a cursor` for Cursor.

If you already have `fxt` 0.2.0 or later, run just the second command to add the [skill](skills/fxtwitter/SKILL.md). If you installed the bundled skill from 0.1.0, back up local edits first.

```sh
npm install -g fxtwitter-cli
npx --yes skills add Castor6/fxtwitter-cli --skill fxtwitter -g -a codex -y
```

Verify both installations in the agent’s environment. Check that the CLI version is at least 0.2.0 and that `fxtwitter` appears in the current agent’s skill list.

```sh
fxt --version
npx --yes skills list -g -a codex
```

Open a new agent session and try “Use fxtwitter to read https://x.com/jack/status/20 and summarize the post.”

To uninstall the npm package, run `npm uninstall -g fxtwitter-cli`.

### Updates

Run `fxt update --check` to check npm and `fxt update` to upgrade the global CLI. For 0.1.0, use `npm install -g fxtwitter-cli@latest` first. Update the skill separately with `npx skills update fxtwitter`.

Interactive queries check the public npm registry at most once a day and print notices to stderr. Set `FXT_NO_UPDATE_CHECK=1` to opt out. Automatic checks are skipped for redirected output, JSON, JSONL, `--compact`, CI and custom `FXT_BASE_URL` endpoints. Nothing installs automatically.

## Why fxt?

- **Spend less context on metadata.** `--compact` keeps the post text, author, link, and engagement counts while dropping nested profile details.
- **Skip the pagination code.** `fxt timeline NASA -n 50` follows cursors and removes duplicate posts across pages, returning up to 50 results.
- **Track only new posts.** `fxt watch "NASA,OpenAI"` remembers post IDs locally and skips posts it has already reported for each account.
- **Use the output directly.** Save a thread as Markdown, feed JSONL into a script, or use exit codes to distinguish an empty result from a rate limit or service failure.

## Common queries

```sh
fxt --help
fxt tweet "https://x.com/jack/status/20" --compact
fxt tweet 20 --lang zh
fxt thread "https://x.com/jack/status/20" -f md
fxt replies 20 --ranking likes -n 10 --compact
fxt user NASA
fxt timeline NASA -n 5 --with-replies -f table
fxt timeline NASA --since 2026-01-01 --pages 2 -f jsonl
fxt media NASA --limit 10
fxt articles NASA
fxt followers NASA -n 20
fxt following NASA -n 20
fxt reposts 20 --limit 10
fxt trends -n 5
```

Use a handle, `"@NASA"`, or a profile URL for accounts. For posts, pass a numeric ID or a link from x.com, twitter.com, fxtwitter.com, fixupx.com, or vxtwitter.com. Quote arguments containing `&`, `#`, or spaces. In PowerShell, also quote account lists and handles starting with `@`.

Public endpoint availability varies. `fxt doctor` checks posts, timelines, and search individually. If any check fails, it still reports all results and exits with code 5. The following commands depend on search and may return HTTP 503 when the service disables it.

```sh
fxt search "from:NASA moon" --feed latest -n 5
fxt search-users "NASA"
fxt quotes 20
```

## Exports, output formats, and pagination

Save a thread as Markdown or export a timeline as one JSON record per line. The `>` operator overwrites an existing file.

```sh
fxt thread 20 -f md > thread.md
fxt timeline NASA -n 10 -f jsonl --compact > nasa.jsonl
```

| Option | Output |
| --- | --- |
| `-f text` | Default output with text and links |
| `-f table` | Three tab-separated columns, one row per record |
| `-f md` | Markdown for saving threads |
| `--json` or `-f json` | An object with an `items` array, even for a single result. Preserves each item's original fields |
| `-f jsonl` | One JSON record per line without pagination metadata. No output for empty results |
| `--compact` | Essential fields such as author, text, links, engagement, and media URLs. Defaults to single-line JSON and works with `-f jsonl` |

For [post 20](https://x.com/jack/status/20), one API response measured 1,772 bytes and its `--compact` output measured 217 bytes. Both used minified UTF-8 JSON. Actual token counts vary. The CLI still fetches the full response.

- `--limit` or `-n` caps the number of results at 1–1000. Endpoint and page limits can reduce the actual count. Trends return at most 50 entries per page.
- Paginated commands fetch one page by default, or up to five pages when you set a result limit. Use `--pages 1` through `--pages 20` to override the cap. The CLI deduplicates IDs within a query and stops on a repeated cursor or empty page.
- For manual pagination, use `--json` without `--limit`. Pass the returned `cursor` unchanged to `--cursor` on the next call. If a local limit cuts a page short, the result includes `truncated: true` and omits the cursor to avoid skipping records.
- `timeline --since` accepts a UTC date, an ISO timestamp with a time zone, or Unix seconds or milliseconds. Filtering uses the original post time, which can differ from the repost time. HTTP 204 means there are no new records.
- `--lang` requests a translation for posts, threads, replies, timelines, media lists, articles, quotes, and post searches. The service determines whether a translation is available.

## Watch accounts locally

```sh
fxt watch "NASA,OpenAI" --once --limit 10 --compact --state "./.fxt/team.json"
fxt watch "NASA,OpenAI" --interval 300 --limit 10 -f jsonl --compact --state "./.fxt/team.json"
```

Both examples share the same history. By default, `watch` runs once. The first run returns the current window of posts. Later runs report only IDs the CLI hasn't seen for that account. The default window is 20 posts per account, with up to 50 accounts. A burst of posts larger than the window can cause gaps. Enlarging the window may surface older posts. Set `--interval` to 30–86400 seconds to poll continuously. Press Ctrl+C to stop. For streaming, use JSONL. JSON mode writes a separate object for each poll.

The CLI stores up to 2,000 recent IDs per account without post text. The default file is `%LOCALAPPDATA%\fxt\watch.json` on Windows, `~/Library/Application Support/fxt/watch.json` on macOS, and `$XDG_STATE_HOME/fxt/watch.json` on Linux (default `~/.local/state/fxt/watch.json`). Use `--state` to keep separate histories for different tasks.

If any account request or output write fails, the command stops without advancing the history. Retry the same command after recovery. A forced shutdown can leave a `.lock` file. Before removing it, verify that no other process is using that state file.

## Downloads and configuration

`fxt download "POST_URL" --dir "./downloads"` saves photos and videos attached directly to a post. The CLI accepts direct HTTPS links from supported X media hosts, refuses redirects, and never overwrites files. If a download fails, it stops and keeps previously completed files. Respect content rights and platform rules.

- Set `FXT_BASE_URL` to a trusted self-hosted instance. The default is `https://api.fxtwitter.com`. Omit the trailing `/2`. The selected instance receives your queries.
- Set `--timeout` to 1–600 seconds per request. Defaults are 20 seconds for API calls and 120 seconds per media file.
- Results go to stdout and diagnostics to stderr. Exit codes are 0 for success, 1 for local or other errors, 2 for invalid usage, 3 for missing resources or attachments, 4 for rate limits, and 5 for API, network, or response errors. On HTTP 429, follow the server's Retry-After guidance.
- A 404, 500, or timeout alone does not establish that a post or account is gone. Run `doctor` or try again later.

## Development and testing

From the project root, build the CLI and link it to your global npm bin directory. The `fxt` command will then use this checkout.

```sh
npm ci
npm run build
npm link
fxt --version
```

To stay local, skip `npm link` and use `node dist/cli.js` in place of `fxt`. After editing TypeScript, run `npm run build` again. Use `npm unlink -g fxtwitter-cli` to remove the link or `npm pack` to build a portable archive.

`npm test` builds the CLI and runs offline tests using a local mock server and temporary directories. On pull requests and pushes to `main`, GitHub Actions tests Node.js 20.19.0, 22, and 24 on Ubuntu. Running the CLI workflow manually also tests Node.js 24 on Windows and macOS 15. Each job checks the installed command from the npm archive.

Maintainers can follow the [release guide](https://github.com/Castor6/fxtwitter-cli/blob/main/RELEASING.md) for Changesets and npm publishing.

The [MIT license](LICENSE) covers this project's code. FxEmbed, X, and content providers retain their respective rights.
