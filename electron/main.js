'use strict'

/**
 * Electron 主进程
 * ------------------------------------------------------------------
 * 职责：
 *   1. 创建 BrowserWindow 并加载渲染进程（Vite 开发服务器 / 生产构建）。
 *   2. 注册 IPC 处理：search（组合三路搜索）、open-path（打开文件）。
 *   3. 实现三路本地搜索：
 *        - Everything：spawn `es.exe` 命令行工具，解析标准输出。
 *        - OneNote ：spawn Windows 自带 PowerShell 调用 OneNote COM 的
 *                    FindPages 方法（electron/onenote-search.ps1），解析 XML；
 *                    页面跳转走 COM NavigateTo（electron/onenote-navigate.ps1）。
 *        - 项目速查：扫描常用项目根目录（Node fs 直接实现，移植自
 *                    myws-mgr/proj.ps1），生成一句话总结与类型标签。
 *
 * 说明：OneNote COM 通过免编译的 PowerShell 桥接访问（无需 winax / node-gyp /
 *      electron-rebuild）；搜索逻辑全部封装在主进程，通过 contextBridge +
 *      preload 向渲染进程暴露 `window.api`。
 */

const path = require('path')
const fs = require('fs')
const zlib = require('zlib')
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron')
const { spawn } = require('child_process')
const { XMLParser } = require('fast-xml-parser')

const isDev = !!process.env.VITE_DEV_SERVER_URL

// ====================================================================
// 窗口创建
// ====================================================================
function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 800,
    minHeight: 600,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // 移除默认应用菜单栏（File/Edit/View/Window/Help）
  Menu.setApplicationMenu(null)

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  // 启动后预热一次 es.exe（-n 0 只建立连接不取结果）：
  // 提前完成 IPC 连接与数据库等待，避免用户首次搜索因 Everything 初始化而超时。
  setTimeout(() => {
    try {
      const child = spawn(resolveEsPath(), ['-timeout', '10000', '-n', '0'], {
        windowsHide: true,
        stdio: 'ignore',
      })
      child.on('error', () => {})
    } catch (e) {
      /* 预热失败不影响功能 */
    }
  }, 1000)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

// ====================================================================
// 搜索路 1：Everything（es.exe 命令行）
// ====================================================================

/**
 * 定位 es.exe：环境变量 EVERYTHING_ES_PATH 优先，其次两个标准安装目录，
 * 最后回退 'es.exe' 交给 PATH 解析（与 Everything 安装目录自带的 es.exe 兼容）。
 * @returns {string} es.exe 可执行文件路径
 */
function resolveEsPath() {
  const candidates = [
    process.env.EVERYTHING_ES_PATH,
    'C:\\Program Files\\Everything\\es.exe',
    'C:\\Program Files (x86)\\Everything\\es.exe',
  ]
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate
    }
  }
  return 'es.exe'
}

/** es.exe 等待 Everything 数据库加载的超时（超过后 es.exe 自行放弃等待并返回）。 */
const ES_DB_WAIT_MS = 15000

/** Node 侧 es.exe 进程兜底超时（大于 ES_DB_WAIT_MS，避免进程挂起）。 */
const ES_PROCESS_TIMEOUT_MS = 30000

/**
 * 解析单行 CSV：处理引号包裹与字段内逗号（"..." 内的逗号不切分，"" 转义为 "）。
 * @param {string} line CSV 行
 * @returns {string[]}
 */
function parseCsvLine(line) {
  const fields = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      fields.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  fields.push(cur)
  return fields
}

/**
 * 调用一次 es.exe 进行搜索（单次，不含重试）。
 * @param {string} keyword 搜索关键词
 * @returns {Promise<{items: string[], error: (string|null), timedOut: boolean}>}
 */
