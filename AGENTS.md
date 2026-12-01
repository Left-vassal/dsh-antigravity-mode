# DSH Antigravity Mode (`dsh-antigravity-mode-local`)

本仓库是挂载在 DeepSeek Harness（macOS 桌面端）中的 **Antigravity 模式** 工作台实现。

当出现模式消失、DeepSeek Harness 更新不兼容、按键/剪贴板异常或无法连接模型时：

1. **先看最近错误交接包**：`~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md`（及同目录 `incidents.jsonl`、`crashes/`）
2. **再阅读完整维护手册**：[RECOVERY_AND_MAINTENANCE.md](./RECOVERY_AND_MAINTENANCE.md)
3. **运行一键体检或修复**：
   ```bash
   ./manage.sh doctor --online
   ./manage.sh repair
   ```
4. **关键安全红线**：
   - 禁止修改 `/Applications/DeepSeek Harness.app` 内部文件；
   - 禁止删除 `~/Library/Application Support/AI Workbench/history.sqlite`；
   - 自动化测试必须使用隔离的 `WORKBENCH_DATA=<tmpDir>`，避免误杀宿主的活跃 `server.mjs` / `agy` 进程。
