# Antigravity Workbench (`dsh-antigravity-mode-local`)

本仓库是挂载在 DeepSeek Harness 桌面端中的 **Antigravity 模式** 工作台实现。

## 1. 统一设计系统与全模块同源治理契约（必守）

本项目采用类似**日本数字厅设计系统（DADS）的三层统一治理架构**——「一处定义、全局共享、自动门禁」，严禁任何模块各写一套局部样式或硬编码版本号：

1. **Tier 1 & Tier 2 设计令牌唯一中心（`web/tokens.css`）**：
   - 所有圆角同心几何（`--ag-r-*`）、三条标准动效曲线（`--ag-ease-spring` / `--ag-ease-wake` / `--ag-ease-press`）、层级注册表（`--ui-z-*`）、纯白/纯黑双主题语义色（`body` 与 `body[data-ds-dark-theme]`，严禁误写 `[data-theme="dark"]`）以及组件契约变量（`--ui-badge-*`、`--ui-kbd-*`、`--ui-btn-*`、`--ui-border-hairline`）均在 `web/tokens.css` 统一维护。
   - `web/ui.css` 中引用的任何无回退 `var(--*)` 必须在 `tokens.css`（或组件局部变量）中有明确定义，严禁出现幽灵变量，严禁在文件末尾堆叠 `!important` 暴力覆写块（`doctor.mjs` 设有 `<= 20` 上限门禁）。
2. **Tier 3 前端共享原语组件库（`web/ui-kit.js`）**：
   - 跨模块复用的 DOM 构建（`domEl`、`svgEl`）、无边框胶囊小标签（`uiBadge` / `.ui-badge`）、标准按钮（`uiButton` / `.pill-btn`）、悬浮说明气泡（`uiInfoHint`）统一从 `./ui-kit.js` 导入，严禁在各业务模块重复造轮子或手写不一致的局部胶囊样式。
   - **安全铁律**：`web/*.js` 严禁使用任何 HTML 字符串拼接属性，100% 采用原生 DOM API。
3. **ES 模块规范导入与静态资源表同步**：
   - `web/*.js` 与 `web/index.html` 的本地引用严禁附加不一致的 `?v=...` 查询参数（会导致浏览器把同一文件实例化两遍并引发缓存分裂）；缓存一致性统一由 `server.mjs` 的 `Cache-Control: no-store, no-cache, must-revalidate` 保证。
   - 新增任何前端静态文件时，必须同步注册到 `server.mjs` 的 `assets` 映射表及 `scripts/doctor.mjs` 的 `filesToCheck`。
4. **全局唯一版本源（`web/version.js` → `config.mjs`）**：
   - 版本号与更新说明唯一维护在 `web/version.js`（导出 `WORKBENCH_VERSION` 与 `WORKBENCH_RELEASE`），由 `config.mjs` 转发给 `acp.mjs`、`workbench-chats-mcp.mjs`、`workbench-fast-mcp.mjs`，并与 `harness-plugin/package.json` 保持完全一致。

## 2. 故障排查与完工门禁

当出现模式消失、DeepSeek Harness 更新不兼容、按键/剪贴板异常或每次修改收尾时：

1. **先看最近错误交接包**：`~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md`（及同目录 `incidents.jsonl`、`crashes/`）
2. **阅读完整维护手册**：[RECOVERY_AND_MAINTENANCE.md](./RECOVERY_AND_MAINTENANCE.md)
3. **每阶段增量体检门禁（严禁攒到最后只跑一次）**：
   - **门禁机制**：`scripts/doctor.mjs` 采用**「全仓目录自动递归遍历 + 显式忽略目录（`IGNORED_DIRS`）+ 显式历史备份白名单（`HISTORICAL_SNAPSHOT_ALLOWLIST`）」**，自动区分运行时文件、文档与历史快照（如 `harness-plugin/desktop-before-mode.yml`），严禁用固定文件清单推导「全仓清零」结论。
   - **开发流程**：大改动动手前先确认快照/Git 基线；**每完成一个子阶段立即运行一次 `doctor.mjs`**；涉及 UI/静态资源变更时，必须验证核心路由 HTTP 200 与关键 DOM 选择器对齐后才可宣告完工：
   ```bash
   "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" ./scripts/doctor.mjs
   ```
   （如需一并在线探测账号与模型列表，附加 `--online` 参数。）
4. **关键安全红线**：
   - 禁止修改 `/Applications/DeepSeek Harness.app` 内部文件；
   - 禁止删除 `~/Library/Application Support/AI Workbench/history.sqlite`；
   - 自动化测试必须使用隔离的 `WORKBENCH_DATA=<tmpDir>`，避免误杀宿主的活跃 `server.mjs` / `agy` 进程。