function everythingSearchOnce(keyword) {
  return new Promise((resolve) => {
    let child
    let timer

    const finish = (value) => {
      if (timer) {
        clearTimeout(timer)
      }
      resolve(value)
    }

    try {
      // -timeout：让 es.exe 在等待 Everything 数据库加载时自行超时，
      // 否则数据库加载期间 es.exe 会无限等待，只能靠 Node 侧 kill。
      // -csv：输出 Filename,Size,Date Modified,Date Created（-size -dm -dc），
      // 配合 -date-format 1（ISO-8601）与 -size-format 1（字节），便于结构化解析。
      child = spawn(
        resolveEsPath(),
        [
          '-timeout', String(ES_DB_WAIT_MS),
          '-csv', '-date-format', '1', '-size-format', '1',
          '-size', '-dm', '-dc',
          keyword,
        ],
        { encoding: 'buffer', windowsHide: true }
      )
    } catch (err) {
      return finish({
        items: [],
        error: `无法启动 es.exe：${err.message}。请安装 Everything 并确认 es.exe 位于 PATH 或安装目录。`,
        timedOut: false,
      })
    }

    // 兜底超时，避免 Everything 服务异常时进程挂起。
    timer = setTimeout(() => {
      try {
        if (child && !child.killed) {
          child.kill()
        }
      } catch (e) {
        /* noop */
      }
      finish({ items: [], error: null, timedOut: true })
    }, ES_PROCESS_TIMEOUT_MS)

    let stdoutBuf = Buffer.alloc(0)
    let stderrBuf = Buffer.alloc(0)

    child.on('error', (err) => {
      finish({
        items: [],
        error: `未找到 Everything 命令行（es.exe）。请安装 Everything 并确认 es.exe 在 PATH 或安装目录。(${err.message})`,
        timedOut: false,
      })
    })

    child.stdout.on('data', (chunk) => {
      stdoutBuf = Buffer.concat([stdoutBuf, chunk])
    })

    child.stderr.on('data', (chunk) => {
      stderrBuf = Buffer.concat([stderrBuf, chunk])
    })

    child.on('close', () => {
      // 实测取证：es.exe 重定向输出使用系统 ANSI 代码页（中文系统为 GBK/CP936），
      // 按 UTF-8 解码会导致中文路径乱码，必须按 GBK 解码。
      // 使用 Node/Electron 内置 TextDecoder('gbk')，零外部依赖（iconv-lite 曾在
      // Electron 启动时解析失败，内置方案无此风险）。
      const gbkDecoder = new TextDecoder('gbk')
      const stdout = gbkDecoder.decode(stdoutBuf)
      const stderr = gbkDecoder.decode(stderrBuf)
      const lines = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)

      // CSV 输出：首行为表头（Filename,Size,Date Modified,Date Created），
      // 仅表头 = 无匹配结果。
      if (lines.length <= 1) {
        finish(
          stderr.trim()
            ? { items: [], error: `Everything 返回错误：${stderr.trim()}`, timedOut: false }
            : { items: [], error: null, timedOut: false }
        )
        return
      }

      const items = []
      for (const line of lines.slice(1)) {
        const fields = parseCsvLine(line)
        const filePath = fields[0] || ''
        if (!filePath) continue
        items.push({
          path: filePath,
          size: Number(fields[1]) || 0,
          modified: fields[2] || '',
          created: fields[3] || '',
        })
      }
      finish({ items, error: null, timedOut: false })
    })
  })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 检测 Everything 主程序进程是否在运行（tasklist 查询 Everything.exe）。
 * @returns {Promise<boolean>}
 */
function isEverythingRunning() {
  return new Promise((resolve) => {
    const child = spawn('tasklist', ['/FI', 'IMAGENAME eq Everything.exe', '/FO', 'CSV', '/NH'], {
      windowsHide: true,
    })
    let out = ''
    child.stdout?.on?.('data', (c) => {
      out += c.toString()
    })
    child.on('error', () => resolve(false))
    child.on('close', () => resolve(out.includes('Everything.exe')))
  })
}

/**
 * 尝试启动 Everything 主程序（标准安装目录）。
 * @returns {boolean} 是否成功发起启动
 */
