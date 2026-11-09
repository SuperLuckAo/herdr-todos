# Changelog

## 0.3.0 — 目录重构（无行为变更）

标准化项目结构，数据格式、CLI 语义与面板行为保持不变。

- 面板侧拆成四层：`src/main.js`（视图/数据流）、`src/store/`（schema、doc、paths、
  query、archive、io）、`src/ui/`（theme、primitives、chrome、filters、list、detail、shell）、
  `src/send/`（prefs、compose、dialog）；根 `main.js` 只剩一层转发给 `src/main.js`。
- `mods/todos/` 资源前缀收敛到 `src/paths.js` 的 `MOD_PREFIX` 唯一常量。
- CLI 从 1379 行单文件拆成 `cli/todo/` 包（errors、schema、doc、query、paths、identity、
  io、render、templates、commands、cli），`bin/todo` 变成只做路径解析的启动器。
- 资产归 `assets/`、文档归 `docs/`、自检与安装脚本归 `scripts/`、测试 fixture 归 `tests/`。
- 新增 `npm run check` 聚合门禁、`node --test` 单测、GitHub Actions CI、LICENSE、CHANGELOG。
- 安装：`./scripts/install.sh`、`./scripts/uninstall.sh`（旧路径已废弃）。

## 0.2.0

- 归档独立成 `.herdr/archive.json`；插件化：`mod.json` + 数据层/渲染层分离。
