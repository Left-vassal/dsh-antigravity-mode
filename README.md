<div align="center">

<img src="./docs/assets/banner.svg" alt="DSH Antigravity Mode Banner" width="100%" />

<br />

# DSH Antigravity Mode

**告别难用、多 Bug 的官方桌面端 —— 在 DeepSeek Harness (macOS) 中解锁满血 Antigravity 生产力工作台**

*直连 `agy` CLI 最新模型 · 零第三方 npm 依赖 · 不改 DSH 本体 · 嵌套项目拖拽 · AI 纠错离线语音 · 原生蜂群看板*

<p>
  <img src="https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon%20%2F%20Intel)-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Dependencies-Zero%20npm%20Deps-10b981?style=flat-square" alt="Zero npm deps" />
  <img src="https://img.shields.io/badge/Runtime-Node.js%2022%2B%20(DSH%20Built--in)-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node 22+" />
  <img src="https://img.shields.io/badge/Host-DeepSeek%20Harness-4f8cff?style=flat-square" alt="DeepSeek Harness" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-8b5cf6?style=flat-square" alt="GPL-3.0" />
</p>

<p>
  <a href="#-为什么你需要它痛点直击">痛点直击</a> •
  <a href="#-核心优势与亮点">核心优势</a> •
  <a href="#-界面预览">界面预览</a> •
  <a href="#-小白-3-分钟安装指南">3 分钟安装</a> •
  <a href="#-日常管理与卸载">日常管理</a> •
  <a href="#-架构与防排斥设计">架构原理</a> •
  <a href="#-常见问题-faq">常见问题</a>
</p>

</div>

---

> [!IMPORTANT]
> **平台说明**：当前仅支持 **macOS（Apple Silicon / Intel 均可）**，需要已安装 **DeepSeek Harness 桌面端** 与 **Antigravity CLI (`agy`)**。

---

## 🔥 为什么你需要它？（痛点直击）

如果你正在用 Antigravity，大概率已经踩过这些坑：

- **官方桌面端难用且 Bug 频发**：界面卡顿、窗口管理混乱、长对话难找、缺少顺手的项目管理与工作区体验；
- **充了 Pro / 会员却用不上最新模型**：官方桌面端经常刷不出最新模型或频繁受限，而底层 `agy` CLI 通道反而能稳定直连最新模型与完整工具链；
- **纯 CLI 终端太反人类**：在黑框里敲命令，既看不到项目目录结构与文件改动，也无法直观追踪多 Agent 协作进度，更没法做语音输入、图文混排与历史检索。

**DSH Antigravity Mode** 把最顺手的现代桌面工作台体验与满血 `agy` CLI 引擎合二为一，直接原生挂载到 DeepSeek Harness 左下角，**一键切换，互不干扰**：

| 使用痛点 | 官方桌面端 / 纯终端 CLI | 使用 DSH Antigravity Mode |
| :--- | :--- | :--- |
| **模型与稳定性** | 桌面端 Bug 多、Pro 会员常刷不出最新模型 | **直连底层 `agy` ACP 协议**，稳定调用最新可用模型 + 5h/周额度实时监测 |
| **多项目管理** | 对话堆成一团、上下文互相污染、找不到旧记录 | **多层嵌套项目分区 + 自由拖拽迁移 + 跨对话归档记忆 + FTS5 全文秒搜** |
| **语音交互** | 只能手打或靠第三方收费语音软件 | **纯本地离线语音（中英混说）+ AI 智能纠错 + 切窗口不串台** |
| **长任务流控** | 跑任务时只能干等，中途想补充就得打断重来 | **运行中随时插话（Steer）+ 消息队列排队 + 分支会话 + 4 色状态灯** |
| **多 Agent 与交付** | 命令行刷屏看不清进度，生成的文档/图表要切软件看 | **原生蜂群看板（Swarm）+ 产物面板（Markdown / Mermaid / 交互组件）** |
| **安装与安全** | 自己配环境、装依赖、担心改坏软件本体 | **零 `npm install`**，复用 DSH 内置 Node，**绝不修改 `.app` 本体**，一键安装/卸载 |

---