function startEverythingApp() {
  const candidates = [
    'C:\\Program Files\\Everything\\Everything.exe',
    'C:\\Program Files (x86)\\Everything\\Everything.exe',
  ]
  const appPath = candidates.find((p) => fs.existsSync(p))
  if (!appPath) return false
  try {
    spawn(appPath, [], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
    return true
  } catch (e) {
    return false
  }
}

/**
 * Everything 搜索（带恢复策略）：
 *   1. 首次调用超时 → 检测 Everything 进程；未运行则自动拉起并等待（最多 5 秒）；
 *   2. 拉起成功后重试一次；
 *   3. 仍超时则返回友好提示。
 * @param {string} keyword 搜索关键词
 * @returns {Promise<{items: string[], error: (string|null)}>}
 */
async function everythingSearch(keyword) {
  let res = await everythingSearchOnce(keyword)

  if (res.timedOut) {
    // 超时恢复：确认 Everything 运行状态，未运行则自动启动
    let running = await isEverythingRunning()
    if (!running && startEverythingApp()) {
      for (let i = 0; i < 10 && !running; i++) {
        await sleep(500)
        running = await isEverythingRunning()
      }
    }
    if (running) {
      res = await everythingSearchOnce(keyword)
    }
  }

  if (res.timedOut) {
    return {
      items: [],
      error: `Everything 搜索超时（${ES_PROCESS_TIMEOUT_MS / 1000} 秒）。请手动打开 Everything 主程序，等待索引加载完成后重试。`,
    }
  }
  return { items: res.items, error: res.error }
}

// ====================================================================
// 搜索路 2：OneNote（PowerShell 桥接 COM FindPages，免编译）
// ====================================================================

// removeNSPrefix: 真实 OneNote XML 节点带命名空间前缀（<one:Notebooks>/<one:Page>），
// 必须去掉前缀，否则 parsed.Notebooks 恒为 undefined，搜索结果永远为 0 条。
const xmlParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', removeNSPrefix: true })

/**
 * 解析 OneNote FindPages 返回的 XML，提取页面标题、ID 与所属层级路径。
 * XML 结构示例：
 *   <Notebooks>
 *     <Notebook name="笔记本" ID="...">
 *       <Section name="分区" ID="...">
 *         <Page name="页面标题" ID="..."> ... </Page>
 *       </Section>
 *     </Notebook>
 *   </Notebooks>
 * @param {string} xml
 * @returns {Array<{title: string, id: string, path: string}>}
 */
function parseOneNoteXml(xml) {
  const items = []
  if (!xml || typeof xml !== 'string' || !xml.trim()) {
    return items
  }

  let parsed
  try {
    parsed = xmlParser.parse(xml)
  } catch (e) {
    return items
  }

  const root = parsed && parsed.Notebooks
  if (!root || !root.Notebook) {
    return items
  }

  traverse(root.Notebook, 'Notebook', [], items)
  return items
}

/**
 * 递归遍历 OneNote XML 节点，收集所有 Page 节点及其祖先路径。
 * @param {*} node 当前节点（对象或数组）
 * @param {string} tag 当前节点的标签名（Notebook/Section/Page）
 * @param {string[]} pathStack 祖先名称路径
 * @param {Array} items 结果收集数组
 */
function traverse(node, tag, pathStack, items) {
  if (node == null) {
    return
  }
  if (Array.isArray(node)) {
    node.forEach((n) => traverse(n, tag, pathStack, items))
    return
  }
  if (typeof node !== 'object') {
    return
  }

  const nodeName = typeof node.name === 'string' ? node.name : ''
  const newPath = nodeName ? [...pathStack, nodeName] : pathStack

  // 命中页面：标签为 Page 且拥有 ID 属性。
  if (tag === 'Page' && typeof node.ID === 'string') {
    items.push({
      title: node.name || '(未命名页面)',
      id: node.ID,
      path: pathStack.join(' / '),
    })
  }

  // 继续向更深层级的节点递归。OneNote 真实层级可能为
  // Notebook > SectionGroup > Section > Page，因此必须包含 SectionGroup，
  // 否则分区组（SectionGroup）下的页面会全部丢失。
  for (const key of ['Notebook', 'Section', 'SectionGroup', 'Page']) {
    if (node[key] !== undefined) {
      traverse(node[key], key, newPath, items)
    }
  }
}

/**
 * 定位 electron 目录下的 PowerShell 桥接脚本路径，兼容开发与打包后的目录结构：
 *   1. 主进程脚本同目录（dist-electron/ 或 electron/）；
 *   2. 回退到源码 electron/ 目录（dist-electron/../electron/）。
 * @param {string} fileName 脚本文件名（如 'onenote-search.ps1'）
 * @returns {string|null} 找到的脚本绝对路径；均不存在时返回 null。
 */
function resolvePs1Path(fileName = 'onenote-search.ps1') {
  const candidates = []
  // 打包后（electron-builder）：ps1 经 extraResources 放在 resources 根目录。
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, fileName))
  }
  candidates.push(path.join(__dirname, fileName))
  candidates.push(path.join(__dirname, '../electron/', fileName))
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate
      }
    } catch (e) {
      /* existsSync 异常时继续尝试下一个候选路径 */
    }
  }
  return null
}

/**
 * PowerShell 错误输出前缀：onenote-search.ps1 捕获异常后以该前缀输出，
 * 主进程据此把原始异常信息转换为友好中文提示。
 */
const ONENOTE_ERROR_PREFIX = '__ONENOTE_ERROR__'

/**
 * 通过 Windows 自带 PowerShell 桥接调用 OneNote COM FindPages 搜索笔记页面。
 *
 * 桥接方式：spawn powershell.exe 执行 electron/onenote-search.ps1，
 * 关键词仅通过 -Keyword 命令行参数传入（不拼接进脚本文本，天然免注入/转义问题）；
 * 脚本 stdout 输出 FindPages 的层级 XML，异常时输出 `__ONENOTE_ERROR__` 前缀信息。
 * @param {string} keyword 搜索关键词
 * @returns {Promise<{items: Array, error: (string|null)}>}
 */
