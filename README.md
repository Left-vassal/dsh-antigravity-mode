<div align="center">

<img src="./docs/assets/banner.svg" alt="DSH Antigravity Mode Banner" width="100%" />

<br />

# DSH Antigravity Mode

**在 DeepSeek Harness (macOS) 中无侵入式运行 Antigravity 桌面工作台**

*满血模型零门槛界面 · 百兆对话 0.01 秒打开 · 省下 96% 存储空间 · 零依赖安装 · 随时无损卸载*

<p>
  <img src="https://img.shields.io/badge/Version-v2.2.0-2563eb?style=flat-square" alt="Version v2.2.0" />
  <img src="https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon%20%2F%20Intel)-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Setup-Zero%20npm%20Install-10b981?style=flat-square" alt="Zero npm deps" />
  <img src="https://img.shields.io/badge/Host-DeepSeek%20Harness-4f8cff?style=flat-square" alt="DeepSeek Harness" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-8b5cf6?style=flat-square" alt="GPL-3.0" />
</p>

<p>
  <a href="#横向对比为什么值得装">横向对比</a> •
  <a href="#核心优势">核心优势</a> •
  <a href="#v220-本次重大更新">v2.2.0 更新</a> •
  <a href="#安装指南">安装指南</a> •
  <a href="#日常管理">日常管理</a> •
  <a href="#常见问题">常见问题</a>
</p>

</div>

---

> [!IMPORTANT]
> 当前仅支持 **macOS（Apple Silicon / Intel）**，需预先安装 **DeepSeek Harness** 与 **Antigravity CLI (`agy`)**。

---

## 横向对比：为什么值得装

很多人用 AI 时会卡在两头难：官方 Antigravity 桌面端满屏代码框、体量笨重，聊久了卡顿转圈；普通网页或桌面聊天软件看着清爽，却既用不上满血多智能体与本地文件能力，也没法把几十个项目管得井井有条。

**DSH Antigravity Mode** 直接把官方满血模型引擎装进 DeepSeek Harness 左下角，用一个像苹果原生应用一样清爽顺手的界面，把日常高频痛点全部抹平：

| 对比维度 | **DSH Antigravity Mode（本工作台）** | 官方 Antigravity 桌面端 IDE | 普通网页 / 桌面 AI 聊天软件 |
| :--- | :--- | :--- | :--- |
| **模型与能力** | **满血官方通道**：Gemini 满血含最高思考档、Claude 系列、原生多智能体全齐 | 满血，但被锁在满屏代码框的笨重 IDE 里 | 多数仅限纯聊天，缺少本地文件读写与多智能体协作 |
| **打开速度与体积** | **聊上百轮 0.01 秒（~14ms）秒开**；自动瘦身 **96%**（650MB 压至 24MB），不卡不转圈 | 对话一长就内存飙升、渲染掉帧、切换转圈 | 网页加载慢，长对话滚动卡顿，本地不可控 |
| **文件兜底保护** | 电脑原文件哪怕误删了，也能直接从对话记录里把**最终定稿救回来** | 依赖本地磁盘原文件，误删后难从对话还原 | 基本只存文字，无法与本地项目文件联动 |
| **多任务与项目管理** | **树状项目文件夹 + 颜色标记 + 双层置顶**；A→B→C 跨任务动态中文标题，旧标题 `⌘K` 依然搜得到；AI 可跨对话查记录、发消息派活 | 以代码仓库为中心，缺少面向普通办公/多项目的树状对话管理 | 只有一条扁平对话列表，聊多了一团乱麻 |
| **长对话导航** | **左侧悬浮进度刻度尺**（防误触慢启缓动），几百轮对话滑一下预览并秒跳任意一轮 | 只能手动滚轮翻找 | 只能手动滚轮翻找 |
| **多智能体协作** | **原生蜂群可视化看板**：一人带一支 AI 团队，分工与进度实时透明 | 偏开发者终端视图，普通人难看懂 | 不支持 |
| **语音与流控** | **断网秒识别的本地离线语音**（零上传、空闲零内存）+ **回复一半随时插话纠正** | 无本地离线语音 | 多为在线付费或需上传云端，中途难纠偏 |
| **设计与自由度** | **全站三层统一设计系统**，零依赖、不改 DSH 本体、数据 100% 留在本机，源码透明可自进化 | 封闭黑盒，难以按个人习惯定制 | 封闭网页，样式和流程无法自主掌控 |

