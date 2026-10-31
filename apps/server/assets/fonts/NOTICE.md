# 字体来源与授权

这些 woff2 来自 `@excalidraw/excalidraw` 的 `dist/prod/fonts/`，只为「导出时把文字转成路径」使用
（浏览器拿到的是 woff2，opentype.js 与 canvas 都解析不了，所以在服务端换回 TTF 再缓存）。

| 文件 | 字族 | 授权 |
|---|---|---|
| excalifont.woff2 | Excalifont | OFL 1.1（Excalidraw 团队） |
| virgil.woff2 | Virgil | OFL 1.1（Ellery 为 Excalidraw 绘制） |
| cascadia.woff2 | Cascadia Code | OFL 1.1（Microsoft） |
| liberation.woff2 | Liberation Sans | OFL 1.1 / GPLv2 + font exception（Liberation 项目，与 Arial 度量兼容） |
| assistant.woff2 | Assistant | OFL 1.1 |
| comicshanns.woff2 | Comic Shanns | OFL 1.1 |
| xiaolai.woff2 | Xiaolai | OFL 1.1 |

Liberation Sans 与 Arial/Helvetica 度量兼容，所以它能替 Helvetica 转曲而不改变排版宽度；
CJK 文字在本机是用系统字体渲染的（微软雅黑等，不可再分发），转曲时用 Noto Sans SC 代替，
字形不同、字宽相近 —— 这个差异必须在导出提示里如实说明，不能装作一致。
