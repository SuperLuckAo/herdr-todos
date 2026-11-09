#!/bin/bash
# 本地安装 todos 插件（Herdr mod）。默认软链（开发用）：本仓库即 mod 目录，
# 改代码后 Herdr 热重载。--copy 用于把一份快照装给别人/别的机器。
#
# 不碰任何用户数据：待办在 <项目>/.herdr/todos.json + archive.json，
# 面板偏好在该机器的 localStorage 里；升级只替换 mod 目录本身。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAME="todos"
MODE="copy"
DIR="${HOME}/.config/herdr-app/mods"
CLI_DIR="${HOME}/.local/bin"
CLI="no"
FORCE="no"

usage() {
  cat <<'EOF'
用法: ./scripts/install.sh [选项]

  --name NAME   mod 目录名（默认 todos；非 todos 时会改写代码里的 mods/todos/ 资源前缀）
  --copy        复制一份安装（默认；Herdr 不跟随软链加载 svg 资源）
  --link        改为软链本仓库（改代码即热重载，但当前 Herdr 版本下 svg 图标不显示）
  --dir DIR     mods 目录（默认 ~/.config/herdr-app/mods）
  --cli         同时把 bin/todo 软链到 ~/.local/bin（可用 --cli-dir 覆盖）
  --cli-dir D   CLI 安装目录（默认 ~/.local/bin）
  --force       目标已存在时覆盖（只覆盖 mod 目录，不碰项目里的 .herdr 数据）
  -h, --help    显示本帮助
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME="${2:?--name 需要值}"; shift 2 ;;
    --copy) MODE="copy"; shift ;;
    --link) MODE="link"; shift ;;
    --dir) DIR="${2:?--dir 需要值}"; shift 2 ;;
    --cli) CLI="yes"; shift ;;
    --cli-dir) CLI_DIR="${2:?--cli-dir 需要值}"; CLI="yes"; shift 2 ;;
    --force) FORCE="yes"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数：$1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$NAME" in
  *[!A-Za-z0-9_-]*|"") echo "--name 只能是字母/数字/_/-：$NAME" >&2; exit 2 ;;
esac

TARGET="$DIR/$NAME"
REPO_REAL="$(cd "$HERE/.." && pwd -P)"
INSTALLED="no"

if [ -e "$TARGET" ] || [ -L "$TARGET" ]; then
  # A link to this repo is already the requested state only in link mode; a copy
  # install has to replace it, or the window keeps loading the symlinked folder
  # (whose svg assets Herdr cannot read).
  if [ "$MODE" = "link" ] && [ -L "$TARGET" ] && [ "$(cd "$TARGET" && pwd -P)" = "$REPO_REAL" ]; then
    echo "已安装（软链指向本仓库）：$TARGET"
    INSTALLED="yes"
  elif [ "$FORCE" = "yes" ]; then
    echo "覆盖已有目标：$TARGET"
    rm -rf "$TARGET"
  else
    echo "目标已存在：$TARGET" >&2
    echo "如果是旧版本，用 --force 覆盖（只替换 mod 目录，不动 .herdr 数据）" >&2
    exit 1
  fi
fi

if [ "$INSTALLED" = "no" ]; then
  mkdir -p "$DIR"
  if [ "$MODE" = "link" ] && [ "$NAME" = "todos" ]; then
    ln -s "$REPO_REAL" "$TARGET"
    echo "已软链：$TARGET -> $REPO_REAL"
  else
    mkdir -p "$TARGET"
    # 只复制运行需要的文件（不含 .git / .herdr 本地待办 / 生成类型文件）
    (cd "$REPO_REAL" && rsync -a \
      --exclude '.git' --exclude '.herdr' --exclude '.github' --exclude 'gpui-kit.d.ts' \
      --exclude 'cli' --exclude 'tests' --exclude 'scripts' --exclude '.DS_Store' ./ "$TARGET"/)
    if [ "$NAME" != "todos" ]; then
      # 资源路径是字面量 `mods/todos/...`（Herdr 的 mod.clone 也是这么改的）
      find "$TARGET" -type f \( -name '*.js' -o -name '*.md' \) | while read -r file; do
        sed -i.bak "s#mods/todos/#mods/$NAME/#g" "$file" && rm -f "$file.bak"
      done
    fi
    echo "已复制：$TARGET"
  fi
fi

if [ "$CLI" = "yes" ]; then
  mkdir -p "$CLI_DIR"
  if [ -e "$CLI_DIR/todo" ] && [ ! -L "$CLI_DIR/todo" ]; then
    echo "跳过 CLI：$CLI_DIR/todo 已存在且不是软链（请自行处理）" >&2
  else
    ln -sfn "$REPO_REAL/bin/todo" "$CLI_DIR/todo"
    echo "已软链 CLI：$CLI_DIR/todo"
  fi
fi

echo
echo "下一步："
echo "  1) herdr-app check '$TARGET'        # 渲染自检"
echo "  2) 在 Herdr.app 打开 Todos 面板（⌘⇧T），或把面板加进 layout"
echo "  3) 到项目里执行：todo init && todo agents --write"
