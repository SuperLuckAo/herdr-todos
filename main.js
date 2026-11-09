// Herdr mod 入口。mod.json 没有 main 字段，加载器只从 mod 根读 `main.js`，
// 所以这里保持一层薄转发；视图、数据流在 src/main.js。

export { default } from "./src/main.js";
