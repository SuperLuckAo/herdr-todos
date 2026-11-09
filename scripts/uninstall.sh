#!/bin/bash
# 卸载 todos 插件：只移除 mods 目录里的软链/副本，不碰任何项目的 .herdr 数据。
set -euo pipefail

NAME="todos"
DIR="${HOME}/.config/herdr-app/mods"
CLI="no"
CLI_DIR="${HOME}/.local/bin"

usage() {
  cat <<'EOF'
用法: ./scripts/uninstall.sh [选项]

  --name NAME   mod 目录名（默认 todos）
  --dir DIR     mods 目录（默认 ~/.config/herdr-app/mods）
  --cli         同时移除 ~/.local/bin/todo 软链
  -h, --help    显示本帮助
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME="${2:?--name 需要值}"; shift 2 ;;
    --dir) DIR="${2:?--dir 需要值}"; shift 2 ;;
    --cli) CLI="yes"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数：$1" >&2; usage >&2; exit 2 ;;
  esac
done

TARGET="$DIR/$NAME"
if [ -e "$TARGET" ] || [ -L "$TARGET" ]; then
  if [ -f "$TARGET/mod.json" ] || [ -L "$TARGET" ]; then
    rm -rf "$TARGET"
    echo "已移除：$TARGET"
  else
    echo "不像 todos 插件（没有 mod.json）：$TARGET" >&2
    exit 1
  fi
else
  echo "没有安装：$TARGET"
fi

if [ "$CLI" = "yes" ] && [ -L "$CLI_DIR/todo" ]; then
  rm -f "$CLI_DIR/todo"
  echo "已移除 CLI 软链：$CLI_DIR/todo"
fi

echo "项目里的 .herdr/todos.json / archive.json 没有改动（数据是用户的）。"
