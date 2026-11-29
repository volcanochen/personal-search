import { useMemo, useState, useRef, useEffect } from 'react'
import {
  Paper,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Alert,
  Box,
  TextField,
  FormControl,
  Select,
  MenuItem,
  IconButton,
  Tooltip,
  Popover,
  FormControlLabel,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TablePagination,
} from '@mui/material'
import SearchOffIcon from '@mui/icons-material/SearchOff'
import SettingsIcon from '@mui/icons-material/Settings'
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty'
import HighlightText from './HighlightText'
import PanelHeader from './PanelHeader'
import { getFileIcon, extOf } from './fileIcons'

/** 无扩展名在类型下拉框中的哨兵值。 */
const NO_EXT = '__noext__'

/** 展示配置默认值（localStorage 持久化，key: everything-display）。pageSize = 每页条数。 */
const DEFAULT_DISPLAY = { size: true, modified: true, created: false, pageSize: 300 }
const PAGE_SIZE_OPTIONS = [100, 200, 300, 500, 1000]
const STORAGE_KEY = 'everything-display'

function loadDisplayConfig() {
  try {
    return { ...DEFAULT_DISPLAY, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }
  } catch (e) {
    return { ...DEFAULT_DISPLAY }
  }
}

/** 字节数转可读文本（B/KB/MB/GB）。 */
function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n
  let i = -1
  do {
    v /= 1024
    i++
  } while (v >= 1024 && i < units.length - 1)
  return `${v.toFixed(1)} ${units[i]}`
}

/** ISO-8601 时间转短文本（去掉秒与毫秒）。 */
function formatTime(iso) {
  if (!iso) return ''
  return iso.replace(/:\d\d(\.\d+)?$/, '')
}

/**
 * Everything 文件搜索结果展示。
 * - 结果为对象（路径/大小/修改时间/创建时间，来自 es.exe -csv）；
 * - 图标与扩展名关联；关键字高亮（黄）+ 过滤条件高亮（蓝）；
 * - 放大视图按展示开关显示大小/修改时间/创建时间（设置按钮可配置并持久化）。
 * @param {{data?: {items: Array<{path: string, size: number, modified: string, created: string}>, error: string|null},
 *          query: string, expanded?: boolean, onToggleExpand?: () => void}} props
 */
