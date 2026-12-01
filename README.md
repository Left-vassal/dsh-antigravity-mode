<div align="center">

<img src="./docs/assets/banner.svg" alt="DSH Antigravity Mode Banner" width="100%" />

<br />

# DSH Antigravity Mode

**一句话说明白：给你的苹果电脑换一个更好用、不卡顿、能用最新模型的 Antigravity 桌面工作台**

*装在 DeepSeek Harness 左下角，一键切换 · 零复杂配置 · 不改原软件 · 随时安全卸载*

<p>
  <img src="https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon%20%2F%20Intel)-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Setup-Zero%20npm%20Install-10b981?style=flat-square" alt="Zero npm deps" />
  <img src="https://img.shields.io/badge/Host-DeepSeek%20Harness-4f8cff?style=flat-square" alt="DeepSeek Harness" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-8b5cf6?style=flat-square" alt="GPL-3.0" />
</p>

<p>
  <a href="#-一句话看懂它解决什么问题大白话版">大白话看懂</a> •
  <a href="#-6-大核心优势逐一配图演示">6 大优势（全配图）</a> •
  <a href="#-小白-3-分钟安装指南">3 分钟安装</a> •
  <a href="#-日常管理与卸载">日常管理</a> •
  <a href="#-常见问题-faq">常见问题</a>
</p>

</div>

---

> [!IMPORTANT]
> **适用范围**：当前仅支持 **macOS（苹果笔记本，M 系列芯片与 Intel 均可）**，需要已安装 **DeepSeek Harness** 与 **Antigravity 命令行工具 (`agy`)**。

---

## 💡 一句话看懂：它解决什么问题？（大白话版）

用过 Antigravity 的人，大概率都被这 3 件事折磨过：
1. **官方桌面端不好用、Bug 多**：用着别扭、对话一多就乱成一团；
2. **充了 Pro 会员，却刷不出最新模型**：官方桌面端经常限制或刷不到新模型，但底层的 `agy` 命令行反而能稳稳连上最新模型；
3. **纯命令行黑框太反人类**：在黑框里敲字，看不到文件夹、不能拖拽、不能语音、找不到历史记录。

**这个开源工具做的事情很简单**：
> 把你已经在用的 **DeepSeek Harness** 变成一个**顺手、好看、功能拉满的 Antigravity 桌面壳**，底层直接连满血 `agy` 引擎。点一下左下角按钮就能来回切换，**完全不破坏你原来的 DeepSeek Harness**。

<details>
<summary><b>🔬 想看专业技术版说明？（点此展开详细架构与底层原理）</b></summary>

- **无侵入挂载**：不修改 `/Applications/DeepSeek Harness.app` 内任何文件，仅通过 `~/.dsh/profiles/desktop/cordis.patch.yml` 增量注册插件 `dsh-antigravity-mode-local`。
- **零第三方 npm 依赖**：后端 `server.mjs` 完全基于 Node.js 22+ 原生模块（`node:http`、`node:sqlite` + FTS5 全文索引、SSE 实时推送），自动复用 DSH 内置 Node 运行时，免 `npm install`。
- **直连底层协议**：通过 `acp.mjs` 调用 `agy acp --stdio` 并开启 `elicitation` 交互式表单能力，完整支持最新模型、原生多 Agent 蜂群（Swarm）、MCP 工具链与 Skills 技能库。
- **深度 Electron 宿主适配**：自动同步 `--dsw-*` 亮/暗主题变量、保留无边框窗口拖拽条、提供 `pbcopy` / JXA `NSPasteboard` 跨源剪贴板兜底、主框架桥接 16kHz PCM16 音频采集，离线语音采用独立 Python 进程绕过 Hardened Runtime 签名限制。

<div align="center">
  <br />
  <img src="./docs/assets/architecture.svg" alt="DSH Antigravity Mode Architecture" width="100%" />
</div>

</details>

---

## 🎯 6 大核心优势（逐一配图演示）

> 每个优势都先用 **大白话（ELI5）** 讲清楚你能得到什么好处，配真实截图或逻辑图；想了解底层怎么实现的，点下方折叠栏即可展开详细版。

---

### 1️⃣ 像整理电脑桌面一样管理聊天：项目分区 + 随便拖拽

**大白话说明**：
聊久了最烦的就是几百条对话堆在一起找不到。这里你可以给每个大项目建文件夹，大文件夹里还能套小文件夹；**对话可以随便拖到别的项目里，甚至能把整个小文件夹拖进大项目里**，里面的归档记录和项目背景记忆会自动跟着搬家，绝对不会乱。切走聊天时没发完的草稿也会自动帮你存好。

