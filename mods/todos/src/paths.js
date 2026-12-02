// Herdr mod 的资源路径前缀：`<appHome>/mods/<name>/...`。
// 全项目唯一的字面量来源——Herdr 的 mod.clone 与 install.sh --name 都靠改写
// 这段 `mods/todos/` 前缀来支持改名安装，所以它必须保持完整字面量。

export const MOD_PREFIX = "mods/todos/";