function onenoteSearch(keyword) {
  return new Promise((resolve) => {
    const ps1Path = resolvePs1Path()
    if (!ps1Path) {
      resolve({
        items: [],
        error: '未找到 onenote-search.ps1 脚本，无法调用 OneNote 搜索。请确认应用安装完整。',
      })
      return
    }

    let child
    let timer

    const finish = (value) => {
      if (timer) {
        clearTimeout(timer)
      }
      resolve(value)
    }

    try {
      child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          ps1Path,
          '-Keyword',
          keyword,
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 10000 }
      )
    } catch (err) {
      return finish({
        items: [],
        error: `无法启动 PowerShell：${err.message}。请确认系统已自带 Windows PowerShell。`,
      })
    }

    // 兜底超时，避免 OneNote COM 无响应时进程挂起（spawn timeout 之外再保险一层）。
    const timeoutMs = 10000
    timer = setTimeout(() => {
      try {
        if (child && !child.killed) {
          child.kill()
        }
      } catch (e) {
        /* noop */
      }
      finish({ items: [], error: 'OneNote 搜索超时（10 秒），请确认 OneNote 桌面版可以正常打开。' })
    }, timeoutMs)

    let stdout = ''
    let stderr = ''

    child.on('error', (err) => {
      // spawn 失败（如 powershell.exe 不在 PATH）：给出友好提示，不崩溃。
      finish({
        items: [],
        error: `无法启动 PowerShell（powershell.exe）。请确认 Windows PowerShell 可用。(${err.message})`,
      })
    })

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })

    child.on('close', () => {
      const output = stdout.trim()

      // 拆分摘抄段：脚本在 FindPages XML 后追加 __ONENOTE_EXCERPTS__ + JSON（pageId -> 摘抄）。
      const EXCERPT_MARKER = '__ONENOTE_EXCERPTS__'
      let xmlPart = output
      let excerptMap = {}
      const markerIdx = output.indexOf(EXCERPT_MARKER)
      if (markerIdx !== -1) {
        xmlPart = output.slice(0, markerIdx).trim()
        const jsonPart = output.slice(markerIdx + EXCERPT_MARKER.length).trim()
        try {
          excerptMap = JSON.parse(jsonPart || '{}')
        } catch (e) {
          excerptMap = {}
        }
      }

      // 诊断日志：把 OneNote 桥接的原始返回打进 dev 终端，便于现场定位（临时）。
      console.log(
        `[onenote] keyword="${keyword}" stdout=${output.length}字节 ` +
        `stderr=${stderr.trim() ? JSON.stringify(stderr.trim().slice(0, 160)) : '(空)'} ` +
        `错误前缀=${xmlPart.startsWith(ONENOTE_ERROR_PREFIX) ? 'Y' : 'N'} ` +
        `摘抄=${Object.keys(excerptMap).length}条`
      )

      // 脚本捕获到异常：以 __ONENOTE_ERROR__ 前缀输出，转为友好错误。
      if (xmlPart.startsWith(ONENOTE_ERROR_PREFIX)) {
        const detail = xmlPart.slice(ONENOTE_ERROR_PREFIX.length).trim()
        finish({
          items: [],
          error: `无法调用 OneNote COM，请确认已安装 OneNote 桌面版。(${detail})`,
        })
        return
      }

      if (!xmlPart) {
        // 无输出：可能是无匹配（正常）或 PowerShell 报错。
        finish(
          stderr.trim()
            ? { items: [], error: `OneNote 搜索返回错误：${stderr.trim()}` }
            : { items: [], error: 'OneNote 未返回搜索结果（可能无匹配或未启用搜索）。' }
        )
        return
      }

      // 正常路径：解析 XML 得到页面列表，并合并内容摘抄（关键字可能在正文而非标题）。
      const items = parseOneNoteXml(xmlPart).map((it) => ({
        ...it,
        excerpt: excerptMap[it.id] || null,
      }))
      finish({ items, error: null })
    })
  })
}

// ====================================================================
// 搜索路 3：项目速查（扫描项目根目录，生成一句话总结与类型标签）
// ------------------------------------------------------------------
// 移植自 myws-mgr/proj.ps1 的项目速查能力：遍历常用项目根目录的一级子目录，
// 按 manifest → README → 代码头注释 → Office 文档标题 的优先级生成总结，
// 并按名称/位置/标签/总结/路径做关键字 AND 过滤。
// ====================================================================

/** 项目扫描根目录（与 proj.ps1 保持一致）。 */
const PROJECT_ROOTS = [
  'C:\\VOLCANO\\myws',
  'C:\\Users\\adminlocal\\.trae-cn\\projects',
  'C:\\Users\\adminlocal\\WorkBuddy',
]

/** 代码文件扩展名（用于代码头注释总结）。 */
const CODE_EXTS = new Set(['.py', '.ps1', '.sh', '.js', '.ts', '.go', '.rs'])

/** 扩展名 → 类型标签映射。 */
const EXT_TAG_MAP = {
  '.ps1': 'PowerShell', '.py': 'Python', '.sh': 'Shell', '.c': 'C', '.cpp': 'C++', '.h': 'C/C++头文件',
  '.js': 'JS', '.ts': 'TS', '.cs': 'C#', '.java': 'Java', '.go': 'Go', '.rs': 'Rust',
  '.md': '文档', '.docx': 'Word', '.xlsx': 'Excel', '.pptx': 'PPT', '.pdf': 'PDF',
  '.sln': 'VS解决方案', '.vcxproj': 'VS工程', '.uvprojx': 'Keil工程', '.elf': '固件',
}

