# DeepSeek Harness「Antigravity 模式」恢复、排查与兼容维护手册

> **写给后来接入排查的 AI 助手与维护者**：当用户反馈 **「DeepSeek Harness 更新后 Antigravity 模式消失 / 打不开」「点击按钮或复制异常」「账号欠费 / 登录失效 / 无法连接模型」** 时，无需依赖记忆，直接按本手册先跑诊断、再对照对应 Playbook 处理即可。

---

## 0. 第一步：先读异常日志（最快）

工作台已内置专业级异常管理（错误码 + HTTP 状态码 + 事件 ID + 堆栈 + 操作轨迹），**接手 AI 请优先读取**：

| 文件 | 用途 |
|---|---|
| `~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md` | **最近一次错误的完整交接包**（直接读这个） |
| `~/Library/Application Support/AI Workbench/logs/incidents.jsonl` | 结构化异常流，每行一个 JSON（incidentId/code/httpStatus/stack/context/breadcrumbs） |
| `~/Library/Application Support/AI Workbench/logs/runtime.log` | 分级运行日志 `[INFO]/[WARN]/[ERROR]/[FATAL] [layer]` |
| `~/Library/Application Support/AI Workbench/logs/crashes/` | 严重崩溃（fatal）快照 `.json` + `.md` |
| `~/Library/Application Support/AI Workbench/diagnostics.log` | 旧版兼容日志（仍同步写入） |

用户可在弹窗或「设置 → 运行诊断」点击「一键复制给 AI 排查」，粘贴的内容即上述交接包。

### 错误码体系（定义在 `errors.mjs`，前端映射在 `web/error-center.js`）
- `AG_HTTP_<状态码>`：接口返回的 HTTP 错误（400/401/403/404/409/412/413/415/429/500/502/503/504）。
- `AG_NET_OFFLINE`（HTTP 0）：前端连不上本地 server.mjs；`AG_SSE_DISCONNECTED`：实时事件流断开。
- `AG_HOST_*`：宿主插件 host.mjs 启动 server.mjs 失败（SPAWN_FAILED / START_TIMEOUT / SERVER_EXIT / INVALID_HANDSHAKE）。
- `AG_ACP_*`：agy CLI 层（DISCONNECTED / TIMEOUT / RPC_ERROR / SPAWN_FAILED / AUTH_EXPIRED / RATE_LIMIT），`upstreamCode` 记录 `RPC_<code>` 或 `EXIT_<code>`。
- `AG_TURN_FAILED`：单轮对话失败；`AG_SRV_UNCAUGHT` / `AG_SRV_UNHANDLED_REJECTION`：后端崩溃；`AG_UI_UNCAUGHT` / `AG_UI_UNHANDLED_REJECTION`：前端崩溃；`AG_SRV_FS_ERROR` / `AG_SRV_DB_CONFLICT`。

### 相关接口
`GET /api/incidents`、`POST /api/incidents`（前端上报）、`GET /api/incidents/handoff?id=`、`POST /api/incidents/export`、`POST /api/diagnostics/simulate {kind:404|500|429|504}`（安全演练）。每个响应带 `X-Request-Id` 头。

## 0.1 运行自动化体检脚本

默认直接用 DSH 自带 Node（或本机 Node v22+）运行只读诊断：

```bash
NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
[ -x "$NODE" ] || NODE="$(command -v node)"
"$NODE" <install-dir>/scripts/doctor.mjs --online
```

- 不想联网探测账号与模型时，去掉 `--online` 即可。
- 需要给脚本/AI 读取结构化结果时，可加 `--json`。

---

## 1. 全量文件地图与版本基线

