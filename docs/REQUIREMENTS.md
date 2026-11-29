# 个人集成搜索（MySearch）需求文档

> 版本：v1.1　|　日期：2026-11-29　|　状态：已实现（本文档由代码实现情况逆向还原）

## 1. 项目概述

个人集成搜索（MySearch）是一款面向 Windows 桌面的本地一体化搜索工具。用户在**一个统一搜索框**输入关键词，系统**并行执行三路本地搜索**并在三列结果面板中分栏展示：

1. **Everything 文件搜索**：调用 voidtools `es.exe` 命令行，检索全盘文件名与路径；
2. **OneNote 笔记搜索**：通过 PowerShell 桥接 OneNote COM `FindPages`，检索桌面版 OneNote 笔记页面，并支持页面跳转；
3. **项目速查搜索**：扫描本机三个工作根目录（`myws`、`.trae-cn\projects`、`WorkBuddy`），按"项目"粒度聚合识别并展示项目摘要。

技术形态：Electron（主进程）+ React 18 + MUI（渲染进程）+ Vite 构建；主进程与渲染进程经 `contextBridge` IPC 通信；PowerShell 桥接脚本外置于 `electron/` 目录随应用打包。

## 2. 需求编号总表

> 编号规则：`FR-<模块>-<序号>`；优先级 P0=核心、P1=重要、P2=增强。

### 2.1 全局与窗口（FR-G）

| 编号 | 需求描述 | 优先级 | 备注 |
|------|----------|--------|------|
| FR-G-01 | 提供顶部统一搜索框，回车或点击「搜索」按钮触发三路并行搜索 | P0 | App.jsx |
| FR-G-02 | 搜索关键字支持多词（空格分隔），各路按 AND 语义过滤 | P0 | 三路一致 |
| FR-G-03 | 三列结果面板并排展示（Everything / OneNote / 项目速查），列宽均分 | P0 | md=4 × 3 |
| FR-G-04 | 搜索进行中显示全局加载指示 | P0 | CircularProgress |
| FR-G-05 | 某一面板可"放大"：在原布局内占满整行（不弹新窗口/对话框），其余两个面板暂时隐藏；再点还原三列 | P0 | expandedPanel state |
| FR-G-06 | 放大状态下搜索采用两阶段提速：先执行放大面板这一路并立即显示结果，其余两路延后并行执行后自动补齐 | P1 | ipc `search(kw, panels)` |
| FR-G-07 | 延后执行的面板显示"延后执行中，稍后自动更新"占位提示 | P1 | pending prop |
| FR-G-08 | 任一搜索路失败不影响其他路；错误以各路独立提示条展示（含来源前缀） | P0 | errors 数组 |
| FR-G-09 | 窗口不显示应用菜单栏（File/Edit/View/Window/Help） | P1 | Menu.setApplicationMenu(null) |
| FR-G-10 | 窗口初始 1280×860，最小 800×600 | P2 | createWindow |
| FR-G-11 | 渲染进程安全隔离：contextIsolation 开启、nodeIntegration 关闭，本机能力仅经 preload 白名单 API 暴露 | P0 | preload.js |
| FR-G-12 | 关键字高亮双色语义：黄色=搜索关键词（为什么被搜到），蓝色=过滤条件（为什么被过滤出来），重叠时关键词优先 | P1 | HighlightText.jsx |

### 2.2 Everything 文件搜索（FR-E）

| 编号 | 需求描述 | 优先级 | 备注 |
|------|----------|--------|------|
| FR-E-01 | 调用 `es.exe` 按关键词检索全盘文件，返回完整路径 | P0 | spawn es.exe |
| FR-E-02 | 获取文件元数据：大小、修改时间、创建时间（`-csv` ISO-8601 解析） | P0 | main.js |
| FR-E-03 | 进程超时保护：es.exe `-timeout 15000`，Node 侧 30s 兜底，超时给出"Everything 服务未启动"类明确提示 | P0 | everythingSearch |
| FR-E-04 | 超时自动恢复：检测 Everything 进程，未运行则自动拉起 Everything.exe（等待≤5s）后重试一次 | P1 | main.js |
| FR-E-05 | 应用启动 1s 后后台预热 es.exe（`-n 0`），避免首次搜索因数据库加载超时 | P1 | app.whenReady |
| FR-E-06 | es.exe 缺失 / Everything 未安装 / 无结果等状态均有友好提示，不崩溃 | P0 | 提示条 |
| FR-E-07 | 结果条目展示分色文件类型图标（图片/PDF/Word/PPT/Excel/压缩/音视频/代码/exe/文本等），看图标知类型 | P1 | fileIcons.jsx |
| FR-E-08 | 折叠视图：列表展示（图标 + 完整路径），关键字与过滤条件双色高亮 | P0 | EverythingResults |
| FR-E-09 | 放大视图为仿原生表格：列 = 名称（图标+文件名）/ 路径 / 大小 / 修改时间 / 创建时间 | P0 | MUI Table |
| FR-E-10 | 表格列头点击排序（名称/路径/大小/修改/创建），升序降序切换，列头箭头指示 | P0 | TableSortLabel |
| FR-E-11 | 表头粘性浮动：滚动到任意位置表头始终可见 | P1 | stickyHeader |
| FR-E-12 | 列宽可拖拽调整（列头右边缘手柄，最小 60px），布局持久化到本地 | P1 | localStorage |
| FR-E-13 | 展示配置：大小 / 修改时间 / 创建时间列显示开关（齿轮弹层），持久化到本地 | P1 | everything-display |
| FR-E-14 | 面板内过滤：文本过滤（多词 AND，命中路径高亮蓝色）+ 文件类型过滤（从结果动态收集扩展名，含数量） | P1 | 过滤条 |
| FR-E-15 | 过滤实时生效：输入过程逐字符即时影响结果与统计 | P1 | 受控输入 |
| FR-E-16 | 分页：上一页/下一页翻页浏览全量结果；每页条数可配置（100/200/300/500/1000），持久化 | P1 | TablePagination |
| FR-E-17 | 统计行显示：匹配数 / 总数 + 当前页范围（如"第 301-600 条"） | P2 | caption |
| FR-E-18 | 点击结果条目用系统默认程序打开文件 | P0 | ipc open-path |

