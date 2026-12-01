<div align="center">

<img src="./docs/assets/banner.svg" alt="DSH Antigravity Mode Banner" width="100%" />

<br />

# DSH Antigravity Mode

**在 DeepSeek Harness (macOS) 中无侵入式运行 Antigravity 桌面工作台**

*直连底层最新模型 · 零依赖安装 · 不修改原软件 · 随时无损卸载*

<p>
  <img src="https://img.shields.io/badge/Version-v1.2.0-2563eb?style=flat-square" alt="Version v1.2.0" />
  <img src="https://img.shields.io/badge/Design-Apple%20Liquid%20Glass-6366f1?style=flat-square" alt="Apple Liquid Glass" />
  <img src="https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon%20%2F%20Intel)-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Setup-Zero%20npm%20Install-10b981?style=flat-square" alt="Zero npm deps" />
  <img src="https://img.shields.io/badge/Host-DeepSeek%20Harness-4f8cff?style=flat-square" alt="DeepSeek Harness" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-8b5cf6?style=flat-square" alt="GPL-3.0" />
</p>

<p>
  <a href="#背景与定位">背景与定位</a> •
  <a href="#核心能力">核心能力</a> •
  <a href="#安装指南">安装指南</a> •
  <a href="#更新日志">更新日志</a> •
  <a href="#日常管理">日常管理</a> •
  <a href="#常见问题">常见问题</a>
</p>

</div>

---

> [!IMPORTANT]
> 当前仅支持 **macOS（Apple Silicon / Intel）**，需预先安装 **DeepSeek Harness** 与 **Antigravity CLI (`agy`)**。

---

## 背景与定位

社区中很多 Antigravity 用户（Reddit / X / V2EX）都有相似的困扰：
- 官方桌面端体量偏重、内存占用高，长对话和大项目下容易卡顿、掉帧；
- 封闭黑盒式的客户端难以按个人习惯定制界面、工作流与项目管理方式；
- 底层 `agy` 命令行虽然极快，但在纯终端里缺少项目分区、可视化面板与语音交互。

**DSH Antigravity Mode** 的核心理念是：**在 DeepSeek Harness 框架内扩展出全新的 Antigravity 模式**，把**自由感、设计感、流畅体感与低设备占用**合二为一：
- **DSH 内原生双模式切换**：不修改 DeepSeek Harness 本体，左下角一键切换模式，在一个窗口里同时发挥两套生态的能力；
- **博采各家桌面端所长 + 苹果液态玻璃质感**：把主流桌面端最好用的项目管理、拖拽归档、离线语音与多 Agent 看板融进纯原生 Apple Liquid Glass 界面，观感更统一、体感更丝滑、对 Mac 硬件更友好；
- **可自由自我迭代的开放框架**：零框架、零构建、源码完全透明且数据留在本机——底座框架已经搭好，你可以随时按自己的想法（甚至直接让工作台里的 AI）继续优化定制，也可以跟着仓库长期更新。

<details>
<summary><b>查看技术架构与底层实现细节</b></summary>

- **无侵入挂载**：不修改 `/Applications/DeepSeek Harness.app`，仅在 `~/.dsh/profiles/desktop/cordis.patch.yml` 中增量注册 `dsh-antigravity-mode-local`。
- **零第三方 npm 依赖**：后端 `server.mjs` 基于 Node.js 22+ 原生模块（`node:http`、`node:sqlite` + FTS5、SSE），自动复用 DSH 内置 Node 运行时。
- **底层协议直连**：通过 `acp.mjs` 调用 `agy acp --stdio` 并启用 `elicitation` 交互式表单，支持最新模型、原生蜂群、MCP 与 Skills。
- **宿主深度适配**：同步 `--dsw-*` 亮/暗主题变量，保留无边框窗口拖拽区，提供跨源剪贴板兜底与主框架音频采集桥接；离线语音运行在独立 Python 进程中，避免触碰 macOS Hardened Runtime 签名限制。

<div align="center">
  <br />
  <img src="./docs/assets/architecture.svg" alt="系统架构图" width="100%" />
</div>

</details>

---

## 核心能力

### 1. 嵌套项目分区与自由拖拽

像管理本地文件夹一样组织对话：支持在项目下建立子文件夹，对话可跨项目拖拽，整个文件夹也可以直接拖入另一个项目，关联的归档与上下文记忆自动同步迁移，切走窗口时未发送的草稿自动保留。

<p align="center">
  <img src="./docs/screenshots/demo-liquid-glass.gif" alt="苹果液态玻璃光学高光与黑白双主题实时演示" width="92%" />
  <br /><sub><b>实机录屏动图：光标光学高光追踪 · 滚动毛玻璃 · 曜石黑 ↔ 冰霜白无缝切换</b></sub>
</p>