<p align="center">
  <a href="./docs/screenshots/main-workbench.png">
    <img src="./docs/screenshots/main-workbench.png" alt="主工作台与嵌套项目分区截图" width="92%" />
  </a>
</p>

<details>
<summary><b>🔬 详细技术版：项目隔离、跨对话记忆与检索机制（点此展开）</b></summary>

- **目录迁移联动归档**：拖拽文件夹移动目录时，后端同步重写该子树下所有活跃与已归档对话的 `cwd`、项目元数据与规则绑定，确保归档层级与磁盘结构始终一致。
- **项目级上下文与规则**：每个项目目录可配置独立指令与归档沉淀，新开对话自动感知当前项目上下文。
- **内置会话管理 MCP**：AI 可直接检索、引用、跨对话发送消息、归档与恢复会话。
- **SQLite FTS5 秒级全文检索**：支持按正文、当前标题及**历史演进标题**瞬间定位任意对话；首轮自动生成精炼中文标题，随长对话主题演进动态更新。

</details>

---

### 2️⃣ 动嘴比打字快 3 倍：免费本地语音 + AI 自动改错字 + 绝不发错窗口

**大白话说明**：
懒得打字的时候直接说话就行！它**完全在你自己电脑上识别，不花一分钱买语音接口，录音也不上传别人服务器**。说得结巴、有口水词或者中英文混说有错别字都没关系，AI 会自动帮你改通顺再发出去。最爽的是：**说完立刻切到别的聊天窗口干活，这条语音也只会发回你刚才说话的那个窗口，绝不串台！**

<p align="center">
  <img src="./docs/assets/demo-voice.svg" alt="本地离线语音与AI纠错逻辑演示图" width="92%" />
</p>

<details>
<summary><b>🔬 详细技术版：主框架麦克风桥接与 SenseVoice 离线推理（点此展开）</b></summary>

- **绕过跨源 iframe 麦克风限制**：遵循 Electron 音频权限策略，由 DSH 主框架 `harness-plugin/lib/client.js` 采集并重采样为 16kHz PCM16 WAV 回传工作台（独立浏览器模式自动回退原生采集）。
- **离线模型与资源释放**：按需创建独立 Python 虚拟环境运行 `sherpa-onnx`（SenseVoice INT8 + Silero VAD），闲置 5 分钟自动退出进程实现 0 MB 常驻内存；避免触碰 DSH 内置 Node 的 macOS Hardened Runtime 签名校验。
- **会话绑定防串台**：识别、AI 错别字校正与自动发送严格绑定发起时的 `chatId`，切换窗口互不干扰。

</details>

---

### 3️⃣ AI 干活时不用干等：随时插话 + 提前排队 + 4 色状态灯

**大白话说明**：
以前让 AI 干个大活，中途想起要改需求只能点停止重来，或者干等着它写完才能发下一句。现在你可以：
- **边干边插话**：AI 写到一半，直接插一句补充要求，它会顺着你的新意思直接调整；
- **提前排队派活**：把接下来要干的 2、3 件事提前写好排队，它干完这件自动干下一件；
- **4 色状态灯 + 额度条**：同时开好几个聊天窗口，看左边小圆点颜色（蓝=在忙、绿=干完了、黄=等你拍板、红=报错）一眼掌控全局，底部还能随时看账号还剩多少额度。

<p align="center">
  <img src="./docs/assets/demo-multitask.svg" alt="多任务流控与四色状态灯逻辑演示图" width="92%" />
</p>

<details>
<summary><b>🔬 详细技术版：流控、快捷引用与工具箱能力（点此展开）</b></summary>

- **运行中插话（Steer）与消息队列**：支持运行中动态注入纠偏指令、待发队列编辑与撤销，以及从任意节点创建分支会话。
- **快捷输入与工具箱**：输入框 `/` 呼出斜杠命令与 Skills 技能，`/` 与 `@` 快速引用本地文件、项目规则、MCP 工具与历史会话；可视化开关管理 MCP 服务、Skills、规则与定时任务。
- **实时配额监测**：底部状态栏实时轮询并展示 5 小时与每周账号额度百分比，避免重任务中途断粮。

</details>

---

### 4️⃣ 一个大活派好几个 AI 一起干：原生蜂群实时看板

**大白话说明**：
遇到复杂任务（比如同时改前端、查安全、写文档），你可以一声令下叫出好几个 AI 小助手分工并行干活。右侧的「**蜂群看板**」就像一个透明的项目群：谁是总指挥、谁在干哪一块、谁已经干完了、大家在群里同步了什么进度，全部实时摊开给你看，不再是黑盒盲猜。

