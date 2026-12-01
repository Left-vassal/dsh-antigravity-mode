<div align="center">

<img src="./docs/assets/banner.svg" alt="DSH Antigravity Mode Banner" width="100%" />

<br />

# DSH Antigravity Mode

**在 DeepSeek Harness (macOS) 中无侵入式解锁满血 Antigravity 工作台**

*零第三方 npm 依赖 · 不改 DSH 本体 · 一键挂载/体检/修复/卸载 · 本地数据隐私可控*

<p>
  <img src="https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon%20%2F%20Intel)-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Dependencies-Zero%20npm%20Deps-10b981?style=flat-square" alt="Zero npm deps" />
  <img src="https://img.shields.io/badge/Runtime-Node.js%2022%2B%20(DSH%20Built--in)-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node 22+" />
  <img src="https://img.shields.io/badge/Host-DeepSeek%20Harness-4f8cff?style=flat-square" alt="DeepSeek Harness" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-8b5cf6?style=flat-square" alt="GPL-3.0" />
</p>

<p>
  <a href="#-功能亮点">功能亮点</a> •
  <a href="#-界面预览">界面预览</a> •
  <a href="#-小白-3-分钟安装指南">3 分钟安装</a> •
  <a href="#-日常管理与卸载">日常管理</a> •
  <a href="#-架构与防排斥设计">架构原理</a> •
  <a href="#-常见问题-faq">常见问题</a>
</p>

</div>

---

> [!IMPORTANT]
> **平台说明**：当前仅支持 **macOS（苹果笔记本 / Apple Silicon & Intel 均可）**，需要已安装 **DeepSeek Harness 桌面端** 与 **Antigravity CLI (`agy`)**。

---

## ✨ 为什么选择 DSH Antigravity Mode？

如果你同时喜欢 **DeepSeek Harness** 的桌面体验与 **Antigravity (`agy`)** 的强大 Agent / 蜂群 / Skills / MCP 能力，又不想在终端黑框与多个窗口间来回切换——本项目直接把完整的 Antigravity 工作台原生融合进 DeepSeek Harness 左下角，**一键切换，互不干扰**：

| 痛点对比 | 传统用法 | 使用 DSH Antigravity Mode |
| :--- | :--- | :--- |
| **使用入口** | 终端黑框敲命令，历史记录难以回溯 | 原生融入 DeepSeek Harness，左下角一键切换 |
| **安装复杂度** | 自己配 Node、装依赖、改软件内部包 | **零 `npm install`**，自动复用 DSH 内置 Node，不改 `.app` 本体 |
| **多项目管理** | 对话散落一团，上下文互相污染 | **GPT 同款项目分区 + 嵌套文件夹 + 自由拖拽归档** |
| **复杂任务可视化** | 只能盯命令行滚动输出 | **原生蜂群看板 + 产物面板（Markdown / Mermaid / 交互组件）** |
| **语音输入** | 依赖第三方付费 API 或在线服务 | **可选本地离线语音识别**（SenseVoice INT8，闲置自动释放内存） |
| **升级与排障** | 宿主更新就挂、报错看不懂 | 内置 `./manage.sh repair` 一键修复 + `doctor.mjs` 体检 + AI 诊断交接包 |

---

## 🚀 功能亮点

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🗂️ GPT 同款项目分区与拖拽</h3>
      支持创建独立项目分区与多层嵌套文件夹，对话可自由拖拽迁移；每个项目可配置独立规则与归档记录，上下文清晰隔离。
    </td>
    <td width="50%" valign="top">
      <h3>🐝 原生蜂群看板（Swarm）</h3>
      实时只读解析 <code>agy</code> 原生多 Agent 蜂群协作进度，直观展示每个成员状态、分工计划与共享留言板。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📄 产物面板（Artifacts & Mermaid）</h3>
      AI 生成的报告、设计方案、图片、Mermaid 流程图与交互式 HTML 组件自动归集到右侧「产物」栏，无需切出窗口即可预览。
    </td>
    <td width="50%" valign="top">
      <h3>🏷️ 智能中文动态标题</h3>
      首轮对话即时生成中文标题，后台低消耗提炼并随任务演进自动更新，同时保留历史标题可检索。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎙️ 本地离线语音输入（按需启用）</h3>
      主框架麦克风桥接 + 独立 Python 虚拟环境运行 <code>sherpa-onnx</code>（SenseVoice INT8 + Silero VAD），闲置 5 分钟自动退出，0 MB 常驻占用。
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ 专业级诊断与 AI 交接中心</h3>
      内置结构化错误码与 <code>LATEST_AI_HANDOFF.md</code>，遇到任何异常可一键复制完整诊断包发给 AI 快速定位。
    </td>
  </tr>
</table>

---

## 🖼️ 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/main-workbench.png"><img src="./docs/screenshots/main-workbench.png" alt="主工作台与项目分区" width="100%" /></a>
      <br />
      <b>主工作台 & GPT 同款项目分区</b>
      <br />
      <sub>嵌套项目文件夹、对话自由拖拽、亮/暗主题跟随 DSH</sub>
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
      <sub>自动归集 Markdown 报告、架构流程图与文件预览</sub>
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
├── docs/assets/                  # README 视觉资产（SVG Banner / 架构图 / 截图）
├── RECOVERY_AND_MAINTENANCE.md   # 完整故障恢复与升级兼容手册
└── LICENSE                       # GNU GPL v3.0
```

---

## 📄 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源。欢迎提交 Issue、PR 或 Star 支持！

<div align="center">
  <br />
  <sub>Built with ❤️ for DeepSeek Harness & Antigravity users on macOS</sub>
</div>
