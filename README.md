<div align="center">

<img src="./docs/assets/banner.svg" alt="DSH Antigravity Mode Banner" width="100%" />

<br />

# DSH Antigravity Mode

**给 macOS 版 DeepSeek Harness 左下角加装一套顺手的个人 AI 工作台（直连官方 Antigravity 通道）**

专门解决 AI 用久了「对话越攒越乱、旧结论翻不到、长对话打开卡顿、聊天记录不敢删」四个头疼问题；配合蜂群并行干活与像素停车场自动收尾，让大脑只专注思考本身。

<p>
  <img src="https://img.shields.io/badge/Version-v3.1.0-2563eb?style=flat-square" alt="Version v3.1.0" />
  <img src="https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon%20%2F%20Intel)-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Cache%20Hit-92.1%25%20(6.2亿输入实测)-10b981?style=flat-square" alt="92.1% Cache Hit" />
  <img src="https://img.shields.io/badge/Storage-省%2096%25%20(650MB→24MB)-0ea5e9?style=flat-square" alt="省 96% 存储空间" />
  <img src="https://img.shields.io/badge/Setup-Zero%20npm%20Install-f59e0b?style=flat-square" alt="Zero npm deps" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-8b5cf6?style=flat-square" alt="GPL-3.0" />
</p>

<p>
  <a href="https://left-vassal.github.io/dsh-antigravity-mode/">
    <img src="https://img.shields.io/badge/✨%20打开在线互动展示馆（管理体系%20%2B%20像素停车场%20%2B%2050%20项细节）-2563eb?style=for-the-badge" alt="打开在线互动展示馆" />
  </a>
</p>

</div>

> [!IMPORTANT]
> **使用前提与本地隐私承诺**：仅支持 **macOS（Apple Silicon / Intel）**，需预先安装 **DeepSeek Harness** 与 **Antigravity CLI (`agy`)**。**绝不修改 DSH 原软件、聊天记录 100% 留在你 Mac 本机、随时无损卸载不删历史。**

<div align="center">

### 🧭 你最在意哪件事？点一下直达对应专题与实测

<table>
  <tr>
    <td align="center" width="33%">
      <a href="#为减轻大脑负担而生的对话管理体系">
        <b>🧭 理顺几十个对话</b><br />
        <sub>自定义分区 · 自动归类 · 2ms 秒搜</sub>
      </a>
    </td>
    <td align="center" width="33%">
      <a href="#双引擎协作蜂群并行干活与像素停车场自动收尾">
        <b>🚗 像素停车场</b><br />
        <sub>四方向像素车队 · 后台静默收尾</sub>
      </a>
    </td>
    <td align="center" width="33%">
      <a href="#一硬核实测62-亿-token-账本与官方正面对比">
        <b>📊 烧不烧额度？</b><br />
        <sub>6.2 亿实测 · 92.1% 走缓存</sub>
      </a>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <a href="#四巧思博物馆50-个藏在细节里的好设计">
        <b>🧩 50 项细节</b><br />
        <sub>6 大抽屉 · 逐项探索</sub>
      </a>
    </td>
    <td align="center" width="33%">
      <a href="#五开发试错与避坑记我们踩过的坑与主动放弃的方案">
        <b>🧪 试错与避坑记</b><br />
        <sub>踩过的坑 · 砍掉的方案 · 二开路标</sub>
      </a>
    </td>
    <td align="center" width="33%">
      <a href="#七3-行命令零依赖安装">
        <b>🚀 怎么装上用？</b><br />
        <sub>3 行命令 · 跨机开箱即用</sub>
      </a>
    </td>
  </tr>
</table>

</div>

---

## 为“减轻大脑负担”而生的对话管理体系

用 AI 越久，最累的往往不是提问，而是**管不过来**：几十个对话分不清归属、记不住每条聊到哪一步、怕发错窗口弄乱上下文、翻找旧结论像大海捞针。

这套工作台把核心精力都花在了**秩序与低负担管理**上——让系统替你记住结构、状态和上下文，你只管专注思考本身：

```mermaid
flowchart LR
    A["新对话产生"] --> B["自动归类<br/>前缀 - 主题 + 智能自动色条"]
    B --> C["多维秩序<br/>多层文件夹 + 双层置顶 + 四色状态灯"]
    C --> D["零点开预览<br/>液态玻璃悬停定位卡 + 倒序主题"]
    D --> E["随时回溯与防误发<br/>⌘K 2ms 秒搜 + 错发一键转交"]
```

- **自动归类，不用手动整理**：达到阈值后自动生成 `前缀 - 主题` 分类（如 `界面 - …`、`性能 - …`），并按讨论内容自动匹配颜色条（超过 65% 主导主题才换色，临时跑题不乱跳色）。
- **不点开也能看清全貌**：鼠标停在侧边栏标题上，液态玻璃定位卡立刻按倒序展示本会话做过的事（支持点击自定义编辑）；右侧四色状态灯实时标明运行中、已完成、待审批与异常。
- **双层置顶 + 多层嵌套 + 错发转交**：主线对话全局置顶，各项目内部独立置顶；发错窗口一键转交正确会话并自动清理当前错发轮次，不给大脑留收尾负担。
- **跨对话项目记忆（额外开销 < 1%）**：按项目目录严格隔离记忆，新开窗口也能自动衔接同项目背景，既不用人脑复述，也不会跨项目串台。

---

## 细节体验一览

