# 个人集成搜索（MySearch）

> **一个搜索框，三路并发，把你的电脑变成一站式知识入口。**
> 文件、笔记、项目——输入即达，一眼定位。

MySearch 是一款为 Windows 打造的本地一体化搜索工具。在一个统一搜索框中输入关键词，它**并行执行三路本地搜索**，并在三列结果面板中分栏呈现：

| 搜索路 | 能力 | 数据来源 |
|--------|------|----------|
| 🔍 **Everything** | 全盘文件秒级检索：文件名、路径、大小、修改/创建时间 | voidtools `es.exe` |
| 📘 **OneNote** | 笔记全文检索 + 内容摘抄 + **一键跳转到笔记页** | OneNote COM `FindPages` |
| 📁 **项目速查** | 自动识别本机 191+ 个工作项目，展示项目摘要、类型标签、最近修改 | 扫描三个工作根目录 |

> ⚠️ 仅支持 **Windows**（Everything 与 OneNote 桌面版均为 Windows 专属）。

---

## 为什么选择 MySearch？

- **快**：放大某个面板时，只优先执行该路搜索、立即出结果，其余两路延后补齐——首响不被慢路拖住；应用启动还会预热 Everything 连接，首次搜索零超时。
- **全**：OneNote 不只搜标题，还会摘抄正文中关键词上下文，放大视图里直接告诉你"为什么这条笔记被搜到"。
- **懂你**：项目速查自动从 manifest / README / 代码头注释 / Word·PPT 文档标题中提炼项目摘要，191 个项目秒级扫描。
- **看得清**：双色高亮语义——🟡 黄色 = 为什么被搜到（关键词），🔵 蓝色 = 为什么被过滤出来（过滤条件）。
- **像原生软件**：Everything 结果采用原生风格表格——点击列头排序、拖拽调整列宽、粘性表头、分页浏览，布局自动记忆。
- **稳**：任一搜索路故障不影响其他路；Everything 未运行自动拉起重试；每一路都有明确的错误提示，绝不静默崩溃。
- **安全**：渲染进程全程隔离（contextIsolation），本机能力只经 preload 白名单 API 暴露；OneNote 能力通过 Windows 自带 PowerShell 桥接 COM，**零编译、零原生模块**。

## 核心功能速览

- **统一搜索**：顶部一个搜索框，回车即搜，多关键词 AND 组合。
- **三列并展**：Everything / OneNote / 项目速查同屏分栏，一次输入三路命中。
- **原位放大**：任一面板一键在原布局内占满整行（不弹窗），还原随时恢复。
- **Everything 表格视图**：名称/路径/大小/修改时间/创建时间五列，排序 + 拖拽列宽 + 粘性表头 + 分页（100~1000 条/页可选）+ 展示开关，全部持久化。
- **类型图标**：图片、PDF、Office 文档、压缩包、音视频、代码、可执行文件分色图标，看图标知类型。
- **面板内过滤**：Everything 按文本+文件类型、OneNote 按文本+笔记本、项目按文本+位置+类型标签，实时逐字生效，命中处蓝色高亮。
- **OneNote 跳转**：点击结果直接在 OneNote 桌面版中打开对应页面。
- **点击即达**：文件用系统默认程序打开，项目目录在资源管理器中打开，项目放大视图支持一键复制路径。
- **无干扰界面**：窗口无菜单栏，专注搜索本身。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面壳 | Electron（主进程 + 渲染进程） |
| 前端框架 | React 18 + Vite |
| UI 组件 | MUI（Material UI）+ Tailwind CSS |
| 本机文件搜索 | `es.exe`（Everything 命令行）via `child_process.spawn`，`-csv` 输出解析 |
| 笔记搜索 | Windows PowerShell 桥接 OneNote COM `FindPages` + `GetPageContent` |
| 笔记跳转 | PowerShell 桥接 COM `NavigateTo`（`electron/onenote-navigate.ps1`） |
| 项目速查 | 纯 Node.js 目录扫描 + 摘要提取（manifest → README → 代码头注释 → Office 文档标题） |
| 进程通信 | `contextBridge` + `preload.js` + `ipcMain`/`ipcRenderer` |
| 打包 | electron-builder（es.exe 与 PowerShell 脚本随包分发） |

## 运行环境