---

## 核心优势

### 1. 满血模型，零门槛界面

底层直连官方满血模型通道，不需要你对着满屏代码框和复杂 IDE 菜单发怵。在 DeepSeek Harness 左下角点一下就能切进切出，黑、白双主题独立调光，打开就像苹果原生软件一样干净顺手。

<p align="center">
  <img src="./docs/screenshots/demo-liquid-glass.gif" alt="主工作台黑/白双主题实机演示" width="92%" />
  <br /><sub><b>实机录屏：曜石黑 ↔ 冰霜白双主题切换、柔和光标高光与滚动毛玻璃顶栏</b></sub>
</p>

<details>
<summary><b>查看黑 / 白双主题高清静态原图对比</b></summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/main-workbench-dark.png"><img src="./docs/screenshots/main-workbench-dark.png" alt="深色模式主界面" width="100%" /></a>
      <br /><sub><b>Dark Mode · 曜石黑</b></sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/main-workbench-light.png"><img src="./docs/screenshots/main-workbench-light.png" alt="浅色模式主界面" width="100%" /></a>
      <br /><sub><b>Light Mode · 冰霜白</b></sub>
    </td>
  </tr>
</table>

</details>

---

### 2. 越用越快、绝不臃肿，误删文件也能救回来

很多 AI 工具用上两三个月就开始卡顿、点开旧对话要转半天圈、硬盘被悄悄吃掉几个 G。`v2.2.0` 彻底解决了这个问题：
- **百兆历史秒开**：聊上百轮的大对话，重启后点开只要约 **0.01 秒（~14ms）**，不转圈、不卡顿；
- **自动瘦身 96%**：实测 **650MB** 的重度聊天数据库直接压到 **24MB**，省下 96% 磁盘空间；
- **文件定稿兜底**：即使电脑里某个改好的文件不小心误删了，也能直接从历史对话里把那次生成的最终定稿一键救回来。

<p align="center">
  <img src="./docs/assets/demo-storage-speed.svg" alt="存储瘦身96%与0.01秒秒开动态逻辑图" width="92%" />
</p>

<details>
<summary><b>技术细节：存储瘦身与冷启动加速原理（开发者向）</b></summary>

- `payload-store.mjs` 将编辑工具原本整文件重复落库的快照转为精简 `unified patch`，把 `>1KB` 工具输出通过 Node 24 原生 `zlib.zstdCompressSync` 外置到 `chat_tool_payloads` 旁表，并为每会话每文件在 `chat_file_snapshots` 保留最后一份 zstd 压缩定稿。
- `server.mjs` 提供 `/snapshot?tail=40` 尾部窗口分页、`turnOutline` 轻量目录与流式块级增量 `turn_update`，配合前端 O(1) `rAF` 修订号签名渲染，长对话不再全量重绘。
- 配套离线空间回收脚本 `scripts/compact-db.mjs`（带 5GB 磁盘余量保护与自动备份校验）及前端「设置 → 数据管理」一键压缩入口（`/api/data/compact`）。

</details>

---

### 3. 真正懂多任务管理的对话系统

当同时推进十几个项目、上百条对话时，平铺列表根本没法用。这套管理体系把日常高频动作全部做顺：
- **会自己演进的中文标题**：新对话自动起好中文标题；同一窗口先做 A 任务、后来转去做 B 和 C 任务，标题会自动跟着更新，而且**以前用过的旧标题依然能被 `⌘K` 全文搜索命中**；
- **像本地文件夹一样好管**：支持多层嵌套项目文件夹、颜色标签筛选、双层置顶（全局置顶 + 项目内置顶），对话与整个文件夹都能自由拖拽迁移，归档与背景记忆自动跟着走；
- **AI 帮你管对话**：AI 可以直接跨对话查历史记录、给另一个对话发消息派活、帮你整理归档和置顶；
- **左侧悬浮进度刻度尺 + 原地无跳动编辑**：几百轮长对话滑一下左侧刻度尺即可预览并秒跳；点历史消息编辑原地舒展，不跳动、可随时分支重发。