<details>
<summary><b>查看黑 / 白双主题高清静态原图对比</b></summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/main-workbench-dark.png"><img src="./docs/screenshots/main-workbench-dark.png" alt="深色模式 · 苹果液态玻璃主界面" width="100%" /></a>
      <br /><sub><b>Dark Mode · 曜石黑液态玻璃</b></sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/main-workbench-light.png"><img src="./docs/screenshots/main-workbench-light.png" alt="浅色模式 · 苹果液态玻璃主界面" width="100%" /></a>
      <br /><sub><b>Light Mode · 冰霜白液态玻璃</b></sub>
    </td>
  </tr>
</table>

</details>

<details>
<summary><b>技术细节：目录迁移联动、跨对话记忆与检索</b></summary>

- 拖拽移动项目文件夹时，后端同步重写该子树下所有活跃与已归档对话的 `cwd`、项目元数据与规则绑定。
- 支持项目级独立规则与归档沉淀，内置会话管理 MCP（检索、引用、跨对话发送消息、归档与恢复）。
- 基于 SQLite FTS5 全文索引，支持按正文、当前标题与历史演进标题快速定位；首轮自动生成中文标题并随长对话演进更新。

</details>

---

### 2. 本地离线语音与自动纠错

按住说话即可输入，全程在本地完成转写，不产生语音接口费用，录音不上传第三方。支持中英混说，AI 自动去除口语停顿并修正错别字；说完立刻切换至其他对话，消息仍准确发送回原窗口。

<p align="center">
  <img src="./docs/assets/demo-voice.svg" alt="本地离线语音与自动纠错动态演示" width="92%" />
</p>

<details>
<summary><b>技术细节：主框架麦克风桥接与 SenseVoice 离线推理</b></summary>

- 由 DSH 主框架 `harness-plugin/lib/client.js` 采集并重采样为 16kHz PCM16 WAV 回传工作台，符合 Electron 音频权限校验。
- 按需创建独立 Python 虚拟环境运行 `sherpa-onnx`（SenseVoice INT8 + Silero VAD），闲置 5 分钟自动退出进程（0 MB 常驻占用）。
- 识别、纠错与发送全流程严格绑定发起时的 `chatId`，多窗口切换互不干扰。

</details>

---

### 3. 多任务并行与流控

执行长任务期间无需等待：可随时中途插话调整方向，或提前将后续需求加入排队列表依次执行。侧栏通过 4 色状态灯清晰区分每个会话状态，底部实时显示账户剩余额度。

<p align="center">
  <img src="./docs/assets/demo-multitask.svg" alt="多任务流控与四色状态灯动态演示" width="92%" />
</p>

<details>
<summary><b>技术细节：流控、快捷引用与工具管理</b></summary>

- 支持运行中插话（Steer）、待发消息队列编辑与撤回、任意节点创建分支会话。
- 输入框支持 `/` 呼出命令与技能、`@` 引用文件/规则/MCP/历史会话；提供 MCP 服务、Skills、规则与定时任务的可视化管理界面。
- 底部状态栏实时轮询 5 小时与每周额度状态。

</details>

---

### 4. 原生多 Agent 蜂群看板

复杂任务可调度多个 Agent 并行协作。右侧看板实时展示总控与各成员状态、任务分工与共享留言板，协作过程完全透明。

<p align="center">
  <a href="./docs/screenshots/swarm-board.png">
    <img src="./docs/screenshots/demo-swarm.gif" alt="原生蜂群看板实机动图" width="92%" />
  </a>
</p>

<details>
<summary><b>技术细节：只读蜂群协议解析</b></summary>

- `swarm/runtime.mjs` 只读监听 `<brainDir>/<sessionId>/.system_generated/swarm/` 下的 `members.json`、`board.jsonl`、`plan.json`、`view.json` 及各成员 `transcript.jsonl`。
- 通过 SSE 增量推送至 `web/swarm-view.js`，不干扰底层 `agy` 蜂群调度。

</details>

---

### 5. 产物面板与工作区预览

生成的 Markdown 报告、表格、Mermaid 流程图、图片与交互组件自动汇总在右侧面板，无需切出软件即可查阅；同时提供项目文件树、Git 改动对比与内置终端。

<p align="center">
  <a href="./docs/screenshots/artifacts-panel.png">
    <img src="./docs/screenshots/demo-artifacts.gif" alt="产物面板与 Mermaid 流程图实机动图" width="92%" />
  </a>
</p>

<details>
<summary><b>技术细节：产物归集与工作区集成</b></summary>

- `artifacts-runtime.mjs` 自动扫描当前会话的 `brain/<sessionId>/` 目录并按类型分类渲染。
- 内置 `pbcopy` 与 JXA `NSPasteboard` 接口，支持跨源一键复制文本及系统文件对象。

</details>

---

### 6. 无损挂载、一键体检与快速恢复

不改动 DeepSeek Harness 本体，安装前自动备份原有配置，卸载时仅移除自身条目并完整保留聊天记录。内置诊断中心可一键导出排障信息，DSH 更新后如插件入口消失，一条命令即可恢复。

<p align="center">
  <a href="./docs/screenshots/diagnostics.png">
    <img src="./docs/screenshots/demo-diagnostics.gif" alt="设置版本号悬停与运行诊断中心实机动图" width="92%" />
  </a>