- **记录基线版本**：DeepSeek Harness `0.2.2-rc.5`、`agy` CLI `1.5.22`、工作台统一版本源 `web/version.js` (`WORKBENCH_VERSION`)
- **工作台主目录**：`<install-dir>`
  - 统一路径与版本转发：`<install-dir>/config.mjs`（转发 `web/version.js` 的 `WORKBENCH_VERSION`）
  - 宿主插件服务端：`<install-dir>/harness-plugin/host.mjs`（注入 `dsh-antigravity-mode-local`，注册 `/api/antigravity.panel`）
  - 宿主插件客户端：`<install-dir>/harness-plugin/lib/client.js`（注入 `shell.bottom` 切换栏 + 全屏 `iframe` + Electron 拖拽与剪贴板/主框架麦克风桥接 + `--dsw-*` 主题同步）
  - 插件声明与挂载模板：`<install-dir>/harness-plugin/package.json`、`mode.patch.yml`
  - 工作台后端服务：`<install-dir>/server.mjs`（HTTP + SSE + SQLite 历史/FTS5 + `/api/clipboard` + `/api/chats/:id/copy-file` + `elicitation/create` 提问处理 + `/api/speech/*` 本地识别接口 + `/api/chats/:id/swarm*` 原生蜂群看板接口与后台唤醒承接 + `/api/titles/*` 智能中文动态标题与历史英文标题静默汉化 + 归档敏感信息安全保险箱 + 像素停车场状态与整理接口）
  - 分层项目记忆引擎：`<install-dir>/memory-runtime.mjs`（项目与全局记忆卡片读写、上级底线隔离保护与增量提炼校验）
  - 工具载荷瘦身与 zstd 定稿快照引擎：`<install-dir>/payload-store.mjs`（将编辑工具整文件快照转为精简 `unified patch`、`>1KB` 工具输出 zstd 外置到 `chat_tool_payloads`、每会话每文件保留最后一份 zstd 定稿于 `chat_file_snapshots`，配套离线回收脚本 `scripts/compact-db.mjs`）
  - 智能中文动态标题引擎：`<install-dir>/title-runtime.mjs`（首轮即时中文兜底 + 后台低思考档 AI 提炼 + 跨任务 A→B→C 兼顾演进 + `titleHistory` 历史检索保留 + 历史纯英文自动标题双优先级汉化队列）
  - 原生蜂群只读引擎：`<install-dir>/swarm/runtime.mjs`（解析 `members.json`、`board.jsonl`、`plan.json`、`view.json` 与各成员 `transcript.jsonl`）
  - 本地离线语音引擎：`<install-dir>/speech/`（`assets.mjs`、`wave.mjs`、`runtime.mjs`、`worker.py` 与独立 `.venv`）
  - 工作台上下文与文件：`<install-dir>/context.mjs`
  - ACP 协议客户端：`<install-dir>/acp.mjs`（调用 `agy acp --stdio`，声明 `clientCapabilities: { elicitation: { form: {} } }`）
  - 前端静态资源与三层统一设计系统：`<install-dir>/web/`（`index.html`、`tokens.css` 三层设计令牌中心、`ui-kit.js` 共享组件原语库、`version.js` 唯一版本源、`ui.css`、`ui.js`、`error-center.js`、`voice.js`、`rightbar.js`、`swarm-view.js`、`parking-view.js` 60fps 像素风停车场引擎、`scene4d.js` 3D/4D 交互舞台、`markdown.js`、`references.js`、`liquid-glass.js`、`icons.js`、`chat-links.mjs`）
- **DSH 桌面端插件挂载文件**：`$HOME/.dsh/profiles/desktop/cordis.patch.yml`
- **底层 CLI 与配置**：
  - 可执行文件：`agy`
  - 全局设置目录：`~/.gemini/antigravity-cli/settings.json`
- **用户对话与工作区数据（绝不可误删）**：
  - 对话数据库：`~/Library/Application Support/AI Workbench/history.sqlite`（`chats`、`workspaces`、`kv` 表）
  - 工作区文件：`~/Library/Application Support/AI Workbench/Workspace`
  - CLI 运行状态：`~/Library/Application Support/AI Workbench/CLI`

---

## Playbook 1：DSH 更新后，左下角「Antigravity 模式」按钮消失或插件报错

1. **查看 `doctor.mjs` 输出中的 `cordis-mount`、`node-runtime`、`dsh-contracts` 三项**：
2. **若是 `cordis-mount` 丢失或被 DSH 更新覆盖**：
   检查 `$HOME/.dsh/profiles/desktop/cordis.patch.yml` 末尾是否存在以下挂载段（与 `harness-plugin/mode.patch.yml` 一致）：
   ```yaml
   - insert:
       - id: dsh-antigravity-mode-local
         name: <install-dir>/harness-plugin/host.mjs
   ```
   若缺失，保持原文件其余配置完整并在末尾补回上述片段（注意保留其余插件条目），然后提示用户 **重启 DeepSeek Harness**。
3. **若是 `node-runtime` 路径变动**：
   检查 `harness-plugin/host.mjs` 的 `resolveNodeExecutable()` 是否覆盖了新版 `~/.dsh/dsh-runtimes/*/dependencies/node/bin/node` 路径。