## ✨ 核心优势与亮点

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🗂️ 嵌套项目分区与全自由拖拽管理</h3>
      <ul>
        <li><b>多层文件夹结构</b>：支持在项目下新建子文件夹，对话可跨项目自由拖拽，甚至把整个文件夹拖入另一个项目（自动联动迁移归档与上下文）。</li>
        <li><b>项目级独立规则与跨对话记忆</b>：每个项目独立配置指令与归档沉淀，新开对话秒懂背景；AI 还能直接检索、引用、跨对话协作与归档管理。</li>
        <li><b>草稿防丢 + FTS5 秒级全文检索</b>：切对话不丢草稿，历史标题演进全保留，几百条对话一搜即达。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎙️ 纯本地离线语音 + AI 纠错（真正好用的语音工作流）</h3>
      <ul>
        <li><b>零费用、零隐私泄露</b>：基于 <code>SenseVoice INT8 + Silero VAD</code> 本地离线识别，中英混说与技术词汇识别精准。</li>
        <li><b>AI 自动去口语与错别字校正</b>：说完自动把卡顿、同音错别字润色成通顺指令并发送，动嘴比打字快 3 倍。</li>
        <li><b>切对话不串台 + 0 MB 常驻</b>：语音任务严格绑定发起会话，说完立刻切窗口干别的事也不会错发；闲置 5 分钟自动释放内存。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ 丝滑多任务流控与一站式工具箱</h3>
      <ul>
        <li><b>运行中插话（Steer）+ 消息排队</b>：AI 干活时随时补充纠偏或提前排队下达后续任务，配合侧栏 4 色状态灯掌控多线并行。</li>
        <li><b><code>/</code> 与 <code>@</code> 高效触发</b>：输入 <code>/</code> 呼出命令与技能，<code>@</code> 快速引用本地文件、规则、MCP 工具或历史会话。</li>
        <li><b>可视化管理中心</b>：内置 MCP 服务开关、Skills 技能库、项目规则、定时任务以及 <b>5h / 周账户额度实时监测</b>。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🐝 原生蜂群看板 & 产物可视化交付</h3>
      <ul>
        <li><b>原生多 Agent 蜂群看板（Swarm）</b>：实时只读观测蜂群分工计划、每个成员当前状态与共享留言板，多 Agent 协作一目了然。</li>
        <li><b>右侧产物与工作区面板</b>：集中预览 Markdown 报告、<b>Mermaid 流程图</b>、图片与交互组件，同时内置文件树、Git 改动与终端。</li>
        <li><b>智能中文动态标题</b>：首轮即时生成中文标题，长对话跨任务演进时自动更新，再也不用面对满屏英文乱码标题。</li>
      </ul>
    </td>
  </tr>
</table>

> [!TIP]
> **工程级省心维护**：内置 `doctor.mjs` 一键体检与结构化异常中心（`LATEST_AI_HANDOFF.md`），遇到任何环境或接口异常，一键复制诊断包发给 AI 即可快速定位；DSH 版本升级后一条 `./manage.sh repair` 3 秒恢复。

---

## 🖼️ 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/main-workbench.png"><img src="./docs/screenshots/main-workbench.png" alt="主工作台与嵌套项目分区" width="100%" /></a>
      <br />
      <b>主工作台 & 嵌套项目分区</b>
      <br />
      <sub>多层项目文件夹、对话自由拖拽、亮/暗主题无缝跟随 DSH</sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/swarm-board.png"><img src="./docs/screenshots/swarm-board.png" alt="原生蜂群看板" width="100%" /></a>
      <br />
      <b>原生蜂群看板（Swarm）</b>
      <br />
      <sub>多 Agent 成员实时状态、分工计划与共享留言板</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/artifacts-panel.png"><img src="./docs/screenshots/artifacts-panel.png" alt="产物面板与 Mermaid 流程图" width="100%" /></a>
      <br />
      <b>产物面板 & Mermaid 流程图渲染</b>
      <br />
      <sub>自动归集 Markdown 报告、架构流程图与工作区文件预览</sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/diagnostics.png"><img src="./docs/screenshots/diagnostics.png" alt="一键体检与异常诊断中心" width="100%" /></a>
      <br />
      <b>运行诊断 & AI 交接中心</b>
      <br />
      <sub>结构化错误码、异常弹窗策略与一键复制 AI 诊断包</sub>
    </td>
  </tr>
</table>

---

## 🧭 小白 3 分钟安装指南

### 安装前准备（先确认这 2 件事）

1. 你的 Mac 上已经安装并**至少打开过一次** **DeepSeek Harness**（位于 `/Applications/DeepSeek Harness.app`）。
2. 已经安装 **Antigravity CLI (`agy`)** 并完成账号登录。打开 macOS 自带的「**终端（Terminal）**」测试一下：
   ```bash
   agy --version
   ```
   如果还没登录账号，先运行一次登录授权：
   ```bash
   agy acp --login
   ```

