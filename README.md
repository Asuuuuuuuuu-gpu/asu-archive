<h1 align="center">
  <img src="assets/favicon.svg" width="34" alt=""> A_SU &amp; PUGUA ARCHIVE
</h1>

<p align="center">白狼阿苏和仙狐蒲瓜的双人设定档案。<br>「……还是狐仙来着？」—— 蒲瓜</p>

<p align="center">
  <a href="https://asu.pugua.net/"><strong>进入档案站 ↗</strong></a>
  &nbsp; · &nbsp; <a href="https://asu.pugua.net/#together">双人图集</a>
  &nbsp; · &nbsp; <a href="https://asu.pugua.net/#about">图像使用说明</a>
  &nbsp; · &nbsp; <a href="CONTRIBUTORS.md">贡献者</a>
</p>

<a href="https://asu.pugua.net/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/preview/night.webp">
    <img src="docs/preview/day.webp" width="100%" alt="阿苏和蒲瓜在海滩撑着伞，首页下方是两人的档案入口">
  </picture>
</a>

喜欢这张海滩插画？打开[双人图集](https://asu.pugua.net/#together)，点带有 **03** 标记的封面，就能在无噪点版、原图和草稿之间来回翻看。用 `←` `→` 翻页，按 `Esc` 退出。

## 角色档案

| [01　阿苏 · A_SU](https://asu.pugua.net/character.html?id=a-su) | [02　蒲瓜 · PUGUA](https://asu.pugua.net/character.html?id=pugua) |
| :--- | :--- |
| [![极限主题下的阿苏](docs/preview/extreme.webp)](https://asu.pugua.net/character.html?id=a-su&theme=extreme) | [![星空主题下的蒲瓜](docs/preview/scifi.webp)](https://asu.pugua.net/character.html?id=pugua&theme=scifi) |
| 白发蓝瞳的白狼，缎带上系着铃铛。去看[三视图、表情和生贺](https://asu.pugua.net/character.html?id=a-su#gallery)。 | 蓝发绿瞳的仙狐，背着小挎包。去看[立绘、像素头像和分镜](https://asu.pugua.net/character.html?id=pugua#gallery)。 |

点右上角的日月按钮切换明暗，点图层按钮切换主题组。网站会记住白天或夜晚的偏好。极限和星空会在当前标签页中保留，切换角色也不会退出。

- [白天](https://asu.pugua.net/?theme=day) / [夜晚](https://asu.pugua.net/?theme=night)　首页轮播切到单人立绘时，背景点阵会从 `ARCHIVE` 变成角色的名字。
- [极限](https://asu.pugua.net/?theme=extreme) / [星空](https://asu.pugua.net/?theme=scifi)　切到「极限」，沿斜线展开角色卡，进档案时留意表盘上的红色游标。鼠标长划会带起一只折翼飞鸟。切到「星空」，光点会连成星座。

## 在本地打开

[下载 ZIP](https://github.com/asuuuuuuuuu-gpu/asu-archive/archive/refs/heads/main.zip) 并解压，双击 [`index.html`](index.html) 就能浏览。站点用 HTML、CSS 和 JavaScript 编写，无需构建。

编辑内容需要安装 **Node.js**。Windows 用户双击 [`edit.bat`](edit.bat) 即可扫描图集并打开编辑器。也可以在仓库根目录运行以下命令，再打开终端显示的编辑器地址。

```sh
node tools/scan-gallery.mjs
node tools/cms.mjs
```

在编辑器里调整轮播顺序、替换立绘或改写转场字标后，点 **预览草稿** 就能查看四套主题在桌面和手机上的效果。**保存更改** 会写入本地文件，**还原上一版** 会恢复上次保存前的文案和图集说明。

<details>
<summary><strong>添加图片和系列</strong></summary>

把图片放进对应目录，再双击 [`rescan.bat`](rescan.bat) 或运行 `node tools/scan-gallery.mjs`。

| 目录 | 展示位置 |
| --- | --- |
| [`assets/img/gallery/together/`](assets/img/gallery/together/) | 首页双人图集 |
| [`assets/img/gallery/a-su/`](assets/img/gallery/a-su/) | 阿苏的画廊 |
| [`assets/img/gallery/pugua/`](assets/img/gallery/pugua/) | 蒲瓜的画廊 |

直接放入的图片会单独展示。要把草稿和成图放在一起，新建一层子文件夹即可。系列按文件名排序，第一张用作封面，可以用 `01_`、`02_` 控制顺序。

标题、说明和分类保存在同目录的 `_meta.json`，格式见[图集指南](assets/img/gallery/README.md)。扫描会重新生成 [`gallery-index.js`](assets/js/gallery-index.js)，直接修改清单的内容会在下次扫描时被覆盖。

</details>

<details>
<summary><strong>维护页面与运行检查</strong></summary>

| 要改的内容 | 入口 |
| --- | --- |
| 首页轮播、角色资料、界面文字 | [data.js](assets/js/data.js) |
| 页面布局、动效和主题 | [style.css](assets/css/style.css) · [主题样式](assets/css/themes/) |
| 角色切换、画廊和转场 | [site.js](assets/js/site.js) |
| 背景点阵和主题特效 | [plus-field.js](assets/js/plus-field.js) · [主题脚本](assets/js/themes/) |
| 本地档案编辑器 | [editor.html](tools/editor.html) · [cms.mjs](tools/cms.mjs) |

运行[浏览器回归检查](tools/verify.mjs)时，先用 [`serve.bat`](serve.bat) 启动本地站点（需要 Python），再启动一个独立的 Chrome 或 Edge 测试实例，开启 `9222` 远程调试端口。检查结束时脚本会关闭这个测试实例。

在另一个终端运行以下命令，推荐使用 Node.js 24。

```sh
node tools/verify.mjs http://127.0.0.1:8777 shots
```

脚本检查首页、角色页、四套主题、画廊和手机布局。截图与报告保存在 `shots/`，全部通过时终端显示 `ALL PASS`。

</details>

## 署名与图像使用

角色设定和插画由 [Asu](https://github.com/asuuuuuuuuu-gpu) 提供。图像按 **CC BY-NC-SA 4.0** 分享。转载或二次创作前，请阅读[完整的署名、使用与创作要求](https://asu.pugua.net/#about)。本站图像禁止用于 AI 训练。

## 特别鸣谢

感谢 **DeepSeek Flash** 和 **GPT6.3Astra** 协助搭建档案站、打磨交互和排查显示问题。

[项目贡献者](CONTRIBUTORS.md) · [asu.pugua.net](https://asu.pugua.net/)