<p align="center">
  <a href="./docs/screenshots/swarm-board.png">
    <img src="./docs/screenshots/swarm-board.png" alt="原生蜂群看板截图" width="92%" />
  </a>
</p>

<details>
<summary><b>🔬 详细技术版：只读原生蜂群协议解析（点此展开）</b></summary>

- `swarm/runtime.mjs` 零副作用只读监听 `<brainDir>/<sessionId>/.system_generated/swarm/` 下的 `members.json`、`board.jsonl`、`plan.json`、`view.json` 及各成员 `transcript.jsonl`。
- 通过 SSE 增量推送至前端 `web/swarm-view.js`，支持查看概览、共享留言板、成员状态、协作关系图与源文件，不干扰底层 `agy` 原生蜂群调度。

</details>

---

### 5️⃣ 报告、流程图和代码改动直接看：右侧产物面板

**大白话说明**：
AI 写完长分析报告或者画好系统流程图，以前总要自己复制出来找别的软件渲染。现在右侧栏直接帮你把 **Markdown 报告、表格、Mermaid 流程图、图片和交互组件** 排好版直接看；顺手还能切到「文件」和「改动」看代码目录、核对 AI 改了哪几行。

<p align="center">
  <a href="./docs/screenshots/artifacts-panel.png">
    <img src="./docs/screenshots/artifacts-panel.png" alt="右侧产物面板与Mermaid流程图渲染截图" width="92%" />
  </a>
</p>

<details>
<summary><b>🔬 详细技术版：产物归集与工作区集成（点此展开）</b></summary>

- `artifacts-runtime.mjs` 自动扫描当前会话的 `brain/<sessionId>/` 目录，分类归集 Markdown、Mermaid、HTML 沙盒组件、图片与 JSON/文本报告。
- 右侧工作区集成目录文件树、Git 差异（Diff）预览、外部应用快捷打开与内置终端，支持跨源一键复制文本与系统文件对象（JXA `NSPasteboard`）。

</details>

---

### 6️⃣ 不怕装坏、不怕软件更新：自带「体检医生」与一键修复

**大白话说明**：
很多小白最怕装插件把原软件搞崩，或者软件一更新插件就废了。我们专门做了两道保险：
1. **绝不改原软件**：安装前自动给原配置留备份，卸载时只删自己这一小段，**聊天记录完整留着不删**；
2. **自带「体检医生」**：遇到任何奇怪报错，设置里点一下 **「一键复制 AI 诊断包」** 直接发给 AI 就能秒定位；如果 DeepSeek Harness 更新后按钮不见了，敲一行 `./manage.sh repair` 3 秒恢复。

<p align="center">
  <a href="./docs/screenshots/diagnostics.png">
    <img src="./docs/screenshots/diagnostics.png" alt="运行诊断与AI交接中心截图" width="92%" />
  </a>
</p>

<details>
<summary><b>🔬 详细技术版：错误码体系与自动化巡检（点此展开）</b></summary>

- 内置 `errors.mjs` 全链路错误码（`AG_HOST_*` / `AG_ACP_*` / `AG_HTTP_*` / `AG_UI_*`），自动生成脱敏的 `~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md` 与 `incidents.jsonl`。
- `scripts/doctor.mjs` 支持离线/在线只读体检，自动核验 DSH 版本基线、宿主契约、`cordis.patch.yml` 挂载、Node 运行时、`agy` 连通性与本地数据库健康度。
- `scripts/patch-cordis.mjs` 在读写 `cordis.patch.yml` 前自动生成时间戳 `.bak` 备份，实现幂等追加、更新与精准卸载。

</details>

---

## 🧭 小白 3 分钟安装指南

### 安装前先确认 2 件事

1. 你的 Mac 上已经装了 **DeepSeek Harness**，并且**至少打开过一次**。
2. 已经装好 **Antigravity CLI (`agy`)** 并登录了账号。打开 macOS 自带的「**终端（Terminal）**」输一行命令测试：
   ```bash
   agy --version
   ```
   如果还没登录账号，再运行一次：
   ```bash
   agy acp --login
   ```

### 正式安装（复制下面 3 行到「终端」回车就行）

```bash
git clone https://github.com/Left-vassal/dsh-antigravity-mode.git ~/Tools/dsh-antigravity-mode
cd ~/Tools/dsh-antigravity-mode
./install.sh
```

看到 `安装完成！` 后，**完全退出（`⌘Q`）再重新打开 DeepSeek Harness**，左下角就会多出「**Antigravity 模式**」按钮！

<details>
<summary><b>🔰 小白防踩坑 4 条提醒（点此展开）</b></summary>

