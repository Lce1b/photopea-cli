# Photopea CLI

直接通过命令行控制 Photopea 图像编辑器。SSE 推送，零延迟。

## 架构

```
CLI (cli.mjs) → POST /exec → Server (server.mjs) → SSE 推送 → 浏览器 → postMessage → Photopea → 结果回传
```

无 MCP、无 WebSocket、无轮询。浏览器通过 SSE 长连接接收脚本，执行后 HTTP POST 回结果。

## 快速开始

```bash
# 终端 1：启动服务器
node server.mjs

# 浏览器打开 http://127.0.0.1:9877
# 右上角显示 "ready" 即就绪

# 终端 2：发送命令
node cli.mjs health
node cli.mjs exec "app.echoToOE('hello');"
```

## 命令

### 状态检查
```bash
node cli.mjs health
# {"status":"ok","clients":1,"jobs":0}
```

### 执行脚本
```bash
node cli.mjs exec "<Photopea JavaScript>"
node cli.mjs exec -f script.js          # 从文件读脚本
```

## 能力清单

### 图层操作

```js
// 查图层
var d=app.activeDocument;
d.artLayers.length                      // 图层数
d.artLayers[i].name                     // 图层名
d.artLayers[i].visible                  // 可见性
d.artLayers[i].opacity                  // 不透明度
d.artLayers[0].bounds                   // 位置+尺寸 [left, top, right, bottom]

// 控制图层
d.artLayers[0].visible = false;         // 隐藏
d.artLayers[0].visible = true;          // 显示
d.artLayers[0].remove();                // 删除
d.artLayers[4].duplicate();             // 复制
d.activeLayer.name = "new name";        // 重命名

// 混合模式
d.activeLayer.blendMode = BlendMode.SCREEN;     // 滤色（提亮）
d.activeLayer.blendMode = BlendMode.MULTIPLY;   // 正片叠底（压暗）
d.activeLayer.blendMode = BlendMode.SOFT_LIGHT; // 柔光（对比度）
d.activeLayer.blendMode = BlendMode.OVERLAY;    // 叠加
d.activeLayer.opacity = 25;                     // 不透明度 0-100
```

### 文字层

```js
var l = d.artLayers.add();
l.kind = LayerKind.TEXT;
l.name = "my text";

var t = l.textItem;
t.contents = "刮风寨 · 2021";     // 文字内容
t.size = 72;                       // 字号（pt）
t.font = "SimSun";                 // 宋体
t.font = "KaiTi";                  // 楷体
t.font = "SimHei";                 // 黑体
t.color = new SolidColor();
t.color.rgb.red = 255;
t.color.rgb.green = 255;
t.color.rgb.blue = 255;
t.position = [100, 200];           // 位置 [x, y]
```

### 导出

```js
app.activeDocument.saveToOE("jpg");   // JPEG（触发浏览器下载）
app.activeDocument.saveToOE("png");   // PNG
app.activeDocument.saveToOE("psd");   // PSD（大文件可能超时）
app.activeDocument.saveToOE("svg");   // SVG
app.activeDocument.saveToOE("webp");  // WebP
app.activeDocument.saveToOE("pdf");   // PDF
```

### 撤销 / 重做

```js
app.activeDocument.undo();
app.activeDocument.redo();
```

## 实战示例

```bash
# 1. 查文档信息
node cli.mjs exec "
var d=app.activeDocument;
app.echoToOE(d.artLayers.length+' layers');
"

# 2. 列出所有图层
node cli.mjs exec "
var ls=[];
for(var i=0;i<app.activeDocument.artLayers.length;i++){
  var l=app.activeDocument.artLayers[i];
  ls.push(i+': '+l.name+' ['+(l.visible?'v':'h')+']');
}
app.echoToOE(ls.join(' | '));
"

# 3. 隐藏图层
node cli.mjs exec "app.activeDocument.artLayers[0].visible=false;"

# 4. 画面提亮（复制背景+滤色混合）
node cli.mjs exec "
var d=app.activeDocument;
d.artLayers[4].duplicate();
d.activeLayer.name='boost';
d.activeLayer.blendMode=BlendMode.SCREEN;
d.activeLayer.opacity=22;
app.echoToOE('done');
"

# 5. 加对比度（柔光）
node cli.mjs exec "
var d=app.activeDocument;
d.artLayers[4].duplicate();
d.activeLayer.name='contrast';
d.activeLayer.blendMode=BlendMode.SOFT_LIGHT;
d.activeLayer.opacity=15;
app.echoToOE('done');
"

# 6. 加文字
node cli.mjs exec "
var d=app.activeDocument;
var l=d.artLayers.add(); l.kind=LayerKind.TEXT;
l.textItem.contents='刮风寨 · 2021';
l.textItem.size=130; l.textItem.font='SimSun';
l.textItem.color=new SolidColor();
l.textItem.color.rgb.red=225; l.textItem.color.rgb.green=215; l.textItem.color.rgb.blue=195;
l.textItem.position=[2200, 480];
app.echoToOE('text added');
"

# 7. 导出 JPEG
node cli.mjs exec "app.activeDocument.saveToOE('jpg');"
```

## 已知限制

| 能用的 | 用不了的 |
|--------|----------|
| 图层显隐/复制/混合/透明度 | 画笔、橡皮擦、图章等绘画工具 |
| 文字创建（TEXT layer） | 钢笔、路径文字 |
| 高斯模糊、锐化、噪点滤镜 | 液化、风格化滤镜 |
| 矩形/椭圆选区 | 套索、魔棒选区 |
| JPG/PNG/PSD/SVG 导出 | — |
| 文字属性修改 | 栅格化文字的字体/颜色（已丢失） |

**大文档（>100MB）注意事项**：
- `selection.fill()` / `selection.feather()` / `resize()` 在 5584×8368px 级别会超时
- 图层操作（显隐、混合、复制）秒级完成，不受画布大小影响
- 导出 JPG/PNG 正常，PSD 大文件导出建议用 Photopea 界面 File → Save As

## 文件

```
photopea-cli/
├── server.mjs    # SSE 服务器
├── cli.mjs       # CLI 客户端
└── README.md     # 本文档
```

## 依赖

- Node.js ≥18
- Chrome 浏览器（Photopea 在 iframe 中运行）
- 无需 `npm install`，零外部依赖
