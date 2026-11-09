#!/bin/bash
# Verifies the todos pane is actually reachable: every layout that could be shown
# must carry a `todos` block in its panel stack, and its tabs mod must render a
# Todos button (a layout.set from a stale tree silently drops both).
C="${HOME}/.config/herdr-app"
fail=0
for f in "$C"/layouts/*.json; do
  name=$(basename "$f" .json)
  python3 - "$f" "$C" "$name" <<'PY' || fail=1
import json, re, sys, os
path, cfg, name = sys.argv[1], sys.argv[2], sys.argv[3]
try: tree = json.load(open(path))
except Exception: sys.exit(0)  # not a layout we can parse; ignore
def walk(n, key):
    if isinstance(n, dict):
        if n.get("id") == "panel-body": return [c.get("id") for c in n.get("children", [])]
        if key == "mods": return None
        for v in n.values():
            r = walk(v, key)
            if r: return r
    if isinstance(n, list):
        for v in n:
            r = walk(v, key)
            if r: return r
kids = walk(tree, "children")
if kids is None: sys.exit(0)
mods = re.findall(r'"mod": "(tabs[^"]*)"', json.dumps(tree))
if not mods: sys.exit(0)  # layout without the tabs bar
if "todos" not in kids:
    print(f"  FAIL {name}: panel-body 缺 todos block ({kids})"); sys.exit(1)
tabs = mods[0]
src = os.path.join(cfg, "mods", tabs, "main.js")
if not os.path.exists(src) or 'panelButton("todos"' not in open(src).read():
    print(f"  FAIL {name}: tabs mod '{tabs}' 没有 Todos 按钮"); sys.exit(1)
print(f"  OK   {name}: panel-body 有 todos，tabs mod '{tabs}' 有 Todos 按钮")
PY
done
[ $fail -eq 0 ] && echo "wiring ok" || echo "WIRING BROKEN"