4. **若是 `dsh-contracts` 报警（DSH 升级改动了宿主插件 API）**：
   只读检查新版 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar` 中的两个关键位置：
   - 后端注册路由方法：检索 `fetch.register` / `connection.fetch` 签名是否变更（对应 `harness-plugin/host.mjs`）；
   - 前端底部槽位与注入依赖：检索 `@deepseek-ai/dsh-client-ui-layout` 与 `shell.bottom` 是否改名（对应 `harness-plugin/package.json` 的 `dsh.client.inject` 与 `harness-plugin/lib/client.js` 的 `ctx.slots.inject`）。

---

## Playbook 2：账户过期 / 非付费用户 / 配额耗尽 / 无法连接模型

1. **先确认问题在 `agy` 账号层，而非界面本身**（用户的本地历史对话依然完整保存在 `history.sqlite` 中）：
   ```bash
   agy --version
   agy models
   ```
2. **排查登录态 / 账号通道**：
   - 如登录过期或需切换 Google 账号，让用户或通过终端运行：
     ```bash
     agy acp --login
     ```
   - 如提示无付费配额、账号受限，且用户有可用 API Key 或备用模型通道，查看 `agy --help` 及 `~/.gemini/antigravity-cli/settings.json` 中的认证配置，协助切换到可用通道或向用户明确说明需恢复账号授权/额度。
   - 检查本机网络代理或网关是否影响 `agy models` 连通性。
3. **无痛保留与导出历史对话（即使完全连不上模型）**：
   所有历史对话与工作区记录均本地存储在：
   `~/Library/Application Support/AI Workbench/history.sqlite`（`chats` 表的 `record` JSON 字段，包含完整 `title`、`cwd`、`messages`）。
   可以直接用 Node 内置 `node:sqlite` 只读查询导出为 Markdown / JSON，迁移到 DeepSeek 正常模式或任何其他工具继续使用。

---

## Playbook 3：DSH 更新后出现顶栏点不动、主题色失真或剪贴板异常

修改或升级适配 `harness-plugin/lib/client.js` 与 `web/` 时，必须守住以下 Electron 宿主不变量：

1. **Electron 无边框窗口拖拽穿透**：
   - 宿主 `<header data-window-drag>` 顶部带有 `-webkit-app-region: drag`。
   - `client.js` 中的悬浮 `layer` 与 `iframe` **必须保留** `WebkitAppRegion: 'no-drag'`，并仅保留左上角红绿灯 `0..76×40` 与顶部边缘 `76..right×10` 两条显式拖拽条；
   - `web/ui.css` 中的 `.leading-seat`、`.sidebar-top-strip button`、`.conv-header`、`.rb-strip` **必须保留** `-webkit-app-region: no-drag;`。
2. **跨源 `iframe` 剪贴板权限与兜底**：
   - `client.js` 中 `iframe` 必须带有 `allow: 'clipboard-read; clipboard-write'`；
   - `server.mjs` 提供 `POST /api/clipboard`（`pbcopy` UTF-8）与 `POST /api/chats/:id/copy-file`（JXA `NSPasteboard` 复制真实文件 URL），供 `web/ui.js` 在 iframe 权限受限时自动兜底。
3. **主题同步与原生提问**：
   - `client.js` 的 `syncTheme` 读取宿主 `document.documentElement` 的 `--dsw-*` CSS 变量并通过 `postMessage({ type: 'harness-theme', ... })` 同步给工作台；若 DSH 更换变量前缀，`web/tokens.css` 仍保留本地完整亮/暗色兜底变量。
   - `acp.mjs` 通过 `clientCapabilities: { elicitation: { form: {} } }` 启用原生 `ask_question` 交互弹窗，勿退回为空对象 `{}`。
4. **本地语音识别与 Electron 主框架麦克风桥接**：
   - DSH 宿主 Electron 的权限校验要求 `details.isMainFrame && applicationFrame(origin) && details.mediaType === "audio"`，跨源 `iframe` 内直接调用 `getUserMedia` 会被拒绝；因此**严禁把麦克风采集搬进 `iframe`**：必须由主框架中的 `client.js` 响应 `workbench-voice-*` 消息采集音频并重采样为 16kHz PCM16 WAV 后传回工作台（独立浏览器访问时 `web/voice.js` 自动回退为直接采集）。
   - 推理侧使用独立 `/usr/local/bin/python3` 虚拟环境 `speech/.venv`（`sherpa-onnx` + SenseVoice INT8 + Silero VAD，模型存于 `~/Library/Application Support/AI Workbench/speech/models/`）：之所以不使用 DSH 自带 `node` 加载第三方 `.node` 插件，是因为 DSH `node` 启用了 macOS Hardened Runtime Team ID 校验，会拒绝非 DSH 签名的原生库；独立 Python 进程则在 5 分钟空闲后自动退出（0 MB 常驻内存），完全与 DSH 版本解耦。

---

## Playbook 4：独立逃生运行方式与安全操作红线

### 当 DSH 暂时无法挂载插件时，独立访问 Antigravity 工作台
可用隔离口令直接临时在浏览器打开完整工作台查看全部历史或继续对话：
```bash
"$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" <install-dir>/server.mjs
```
终端首行输出的 JSON 中的 `url`（`http://127.0.0.1:<port>/#<token>`）可直接在浏览器访问，数据与 DSH 内完全互通。

### 修改与测试安全红线（所有维护 AI 必读）
1. **严禁修改 `/Applications/DeepSeek Harness.app` 内部任何文件**：只读检查 `app.asar` 即可，所有适配改在 `dsh-antigravity-mode/harness-plugin/` 或 `~/.dsh/profiles/desktop/cordis.patch.yml`。
2. **严禁删除或破坏 `history.sqlite`**：操作前先保留或做只读检查。
3. **禁止随意查杀正在运行本会话的 `agy` 或 `server.mjs` 父进程**：自动化端到端测试必须传入临时隔离数据目录 `WORKBENCH_DATA=<tmpDir>`，并在 `finally` 阶段等待子进程关闭后再清理临时目录。
4. **前端安全规范**：`web/*.js` 严格禁止使用 `innerHTML`，全部使用原生 DOM API 构建；修改 `server.mjs` / `acp.mjs` / `harness-plugin/*` 后，必须明确提醒用户 **重启 DeepSeek Harness** 使变更生效。