export default function EverythingResults({ data, query, pending, expanded, onToggleExpand }) {
  const items = data?.items ?? []
  const error = data?.error ?? null
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [filterType, setFilterType] = useState('')
  const [display, setDisplay] = useState(loadDisplayConfig)
  const [settingsAnchor, setSettingsAnchor] = useState(null)

  const saveDisplay = (next) => {
    setDisplay(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch (e) {
      /* 持久化失败不影响使用 */
    }
  }

  // 类型下拉选项：从结果中动态收集扩展名，按出现次数排序
  const types = useMemo(() => {
    const counts = new Map()
    for (const it of items) {
      const ext = extOf(it.path)
      const key = ext || NO_EXT
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [items])

  const typeLabel = (key) =>
    key === NO_EXT ? '(无扩展名)' : `${key} (${types.find(([k]) => k === key)?.[1] ?? 0})`

  // 客户端过滤：文本多关键字 AND + 类型（均对路径判断）
  const filtered = useMemo(() => {
    const words = filterText.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return items.filter((it) => {
      const lower = it.path.toLowerCase()
      if (words.length && !words.every((w) => lower.includes(w))) return false
      if (filterType) {
        const ext = extOf(it.path) || NO_EXT
        if (ext !== filterType) return false
      }
      return true
    })
  }, [items, filterText, filterType])

  const filterActive = filterText.trim() !== '' || filterType !== ''
  // 过滤条件高亮词：文本 + 类型（蓝色），让用户看到"为什么被过滤出来"
  const filterQuery = [
    filterText.trim(),
    filterType && filterType !== NO_EXT ? filterType : '',
  ].filter(Boolean).join(' ')

  // 排序：点击列头切换排序字段与方向（仿 Everything 原生表格）
  const [sortField, setSortField] = useState('name')
  const [sortOrder, setSortOrder] = useState('asc')

  const fileNameOf = (it) => {
    const idx = Math.max(it.path.lastIndexOf('\\'), it.path.lastIndexOf('/'))
    return idx >= 0 ? it.path.slice(idx + 1) : it.path
  }

  const sorted = useMemo(() => {
    const dir = sortOrder === 'asc' ? 1 : -1
    const arr = [...filtered]
    arr.sort((a, b) => {
      switch (sortField) {
        case 'size':
          return ((a.size || 0) - (b.size || 0)) * dir
        case 'path': {
          const va = a.path.toLowerCase()
          const vb = b.path.toLowerCase()
          return va < vb ? -dir : va > vb ? dir : 0
        }
        case 'modified':
          return (a.modified || '').localeCompare(b.modified || '') * dir
        case 'created':
          return (a.created || '').localeCompare(b.created || '') * dir
        default: {
          const va = fileNameOf(a).toLowerCase()
          const vb = fileNameOf(b).toLowerCase()
          return va < vb ? -dir : va > vb ? dir : 0
        }
      }
    })
    return arr
  }, [filtered, sortField, sortOrder])

  // 分页：每页条数可配置（设置弹层），支持前后翻页
  const [page, setPage] = useState(0)
  const pageSize = display.pageSize || 300

  // 过滤/排序/数据/每页条数变化时回到第一页，避免停留在越界页
  useEffect(() => {
    setPage(0)
  }, [filterText, filterType, sortField, sortOrder, items, pageSize])

  const shown = sorted.slice(page * pageSize, page * pageSize + pageSize)
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  // ---- 列宽拖拽调整（拖列头右边缘，localStorage 持久化）----
  const DEFAULT_COL_WIDTHS = { name: 220, path: 400, size: 90, modified: 150, created: 150 }
  const COL_WIDTHS_KEY = 'everything-colwidths'
  const [colWidths, setColWidths] = useState(() => {
    try {
      return { ...DEFAULT_COL_WIDTHS, ...JSON.parse(localStorage.getItem(COL_WIDTHS_KEY) || '{}') }
    } catch (e) {
      return { ...DEFAULT_COL_WIDTHS }
    }
  })
  const resizingRef = useRef(null)

  const updateColWidth = (key, width) => {
    setColWidths((prev) => {
      const next = { ...prev, [key]: width }
      try {
        localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(next))
      } catch (e) {
        /* 持久化失败不影响使用 */
      }
      return next
    })
  }

  const startResize = (key, e) => {
    e.preventDefault()
    e.stopPropagation()
    resizingRef.current = {
      key,
      startX: e.clientX,
      startW: colWidths[key] || DEFAULT_COL_WIDTHS[key] || 120,
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (ev) => {
      const r = resizingRef.current
      if (!r) return
      updateColWidth(r.key, Math.max(60, Math.round(r.startW + ev.clientX - r.startX)))
    }
    const onUp = () => {
      resizingRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // 表格列：名称/路径固定，大小/时间列跟随展示开关
  const columns = [
    { key: 'name', label: '名称' },
    { key: 'path', label: '路径' },
    ...(display.size ? [{ key: 'size', label: '大小' }] : []),
    ...(display.modified ? [{ key: 'modified', label: '修改时间' }] : []),
    ...(display.created ? [{ key: 'created', label: '创建时间' }] : []),
  ]

  const filterBar = (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField
        size="small"
        sx={{ width: 180 }}
        placeholder="包含文本..."
        value={filterText}
        onChange={(e) => setFilterText(e.target.value)}
      />
      <FormControl size="small" sx={{ minWidth: 150 }}>
        <Select value={filterType} onChange={(e) => setFilterType(e.target.value)} displayEmpty>
          <MenuItem value="">全部类型</MenuItem>
          {types.map(([key]) => (
            <MenuItem key={key} value={key}>
              {typeLabel(key)}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {filterActive && (
        <Box
          component="button"
          onClick={() => {
            setFilterText('')
            setFilterType('')
          }}
          sx={{ fontSize: 12, border: 'none', background: 'none', color: 'primary.main', cursor: 'pointer' }}
        >
          清除过滤
        </Box>
      )}
    </Box>
  )

  /** 元数据行已由表格列替代（保留 formatSize/formatTime 供表格使用）。 */

  let content
  if (pending) {
    // 放大面板场景：该路搜索延后执行中
    content = (
      <Box className="text-gray-400 mt-4 flex items-center gap-2">
        <HourglassEmptyIcon fontSize="small" /> 该面板搜索延后执行中，稍后自动更新…
      </Box>
    )
  } else if (error) {
    content = (
      <Alert severity="warning" sx={{ mt: 2 }}>
        {error}
      </Alert>
    )
  } else if (items.length === 0) {
    content = (
      <Box className="text-gray-500 mt-4 flex items-center gap-2">
        <SearchOffIcon /> 在 Everything 中未找到与“{query}”匹配的文件。
      </Box>
    )
  } else if (filtered.length === 0) {
    content = (
      <Box className="text-gray-500 mt-4 flex items-center gap-2">
        <SearchOffIcon /> 过滤条件下没有匹配的结果。
      </Box>
    )
  } else if (expanded) {
    // 放大视图：仿 Everything 原生表格（名称/路径/大小/修改时间/创建时间），点击列头排序
    content = (
      <TableContainer sx={{ flex: 1, minHeight: 0 }}>
        <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', width: '100%' }}>
          <TableHead>
            <TableRow>
              {columns.map((col) => (
                <TableCell
                  key={col.key}
                  sortDirection={sortField === col.key ? sortOrder : false}
                  // 注意：不能覆盖 position（MUI stickyHeader 依赖 sticky 实现表头浮动）
                  sx={{ py: 1, width: colWidths[col.key], bgcolor: 'background.paper' }}
                >
                  <TableSortLabel
                    active={sortField === col.key}
                    direction={sortField === col.key ? sortOrder : 'asc'}
                    onClick={() => handleSort(col.key)}
                  >
                    {col.label}
                  </TableSortLabel>
                  {/* 列宽拖拽手柄：贴在列头右边缘，常显淡蓝色分隔条，悬停加亮 */}
                  <Box
                    onMouseDown={(e) => startResize(col.key, e)}
                    sx={{
                      position: 'absolute',
                      top: 0,
                      right: 0,
                      width: 7,
                      height: '100%',
                      cursor: 'col-resize',
                      '&::after': {
                        content: '""',
                        position: 'absolute',
                        top: 0,
                        right: 0,
                        width: 2,
                        height: '100%',
                        bgcolor: 'rgba(0, 0, 0, 0.18)',
                      },
                      '&:hover::after': {
                        width: 3,
                        bgcolor: 'primary.main',
                      },
                    }}
                  />
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.map((it, index) => {
              const { Icon, color } = getFileIcon(it.path)
              return (
                <TableRow
                  key={index}
                  hover
                  onClick={() => window.api?.openPath?.(it.path)}
                  sx={{ cursor: 'pointer' }}
                  title="点击用系统默认程序打开"
                >
                  <TableCell sx={{ overflow: 'hidden' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, overflow: 'hidden' }}>
                      <Icon sx={{ color, fontSize: 20, flexShrink: 0 }} />
                      <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={fileNameOf(it)}>
                        <HighlightText text={fileNameOf(it)} query={query} filterQuery={filterQuery} />
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell sx={{ overflow: 'hidden' }}>
                    <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'Consolas, monospace', fontSize: 12 }} title={it.path}>
                      <HighlightText text={it.path} query={query} filterQuery={filterQuery} />
                    </Box>
                  </TableCell>
                  {display.size && (
                    <TableCell sx={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {formatSize(it.size)}
                    </TableCell>
                  )}
                  {display.modified && (
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <HighlightText text={formatTime(it.modified)} query={query} filterQuery={filterQuery} />
                    </TableCell>
                  )}
                  {display.created && (
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <HighlightText text={formatTime(it.created)} query={query} filterQuery={filterQuery} />
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
    )
  } else {
    // 折叠视图：类型图标 + 完整路径
    content = (
      <List dense>
        {shown.map((it, index) => {
          const { Icon, color } = getFileIcon(it.path)
          return (
            <ListItemButton
              key={index}
              onClick={() => window.api?.openPath?.(it.path)}
              title="点击用系统默认程序打开"
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <Icon sx={{ color, fontSize: 20 }} />
              </ListItemIcon>
              <ListItemText
                primary={<HighlightText text={it.path} query={query} filterQuery={filterQuery} />}
                primaryTypographyProps={{ noWrap: true, title: it.path }}
              />
            </ListItemButton>
          )
        })}
      </List>
    )
  }

  /** 展示设置弹层内容（开关 + 每页条数）。 */
  const settingsPanel = (
    <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
        放大视图显示列
      </Typography>
      {[
        ['size', '文件大小'],
        ['modified', '修改时间'],
        ['created', '创建时间'],
      ].map(([key, label]) => (
        <FormControlLabel
          key={key}
          control={
            <Switch
              size="small"
              checked={!!display[key]}
              onChange={(e) => saveDisplay({ ...display, [key]: e.target.checked })}
            />
          }
          label={label}
          sx={{ '& .MuiFormControlLabel-label': { fontSize: 13 } }}
        />
      ))}
      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, mb: 0.5 }}>
        每页条数
      </Typography>
      <FormControl size="small" sx={{ width: 160 }}>
        <Select
          value={pageSize}
          onChange={(e) => saveDisplay({ ...display, pageSize: Number(e.target.value) })}
        >
          {PAGE_SIZE_OPTIONS.map((n) => (
            <MenuItem key={n} value={n}>
              {n} 条/页
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </Box>
  )

  return (
    <Paper
      elevation={2}
      sx={{
        p: 2,
        display: 'flex',
        flexDirection: 'column',
        height: expanded ? 'calc(100vh - 240px)' : 'auto',
        minHeight: 0,
      }}
    >
      <PanelHeader
        title="本机文件（Everything）"
        expanded={expanded}
        onToggleExpand={onToggleExpand}
        filterOpen={filterOpen}
        onToggleFilter={() => setFilterOpen((v) => !v)}
        filterActive={filterActive}
        filterBar={filterBar}
        extraAction={
          <Tooltip title="展示设置（大小/时间）">
            <IconButton size="small" onClick={(e) => setSettingsAnchor(e.currentTarget)}>
              <SettingsIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        }
      />
      <Typography variant="caption" color="text.secondary">
        共 {items.length ? `${filtered.length} / ${items.length}` : '0'} 条结果
        {filtered.length > 0 && `（第 ${page * pageSize + 1}-${Math.min((page + 1) * pageSize, filtered.length)} 条）`}
      </Typography>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflowY: expanded ? 'hidden' : 'visible',
        }}
      >
        {content}
      </Box>

      {/* 分页：上一页/下一页 + 每页条数 */}
      <TablePagination
        component="div"
        count={filtered.length}
        page={Math.min(page, pageCount - 1)}
        onPageChange={(e, p) => setPage(p)}
        rowsPerPage={pageSize}
        onRowsPerPageChange={(e) => saveDisplay({ ...display, pageSize: Number(e.target.value) })}
        rowsPerPageOptions={PAGE_SIZE_OPTIONS}
        labelRowsPerPage="每页"
        labelDisplayedRows={({ from, to, count }) => `${from}-${to} 条 / 共 ${count} 条`}
        sx={{ flexShrink: 0, borderTop: 1, borderColor: 'divider' }}
      />

      <Popover
        open={!!settingsAnchor}
        anchorEl={settingsAnchor}
        onClose={() => setSettingsAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {settingsPanel}
      </Popover>
    </Paper>
  )
}