<p align="center">
  <img src="./docs/assets/demo-title-and-mcp.svg" alt="动态中文标题演进与跨对话AI协作思维图" width="92%" />
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/global-search.png"><img src="./docs/screenshots/demo-global-search.gif" alt="⌘K 全局毫秒级检索动图" width="100%" /></a>
      <br /><sub><b>⌘K 全局毫秒级检索</b>（支持正文、旧标题、活跃/归档与时间筛选）</sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/inline-edit.png"><img src="./docs/screenshots/demo-inline-edit.gif" alt="原地无跳动编辑与极简图标动图" width="100%" /></a>
      <br /><sub><b>原地无跳动编辑重发</b>（锁定原气泡宽度，右下锚定舒展）</sub>
    </td>
  </tr>
</table>

<p align="center">
  <a href="./docs/screenshots/turn-ruler.png">
    <img src="./docs/screenshots/demo-turn-ruler.gif" alt="左侧悬浮进度刻度尺实机动图" width="92%" />
  </a>
  <br /><sub><b>左侧悬浮进度刻度尺</b>（防误触缓动，几百轮长对话滑一下秒跳任意一轮）</sub>
</p>

<p align="center">
  <img src="./docs/assets/demo-multitask.svg" alt="多任务流控与四色状态灯动态演示" width="92%" />
</p>

<details>
<summary><b>技术细节：动态标题引擎与跨对话 MCP（开发者向）</b></summary>

- `title-runtime.mjs`：首轮即时中文兜底 + 后台低思考档 AI 提炼 + 跨任务 A→B→C 兼顾演进 + `titleHistory` 历史索引保留 + 历史纯英文标题静默汉化队列。
- `workbench-chats-mcp.mjs`：内置会话管理 MCP Server，支持跨对话检索、读取、发送消息、新建、归档/恢复与置顶。
- `workbench-fast-mcp.mjs`：内置并发批量读写、多关键词检索与目录符号大纲工具，减少往返轮次并节省额度。

</details>

---

### 4. 一个人带一支 AI 团队：原生蜂群看板

遇到复杂任务（比如同时查资料、改界面、做审计），一键就能调度多个 AI 成员并行分工。右侧「蜂群看板」实时展示总控和每个成员的状态、分工计划与共享留言板，告别黑盒干等。

<p align="center">
  <a href="./docs/screenshots/swarm-board.png">
    <img src="./docs/screenshots/demo-swarm.gif" alt="原生蜂群看板实机动图" width="92%" />
  </a>
</p>

<details>
<summary><b>技术细节：只读蜂群协议解析（开发者向）</b></summary>

- `swarm/runtime.mjs` 零副作用只读监听 `<brainDir>/<sessionId>/.system_generated/swarm/` 下的 `members.json`、`board.jsonl`、`plan.json`、`view.json` 与各成员 `transcript.jsonl`，通过 SSE 增量推送至 `web/swarm-view.js`。

</details>

---

### 5. 断网秒识别的本地语音 + 思考中途随时插话

- **纯本地离线语音**：按住说话就能转文字，**零上传、零接口费用**，中英混说精准识别；AI 自动帮你去掉口语停顿、修正错别字，说完立刻切去别的对话窗口干活也不会发错地方；闲置 5 分钟自动退出，**0 MB 常驻内存**。
- **中途随时插话**：AI 写到一半突然想改方向，不用点停止重来，直接插一句话就能顺着新要求调整；后续任务也可以提前排队，干完这件自动接下一件。

<p align="center">
  <img src="./docs/assets/demo-voice.svg" alt="本地离线语音与自动纠错动态演示" width="92%" />
</p>

<details>
<summary><b>技术细节：主框架麦克风桥接与 SenseVoice 推理（开发者向）</b></summary>

- 由 DSH 主框架 `harness-plugin/lib/client.js` 采集并重采样为 16kHz PCM16 WAV 回传工作台，遵守 Electron 音频权限校验。
- 按需创建独立 Python 虚拟环境运行 `sherpa-onnx`（SenseVoice INT8 + Silero VAD），避免触碰 DSH 内置 Node 的 macOS Hardened Runtime 签名校验。

</details>

---

### 6. 产物直接看、全站设计统一、无损外挂自带体检

