# fxtwitter-cli

[English](README.md) | **简体中文**

`fxt` 是面向终端、脚本和 AI Agent 的非官方 [FxTwitter API v2](https://docs.fxembed.com/api/introduction/) 客户端。你可以读取公开的 X / Twitter 推文、追踪账号并导出结果，无需提供 X 账号、Cookie 或 API Key。

## 快速安装

**如果当前 Agent 支持 Agent Skills，安装本仓库时默认同时安装 `fxt` 命令行工具和当前 Agent 的 `fxtwitter` Skill。** npm 只安装 CLI。如果只在终端使用，执行第一条命令即可。

可以直接把这句话发给 Agent：

> 帮我安装 https://github.com/Castor6/fxtwitter-cli ，包括 CLI 和当前 Agent 的 fxtwitter Skill，并分别验证是否安装成功。

Windows、macOS 和 Linux 均需 Node.js 20.19 或更高版本，建议使用 22 或 24。CLI 运行时没有第三方依赖。

以下以 Codex 为例，安装后对当前用户的所有项目生效。使用其他 Agent 时，请将安装和验证命令中的 `-a codex` 都改为 [Skills CLI](https://github.com/vercel-labs/skills) 对应的 Agent 参数，例如 Claude Code 用 `-a claude-code`，Cursor 用 `-a cursor`。

如果已安装 `fxt` 0.2.0 或更高版本，可直接执行第二条命令补装 [Skill](skills/fxtwitter/SKILL.md)。如果曾从 0.1.0 的 npm 包安装 Skill，请先备份本地修改。

```sh
npm install -g fxtwitter-cli
npx --yes skills add Castor6/fxtwitter-cli --skill fxtwitter -g -a codex -y
```

在 Agent 环境中分别验证两项安装。确认 CLI 版本至少为 0.2.0，并且当前 Agent 的 Skill 列表中有 `fxtwitter`。

```sh
fxt --version
npx --yes skills list -g -a codex
```

打开新的 Agent 会话，试试「用 fxtwitter 读取 https://x.com/jack/status/20 并概括内容」。

卸载 npm 包时运行 `npm uninstall -g fxtwitter-cli`。

### 更新

运行 `fxt update --check` 检查新版本，运行 `fxt update` 升级全局 CLI。若当前为 0.1.0，请先运行 `npm install -g fxtwitter-cli@latest`。Skill 可通过 `npx skills update fxtwitter` 单独更新。

交互式查询每天最多检查一次 npm 官方仓库，更新提示写入标准错误。设置 `FXT_NO_UPDATE_CHECK=1` 可关闭自动检查。重定向输出、JSON、JSONL、`--compact`、CI 或自定义 `FXT_BASE_URL` 时会跳过自动检查。程序不会自动安装更新。

## 使用 fxt 的优势

- **节省 Agent 上下文。** `--compact` 保留正文、作者、原文链接和互动数据，省去嵌套的用户资料。
- **省去翻页和去重代码。** `fxt timeline NASA -n 50` 自动翻页，按推文 ID 去重，最多返回 50 条动态。
- **只看新增动态。** `fxt watch "NASA,OpenAI"` 在本地按账号记录已输出的推文 ID，下次运行时跳过这些推文。
- **结果可以直接用。** 推文串可导出为 Markdown，脚本可逐行读取 JSONL，还能通过退出码区分空结果、限流和服务故障。

## 常用查询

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

账号可以是用户名、`"@NASA"` 或主页链接。推文可用十进制 ID，或来自 x.com、twitter.com、fxtwitter.com、fixupx.com、vxtwitter.com 的推文链接。请给包含 `&`、`#` 或空格的参数加双引号，PowerShell 下也建议给 `@` 开头的参数和账号列表加引号。

公共实例的可用性会变化。`fxt doctor` 分别探测推文、时间线、搜索，任一失败仍会输出所有探测结果，并以 5 退出。以下命令依赖搜索，服务关闭搜索时会报告 503。

```sh
fxt search "from:NASA moon" --feed latest -n 5
fxt search-users "NASA"
fxt quotes 20
```

## 导出、输出格式和翻页

以下命令将推文串保存为 Markdown，将账号动态保存为每行一条记录的 JSONL。`>` 会覆盖同名文件。

```sh
fxt thread 20 -f md > thread.md
fxt timeline NASA -n 10 -f jsonl --compact > nasa.jsonl
```

| 选项 | 行为 |
| --- | --- |
| `-f text` | 默认输出，保留正文和链接 |
| `-f table` | 以制表符分隔的三列文本，每条记录一行 |
| `-f md` | Markdown，适合保存推文串 |
| `--json` 或 `-f json` | 返回包含 `items` 数组的对象，单条查询也是数组。保留每个条目的原始字段 |
| `-f jsonl` | 每条记录一行 JSON，不含分页元数据。没有结果时不输出 |
| `--compact` | 精简字段，保留作者、原文、链接、互动数据和媒体地址等。默认输出单行 JSON，可配合 `-f jsonl` |

以[推文 20](https://x.com/jack/status/20) 的一次实测为例，同一份响应的完整 JSON 为 1,772 字节，`--compact` 输出为 217 字节。两者均按去掉排版空白后的 UTF-8 JSON 计量。实际 Token 数因模型而异，CLI 仍会获取完整响应。

- `--limit` 或 `-n` 严格限制输出条数（1–1000），实际结果受接口及页数限制。单页热点最多 50 条。
- 分页查询默认取一页。指定条数时最多取 5 页，可用 `--pages 1` 到 `--pages 20` 调整。同一查询按 ID 去重，遇到重复游标或空页会停止。
- 手动翻页时用 `--json` 且省略 `--limit`。把返回的 `cursor` 原样传给下一次命令的 `--cursor`。如果本地条数上限截断了一页，结果包含 `truncated: true` 并省略游标，以免跳过剩余条目。
- `timeline --since` 接受 UTC 日期、带时区的 ISO 时间，以及 Unix 秒或毫秒。按推文原始发布时间筛选，转发时间可能与原文时间不同。HTTP 204 表示本次没有新内容。
- `--lang` 用于向服务请求翻译，可用于推文、推文串、回复、时间线、媒体列表、文章、引用和推文搜索。是否返回译文取决于服务。

## 本地增量追踪

```sh
fxt watch "NASA,OpenAI" --once --limit 10 --compact --state "./.fxt/team.json"
fxt watch "NASA,OpenAI" --interval 300 --limit 10 -f jsonl --compact --state "./.fxt/team.json"
```

上面两条命令共用同一份已读记录。默认只运行一次。首次返回当前窗口，以后按账号只报告未见过的推文 ID。每轮每个账号默认检查最近 20 条，最多 50 个账号。两次检查之间新增内容超出窗口可能漏掉，更改窗口也可能读到未见过的旧帖。`--interval` 允许 30–86400 秒，按 Ctrl+C 停止。持续模式建议用 JSONL，JSON 模式每轮写入一个独立对象。

每个账号最多保存最近 2000 个 ID，不保存正文。默认状态文件位于 Windows 的 `%LOCALAPPDATA%\fxt\watch.json`、macOS 的 `~/Library/Application Support/fxt/watch.json` 或 Linux 的 `$XDG_STATE_HOME/fxt/watch.json`（默认 `~/.local/state/fxt/watch.json`）。可以用 `--state` 为不同任务指定不同文件。

任一账号读取失败或输出失败时本轮终止，已读记录不会前进。恢复后可用同一条命令重试。进程被强制结束时可能遗留 `.lock` 文件，确认没有其他进程使用该状态文件后才能清理。

## 下载与配置

`fxt download "推文链接" --dir "./downloads"` 保存推文直接附带的图片和视频。仅接受指定 X 媒体域名的 HTTPS 直链，不跟随重定向，不覆盖已有文件。遇到错误会停止并保留先前已完成的文件。请尊重内容权利和平台使用规则。

- `FXT_BASE_URL` 可以指定可信的自部署实例，默认 `https://api.fxtwitter.com`。路径末尾不需要 `/2`。查询内容会发送到选定的实例。
- `--timeout` 设置每次请求的超时秒数（1–600），API 默认 20 秒，单个媒体文件默认 120 秒。
- 标准输出仅用于结果，诊断信息写入标准错误。退出码 0 表示成功，1 表示本地或其他错误，2 表示用法错误，3 表示未找到资源或无可下载媒体，4 表示限流，5 表示接口、连接或响应异常。收到 429 时请遵守服务器的 Retry-After 提示。
- 请求返回 404、500 或超时时，不宜直接断定账号或推文已消失。请用 `doctor` 检查，或稍后重试。

## 开发与测试

在项目根目录运行以下命令，编译 CLI 并将它链接到 npm 的全局命令目录。之后执行 `fxt` 就会运行这份源码的构建结果。

```sh
npm ci
npm run build
npm link
fxt --version
```

如果只在项目内运行，可跳过 `npm link`，用 `node dist/cli.js` 代替 `fxt`。修改 TypeScript 后需要重新执行 `npm run build`。运行 `npm unlink -g fxtwitter-cli` 可移除链接，运行 `npm pack` 可生成跨平台安装包。

`npm test` 构建后使用本地模拟服务和临时目录运行测试，不访问 X。提交 PR 或推送到 `main` 时，GitHub Actions 在 Ubuntu 上测试 Node.js 20.19.0、22 和 24。手动运行 CLI 工作流时，还会在 Windows 和 macOS 15 上测试 Node.js 24。每个任务都会验证从 npm 包安装后的命令入口。

维护者可参阅[发布指南](https://github.com/Castor6/fxtwitter-cli/blob/main/RELEASING.md)，了解如何使用 Changesets 和发布 npm 包。

项目采用 [MIT 许可](LICENSE)。该许可适用于本项目代码。FxEmbed、X 及其内容提供方保留各自权利。