### 正式安装（复制下面 3 行到「终端」回车即可）

```bash
git clone https://github.com/Left-vassal/dsh-antigravity-mode.git ~/Tools/dsh-antigravity-mode
cd ~/Tools/dsh-antigravity-mode
./install.sh
```

看到 `安装完成！` 提示后，**完全退出（`⌘Q`）并重新打开 DeepSeek Harness**，左下角就会出现「**Antigravity 模式**」切换按钮！

<details>
<summary><b>🔰 小白必读：这 4 条提醒能帮你避开 99% 的坑（点此展开）</b></summary>

1. **装完后不要把 `~/Tools/dsh-antigravity-mode` 文件夹删掉或拖进废纸篓**：DeepSeek Harness 会按路径加载里面的插件代码。如果你以后想换目录，把文件夹移过去后，在新目录运行一次 `./manage.sh repair` 即可。
2. **不需要自己装 Node.js，也不需要跑 `npm install`**：脚本会自动借用 DeepSeek Harness 自带的 Node 运行时，完全零第三方依赖。
3. **绝对不会破坏你原本的 DeepSeek Harness**：安装脚本只会在 `~/.dsh/profiles/desktop/cordis.patch.yml` 里增量追加一段配置，且修改前会自动生成 `.bak` 备份，你原本装的其他插件都会完整保留。
4. **本地语音输入默认不占空间**：只有当你在界面里主动点击开启本地语音时，才会按需下载离线语音模型（约 200MB）并创建独立虚拟环境；不用语音功能完全不下载。

</details>

---

## 🛠️ 日常管理与卸载

在项目目录下，所有运维操作都统一收口到 `./manage.sh`：

| 命令 | 作用说明 |
| :--- | :--- |
| `./manage.sh status` | 查看当前挂载状态、DSH / Node / `agy` 路径 |
| `./manage.sh doctor` | 运行本地只读环境体检 |
| `./manage.sh doctor --online` | 运行完整体检（含 `agy` 账号与模型在线连通性检测） |
| `./manage.sh repair` | **DSH 更新后若左下角按钮消失，运行此命令一键修复** |
| `./manage.sh update` | 拉取 GitHub 最新版本并自动重新校验挂载 |
| `./manage.sh standalone` | 独立逃生模式：不打开 DSH，直接在浏览器里打开完整工作台 |
| `./manage.sh uninstall` | 从 DSH 安全卸载（**默认完整保留你的所有聊天记录**） |

> [!TIP]
> **隐私与数据安全**：你的所有聊天记录与工作区均只保存在本机 `~/Library/Application Support/AI Workbench/`（核心数据库为 `history.sqlite`），不上传任何第三方服务器。卸载插件不会删你的历史记录；如需彻底清空，手动删除该目录即可。

---

## 🏗️ 架构与防排斥设计

<div align="center">
  <img src="./docs/assets/architecture.svg" alt="DSH Antigravity Mode Architecture" width="100%" />
</div>

<details>
<summary><b>📐 查看详细技术架构图（Mermaid）与 macOS 适配细节</b></summary>

```mermaid
flowchart LR
    DSH["DeepSeek Harness<br/>(Electron Desktop)"] -->|"cordis.patch.yml<br/>只读无侵入挂载"| Host["harness-plugin/host.mjs<br/>+ lib/client.js"]
    Host -->|"HTTP + SSE<br/>127.0.0.1 随机端口"| Server["server.mjs<br/>(纯 Node 内置 + SQLite FTS5)"]
    Server -->|"ACP stdio"| Agy["Antigravity CLI (agy)<br/>Swarm / Skills / MCP"]
    Server -.->|"按需启动 · 5分钟自动退出"| Speech["speech/worker.py<br/>SenseVoice INT8 + Silero VAD"]
```

- **Electron 顶栏拖拽修复**：在无边框窗口中保留显式红绿灯与顶部边缘拖拽条，防止顶栏按钮点不动。
- **跨源 iframe 权限兜底**：`server.mjs` 提供原生 `pbcopy` 与 JXA `NSPasteboard` 文件复制接口，解决 iframe 剪贴板受限问题。
- **主框架麦克风桥接**：遵守 Electron 音频权限校验，由主框架 `client.js` 采集 16kHz PCM16 音频并回传工作台。
- **绕过 Hardened Runtime 签名限制**：DSH 自带 Node 禁止加载非官方签名的 `.node` 原生插件，因此离线语音采用独立 Python 进程解耦，与 DSH 版本升级完全隔离。

</details>

---

## ❓ 常见问题 (FAQ)

