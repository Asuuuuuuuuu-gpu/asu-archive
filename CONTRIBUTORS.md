# 贡献者

## 项目与内容

**Asu**（GitHub: [@asuuuuuuuuu-gpu](https://github.com/asuuuuuuuuu-gpu)）

- 发起并维护本项目
- 角色设定、图片素材、文案与许可条款
- 版式方向与全部视觉反馈

## 特别鸣谢

**DeepSeek Flash**（模型 `deepseek-flash`，经 DeepSeek Harness 驱动）

- 页面结构、样式与交互实现：主视觉、双人索引与展开面板、画廊、灯箱、主题切换
- 数据驱动重构：全站内容收敛到 `assets/js/data.js`，页面只负责渲染
- 画廊的文件夹驱动方案：`tools/scan-gallery.mjs` 扫描 `assets/img/gallery/` 生成清单
- 可视化编辑器：`tools/editor.html` + `tools/cms.mjs`（零依赖，`edit.bat` 启动）
- 回归验证脚本：`tools/verify.mjs`、`tools/shot.mjs`、`tools/verify-demo.mjs`
- 本项目的 bug 排查与修复

**GPT6.3Astra**

- 首页与角色档案页的视觉设计、交互动效和响应式布局优化
- 「极限」主题的斜切版式、仪表盘转场与飞鸟轨迹
- 修复角色预览、插画轮播和主题切换中的显示问题，补充浏览器回归测试

## 素材说明

站内图像来自 Asu 的设定图集，以 CC-BY-NC-SA 4.0 方式分享。
具体使用条款见站点首页「关于」区块。
