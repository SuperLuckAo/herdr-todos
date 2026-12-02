"""Herdr todos CLI（`todo`）：每个项目的 `.herdr/todos.json` 的命令行接口。

模块分布与面板侧 `mods/todos/src/store/` 一一对应：schema / doc / query / paths / identity / io，
加上只属于 CLI 的 render、templates、commands 与 argparse 入口 cli。
两套实现必须序列化出逐字节相同的文档（`scripts/check-parity`）。
"""