- **产物面板直接看**：AI 生成的 Markdown 报告、表格、Mermaid 流程图、图片与交互组件自动归集在右侧面板，顺手还能查看项目文件树和代码改动；
- **全站统一设计系统**：采用三层统管的设计令牌与共享组件库，改一处全局同步，绝不出现新旧页面圆角、按钮、小标签各管各的割裂感；
- **不改 DSH 本体 + 12 项自动体检**：安装前自动备份配置，DSH 升级不丢数据、卸载不删聊天记录；内置 12 项全仓自动体检门禁与一键 AI 排障交接包，出问题一秒定位。

<p align="center">
  <a href="./docs/screenshots/artifacts-panel.png">
    <img src="./docs/screenshots/demo-artifacts.gif" alt="产物面板与 Mermaid 流程图实机动图" width="92%" />
  </a>
</p>

<p align="center">
  <a href="./docs/screenshots/settings-version.png">
    <img src="./docs/screenshots/demo-diagnostics.gif" alt="新版设置面板：v2.2.0 悬停更新卡片、数据管理与运行诊断" width="92%" />
  </a>
  <br /><sub><b>全新修复版设置面板：顶部 v2.2.0 悬停看更新 · 数据管理一键瘦身 · 运行诊断中心</b></sub>
</p>

<details>
<summary><b>技术细节：无侵入架构与 12 项体检门禁（开发者向）</b></summary>

- **无侵入挂载**：不修改 `/Applications/DeepSeek Harness.app`，仅通过 `~/.dsh/profiles/desktop/cordis.patch.yml` 增量注册 `dsh-antigravity-mode-local`；后端纯 Node 22+ 内置模块，零 npm 依赖。
- **三层统一设计系统**：`web/tokens.css`（三层设计令牌中心）+ `web/ui-kit.js`（零 `innerHTML` 共享组件原语库）+ `web/version.js`（唯一版本源）。
- **12 项自动体检门禁**：`scripts/doctor.mjs` 递归扫描全仓，覆盖 DSH 版本基线、宿主契约、挂载校验、Node 运行时、`agy` 连通性、静态资源缓存头、单会话 `<=2MB` 体积预算与数据库健康度。

<div align="center">
  <br />
  <img src="./docs/assets/architecture.svg" alt="系统架构图" width="100%" />
</div>

</details>

---

## v2.2.0 本次重大更新

> [!NOTE]
> **`v2.2.0`（2026-12-03）—— 超大对话秒开、数据库瘦身 96%、智能中文动态标题与全站统一设计系统**
>
> - **百兆历史 0.01 秒打开、省下 96% 空间**：重度使用的 650MB 聊天库实测压至 24MB，几百轮长对话重启点开只要 ~14ms 不转圈；哪怕电脑原文件误删了，也能从对话里把最终定稿救回来。
> - **懂上下文的中文动态标题**：新对话自动起中文标题，同一窗口连续换做 A→B→C 多任务时标题自动演进，以前用过的旧标题依然能被 `⌘K` 搜索命中；历史英文旧标题后台静默汉化。
> - **全站三层统一设计系统**：清理全部历史样式叠层，建立统一设计令牌中心与共享组件原语库，改一处全局同步，圆角、按钮、胶囊徽章全站一致。
> - **交互与体检全面升级**：优化左侧长对话进度刻度尺（防误触慢启缓动），新增颜色标签筛选与项目内/全局双层置顶，内置 12 项全仓自动体检门禁（含单会话体积预算）。

在工作台「设置」顶部将鼠标悬停在版本号上，也可随时查看当前版本的更新摘要。完整历史记录见 [CHANGELOG.md](./CHANGELOG.md)。

---

## 安装指南

### 前置条件

1. 已安装 **DeepSeek Harness** 并至少启动过一次。
2. 已安装 **Antigravity CLI (`agy`)** 并完成账号登录：
   ```bash
   agy --version
   agy acp --login
   ```

### 3 行命令一键安装

打开 macOS「终端」，依次执行：

```bash
git clone https://github.com/Left-vassal/dsh-antigravity-mode.git ~/Tools/dsh-antigravity-mode
cd ~/Tools/dsh-antigravity-mode
./install.sh
```

完成后完全退出（`⌘Q`）并重新打开 DeepSeek Harness，左下角即可看到「Antigravity 模式」切换入口。

<details>
<summary><b>安装注意事项</b></summary>