/**
 * 取多行文本中第一行有实际内容的行（跳过空行/HTML 标记行/图片徽章行，截断到 maxLen）。
 * @param {string} text 原始文本
 * @param {number} maxLen 最大长度
 * @returns {string|null}
 */
function firstMeaningfulLine(text, maxLen = 90) {
  if (!text) return null
  for (const raw of text.split('\n')) {
    let line = raw.trim()
    if (!line) continue
    // 去掉 markdown 标记与 README 锚点标记
    line = line.replace(/^#+\s*/, '').replace(/^\*\*|^\*|^- /, '')
    line = line.replace(/<a\s+name="[^"]*"\s*>\s*/g, '').replace(/<\/a>/g, '')
    if (/^</.test(line) || /^!\[/.test(line)) continue
    if (line.length > maxLen) line = line.slice(0, maxLen) + '…'
    return line
  }
  return null
}

/**
 * 读取文件前 n 行（UTF-8，读取失败返回空数组）。
 * @param {string} filePath 文件路径
 * @param {number} n 行数
 * @returns {string[]}
 */
function readHeadLines(filePath, n) {
  try {
    const content = fs.readFileSync(filePath, 'utf8')
    return content.split(/\r?\n/).slice(0, n)
  } catch (e) {
    return []
  }
}

/**
 * manifest 描述（package.json / pyproject.toml / go.mod / Cargo.toml / pom.xml）。
 * @param {string} dir 项目目录
 * @returns {{tag: string, summary: string}|null}
 */
function getManifestSummary(dir) {
  // package.json
  const pj = path.join(dir, 'package.json')
  if (fs.existsSync(pj)) {
    try {
      const json = JSON.parse(fs.readFileSync(pj, 'utf8'))
      const d = json.description || json.name
      if (d) return { tag: 'Node.js', summary: d }
    } catch (e) {
      return { tag: 'Node.js', summary: '' }
    }
  }
  // pyproject.toml
  const py = path.join(dir, 'pyproject.toml')
  if (fs.existsSync(py)) {
    const m = readHeadLines(py, 30).map((l) => l.match(/^\s*description\s*=\s*"([^"]+)"/)).find(Boolean)
    if (m) return { tag: 'Python', summary: m[1] }
    return { tag: 'Python', summary: '' }
  }
  // go.mod
  if (fs.existsSync(path.join(dir, 'go.mod'))) return { tag: 'Go', summary: '' }
  // Cargo.toml
  const cargo = path.join(dir, 'Cargo.toml')
  if (fs.existsSync(cargo)) {
    const m = readHeadLines(cargo, 30).map((l) => l.match(/^\s*description\s*=\s*"([^"]+)"/)).find(Boolean)
    if (m) return { tag: 'Rust', summary: m[1] }
    return { tag: 'Rust', summary: '' }
  }
  // pom.xml
  if (fs.existsSync(path.join(dir, 'pom.xml'))) return { tag: 'Java/Maven', summary: '' }
  return null
}

/**
 * 顶层 README 一句话总结（readme/read_me/说明 .md/.txt/.rst）。
 * @param {string} dir 项目目录
 * @returns {string|null}
 */
function getReadmeSummary(dir) {
  let files = []
  try { files = fs.readdirSync(dir) } catch (e) { return null }
  const readme = files.find((f) => /^(readme|read_me|说明)\.(md|txt|rst)$/i.test(f))
  if (readme) {
    return firstMeaningfulLine(readHeadLines(path.join(dir, readme), 15).join('\n'))
  }
  return null
}

/**
 * 下一级子目录中的 README 总结（如 docs/README.md），带 [子目录名] 前缀。
 * @param {string} dir 项目目录
 * @returns {string|null}
 */
function getSubReadmeSummary(dir) {
  let subDirs = []
  try {
    subDirs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.'))
  } catch (e) {
    return null
  }
  for (const sub of subDirs) {
    let files = []
    try { files = fs.readdirSync(path.join(dir, sub.name)) } catch (e) { continue }
    const rm = files.find((f) => /^(readme|说明)\.(md|txt)$/i.test(f))
    if (rm) {
      const line = firstMeaningfulLine(readHeadLines(path.join(dir, sub.name, rm), 10).join('\n'))
      if (line) return `[${sub.name}] ${line}`
    }
  }
  return null
}

/**
 * 从 docx/pptx（zip 容器）中读取 docProps/core.xml 的 <dc:title>。
 * 零依赖实现：手工解析 zip 中央目录 + zlib.inflateRawSync 解压目标条目。
 * @param {string} zipPath docx/pptx 文件路径
 * @returns {string|null} 文档标题；读取失败返回 null
 */
function readDocxTitle(zipPath) {
  try {
    const buf = fs.readFileSync(zipPath)
    // 从文件尾向前找 EOCD 签名（0x06054b50）
    let eocd = -1
    for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65536; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
    }
    if (eocd < 0) return null
    const totalEntries = buf.readUInt16LE(eocd + 10)
    let p = buf.readUInt32LE(eocd + 16)
    for (let n = 0; n < totalEntries; n++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) break
      const method = buf.readUInt16LE(p + 10)
      const compSize = buf.readUInt32LE(p + 20)
      const nameLen = buf.readUInt16LE(p + 28)
      const extraLen = buf.readUInt16LE(p + 30)
      const commentLen = buf.readUInt16LE(p + 32)
      const localOff = buf.readUInt32LE(p + 42)
      const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
      if (name.toLowerCase() === 'docprops/core.xml') {
        // 本地文件头（30 字节）的 name/extra 长度可能与中央目录不同，需单独读取
        const lNameLen = buf.readUInt16LE(localOff + 26)
        const lExtraLen = buf.readUInt16LE(localOff + 28)
        const dataStart = localOff + 30 + lNameLen + lExtraLen
        const data = buf.subarray(dataStart, dataStart + compSize)
        const xml = (method === 0 ? data : zlib.inflateRawSync(data)).toString('utf8')
        const t = xml.match(/<dc:title>([\s\S]*?)<\/dc:title>/)
        return t ? t[1].trim() : null
      }
      p += 46 + nameLen + extraLen + commentLen
    }
  } catch (e) {
    /* 损坏或非标准 zip，忽略 */
  }
  return null
}