1. **Windows 操作系统**（必需）。
2. **Node.js** 18 LTS+（开发运行时）。
3. **Everything**：安装 [Everything](https://www.voidtools.com/)，并确保 `es.exe`（"ES 命令行界面"）位于 Everything 安装目录或系统 `PATH`；Everything 服务需处于运行状态（未运行时应用会自动尝试拉起）。
4. **OneNote 桌面版**：需安装 Microsoft OneNote（Windows 桌面版，随 Office 提供），COM `OneNote.Application` 可用即可，无需任何编译工具链。

## 快速开始

```bash
# 1. 安装依赖（纯 JavaScript 依赖，无原生模块编译步骤）
npm install

# 2. 开发模式（Vite 热更新 + Electron）
npm run dev

# 3. 生产构建
npm run build

# 4. 运行已构建的应用
npm start
```

## 架构说明

```
渲染进程 (React)                      主进程 (Electron)
─────────────────                    ─────────────────────────────────
SearchBar                            electron/main.js
   │  window.api.search(kw, panels) ─▶  ipcMain.handle('search')
   │                                     ├─ runPanelSearch('everything') ─▶ spawn es.exe (-csv)
App.jsx（三列 + 放大编排）               ├─ runPanelSearch('onenote')    ─▶ powershell COM FindPages + 摘抄
   │  <EverythingResults/>              └─ runPanelSearch('projects')   ─▶ 目录扫描 + 摘要提取
   │  <OneNoteResults/>
   │  <ProjectsResults/>            ◀─  返回 { everything, onenote, projects, errors }
preload.js (contextBridge)
```

- **两阶段搜索**：放大态下 `search(kw, [放大面板])` 先行返回立即显示，`search(kw, [其余两路])` 延后并行补齐（`FR-G-06`）。
- **preload.js** 仅暴露 `window.api.search` 与 `window.api.openPath`，不开 `nodeIntegration`，保证渲染进程安全。
- 三路搜索逻辑各自封装（`everythingSearch` / `onenoteSearch` / `projectSearch`），UI 层无需感知实现细节。

### 返回数据结构

```js
{
  everything: { items: { path, size, modified, created }[], error: string | null },
  onenote:    { items: { title, id, path, excerpt }[], error: string | null },
  projects:   { items: { name, summary, tags, location, mtime }[], error: string | null },
  errors:     string[]   // 汇总错误提示（带来源前缀）
}
```

## 文档

- [需求文档（编号需求表）](docs/REQUIREMENTS.md) —— 38 条功能需求 + 5 条非功能需求，逆向还原自实现代码
- [测试用例](docs/TEST-CASES.md) —— 与需求表逐条对应的发布验证用例

## 已知限制 / 诚实说明

- 首次 OneNote COM 调用可能触发 OneNote 桌面版启动（弹出窗口或后台进程），属正常现象；建议先手动打开一次 OneNote 再搜索。
- `es.exe` 的匹配规则遵循 Everything 语法；Everything 服务未运行时应用会自动拉起并重试一次，仍失败则给出明确提示。
- 项目速查的摘要提取对加密/受保护的 Office 文档不可用，将回退到文件名兜底。

## 文件结构

```
my-search/
├─ package.json            # 依赖与脚本（标注 "os": ["win32"]）
├─ index.html              # Vite 入口 HTML
├─ vite.config.js          # React 插件 + vite-plugin-electron
├─ electron/
│  ├─ main.js              # 主进程：窗口 + IPC + 三路搜索实现
│  ├─ preload.js           # contextBridge 暴露 window.api
│  ├─ onenote-search.ps1   # PowerShell 桥接：OneNote COM FindPages + 内容摘抄
│  └─ onenote-navigate.ps1 # PowerShell 桥接：COM NavigateTo 页面跳转
├─ src/
│  ├─ main.jsx             # React 入口（ThemeProvider）
│  ├─ App.jsx              # 整体布局：搜索栏 + 三列结果 + 放大编排
│  ├─ theme.js             # MUI 主题
│  └─ components/
│     ├─ SearchBar.jsx          # 搜索输入框 + 按钮（回车触发）
│     ├─ EverythingResults.jsx  # 文件表格（排序/列宽/分页/过滤/图标）
│     ├─ OneNoteResults.jsx     # 笔记列表（层级/摘抄/跳转/过滤）
│     ├─ ProjectsResults.jsx    # 项目卡片（标签/摘要/过滤/打开目录）
│     ├─ HighlightText.jsx      # 双色高亮（关键词黄 / 过滤蓝）
│     └─ fileIcons.jsx          # 扩展名 → 分色类型图标
├─ docs/
│  ├─ REQUIREMENTS.md      # 需求文档（编号需求表）
│  └─ TEST-CASES.md        # 测试用例
└─ README.md
```
