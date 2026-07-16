# Photopea CLI

直接通过命令行控制 Photopea 图像编辑器。SSE 推送，零延迟，零依赖。

## 架构

```
CLI (cli.mjs) → POST /exec → Server (server.mjs) → SSE 推送 → 浏览器 → postMessage → Photopea → 结果回传
```

## 快速开始

```bash
# 终端 1：启动服务器（自动打开浏览器）
node server.mjs

# 等待浏览器右上角显示 "ready"

# 终端 2：进入 REPL 交互模式（推荐）
node cli.mjs

# 或者直接执行命令
node cli.mjs layers
node cli.mjs info
```

## 命令

### 高层命令（无需写 Photopea JS）

```bash
# 查文档
node cli.mjs layers          # 列出所有图层
node cli.mjs info            # 文档尺寸、DPI、图层数

# 图层控制
node cli.mjs hide 2          # 隐藏第 3 层
node cli.mjs show 2          # 显示第 3 层
node cli.mjs toggle 0        # 切换第 1 层可见性
node cli.mjs dup 0           # 复制第 1 层
node cli.mjs del 3           # 删除第 4 层
node cli.mjs rename 0 "标题"  # 重命名图层

# 混合模式
node cli.mjs blend 1 screen      # 滤色（提亮）
node cli.mjs blend 1 multiply    # 正片叠底（压暗）
node cli.mjs blend 1 overlay     # 叠加
node cli.mjs blend 1 soft_light  # 柔光
node cli.mjs opacity 1 25        # 不透明度改为 25%

# 文字
node cli.mjs text "刮风寨" \
  --size 130 --font SimSun \
  --color 225 215 195 \
  --pos 2200 480

# 导出
node cli.mjs export png
node cli.mjs export jpg -o output.jpg
node cli.mjs export svg

# 撤销 / 重做
node cli.mjs undo
node cli.mjs redo
```

### 支持的颜色名

`red green blue white black yellow cyan magenta orange gray pink`

### 支持的混合模式

`normal multiply screen overlay soft_light hard_light color_dodge color_burn darken lighten difference`

### Raw 脚本

```bash
node cli.mjs exec "app.echoToOE('hello');"
node cli.mjs exec -f script.js
node cli.mjs "app.activeDocument.artLayers[0].visible=false;"
```

### REPL 交互模式

```bash
node cli.mjs
# pe> layers
# pe> hide 2
# pe> > app.echoToOE('raw JS here');
# pe> .help
# pe> .health
# pe> .exit
```

在 REPL 中：
- 直接输入命令名（`layers`, `hide 2`, `export png`）
- `>` 开头表示 raw Photopea JS
- `.help` 查看所有命令
- `↑↓` 浏览历史

### Watch 模式

```bash
# 编辑 script.js，每次保存自动在 Photopea 中执行
node cli.mjs watch script.js
```

### 状态检查

```bash
node cli.mjs health
# {"status":"ok","clients":1,"jobs":0}
```

## 服务端选项

```bash
node server.mjs              # 默认 :9877，自动打开浏览器
node server.mjs 3000          # 自定义端口
node server.mjs 9877 --no-open  # 不自动打开浏览器
```

## 实战示例

```bash
# 提亮画面（复制背景层 + 滤色 + 降透明度）
node cli.mjs dup 0
node cli.mjs blend 1 screen
node cli.mjs opacity 1 22

# 加对比度（柔光）
node cli.mjs dup 0
node cli.mjs blend 1 soft_light
node cli.mjs opacity 1 15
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

## 依赖

- Node.js ≥18
- Chrome 浏览器（Photopea 在 iframe 中运行）
- 无需 `npm install`，零外部依赖