### 2.3 OneNote 笔记搜索（FR-O）

| 编号 | 需求描述 | 优先级 | 备注 |
|------|----------|--------|------|
| FR-O-01 | 通过 OneNote COM `FindPages` 检索包含关键词的笔记页面 | P0 | onenote-search.ps1 |
| FR-O-02 | 结果展示页面标题 + 笔记本/分区组/分区层级路径 | P0 | 解析 XML |
| FR-O-03 | 内容摘抄：命中页面提取正文文本中关键词前后约 60 字符上下文（每页约 160 字符、最多 15 页），放大视图中以摘抄块展示 | P1 | GetPageContent |
| FR-O-04 | 标题、层级路径、摘抄中的关键词/过滤词双色高亮 | P1 | HighlightText |
| FR-O-05 | 面板内过滤：文本过滤（标题/路径/摘抄）+ 笔记本过滤（从结果动态收集） | P1 | 过滤条 |
| FR-O-06 | 点击条目跳转 OneNote 桌面版并打开对应页面（COM `NavigateTo`），跳转失败给出可关闭的错误提示 | P0 | onenote-navigate.ps1 |
| FR-O-07 | OneNote 未安装 / COM 不可用 / 无结果等状态均有友好提示，不崩溃 | P0 | 提示条 |
| FR-O-08 | 放大视图：标题 + 完整层级路径（可换行）+ 黄色左边条摘抄块 | P1 | OneNoteResults |

### 2.4 项目速查搜索（FR-P）

| 编号 | 需求描述 | 优先级 | 备注 |
|------|----------|--------|------|
| FR-P-01 | 扫描三个工作根目录：`C:\VOLCANO\myws`、`.trae-cn\projects`、`WorkBuddy`，按一级子目录识别为项目 | P0 | projectSearch |
| FR-P-02 | 项目摘要优先级：manifest 描述 → README 首段 → 代码文件头注释 → docx/pptx 文档标题（零依赖 zip 解析 core.xml）→ 文件名兜底 | P0 | main.js |
| FR-P-03 | 展示项目名称、类型标签（python/git/node 等动态识别）、摘要、位置与最近修改时间 | P0 | ProjectsResults |
| FR-P-04 | 多关键字 AND 过滤（匹配项目名/摘要/路径），空目录与壳目录有识别标记 | P1 | 过滤逻辑 |
| FR-P-05 | 扫描性能：191 个项目全量扫描应在秒级完成（基准 ~700ms） | P1 | 纯 Node 实现，无 PowerShell 依赖 |
| FR-P-06 | 面板内过滤：文本过滤 + 位置过滤（VOLCANO / .trae-cn / WorkBuddy）+ 类型标签过滤（动态收集） | P1 | 过滤条 |
| FR-P-07 | 点击项目条目在资源管理器中打开项目目录；放大视图提供"复制路径"按钮 | P0 | ipc open-path |
| FR-P-08 | 放大视图：完整路径 / 标签 / 总结 / 修改时间完整展示（不截断） | P1 | ProjectsResults |

## 3. 非功能需求

| 编号 | 需求描述 | 优先级 |
|------|----------|--------|
| NFR-01 | 仅支持 Windows（Everything 与 OneNote 均为 Windows 专属） | 约束 |
| NFR-02 | 零编译依赖：OneNote 能力经 PowerShell COM 桥接，无需 node-gyp / electron-rebuild | P0 |
| NFR-03 | 用户个性化配置（列宽/展示开关/每页条数）经 localStorage 持久化，重启保留 | P1 |
| NFR-04 | 应用打包：electron-builder，es.exe 与 PowerShell 桥接脚本经 extraResources 随包分发 | P1 |
| NFR-05 | 长结果列表渲染性能：分页机制保证过滤输入实时流畅 | P1 |

## 4. 验收准则

- 每条 P0/P1 需求均有对应测试用例（见 `docs/TEST-CASES.md`），发布前全部通过；
- 任一搜索路异常时应用不崩溃，其余两路结果正常展示；
- 三路搜索在放大态首响时间不超过该路自身耗时（其余路不得阻塞放大面板）。