1. **装完别把 `~/Tools/dsh-antigravity-mode` 文件夹删掉**：软件运行时要读里面的代码。如果以后想挪地方，挪完在新文件夹里运行一次 `./manage.sh repair` 就行。
2. **不用自己装 Node.js，也不用跑 `npm install`**：脚本会自动借用 DeepSeek Harness 自带的 Node，零额外依赖。
3. **不会冲掉你原来装的插件**：安装前自动备份，只追加自己这一小段，安全无痛。
4. **不用语音就不占空间**：离线语音模型（约 200MB）只有你在设置里点开启时才会按需下载，平时不占空间也不占内存。

</details>

---

## 🛠️ 日常管理与卸载

在项目目录里，所有操作全收口在 `./manage.sh` 一条命令：

| 你想干嘛 | 敲这行命令 |
| :--- | :--- |
| 看看现在装好了没 | `./manage.sh status` |
| 给环境做个全身体检 | `./manage.sh doctor --online` |
| **DSH 更新后左下角按钮不见了（一键修好）** | `./manage.sh repair` |
| 更新到 GitHub 最新版 | `./manage.sh update` |
| 不开 DSH，直接在浏览器里打开工作台 | `./manage.sh standalone` |
| 不想用了，干净卸载（**保留全部聊天记录**） | `./manage.sh uninstall` |

> [!TIP]
> **你的数据完全归你自己**：所有聊天历史和工作区都只存在你本机的 `~/Library/Application Support/AI Workbench/`（数据库为 `history.sqlite`），不上传任何第三方服务器。卸载插件不会删历史记录，想彻底清空手动删这个文件夹即可。

---

## ❓ 常见问题 (FAQ)

<details>
<summary><b>1. DeepSeek Harness 更新后，左下角「Antigravity 模式」消失了怎么办？</b></summary>

运行一行修复命令即可：
```bash
cd ~/Tools/dsh-antigravity-mode && ./manage.sh repair
```
然后完全退出（`⌘Q`）并重新打开 DeepSeek Harness 就能回来。

</details>

<details>
<summary><b>2. 提示找不到 <code>agy</code> 或连接模型失败 / 登录过期？</b></summary>

- 程序会自动在常见目录和系统 `PATH` 里找 `agy`。如果你装在了特殊位置，可以设置环境变量 `WORKBENCH_AGY_BIN=/你的路径/agy`。
- 提示登录失效时，在终端跑一次 `agy acp --login` 重新授权即可。
- 就算完全断网，你以前聊过的所有记录都完整存在本地，随时可看可导出。

</details>

<details>
<summary><b>3. 开启本地离线语音时提示 Python 报错？</b></summary>

离线语音需要本机有 **Python 3.10+**（苹果 M 芯片电脑推荐用 Homebrew 装：`brew install python`）。程序会自动优先找新版 Python，下载依赖默认走国内清华镜像源，失败会自动切回官方源。

</details>

<details>
<summary><b>4. 如果某天 DSH 打不开，怎么临时查看我的聊天记录？</b></summary>

运行 `./manage.sh standalone`，把终端打印出来的 `http://127.0.0.1:...` 链接复制到 Chrome / Safari 打开，就能直接用完整工作台，数据完全互通。

</details>

<details>
<summary><b>📂 查看完整代码目录结构（开发者向）</b></summary>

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
│   ├── assets/                   # README 矢量封面、架构图与逻辑演示图
│   └── screenshots/              # 实机高清演示截图
├── RECOVERY_AND_MAINTENANCE.md   # 完整故障恢复与升级兼容手册
└── LICENSE                       # GNU GPL v3.0
```

</details>

---

## 📄 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源。如果这个工具帮你省了时间、避了坑，欢迎点个 **Star ⭐** 支持一下，也欢迎提 Issue 或 PR 一起变得更好用！

---

<sub>
<b>相关关键词 / 话题标签：</b>
#Antigravity #Antigravity桌面端替代 #Antigravity客户端 #AntigravityPro最新模型 #AntigravityCLI #agy #DeepSeekHarness #DSH插件 #DSH扩展 #Gemini桌面端 #GeminiCLI #AI工作台 #AI桌面客户端 #macOS效率工具 #Mac开源工具 #本地离线语音 #SenseVoice #AI语音纠错 #多Agent协作 #AgentSwarm #蜂群看板 #MCP工具箱 #Mermaid流程图 #LocalFirst #VibeCoding
</sub>

<div align="center">
  <br />
  <sub>Built with ❤️ for DeepSeek Harness & Antigravity users on macOS</sub>
</div>