1. 请保留克隆后的 `~/Tools/dsh-antigravity-mode` 目录；如移动位置，在新目录执行一次 `./manage.sh repair` 即可更新路径。
2. 无需单独安装 Node.js 或运行 `npm install`，脚本会自动复用 DeepSeek Harness 内置的 Node 运行时。
3. 安装前会自动备份 `~/.dsh/profiles/desktop/cordis.patch.yml`，不会影响已安装的其他 DSH 插件。
4. 本地离线语音默认关闭，仅在主动启用时按需下载模型（约 200 MB）。

</details>

---

## 日常管理

在项目目录下使用 `./manage.sh` 进行管理：

| 操作 | 命令 |
| :--- | :--- |
| 查看挂载与环境状态 | `./manage.sh status` |
| 运行 12 项完整环境体检 | `./manage.sh doctor --online` |
| DSH 更新后重新挂载修复 | `./manage.sh repair` |
| 拉取最新版本并校验挂载 | `./manage.sh update` |
| 不依赖 DSH，在浏览器独立打开 | `./manage.sh standalone` |
| 安全卸载（保留本地聊天记录） | `./manage.sh uninstall` |

> [!TIP]
> 所有聊天记录与工作区仅存储于本机 `~/Library/Application Support/AI Workbench/`（核心数据库为 `history.sqlite`），卸载插件不会删除这些数据。老版本升级后可在「设置 → 数据管理」一键整理压缩历史数据库。

---

## 常见问题

<details>
<summary><b>DeepSeek Harness 更新后，左下角入口消失</b></summary>

DSH 升级偶尔会重置插件挂载配置，执行以下命令并重启 DSH 即可恢复：
```bash
cd ~/Tools/dsh-antigravity-mode && ./manage.sh repair
```

</details>

<details>
<summary><b>提示找不到 <code>agy</code> 或账号认证失效</b></summary>

- 程序会自动在 `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin` 及系统 `PATH` 中查找 `agy`；自定义路径可通过 `WORKBENCH_AGY_BIN` 指定。
- 认证过期时，在终端执行 `agy acp --login` 重新登录即可。

</details>

<details>
<summary><b>启用本地离线语音时提示 Python 异常</b></summary>

离线语音需要 Python 3.10+（Apple Silicon 建议使用 `brew install python`）。程序会自动优先检测符合版本的 Python，下载依赖默认优先使用国内镜像源，失败时自动回退官方源。

</details>

<details>
<summary><b>查看代码目录结构</b></summary>

```text
dsh-antigravity-mode/
├── install.sh                    # 安装入口
├── manage.sh                     # 统一管理脚本
├── config.mjs                    # 跨机路径探测与唯一版本转发
├── server.mjs                    # 本地 HTTP + SSE + SQLite(FTS5) 服务
├── payload-store.mjs             # 差异补丁瘦身与 zstd 定稿快照存储
├── title-runtime.mjs             # 智能中文动态标题与跨任务演进引擎
├── acp.mjs                       # Antigravity ACP 协议客户端
├── errors.mjs                    # 错误码与诊断交接日志
├── workbench-chats-mcp.mjs       # 跨对话管理 MCP 服务
├── workbench-fast-mcp.mjs        # 并发批量读写与搜索加速 MCP 服务
├── harness-plugin/               # DSH 宿主服务端与前端注入插件
├── scripts/                      # cordis.patch.yml 安全写入、12 项 doctor 体检、compact-db 瘦身
├── speech/                       # 本地离线语音引擎（按需启用）
├── swarm/                        # 原生蜂群只读解析引擎
├── web/                          # 三层统一设计系统与工作台前端界面
├── docs/                         # README 矢量动图、架构图与实机录屏动图
├── CHANGELOG.md                  # 完整版本更新日志
├── RECOVERY_AND_MAINTENANCE.md   # 维护与排障手册
└── LICENSE                       # GNU GPL v3.0
```

</details>

---

## 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源。欢迎通过 Issue、PR 或 Star 参与改进。

---

<sub>
<b>相关关键词：</b>
#Antigravity #Antigravity桌面端替代 #Antigravity客户端 #AntigravityCLI #agy #DeepSeekHarness #DSH插件 #DSH扩展 #Gemini桌面端 #GeminiCLI #AI工作台 #AI桌面客户端 #macOS效率工具 #Mac开源工具 #本地离线语音 #SenseVoice #AI语音纠错 #多Agent协作 #AgentSwarm #蜂群看板 #MCP工具箱 #Mermaid流程图 #LocalFirst #VibeCoding
</sub>
