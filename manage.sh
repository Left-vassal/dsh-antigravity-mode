#!/bin/sh
# DSH Antigravity Mode (macOS) - Unified Management Script
# Usage: ./manage.sh [install|status|doctor|repair|update|standalone|uninstall]
set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
HOST_ENTRY="$ROOT_DIR/harness-plugin/host.mjs"
PATCH_SCRIPT="$ROOT_DIR/scripts/patch-cordis.mjs"
DOCTOR_SCRIPT="$ROOT_DIR/scripts/doctor.mjs"
DSH_APP="/Applications/DeepSeek Harness.app"
DATA_DIR="$HOME/Library/Application Support/AI Workbench"

resolve_node() {
  for cand in \
    "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" \
    "$HOME"/.dsh/dsh-runtimes/*/dependencies/node/bin/node \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node"
  do
    if [ -x "$cand" ]; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  return 1
}

resolve_agy() {
  if [ -n "${WORKBENCH_AGY_BIN:-}" ] && [ -x "${WORKBENCH_AGY_BIN:-}" ]; then
    printf '%s\n' "$WORKBENCH_AGY_BIN"
    return 0
  fi
  for cand in \
    "$HOME/.local/bin/agy" \
    "/opt/homebrew/bin/agy" \
    "/usr/local/bin/agy" \
    "$HOME/Tools/antigravity-cli/bin/agy"
  do
    if [ -x "$cand" ]; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  if command -v agy >/dev/null 2>&1; then
    command -v agy
    return 0
  fi
  return 1
}

check_macos() {
  if [ "$(uname -s)" != "Darwin" ]; then
    echo "错误：当前仅支持 macOS（苹果笔记本）。" >&2
    exit 1
  fi
}

cmd_install() {
  check_macos
  echo "=== DSH Antigravity Mode 安装向导 (macOS) ==="
  echo "安装目录: $ROOT_DIR"

  if [ ! -d "$DSH_APP" ]; then
    echo "[WARN] 未在 $DSH_APP 检测到 DeepSeek Harness，请先安装 DeepSeek Harness 桌面端。"
  else
    echo "[OK] 已检测到 DeepSeek Harness: $DSH_APP"
  fi

  NODE_BIN="$(resolve_node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "[FAIL] 未找到 Node.js 运行时（请先启动一次 DeepSeek Harness 或安装 Node.js 22+）。" >&2
    exit 1
  fi
  echo "[OK] 使用 Node 运行时: $NODE_BIN"

  AGY_PATH="$(resolve_agy || true)"
  if [ -z "$AGY_PATH" ]; then
    echo "[WARN] 未检测到 Antigravity CLI (agy)。"
    echo "       请先安装 agy 并运行 'agy acp --login' 完成账号登录，否则工作台无法连接模型。"
  else
    echo "[OK] 已检测到 agy CLI: $AGY_PATH"
  fi

  "$NODE_BIN" "$PATCH_SCRIPT" --install "$HOST_ENTRY"

  echo ""
  echo "=== 运行体检验证 ==="
  "$NODE_BIN" "$DOCTOR_SCRIPT" || true

  echo ""
  echo "安装完成！请完全退出并重新打开 DeepSeek Harness，左下角即可看到「Antigravity 模式」切换按钮。"
  echo "日常维护：./manage.sh status | doctor | repair | update | uninstall"
}

cmd_status() {
  check_macos
  NODE_BIN="$(resolve_node || true)"
  echo "安装目录: $ROOT_DIR"
  echo "数据目录: $DATA_DIR"
  echo "Node 路径: ${NODE_BIN:-未找到}"
  echo "agy 路径: $(resolve_agy || echo '未找到')"
  if [ -n "$NODE_BIN" ]; then
    echo "挂载状态:"
    "$NODE_BIN" "$PATCH_SCRIPT" --status || echo "未挂载"
  fi
}

cmd_doctor() {
  check_macos
  NODE_BIN="$(resolve_node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "错误：未找到 Node.js 运行时。" >&2
    exit 1
  fi
  shift || true
  exec "$NODE_BIN" "$DOCTOR_SCRIPT" "$@"
}

cmd_repair() {
  check_macos
  NODE_BIN="$(resolve_node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "错误：未找到 Node.js 运行时。" >&2
    exit 1
  fi
  echo "=== 正在修复 DSH 插件挂载 ==="
  "$NODE_BIN" "$PATCH_SCRIPT" --install "$HOST_ENTRY"
  "$NODE_BIN" "$DOCTOR_SCRIPT" || true
  echo "修复完成，请重启 DeepSeek Harness。"
}

cmd_update() {
  check_macos
  if [ ! -d "$ROOT_DIR/.git" ]; then
    echo "错误：当前目录不是 Git 仓库，请手动下载最新版本。" >&2
    exit 1
  fi
  echo "=== 正在拉取最新代码 ==="
  git -C "$ROOT_DIR" pull --ff-only
  cmd_repair
}

cmd_standalone() {
  check_macos
  NODE_BIN="$(resolve_node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "错误：未找到 Node.js 运行时。" >&2
    exit 1
  fi
  echo "正在启动独立浏览器模式（复制下方 url 在浏览器打开即可，Ctrl+C 退出）："
  exec "$NODE_BIN" "$ROOT_DIR/server.mjs"
}

cmd_uninstall() {
  check_macos
  NODE_BIN="$(resolve_node || true)"
  if [ -z "$NODE_BIN" ]; then
    echo "错误：未找到 Node.js 运行时，无法安全编辑 cordis.patch.yml。" >&2
    exit 1
  fi
  echo "=== 正在从 DeepSeek Harness 卸载 Antigravity 模式 ==="
  "$NODE_BIN" "$PATCH_SCRIPT" --uninstall
  echo ""
  echo "卸载完成！请重启 DeepSeek Harness。"
  echo "说明：你的历史对话与工作区数据已完整保留在："
  echo "      $DATA_DIR"
  echo "      如需彻底清除本地历史数据，请手动删除上述目录。"
}

ACTION="${1:-help}"
case "$ACTION" in
  install) cmd_install ;;
  status) cmd_status ;;
  doctor) cmd_doctor "$@" ;;
  repair) cmd_repair ;;
  update) cmd_update ;;
  standalone) cmd_standalone ;;
  uninstall) cmd_uninstall ;;
  *)
    cat <<'EOF'
DSH Antigravity Mode 管理脚本 (macOS)

用法:
  ./manage.sh install                 安装并挂载到 DeepSeek Harness
  ./manage.sh status                  查看当前挂载与环境状态
  ./manage.sh doctor [--online]       运行只读环境体检
  ./manage.sh repair                  DSH 更新后一键重新挂载修复
  ./manage.sh update                  拉取最新版本并验证挂载
  ./manage.sh standalone              独立模式启动（直接在浏览器打开）
  ./manage.sh uninstall               从 DSH 安全卸载（保留本地聊天记录）
EOF
    ;;
esac