把高频使用中最容易打断节奏的环节逐一打磨顺手（更多可点击体验的交互预览见 [在线展示馆](https://left-vassal.github.io/dsh-antigravity-mode/#highlights)）：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-color-and-lights.svg" alt="7色会话颜色条与四色状态灯" width="100%" />
      <br /><br />
      <b>7 色会话颜色条 + 四色微光状态灯</b><br />
      <sub>多开七八个对话时，左侧按任务性质分色并支持一键筛选，右侧以蓝（运行中）/ 绿（已完成）/ 琥珀（待审批）/ 红（异常）实时呈现进度，无需逐个点开查看。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-hover-card-and-pin.svg" alt="液态玻璃悬停定位卡与双层置顶" width="100%" />
      <br /><br />
      <b>液态玻璃悬停定位卡 + 双层置顶</b><br />
      <sub>支持全局置顶与项目内置顶双层秩序；鼠标停在侧边栏标题上即可预览本会话轮次、做过的事与曾用标题，点击标签直达对应轮次。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-voice-refine.svg" alt="离线语音去语气词纠错与切窗防串台" width="100%" />
      <br /><br />
      <b>100% 本地离线语音 + 逐句去口语纠错</b><br />
      <sub>基于 SenseVoice 本地识别（零云端上传），边说边逐句清理「呃、那个」等口语词并修正专业词；发送后立刻切窗零残留，闲置 5 分钟自动释放内存。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-controls-and-quota.svg" alt="实时账号额度、上下文水位圆环与胶囊点阵滑块" width="100%" />
      <br /><br />
      <b>实时账号额度 + 上下文水位环 + 点阵滑块</b><br />
      <sub>底栏直接查看主/轻模型剩余额度与重置倒计时、当前对话上下文占用比例，以及紧凑的思考深度档位切换，用量始终透明。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-reroute-and-draft.svg" alt="错发对话防污染转交与独立草稿落盘" width="100%" />
      <br /><br />
      <b>错发对话一键转交 + 独立草稿自动落盘</b><br />
      <sub>不小心把需求发到其他对话时，确认即可转交至正确会话并自动清理当前错发轮次；每个会话的草稿独立落盘 SQLite，切窗或重启均不丢失。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-ruler-and-edit.svg" alt="左侧防误触进度刻度尺与锁宽原位编辑" width="100%" />
      <br /><br />
      <b>左侧防误触进度刻度尺 + 锁宽原位编辑</b><br />
      <sub>百轮长对话滑过左侧边缘即可预览每轮摘要并秒跳；修改历史提问时锁定原宽、右下锚定舒展，重发自动重灌上下文不失忆。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-custom-partitions.svg" alt="侧边栏自定义分区与空白新对话自动回收" width="100%" />
      <br /><br />
      <b>侧边栏自定义分区 + 空白新对话自动回收</b><br />
      <sub>支持自由新建分区并拖拽整理对话，入夹不重叠；点开后未发消息也没留草稿的空白对话切走即自动收走，侧边栏永远干净。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/snippets/snippet-gemini-and-scratch.svg" alt="官方 Gemini 桌面端直连桥与超长工具输出自动落盘瘦身" width="100%" />
      <br /><br />
      <b>Gemini 桌面端直连（可选）+ 超长输出自动瘦身</b><br />
      <sub>装有本地桥接即可直连官方 Gemini 桌面端并查看实时额度（未装自动隐藏）；超长工具输出自动落盘只留首尾预览，不再撑爆上下文。</sub>
    </td>
  </tr>
</table>

---

## 双引擎协作：蜂群并行干活与像素停车场自动收尾

工作台顶部并排驻守着两套平级引擎：**蜂群（Swarm）** = 一人带一队 AI 多线程并行干活，把大任务拆开加速交付；**像素停车场（Pixel Parking）** = 干完活后自动把乱文件和聊完的对话收干净——无用杂谈直接放行，真正有用的经验压碎提炼成可复用知识。

<p align="center">
  <img src="./docs/assets/parking/twin-engines-swarm-vs-parking.png" alt="蜂群并行干活与像素停车场自动收尾双引擎" width="96%" />
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="./docs/assets/parking/parking-hero-diorama.png" alt="像素停车场 16-bit 全景：5 级车型、4 档热度、路灯道闸与知识回收厂" width="100%" />
      <br /><sub><b>四方向 AI 像素车队 · 10 车位双出口 · 60 帧实景行车 · 收起后 0% 耗电</b></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="./docs/assets/parking/parking-release-vs-recycle.png" alt="左半边放行清场 vs 右半边液压重锤砸扁回收 6 颗知识晶体" width="100%" />
      <br /><sub><b>左：抬杆放行错峰驶离 · 右：原地液压砸扁 + 后台静默回收不弹窗打断</b></sub>
    </td>
  </tr>
</table>

| 对比维度 | 🐝 蜂群（并行干活） | 🚗 像素停车场（自动收尾） |
| :--- | :--- | :--- |
| **一句话定义** | 一人带一队 AI 多线程并行推进任务 | 干完活自动把散落资料和归档对话收干净、提炼经验 |
| **什么时候用** | 大任务拆给多角色同时查资料、改代码、做审阅 | 临时文件积攒或对话聊完归档，顶栏小车变热冒烟时 |
| **核心动作** | 分片派单、共享留言板、实时盯进度 | **放行**（过道闸清场不留噪音）/ **液压回收**（砸出 6 颗知识晶体只留 5% 精华） |
| **省心在哪** | 不用一个人来回切换盯十几个窗口 | **不用靠人脑记「哪段对话还没整理、哪条规则写在哪」** |

| 整理方式 | 堆积感知 | 噪音过滤 | 新旧规则冲突 | 密码与密钥防泄露 |
| :--- | :--- | :--- | :--- | :--- |
| **人工建文件夹** | 目录一多无感，容易拖延 | 靠手动逐个删除，易误删 | 手动翻笔记易被旧文档带偏 | 明文密钥散落各处毫无察觉 |
| **聊天记录堆积** | 列表越拉越长，越来越乱 | 废话与定论混在一起 | 搜到半年前旧做法直接跑偏 | 归档记录里悄然残留 Token |
| **普通 AI 摘要** | 纯文字列表，看不出轻重 | 流水账式压缩，越存越臃肿 | 把过时旧话与新规搅成一锅粥 | 摘要时可能把密钥一起扩散 |
| **像素停车场** | **5 级车型 + 4 档热度红温预警** | **放行清场 + 仅留 5% 精华** | **永远以最新规则为准，不让旧做法倒回来捣乱** | **归档自动拦截 8 类常见密钥/Token/恢复码锁进本地保险箱，聊天记录里不留明文** |

<details>
<summary><b>🔧 展开查看分级规则、防覆盖机制与性能细节</b></summary>

1. **5 级车型映射**：按文件大小或对话消息条数自动分车——`< 50 KB / < 10 条` 为 **迷你跑车**，`50~500 KB / 10~23 条` 为 **复古轿车**，`500 KB~5 MB / 24~43 条` 为 **厢式货车**，`5~50 MB 或目录 / 44~79 条` 为 **重型大货车**，`≥ 50 MB / ≥ 80 条` 为 **冒烟巨型矿卡**。
2. **4 档热度预警**：待处理合计 `0` 项为 **冷静**、`1–2` 项为 **微温**、`3–5` 项为 **偏热**、`≥ 6` 项触发 **红温冒烟亮红灯**（自动过滤草稿与整理日志，不误报回弹）。
3. **三档自适应帧率**：采用静态背景与像素精灵位图缓存——面板收起时 `0 fps`（0% CPU）、待机微动 `12 fps`、放行与液压粉碎瞬间全速 `60 fps`。
4. **密码与密钥防泄露保险箱**：对话归档即扫描 `PrivateKey`、`OpenAI/AnthropicKey`、`GoogleAPIKey`、`GitHubToken`、`AWSKey`、`SlackToken`、`BearerToken` 及密码/恢复码共 8 类凭据，明文转存本机受限 `vault` 目录，原文自动替换为脱敏占位标记（`[已转存安全保险箱 · VAULT-...]`）。
5. **永远以最新规则为准**：整理提炼前先读取当前项目规范与上级底线；若历史旧话与最新规范冲突或已过时，直接丢弃绝不写入，支持仅针对新进车位增量整理并一键导出状态报告。

</details>

> [!TIP]
> **独立跨平台版：[Left-vassal/pixel-parking](https://github.com/Left-vassal/pixel-parking)**（[独立官网](https://left-vassal.github.io/pixel-parking/)）
> 没用 DeepSeek Harness，或使用 **Windows / Linux / 官方 Antigravity 桌面端** 的用户，可直接前往独立仓库单独部署像素停车场。

---

## 一、硬核实测：6.2 亿 Token 账本与官方正面对比

很多人看到我们加了「跨对话记忆」「加速工具」「项目规则」，第一反应会担心：**功能这么多，会不会白白多烧很多额度？**

我们直接从真实重度使用的全库日志（累计 **6.20 亿** 输入 Token）里拉了账单，和官方 Antigravity 桌面端正面对比：

<table>
  <tr>
    <td align="center" width="25%">
      <h3>92.1%</h3>
      <sub><b>全库真实缓存命中率</b><br />6.20 亿输入中 5.71 亿走缓存</sub>
    </td>
    <td align="center" width="25%">
      <h3>97.1%</h3>
      <sub><b>同轮调工具命中率</b><br />5 分钟内连续追问 92.2%</sub>
    </td>
    <td align="center" width="25%">
      <h3>&lt; 1%</h3>
      <sub><b>跨对话记忆平均开销</b><br />均值仅 ~700 Tokens 懂全局</sub>
    </td>
    <td align="center" width="25%">
      <h3>0.01s</h3>
      <sub><b>重启后点开长对话秒开</b><br />实测约 14ms · 650MB 压至 24MB（省 96%）</sub>
    </td>
  </tr>
</table>

<details open>
<summary><b>🔍 点开看硬核实测明细：官方 Antigravity 桌面端 vs 本工作台（含缓存边界与实操技巧）</b></summary>

<br />

| 实测维度 | 官方 Antigravity 桌面端 | **DSH Antigravity Mode（本工作台）** | 实际体感差异 |
| :--- | :--- | :--- | :--- |
| **首轮固定底座开销** | `13,879 Tokens` | **`14,100 ~ 16,000 Tokens`**<br /><sub>底座 ~10,300 + 自研加速/会话 MCP ~3,300 + 项目规则 ~600</sub> | **几乎完全持平**；从第 2 步起几乎 **100% 命中缓存**，换来并发读 12 文件、跨对话调度与项目级规范 |
| **每轮跨对话全局记忆** | **无**<br /><sub>每个窗口是独立孤岛，换个窗口就失忆</sub> | **自动跨对话记忆检索**<br /><sub>首轮附项目目录；后续 <b>37.8%</b> 提问自动带同项目相关参考（均值 <b>~700 Tokens</b>）</sub> | **懂全局却几乎不花钱**：额外开销不到总量的 **1%**，免去来回复制背景资料 |
| **真实缓存命中率** | 未透明公开 | **全库 6.20 亿输入实测 `92.1%`**<br /><sub>同轮连续调工具 **`97.1%`** · 5 分钟内追问 **`92.2%`**</sub> | 长任务与多轮深挖极其省额度，越聊越顺手 |
| **缓存失效边界透明化** | 黑盒不可见 | **实测摸清两条真实边界**：<br />• 停顿超 5 分钟缓存降至 **`43.9%`**<br />• 中途切模型档位降至 **`34.9%`** | 知道边界就能用得更省：连续专注对话、少中途切档位，缓存稳在 90%+ |
| **原地编辑重发体验** | 易丢失旧分支或页面跳动 | **锁宽原位编辑重发**：自动重灌最多 3.8 万字历史上下文 | 改完重发 **AI 依然精准不失忆**，且界面纹丝不动 |

```mermaid
flowchart LR
    U["用户发消息"] --> M{"同项目有相关历史对话?"}
    M -- "37.8% 命中" --> R["自动附 ~700 Tokens 精准参考<br/>(开销 < 1%)"]
    M -- "常规追问" --> C
    R --> C{"5分钟内 & 同模型档位?"}
    C -- "是 (绝大多数)" --> HIT["命中前缀缓存 92.2% ~ 97.1%<br/>几乎零重复计费"]
    C -- "超5分钟 / 切档位" --> MISS["缓存重建 (43.9% / 34.9%)<br/>随后再次进入高命中区"]
    HIT --> OUT["懂全局 · 极省额度 · 秒级响应"]
```

</details>

<details>
<summary><b>⚖️ 点开看三方全景对比：本工作台 vs 官方 IDE vs 普通 AI 聊天软件</b></summary>

<br />

| 对比维度 | **DSH Antigravity Mode（本工作台）** | 官方 Antigravity 桌面端 IDE | 普通网页 / 桌面 AI 聊天软件 |
| :--- | :--- | :--- | :--- |
| **模型与能力** | **直连官方 Antigravity 通道**：支持 Gemini 最高思考档、Claude 系列与原生多智能体 | 支持官方模型，但锁在满屏代码框的笨重 IDE 里 | 多数仅限纯聊天，缺本地文件读写与多智能体 |
| **速度与硬盘占用** | **重启后百轮长对话 ~14ms 秒开**；数据库自动瘦身 **96%**（650MB → 24MB） | 聊久了内存飙升、渲染掉帧、切换转圈 | 网页加载慢，长对话滚动卡顿 |
| **文件误删兜底** | 电脑原文件手滑删了，也能从历史对话把**最终定稿救回来** | 依赖磁盘原文件，误删难从对话还原 | 仅存纯文字，无法与本地项目联动 |
| **多项目管理** | **嵌套文件夹 + 颜色标签 + 双层置顶**；A→B→C 动态中文标题；旧标题 `⌘K` 依然搜得到 | 以代码仓库为中心，缺日常多项目树状管理 | 扁平一条列表，聊多了一团乱麻 |
| **长对话定位** | **左侧悬浮进度刻度尺**（防误触缓动），几百轮滑一下预览并秒跳 | 只能手动滚轮翻找 | 只能手动滚轮翻找 |
| **多智能体协作** | **原生蜂群可视化看板**：一人带队多角色并行，分工进度透明 | 偏终端视图，普通人难看懂 | 不支持 |
| **语音与流控** | **断网可用本地离线语音**（零上传、空闲 0 内存）+ **思考中途随时插话/排队** | 无本地离线语音 | 多为在线付费或需上传云端，中途难纠偏 |
| **掌控与自由度** | **全站统一视觉规范，界面不割裂**，零依赖、不改 DSH 本体、源码透明可自进化 | 封闭黑盒，难按个人习惯改 | 封闭网页，样式和流程无法掌控 |

</details>

---

## 二、越用越快：百兆秒开与误删救回

很多 AI 工具用上两个月就开始卡顿、重启后点开旧对话要转半天圈、硬盘被悄悄吃掉几个 G。我们从存储底层重构了引擎：

<p align="center">
  <img src="./docs/assets/demo-storage-speed.svg" alt="存储瘦身96%与0.01秒秒开动态逻辑图" width="92%" />
</p>

<details>
<summary><b>🔧 开发者展开：为什么能压掉 96% 空间还不丢历史定稿？</b></summary>

- `payload-store.mjs` 将编辑工具原本整文件重复落库的快照转为精简 `unified patch`，把 `>1KB` 工具输出通过 Node 24 原生 `zlib.zstdCompressSync` 外置到 `chat_tool_payloads` 旁表，并为每会话每文件在 `chat_file_snapshots` 保留最后一份 zstd 压缩定稿（原文件误删也能一键救回）。
- `server.mjs` 提供 `/snapshot?tail=40` 尾部窗口分页、`turnOutline` 轻量目录与流式块级增量 `turn_update`，配合前端 O(1) `rAF` 修订号签名渲染，长对话不再全量重绘。
- 配套离线空间回收脚本 `scripts/compact-db.mjs`（带 5GB 磁盘余量保护与自动备份校验）及前端「设置 → 数据管理」一键压缩入口。

</details>

---

## 三、顺手到上瘾的交互：实机演示画廊

> 以下 **7 组均为实机录制交互演示动图**，点击下方折叠栏可查看高清原图与底层机制图。

### 1. 曜石黑 ↔ 冰霜白双主题 · 双层置顶 · 颜色标签
<p align="center">
  <img src="./docs/screenshots/demo-liquid-glass.gif" alt="主工作台黑/白双主题实机演示" width="92%" />
  <br /><sub><b>黑/白双色独立光学阶梯 · 滚动毛玻璃顶栏 · 像苹果原生软件一样干净克制</b></sub>
</p>

<details>
<summary><b>🖼️ 点开对比黑 / 白双主题高清原图</b></summary>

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

### 2. `⌘K` 2 毫秒全局搜 · 原地无跳动编辑 · 左侧进度刻度尺
<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/global-search.png"><img src="./docs/screenshots/demo-global-search.gif" alt="⌘K 全局毫秒级检索动图" width="100%" /></a>
      <br /><sub><b>⌘K 全局 2ms 检索</b>（正文、旧标题、活跃/归档全搜得到）</sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/inline-edit.png"><img src="./docs/screenshots/demo-inline-edit.gif" alt="原地无跳动编辑与极简图标动图" width="100%" /></a>
      <br /><sub><b>原地无跳动编辑</b>（锁宽右下锚定舒展 · 极简圆形图标）</sub>
    </td>
  </tr>
</table>

<p align="center">
  <a href="./docs/screenshots/turn-ruler.png">
    <img src="./docs/screenshots/demo-turn-ruler.gif" alt="左侧悬浮进度刻度尺实机动图" width="92%" />
  </a>
  <br /><sub><b>左侧悬浮进度刻度尺</b>（防误触慢启缓动，几百轮对话滑一下预览摘要并秒跳）</sub>
</p>

### 3. 一个人带一支 AI 团队：原生蜂群看板 & 产物流程图
<table>
  <tr>
    <td width="50%" align="center">
      <a href="./docs/screenshots/swarm-board.png"><img src="./docs/screenshots/demo-swarm.gif" alt="原生蜂群看板实机动图" width="100%" /></a>
      <br /><sub><b>原生蜂群可视化看板</b>（多角色并行分工与共享留言板）</sub>
    </td>
    <td width="50%" align="center">
      <a href="./docs/screenshots/artifacts-panel.png"><img src="./docs/screenshots/demo-artifacts.gif" alt="产物面板与 Mermaid 流程图实机动图" width="100%" /></a>
      <br /><sub><b>产物面板与流程图</b>（报告、表格、Mermaid 流程图左右对照）</sub>
    </td>
  </tr>
</table>

### 4. 新版设置面板（悬停看更新 · 一键瘦身 · 运行诊断）
<p align="center">
  <a href="./docs/screenshots/settings-version.png">
    <img src="./docs/screenshots/demo-diagnostics.gif" alt="新版设置面板：版本悬停更新卡片、数据管理与运行诊断" width="92%" />
  </a>
  <br /><sub><b>悬停顶部版本胶囊即显更新要点 · 一键压缩历史库 · 12 项运行诊断中心</b></sub>
</p>

<details>
<summary><b>🧠 点开看 3 张核心机制动态原理图（动态标题 / 多任务插话 / 离线语音）</b></summary>

<p align="center">
  <img src="./docs/assets/demo-title-and-mcp.svg" alt="动态中文标题演进与跨对话AI协作思维图" width="92%" />
  <br /><sub><b>A → B → C 跨任务动态中文标题 + 跨对话 AI 自主协作</b></sub>
</p>

<p align="center">
  <img src="./docs/assets/demo-multitask.svg" alt="多任务流控与四色状态灯动态演示" width="92%" />
  <br /><sub><b>多会话后台并发 · 思考中途随时插话 / 排队 · 四色状态灯</b></sub>
</p>

<p align="center">
  <img src="./docs/assets/demo-voice.svg" alt="本地离线语音与自动纠错动态演示" width="92%" />
  <br /><sub><b>100% 本地离线语音（SenseVoice INT8）· 自动去口语纠错 · 闲置 0 内存</b></sub>
</p>

</details>

---

## 四、巧思博物馆：50 个藏在细节里的好设计

> 按分类展开浏览全部 50 项功能细节，也可在 [在线展示馆](https://left-vassal.github.io/dsh-antigravity-mode/#museum) 按关键词检索与预览。

<details>
<summary><b>⚡ 抽屉 1 / 6 · 速度、成本与数据安全（7 个硬核巧思）</b> — <i>92.1% 缓存、密码与密钥防泄露保险箱、按项目隔离记忆、省 96% 空间、误删救回</i></summary>

| # | 功能细节 | 使用体验 |
| :-: | :--- | :--- |
| 01 | **6.20 亿实测 92.1% 缓存命中** | 同轮调工具缓存命中高达 **97.1%**，5 分钟内连续追问 **92.2%**，长任务极其省额度 |
| 02 | **密码与密钥防泄露保险箱** | 所有对话归档自动拦截 8 类常见密钥、Token 与恢复码锁进本地保险箱，聊天记录里不留明文 |
| 03 | **按项目隔离的跨对话记忆（< 1% 开销）** | 37.8% 提问自动带同项目相关历史片段（均仅 ~700 Tokens），支持层级底线卡片与跨部门契约自动注入，绝不串台 |
| 04 | **差异补丁 + zstd 瘦身 96%** | 650MB 重度数据库直接压至 24MB，用半年依然轻快不占盘 |
| 05 | **尾部窗口分页 0.01s 秒开** | 重启后点开上百轮超长对话 ~14ms 瞬开，往上翻再无感加载更早记录 |
| 06 | **误删原文件定稿一键救回** | 每个会话修改过的每个文件都会保留最后一份压缩定稿，电脑原文件手滑删了也能救回来 |
| 07 | **5GB 磁盘安全余量保护** | 压缩数据库前自动校验剩余空间与完整备份，绝不会因为磁盘满把聊天库写坏 |

</details>

<details>
<summary><b>🗂️ 抽屉 2 / 6 · 多项目与对话管理（12 个顺手巧思）</b> — <i>像素停车场、分层记忆卡片、7 色颜色条、悬停定位卡、双层置顶、错发转交</i></summary>

| # | 功能细节 | 使用体验 |
| :-: | :--- | :--- |
| 08 | **像素风信息停车场（与蜂群平级）** | 杂物与归档对话化身 5 级像素小车（跑车→巨型矿卡），4 档热度红温报警；60fps 动画（隐藏 0% CPU）支持「放行」与「液压砸扁回收」双闭环 |
| 09 | **只留 5% 精华 + 永远以最新规则为准的记忆卡片** | 提炼前先读现行规范，不让旧做法倒回来捣乱；支持查看、手动新增与勾选对话预览变更，子项目禁止改写上级底线 |
| 10 | **7 色会话颜色条 + 智能自动配色** | 左侧专属 7 色视觉条并支持按内容自动归类（超过 65% 主导主题才换色，临时跑题不乱跳色），顶栏一键按色过滤 |
| 11 | **液态玻璃悬停定位卡 + 可编辑主题** | 鼠标停在侧边栏标题上立刻按倒序浮出本会话做过的事与曾用标题，支持点击编辑标签或直达轮次 |
| 12 | **自动领域前缀（`前缀 - 内容`）** | 达到阈值自动提炼 `界面 -`、`性能 -` 等清晰前缀，侧边栏一眼扫清每条对话归属，大幅减轻记忆负担 |
| 13 | **全局 + 项目内双层置顶** | 最核心的对话钉在全局最顶，每个项目文件夹里也有独立置顶区，移动文件夹自动同步状态 |
| 14 | **错发对话识别与一键防污染转交** | 发错窗口时自动提醒，确认后一步把原文转交正确对话并裁掉当前错发轮次，彻底消除污染 |
| 15 | **A → B → C 动态中文标题** | 同一窗口从任务 A 聊到 B、C，标题会自动跟着演进，不再死守第一句话 |
| 16 | **旧标题记忆永久可搜** | 标题更新后，以前用过的所有旧标题都保留在检索索引里，`⌘K` 搜旧名字照样秒中 |
| 17 | **历史纯英文标题静默汉化** | 后台低优先级队列自动把老记录里的英文标题润色成顺口中文，不打扰前台使用 |
| 18 | **多层嵌套文件夹 + 拖拽搬家** | 像 Finder 一样建多级目录，拖走整个文件夹时里面的归档记录和项目记忆自动跟着搬家 |
| 19 | **`⌘K` 2 毫秒全文秒搜 + 项目中枢页** | 2ms 搜正文/旧标题/归档/时间范围；点开任意项目文件夹即可总览该项目置顶会话、规则、停车场热力与动态 |

</details>

<details>
<summary><b>✨ 抽屉 3 / 6 · 长对话与界面交互（15 个细节巧思）</b> — <i>自定义分区、一键上下文交接、排队原地改、双像素精灵、进度刻度尺</i></summary>

| # | 功能细节 | 使用体验 |
| :-: | :--- | :--- |
| 20 | **侧边栏自定义分区与空白新对话回收** | 像搭积木一样自由新建分区并拖拽整理对话；点开没发消息、没留草稿的空白对话自动回收，侧边栏永远干净利落 |
| 21 | **一键无感上下文交接（Context Handoff）** | 上下文逼近上限时以克制圆点与弹出卡片轻提示，一键把当前背景与写作风格无缝交接到新对话 |
| 22 | **排队消息原地修改防清空** | AI 流式输出刷新或中文输入法组词期间，双击修改排队中的消息可稳稳保活草稿与光标，绝不丢失刚敲的文字 |
| 23 | **顶栏双像素精灵（蜂群 × 停车场）** | 顶栏并列驻守复古像素小蜜蜂与像素小车，实时以配色与动画反馈多体协作或停车场热度 |
| 24 | **多会话并发 + 四色微光状态灯** | 侧边栏四色状态灯一眼分辨「运行中（呼吸蓝）/ 已完成（绿）/ 待审批（琥珀）/ 异常（红）」 |
| 25 | **防误触左侧进度刻度尺** | 几百轮长对话滑一下左侧边缘就能预览每轮摘要并秒跳；带慢启缓动延迟，正常移动鼠标绝不误弹出 |
| 26 | **原地无跳动编辑重发** | 点修改气泡时锁定原宽、右下锚定舒展，配全圆形 `×`/`↑` 极简图标，重发自动重灌上下文不失忆 |
| 27 | **思考中途随时插话 / 排队双按钮** | AI 思考时输入新话可随时插话纠偏或排队，旁边常驻独立停止按钮，掌控感拉满 |
| 28 | **每个对话独立草稿自动落盘** | 每个会话的草稿独立写入 SQLite，切窗、刷新、意外重启 100% 不丢、绝不串台 |
| 29 | **实时账号额度仪表盘** | 底栏直接查看主/轻模型剩余额度与精确重置倒计时，告别额度黑盒 |
| 30 | **上下文水位圆环与超限预警** | 输入框旁实时显示当前对话上下文占用比例，临近上限主动提醒交接，避免聊着聊着变笨 |
| 31 | **极简胶囊点阵思考深度滑块** | `Low / Med / High / Max` 一键点选，轻任务快答、复杂任务深思 |
| 32 | **交互式 Mermaid 流程图 + 宽表全屏** | 流程图支持真向量滚轮缩放、智能换行、拖拽边界与导出 SVG；5 列以上宽表格自适应列宽并支持 TSV 一键复制 |
| 33 | **长回复自动定位开头 + 原地可编辑代码块** | 首次查看长回复自动滚至该轮开头无需手动往回翻；代码块支持原地微调后直接复制 |
| 34 | **颜色编码文件卡片、图片灯箱与双套调光** | 拖入文件按类型分色徽章展示，图片点击进入缩放灯箱；曜石黑 ↔ 冰霜白双套独立调光，底层纯文本、前端富渲染；设置顶部 `v3.1.0` 胶囊悬停即显更新要点 |

</details>

<details>
<summary><b>🎙️ 抽屉 4 / 6 · 本地离线语音与输入（5 个实用巧思）</b> — <i>中英双语无限时长、断网可用、逐句去口语纠错、空闲 0 内存</i></summary>

| # | 功能细节 | 使用体验 |
| :-: | :--- | :--- |
| 35 | **100% 本地离线语音（SenseVoice）** | 按住说话直接转文字，断网可用、零云端上传、零语音 API 费用，专注中英双语混说识别，避免误判语种 |
| 36 | **无限时长无缝分段续录** | 突破单段时长限制，超长口述自动在后台平滑切片交接与重采样（含 DSH 主框架无缝滚动采集桥接），讲再久也不中断 |
| 37 | **边说边逐句 AI 去口语纠错** | 自动清理「呃、那个、就是」等口语停顿并修正同音错字，不阻塞发送，口述直接变书面指令 |
| 38 | **发送即切窗绝不串台残留** | 语音刚点发送立刻切去别的对话窗口，文字精准留在原会话，绝不残留或误发到新窗口 |
| 39 | **闲置 5 分钟自动退出（0 MB 常驻）** | 平时完全不占内存，按住说话才按需拉起，轻快无负担 |

</details>

<details>
<summary><b>🐝 抽屉 5 / 6 · 多智能体与跨对话协作（5 个提效巧思）</b> — <i>原生蜂群看板、AI 跨对话派活、并发批量加速 MCP</i></summary>

| # | 功能细节 | 使用体验 |
| :-: | :--- | :--- |
| 40 | **原生蜂群可视化看板** | 一人带一支 AI 团队并行查资料、改代码、做审计，右侧看板实时透明展示分工与共享留言板 |
| 41 | **跨对话协作 MCP（AI 帮你管对话）** | AI 能自主检索同项目历史对话、读取另一对话进展、给其他对话发消息派活、提炼记忆卡片、批量归档与置顶 |
| 42 | **并发加速 MCP（省轮次省额度）** | 一次工具调用并发读 12 个文件、并发搜 8 组关键词、一次提取目录符号大纲、多文件原子编辑+校验 |
| 43 | **右侧产物归集与分屏对照** | 自动收集生成的报告、流程图、图片、停车场全景与文件变更树，左边聊、右边直接审阅成果 |
| 44 | **定时任务与自动化** | 支持给工作台配置周期性自动执行任务，到点自动汇报结果 |

</details>

<details>
<summary><b>🛡️ 抽屉 6 / 6 · 无损架构与工程自检（6 个安心巧思）</b> — <i>不改 DSH 本体、零 npm 依赖、12 项自动体检、脱敏排障包</i></summary>

| # | 功能细节 | 使用体验 |
| :-: | :--- | :--- |
| 45 | **绝不修改 DSH 应用程序本体** | 仅增量挂载 `cordis.patch.yml`，安装前自动备份，DSH 升级不丢数据、卸载不删聊天库 |
| 46 | **零 `npm install` 零第三方依赖** | 自动复用 DSH 内置 Node 24 运行时，没有脆弱的 `node_modules` 依赖地狱 |
| 47 | **12 项全仓自动体检门禁** | `./manage.sh doctor --online` 一键核查语法、宿主契约、设计令牌、单会话体积预算与数据库健康 |
| 48 | **一键脱敏排障交接包** | 遇到异常自动打包结构化诊断上下文（自动屏蔽个人路径与敏感字段），直接发给 AI 秒定位 |
| 49 | **支持脱离 DSH 独立运行** | 执行 `./manage.sh standalone`，即使不开 DSH 也能直接在浏览器里秒开完整工作台 |
| 50 | **100% 源码透明可自我进化** | 框架和规范全部打好，哪里不合你心意，直接让工作台里的 AI 按你的习惯继续改 |

</details>

---

## 五、开发试错与避坑记：我们踩过的坑与主动放弃的方案

做工具最容易走弯路的地方，往往不是「写不出来」，而是做了不少看起来炫酷、天天用却添乱的设计。我们专门单开了一份 **[开发试错与避坑笔记（LESSONS_LEARNED.md）](./LESSONS_LEARNED.md)**，把开发时踩过的坑、修好的问题和亲手砍掉的功能原原本本摊出来，给拿到开源版本的你省时间、指方向：

<p align="center">
  <img src="./docs/assets/lessons-roadmap.svg" alt="开发试错与避坑全景图：主动砍掉的4件事、修好的6个深坑与给二开者的4条路" width="98%" />
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <b>✂️ 我们做过、用过、最后果断砍掉的</b>
      <ul>
        <li><b>砍掉 3D/4D 立体交互舞台</b>：演示很酷，日常干活容易看晕还费电，最终整块删除，回归 3 秒看懂的经典平面流程图。</li>
        <li><b>砍掉果冻晃动与彩虹光圈</b>：看 10 秒惊艳、用 8 小时眼累，全部拿掉，只留安静克制的毛玻璃。</li>
        <li><b>砍掉每条消息下的追踪按钮与固定栏目模板</b>：去掉满屏多余按钮和机械腔，让 AI 自然说人话。</li>
        <li><b>放弃纯代码画车 + 弹窗切场</b>：换装四方向 AI 像素车队与原地 60 帧实景行车，回收改后台静默执行不再弹窗打断。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <b>🛠️ 踩过的大坑与实测好用的解法</b>
      <ul>
        <li><b>工具吐出几万字撑爆上下文</b>：超长输出自动落盘临时文件，只给模型留精简首尾预览（<code>mcp-scratch.mjs</code>）。</li>
        <li><b>跨对话记忆太勤快反而吵</b>：收紧历史触发门槛，把普通聊天与整理工具彻底隔离，互不串台。</li>
        <li><b>玻璃渲染闪烁 + 光标切窗跳回开头</b>：隔离动画与玻璃层、锁定 SVG 箭头绝对像素，统一守护焦点/语音光标。</li>
        <li><b>换台电脑开箱防踩坑</b>：路径全动态探测、可选扩展未装自动隐藏、8 组隔离测试 + 全新空机冷启动验证。</li>
      </ul>
    </td>
  </tr>
</table>

> 想看完整的前因后果、具体解法，以及给二次开发者的 4 个魔改方向，直接阅读 **[开发试错与避坑笔记（LESSONS_LEARNED.md）](./LESSONS_LEARNED.md)**。

---

## 六、系统架构与 v3.1.0 重大更新速览

<details>
<summary><b>📐 点开查看无侵入三层架构图与代码目录结构</b></summary>

<div align="center">
  <br />
  <img src="./docs/assets/architecture.svg" alt="系统架构图" width="96%" />
</div>

```text
dsh-antigravity-mode/
├── install.sh                    # 安装入口（自动备份、零依赖）
├── manage.sh                     # 统一管理（status / doctor / repair / update / standalone / uninstall）
├── config.mjs                    # 跨机路径探测与唯一版本转发
├── server.mjs                    # 本地 HTTP + SSE + SQLite(FTS5) + 安全保险箱 + 停车场服务端
├── memory-runtime.mjs            # 分层项目记忆卡片与以最新规则为准的提炼引擎
├── payload-store.mjs             # 差异补丁瘦身与 zstd 定稿快照存储
├── title-runtime.mjs             # 智能中文动态标题与跨任务演进引擎
├── acp.mjs                       # Antigravity ACP 协议客户端
├── errors.mjs                    # 错误码与一键脱敏排障交接日志
├── workbench-chats-mcp.mjs       # 跨对话管理、错发转交与记忆整理 MCP 服务
├── workbench-fast-mcp.mjs        # 并发批量读写与搜索加速 MCP 服务
├── harness-plugin/               # DSH 宿主服务端与前端注入插件
├── scripts/                      # cordis.patch.yml 安全写入、12 项 doctor 体检、compact-db 瘦身、全套测试
├── speech/                       # 本地离线语音引擎（中英双语无限分段续录）
├── swarm/                        # 原生蜂群只读解析引擎
├── gemini-bridge-runtime.mjs     # 官方 Gemini 桌面端直连桥（可选扩展，未装自动隐藏）
├── mcp-scratch.mjs               # 超长工具输出自动落盘与首尾精简预览
├── child-thread-runtime.mjs      # 自规划子对话与阶段检查点运行时
├── web/                          # 统一设计系统、四方向 AI 像素停车场（parking-view.js & web/parking/）
├── docs/                         # 互动展示页、像素停车场视觉大片、矢量动图与实机录屏动图
├── LESSONS_LEARNED.md            # 开发试错与避坑笔记（踩坑、解法与砍掉的方案）
├── CHANGELOG.md                  # 完整版本更新日志
└── LICENSE                       # GNU GPL v3.0
```

</details>

> [!NOTE]
> **`v3.1.0` 重大更新速览**（完整记录见 [CHANGELOG.md](./CHANGELOG.md)）
> - **像素停车场全景实景升级**：换装四方向 AI 像素车队与 10 车位双出口场景，抬杆放行、错峰车队驶离、原地液压砸扁都在 60 帧实景里丝滑完成；回收改后台静默执行不弹窗打断，卡片直接给出放行/回收/复核建议。
> - **侧边栏自定义分区 + 空白新对话自动回收**：支持自由新建分组与拖拽整理，点开未发消息的空白对话自动收走不留垃圾。
> - **官方 Gemini 桌面端直连桥（可选）+ 更省额度**：装有本地桥接即可直连 Gemini 桌面端并查看实时额度（未装自动隐藏）；超长工具输出自动落盘只留首尾摘要，每轮自动提醒资源水位。
> - **果断做减法 + 跨机开箱加固**：砍掉易眩晕的 3D/4D 舞台回归清晰平面流程图，根治玻璃闪烁与光标乱跳，新增 [试错与避坑笔记](./LESSONS_LEARNED.md)，并通过 8 组自动化测试与全新空机冷启动验证。

---

## 七、3 行命令零依赖安装

### 前置条件
1. 已安装 **DeepSeek Harness** 并至少启动过一次。
2. 已安装 **Antigravity CLI (`agy`)** 并完成登录：
   ```bash
   agy --version
   agy acp --login
   ```

### 一键安装
打开 macOS「终端」，依次执行：

```bash
git clone https://github.com/Left-vassal/dsh-antigravity-mode.git ~/Tools/dsh-antigravity-mode
cd ~/Tools/dsh-antigravity-mode
./install.sh
```

完成后完全退出（`⌘Q`）并重新打开 DeepSeek Harness，左下角即可看到「Antigravity 模式」切换入口。

<details>
<summary><b>🛠️ 日常管理命令与常见问题（点开查看）</b></summary>

| 操作 | 命令 |
| :--- | :--- |
| 查看挂载与环境状态 | `./manage.sh status` |
| 运行 12 项完整环境体检 | `./manage.sh doctor --online` |
| DSH 更新后重新挂载修复 | `./manage.sh repair` |
| 拉取最新版本并校验挂载 | `./manage.sh update` |
| 不依赖 DSH，在浏览器独立打开 | `./manage.sh standalone` |
| 安全卸载（保留本地聊天记录） | `./manage.sh uninstall` |

- **DSH 更新后左下角入口消失？** 执行 `./manage.sh repair` 并重启 DSH 即可秒恢复。
- **提示找不到 `agy` 或认证失效？** 自动探测常见路径（也可用 `WORKBENCH_AGY_BIN` 指定）；过期时运行 `agy acp --login`。
- **离线语音默认关闭**：不占任何磁盘与内存，在「设置 → 语音」主动开启后才会按需下载约 200MB 离线模型（自动优先国内源）。
- **本地数据位置**：所有记录仅存于 `~/Library/Application Support/AI Workbench/history.sqlite`，卸载插件不会删除任何历史记录。

</details>

---

## 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源。如果这 50 项细节里有戳中你的地方，欢迎点个 **Star ⭐** 或提 Issue 一起打磨。

---

<sub>
<b>相关关键词：</b>
#Antigravity #Antigravity桌面端替代 #Antigravity客户端 #AntigravityCLI #agy #DeepSeekHarness #DSH插件 #DSH扩展 #像素停车场 #PixelParking #信息整理 #知识蒸馏 #安全保险箱 #自定义分区 #Gemini桌面端 #AI工作台 #AI桌面客户端 #macOS效率工具 #Mac开源工具 #本地离线语音 #SenseVoice #AI语音纠错 #多Agent协作 #AgentSwarm #蜂群看板 #MCP工具箱 #Mermaid流程图 #LocalFirst #VibeCoding
</sub>