<details>
<summary><b>1. DeepSeek Harness 更新后，左下角「Antigravity 模式」消失了怎么办？</b></summary>

DSH 版本升级偶尔会重置 `~/.dsh/profiles/desktop/cordis.patch.yml`。在项目目录执行：
```bash
./manage.sh repair
```
然后完全退出并重启 DeepSeek Harness 即可恢复。如果仍异常，请执行 `./manage.sh doctor --online` 查看报告，或参考 [RECOVERY_AND_MAINTENANCE.md](./RECOVERY_AND_MAINTENANCE.md)。

</details>

<details>
<summary><b>2. 提示找不到 <code>agy</code> 或模型连接失败 / 登录失效？</b></summary>

- 工作台会自动探测 `~/.local/bin/agy`、`/opt/homebrew/bin/agy`、`/usr/local/bin/agy` 及系统 `PATH`。如果你的 `agy` 在自定义路径，可设置环境变量 `WORKBENCH_AGY_BIN=/你的路径/agy`。
- 若提示账号认证失效，在终端执行 `agy acp --login` 重新授权即可。
- 即使完全断网或账号暂时不可用，你的全部历史对话依然完整保存在本地 `history.sqlite` 中，随时可查看或导出。

</details>

<details>
<summary><b>3. 开启本地离线语音时提示 Python 报错或安装失败？</b></summary>

本地语音功能需要 **Python 3.10+**。Apple Silicon Mac 推荐使用 Homebrew 安装：
```bash
brew install python
```
工作台会自动优先探测 `/opt/homebrew/bin/python3` 与官方框架版 Python，也可以通过 `WORKBENCH_PYTHON3` 指定路径。下载依赖时默认优先走清华 PyPI 镜像，失败自动回退官方源。

</details>

<details>
<summary><b>4. 如果 DSH 某天打不开，怎么临时查看我在工作台里的聊天记录？</b></summary>

运行逃生命令：
```bash
./manage.sh standalone
```
终端会输出一个 `http://127.0.0.1:<端口>/#<token>` 链接，直接复制到 Chrome / Safari 打开，即可访问完整工作台与全部历史对话，数据与 DSH 内完全互通。

</details>

---

## 📂 目录结构

```text
dsh-antigravity-mode/
├── install.sh                    # 一键安装入口
├── manage.sh                     # 统一管理脚本（install / status / doctor / repair / update / standalone / uninstall）
├── config.mjs                    # 跨机路径与环境自动探测
├── server.mjs                    # 本地 HTTP + SSE + SQLite(FTS5) 后端服务
├── acp.mjs                       # Antigravity ACP 协议客户端
├── errors.mjs                    # 统一错误码与 AI 诊断交接日志
├── harness-plugin/
│   ├── host.mjs                  # DSH 宿主插件服务端入口
│   ├── lib/client.js             # DSH 前端槽位注入、主题同步、拖拽与麦克风桥接
│   └── package.json              # DSH 插件声明
├── scripts/
│   ├── patch-cordis.mjs          # 幂等安全读写 cordis.patch.yml（自动备份）
│   └── doctor.mjs                # 一键环境与宿主契约体检脚本
├── speech/                       # 本地离线语音引擎（按需启用）
├── swarm/                        # 原生蜂群只读解析引擎
├── web/                          # 工作台前端界面（原生 DOM，零构建依赖）
├── docs/
│   ├── assets/                   # README 矢量封面与架构图
│   └── screenshots/              # 实机高清演示截图
├── RECOVERY_AND_MAINTENANCE.md   # 完整故障恢复与升级兼容手册
└── LICENSE                       # GNU GPL v3.0
```

---

## 📄 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源。如果这个工具帮到了你，欢迎点个 **Star ⭐** 或提交 Issue / PR 一起完善！

---

<sub>
<b>相关关键词 / 话题标签：</b>
#Antigravity #Antigravity桌面端替代 #Antigravity客户端 #AntigravityPro最新模型 #AntigravityCLI #agy #DeepSeekHarness #DSH插件 #DSH扩展 #Gemini桌面端 #GeminiCLI #AI工作台 #AI桌面客户端 #macOS效率工具 #Mac开源工具 #本地离线语音 #SenseVoice #AI语音纠错 #多Agent协作 #AgentSwarm #蜂群看板 #MCP工具箱 #Mermaid流程图 #LocalFirst #VibeCoding
</sub>

<div align="center">
  <br />
  <sub>Built with ❤️ for DeepSeek Harness & Antigravity users on macOS</sub>
</div>