</p>

<details>
<summary><b>技术细节：错误码体系与自动化巡检</b></summary>

- `errors.mjs` 定义全链路错误码（`AG_HOST_*` / `AG_ACP_*` / `AG_HTTP_*` / `AG_UI_*`），自动生成脱敏的 `LATEST_AI_HANDOFF.md` 与 `incidents.jsonl`。
- `scripts/doctor.mjs` 支持离线/在线只读体检，核验 DSH 版本、挂载配置、Node 运行时、`agy` 连通性与数据库健康度。
- `scripts/patch-cordis.mjs` 在修改 `cordis.patch.yml` 前自动生成时间戳 `.bak` 备份，支持空文件/空数组初始化、增量追加、路径更新与精准移除。

</details>

---

## 安装指南

### 前置条件

1. 已安装 **DeepSeek Harness** 并至少启动过一次。
2. 已安装 **Antigravity CLI (`agy`)** 并完成账号登录：
   ```bash
   agy --version
   agy acp --login
   ```

### 安装命令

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

## 更新日志

> [!NOTE]
> **🎉 `v1.2.0` 重大更新（2026-12-02）—— 全面引入苹果液态玻璃（Liquid Glass）视觉体系**
>
> 这一版是我自己用下来最满意的一次打磨。我不想让它只是「能用」，我希望它一打开就能配得上苹果笔记本的屏幕质感：
> - **全新苹果液态玻璃质感**：鼠标划过输入框、顶栏胶囊、侧栏与各类卡片时，表面实时追踪光标折射出细腻克制的镜面高光，按钮按压自带干脆的微物理回弹手感；
> - **滚动自适应毛玻璃顶栏**：阅读长对话向下滑动时，顶栏平滑浮现通透的玻璃层次感；亮/暗双模式独立调光，纯原生轻量实现、不掉帧不耗电，并自动尊重系统「减弱动态效果」；
> - **界面悬停显隐与细节精修**：次要操作按需悬停渐显，平时极简留白；动效层独立隔离保护，稳稳不影响核心对话。

本项目持续维护更新，在工作台「设置」顶部将鼠标悬停在版本号上也可随时查看当前版本的更新内容。

- **`v1.2.0`（2026-12-02）**：**重大更新** — 全面引入苹果液态玻璃（Liquid Glass）视觉与光学指针交互体系、滚动自适应毛玻璃顶栏、界面悬停显隐优化与多项稳定性修复。
- **`v1.1.0`（2026-12-01）**：右侧支持更完整的文档与代码富文本预览；统一深色模式按钮与底部切换栏配色；内置批量读写与搜索加速工具；设置顶部新增版本号与悬停更新说明。
- **`v1.0.0`（2026-12-01）**：首个 macOS 开源正式版，支持无侵入挂载、项目分区拖拽、本地离线语音、原生蜂群看板、产物面板与一键安装/修复/卸载。

完整版本记录见 [CHANGELOG.md](./CHANGELOG.md)。

---

## 日常管理

在项目目录下使用 `./manage.sh` 进行管理：

| 操作 | 命令 |
| :--- | :--- |
| 查看挂载与环境状态 | `./manage.sh status` |
| 运行完整环境体检 | `./manage.sh doctor --online` |
| DSH 更新后重新挂载修复 | `./manage.sh repair` |
| 拉取最新版本并校验挂载 | `./manage.sh update` |
| 不依赖 DSH，在浏览器独立打开 | `./manage.sh standalone` |
| 安全卸载（保留本地聊天记录） | `./manage.sh uninstall` |

> [!TIP]
> 所有聊天记录与工作区仅存储于本机 `~/Library/Application Support/AI Workbench/`（核心数据库为 `history.sqlite`），卸载插件不会删除这些数据。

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
├── config.mjs                    # 跨机路径与环境探测
├── server.mjs                    # 本地 HTTP + SSE + SQLite(FTS5) 服务
├── acp.mjs                       # Antigravity ACP 协议客户端
├── errors.mjs                    # 错误码与诊断交接日志
├── harness-plugin/               # DSH 宿主服务端与前端注入插件
├── scripts/                      # cordis.patch.yml 安全写入与 doctor 体检
├── speech/                       # 本地离线语音引擎（按需启用）
├── swarm/                        # 原生蜂群只读解析引擎
├── web/                          # 工作台前端界面
├── docs/                         # README 矢量动图、架构图与实机截图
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
#Antigravity #Antigravity桌面端替代 #Antigravity客户端 #AntigravityPro最新模型 #AntigravityCLI #agy #DeepSeekHarness #DSH插件 #DSH扩展 #Gemini桌面端 #GeminiCLI #AI工作台 #AI桌面客户端 #macOS效率工具 #Mac开源工具 #本地离线语音 #SenseVoice #AI语音纠错 #多Agent协作 #AgentSwarm #蜂群看板 #MCP工具箱 #Mermaid流程图 #LocalFirst #VibeCoding
</sub>