/**
 * Office 文档内嵌标题总结（docx/pptx，最多看前 3 个）。
 * @param {fs.Dirent[]} entries 目录条目
 * @param {string} dir 项目目录
 * @returns {string|null}
 */
function getDocTitle(entries, dir) {
  const docs = entries.filter((e) => !e.isDirectory() && (e.name.endsWith('.docx') || e.name.endsWith('.pptx'))).slice(0, 3)
  for (const d of docs) {
    const tag = d.name.endsWith('.docx') ? 'Word' : 'PPT'
    let title = readDocxTitle(path.join(dir, d.name))
    if (!title) title = d.name.replace(/\.(docx|pptx)$/i, '')
    return `[${tag}] ${title}`
  }
  return null
}

/**
 * 代码文件头部注释总结（py docstring / ps1 .SYNOPSIS / 行注释），入口文件优先。
 * @param {fs.Dirent[]} entries 目录条目
 * @param {string} dir 项目目录
 * @returns {string|null}
 */
function getCodeFileSummary(entries, dir) {
  const files = entries.filter((e) => !e.isDirectory() && CODE_EXTS.has(path.extname(e.name).toLowerCase()))
  if (files.length === 0) return null
  // 入口文件优先（main/run/app/index/start 开头）
  const prioritized = [
    ...files.filter((f) => /^(main|run|app|index|start)/i.test(path.parse(f.name).name)),
    ...files.filter((f) => !/^(main|run|app|index|start)/i.test(path.parse(f.name).name)),
  ]
  for (const f of prioritized.slice(0, 5)) {
    const full = path.join(dir, f.name)
    const ext = path.extname(f.name).toLowerCase()
    const lines = readHeadLines(full, ext === '.ps1' ? 40 : 25)
    let desc = null
    if (ext === '.py') {
      const body = []
      let inDoc = false
      let quote = null
      for (const l of lines) {
        const t = l.trim()
        if (inDoc) {
          if (t === quote) break
          body.push(t)
          continue
        }
        if (!t) continue
        if (/^#!/.test(t)) continue
        if (t.startsWith('"""') || t.startsWith("'''")) {
          quote = t.slice(0, 3)
          if (t.length > 3) { body.push(t.slice(3)); break }
          inDoc = true
          continue
        }
        if (t.startsWith('#')) {
          if (/^#\s*(coding|encoding|-\*)/.test(t)) continue
          const clean = t.replace(/^#+/, '').trim()
          if (/^(Copyright|Created by|SPDX|Licensed)/.test(clean)) break
          body.push(clean)
          continue
        }
        break
      }
      desc = firstMeaningfulLine(
        body
          .map((x) => {
            for (const suf of ['"""', "'''", '*/']) {
              while (x.endsWith(suf)) x = x.slice(0, x.length - suf.length)
            }
            return x.trim()
          })
          .filter(Boolean)
          .join('\n'),
        70
      )
    } else if (ext === '.ps1') {
      const text = lines.join('\n')
      const m = text.match(/<#[\s\S]*?\.SYNOPSIS\s+([\s\S]+?)(\.[A-Z][A-Za-z]+|#>)/)
      if (m) desc = firstMeaningfulLine(m[1], 70)
    } else {
      const body = []
      for (const l of lines) {
        const t = l.trim()
        if (!t) continue
        if (/^#!/.test(t)) continue
        if (/^(\/\/|#|\/\*|\*)/.test(t)) {
          const clean = t.replace(/^(\/\/+|#+|\/\*+|\*+)/, '').trim()
          if (/^(Copyright|Created by|SPDX|Licensed)/.test(clean)) break
          body.push(clean)
          continue
        }
        break
      }
      desc = firstMeaningfulLine(
        body
          .map((x) => {
            for (const suf of ['"""', "'''", '*/']) {
              while (x.endsWith(suf)) x = x.slice(0, x.length - suf.length)
            }
            return x.trim()
          })
          .filter(Boolean)
          .join('\n'),
        70
      )
    }
    if (desc) return `[${f.name}] ${desc}`
  }
  return null
}

/**
 * 类型标签：统计文件扩展名分布（Top 4）+ git 标记。
 * @param {fs.Dirent[]} entries 目录条目
 * @returns {string[]}
 */
function getTypeTags(entries) {
  const tags = []
  const names = entries.map((e) => e.name)
  if (names.includes('.git')) tags.push('git')
  const counts = new Map()
  for (const e of entries) {
    if (e.isDirectory()) continue
    const ext = path.extname(e.name).toLowerCase()
    if (!ext) continue
    counts.set(ext, (counts.get(ext) || 0) + 1)
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
  for (const [ext] of top) {
    const tag = EXT_TAG_MAP[ext]
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  return tags
}

/**
 * 为单个项目目录生成总结/标签/修改时间。
 * 优先级：manifest → README（顶层→子目录）→ 代码头注释 → Office 文档标题 → 兜底文件名列表。
 * @param {string} dir 项目目录
 * @returns {{empty: boolean, summary: string, tags: string[], mtime: string}}
 */
function getProjectSummary(dir) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    return { empty: true, summary: '(无法读取)', tags: [], mtime: '' }
  }

  // 空目录
  if (entries.length === 0) {
    return { empty: true, summary: '(空目录)', tags: [], mtime: '' }
  }

  // 壳目录：没有文件、只有一个子目录 → 递归看里面
  const files = entries.filter((e) => !e.isDirectory())
  const dirs = entries.filter((e) => e.isDirectory())
  if (files.length === 0 && dirs.length === 1) {
    const inner = getProjectSummary(path.join(dir, dirs[0].name))
    inner.summary = `[${dirs[0].name}] ${inner.summary}`
    inner.tags = inner.tags.filter((t) => t !== 'git')
    return inner
  }

  let summary = null
  let tags = []
  // 1. manifest 描述优先
  const manifest = getManifestSummary(dir)
  if (manifest) {
    tags.push(manifest.tag)
    summary = manifest.summary
  }
  // 2. README（顶层 → 子目录）
  if (!summary) summary = getReadmeSummary(dir)
  if (!summary) summary = getSubReadmeSummary(dir)
  // 3. 代码文件头部注释
  if (!summary) summary = getCodeFileSummary(entries, dir)
  // 4. Office 文档内嵌标题
  if (!summary) summary = getDocTitle(entries, dir)
  // 5. 兜底：列出文件名 / 子目录名
  if (!summary) {
    if (files.length > 0 && files.length <= 8) {
      summary = '文件: ' + files.slice(0, 6).map((f) => f.name).join(', ')
    } else if (dirs.length > 0) {
      const visible = dirs.filter((d) => !/^\./.test(d.name) && !['memory', 'outputs', '__pycache__', 'node_modules'].includes(d.name))
      if (visible.length > 0) {
        summary = '包含子目录: ' + visible.slice(0, 4).map((d) => d.name).join(', ')
      }
    }
    if (!summary) summary = files.length > 0 ? `${files.length} 个文件` : '(仅含隐藏目录)'
  }
  if (summary && summary.length > 100) summary = summary.slice(0, 100) + '…'

  // 类型标签补充（README 场景下也给出语言标签）
  if (tags.length === 0) tags = getTypeTags(entries)

  // 修改时间：取顶层条目的最新修改时间
  let mtime = ''
  try {
    const max = entries.reduce((acc, e) => {
      try {
        const t = fs.statSync(path.join(dir, e.name)).mtimeMs
        return Math.max(acc, t)
      } catch (err) {
        return acc
      }
    }, 0)
    if (max > 0) {
      const d = new Date(max)
      mtime = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
  } catch (e) { /* 保持空字符串 */ }

  return { empty: false, summary, tags, mtime }
}

/**
 * 扫描所有项目根目录，返回项目列表（按 位置+名称 排序）。
 * @returns {Array<{name: string, root: string, path: string, tags: string, summary: string, mtime: string, empty: boolean}>}
 */
function scanProjects() {
  const results = []
  for (const root of PROJECT_ROOTS) {
    if (!fs.existsSync(root)) continue
    // 根目录标签：取父目录名；父目录为 adminlocal 时取自身名
    let rootLabel = path.basename(path.dirname(root))
    if (rootLabel === 'adminlocal') rootLabel = path.basename(root)

    let dirs = []
    try {
      dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch (e) {
      continue
    }
    for (const d of dirs) {
      const full = path.join(root, d.name)
      const info = getProjectSummary(full)
      results.push({
        name: d.name,
        root: rootLabel,
        path: full,
        tags: (info.tags || []).join('/'),
        summary: info.summary,
        mtime: info.mtime,
        empty: info.empty,
      })
    }
  }
  results.sort((a, b) => (a.root + a.name).localeCompare(b.root + b.name, 'zh-CN'))
  return results
}

// ====================================================================
// IPC 处理
// ====================================================================

/**
 * 项目速查：扫描项目根目录并按关键字 AND 过滤（匹配 名称/位置/标签/总结/路径）。
 * @param {string} keyword 关键词（可含多个空格分隔的关键字）
 * @returns {Array<{name: string, root: string, path: string, tags: string, summary: string, mtime: string, empty: boolean}>}
 */
function projectSearch(keyword) {
  let items = scanProjects()
  const keywords = String(keyword || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  for (const kw of keywords) {
    items = items.filter(
      (it) => `${it.name} ${it.root} ${it.tags} ${it.summary} ${it.path}`.toLowerCase().includes(kw)
    )
  }
  return items
}

/** 各搜索路的显示名（用于错误信息前缀）。 */
const PANEL_LABELS = { everything: 'Everything', onenote: 'OneNote', projects: '项目速查' }

/**
 * 按搜索路名称执行单路搜索。
 * @param {string} panel 'everything' | 'onenote' | 'projects'
 * @param {string} keyword 关键词
 * @returns {Promise<{items: Array, error: string|null}>}
 */
function runPanelSearch(panel, keyword) {
  switch (panel) {
    case 'everything':
      return everythingSearch(keyword)
    case 'onenote':
      return onenoteSearch(keyword)
    case 'projects':
      return new Promise((resolve) => {
        try {
          resolve({ items: projectSearch(keyword), error: null })
        } catch (err) {
          resolve({ items: [], error: String(err && err.message ? err.message : err) })
        }
      })
    default:
      return Promise.resolve({ items: [], error: null })
  }
}

/**
 * 组合搜索：默认并行执行三路；渲染进程可传 panels 指定只执行部分搜索路
 * （放大面板优先单路执行，其余两路延后执行，提高首响速度）。返回结构：
 * {
 *   everything: { items: Array, error: string|null }（仅当执行该路时存在）,
 *   onenote:    { items: Array, error: string|null },
 *   projects:   { items: Array, error: string|null },
 *   errors:     string[]
 * }
 */
ipcMain.handle('search', async (_event, keyword, panels) => {
  const list =
    Array.isArray(panels) && panels.length
      ? panels.filter((p) => PANEL_LABELS[p])
      : ['everything', 'onenote', 'projects']

  const results = await Promise.all(list.map((p) => runPanelSearch(p, keyword)))

  const out = {}
  const errors = []
  list.forEach((p, i) => {
    out[p] = results[i]
    if (results[i].error) {
      errors.push(`${PANEL_LABELS[p]}：${results[i].error}`)
    }
  })
  return { ...out, errors }
})

/** 使用系统默认程序打开给定路径（文件或文件夹）。 */
ipcMain.handle('open-path', async (_event, filePath) => {
  try {
    await shell.openPath(filePath)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

/**
 * 在 OneNote 中跳转到指定页面：spawn PowerShell 执行 electron/onenote-navigate.ps1，
 * 通过 COM NavigateTo 以页面 hierarchy object ID 定位。
 * @param {string} pageId OneNote 页面 ID（搜索结果返回的 id）
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
ipcMain.handle('open-onenote', (_event, pageId) => {
  const ps1Path = resolvePs1Path('onenote-navigate.ps1')
  if (!ps1Path) {
    return Promise.resolve({
      ok: false,
      error: '未找到 onenote-navigate.ps1 脚本，请确认应用安装完整。',
    })
  }

  return new Promise((resolve) => {
    try {
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          ps1Path,
          '-PageId',
          String(pageId),
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 20000 }
      )
      let stdout = ''
      child.on('error', (err) => {
        resolve({ ok: false, error: `无法启动 PowerShell：${err.message}` })
      })
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString()
      })
      child.on('close', () => {
        const output = stdout.trim()
        if (output.startsWith(ONENOTE_ERROR_PREFIX)) {
          const detail = output.slice(ONENOTE_ERROR_PREFIX.length).trim()
          resolve({
            ok: false,
            error: `OneNote 页面跳转失败，请确认 OneNote 桌面版可用。(${detail})`,
          })
          return
        }
        resolve({ ok: true })
      })
    } catch (err) {
      resolve({ ok: false, error: String(err && err.message ? err.message : err) })
    }
  })
})
