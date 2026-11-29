import { useMemo, useState } from 'react'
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
  Chip,
} from '@mui/material'
import MenuBookIcon from '@mui/icons-material/MenuBook'
import SearchOffIcon from '@mui/icons-material/SearchOff'
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty'
import HighlightText from './HighlightText'
import PanelHeader from './PanelHeader'

/** 从层级路径取笔记本名（第一段）；无路径时归为 (未归类)。 */
function notebookOf(path) {
  if (!path) return '(未归类)'
  const idx = path.indexOf(' / ')
  return idx > 0 ? path.slice(0, idx) : path
}

/**
 * OneNote 笔记搜索结果展示。
 * - 关键字高亮（标题/层级路径/内容摘抄）；点击条目跳转到 OneNote 对应页面；
 * - 过滤：包含文本 / 笔记本（动态收集自结果）；
 * - 放大：面板原位放大，显示每条结果的层级路径与命中内容摘抄。
 * @param {{data?: {items: Array<{title: string, id: string, path: string, excerpt?: string|null}>, error: string|null},
 *          query: string, expanded?: boolean, onToggleExpand?: () => void}} props
 */
export default function OneNoteResults({ data, query, pending, expanded, onToggleExpand }) {
  const items = data?.items ?? []
  const error = data?.error ?? null
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [filterNotebook, setFilterNotebook] = useState('')
  const [navError, setNavError] = useState(null)

  // 笔记本下拉选项：从结果中动态收集
  const notebooks = useMemo(
    () => [...new Set(items.map((it) => notebookOf(it.path)))].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [items]
  )

  // 客户端过滤：文本（标题/路径/摘抄）+ 笔记本
  const filtered = useMemo(() => {
    const words = filterText.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return items.filter((it) => {
      const haystack = `${it.title} ${it.path || ''} ${it.excerpt || ''}`.toLowerCase()
      if (words.length && !words.every((w) => haystack.includes(w))) return false
      if (filterNotebook && notebookOf(it.path) !== filterNotebook) return false
      return true
    })
  }, [items, filterText, filterNotebook])

  const filterActive = filterText.trim() !== '' || filterNotebook !== ''
  // 过滤条件高亮词：文本 + 笔记本名（蓝色），让用户看到"为什么被过滤出来"
  const filterQuery = [filterText.trim(), filterNotebook].filter(Boolean).join(' ')

  // 显示上限：保证输入过滤时实时流畅（超长列表每次按键全量渲染会卡顿）
  const MAX_DISPLAY = 300
  const shown = filtered.slice(0, MAX_DISPLAY)
  const truncated = filtered.length > MAX_DISPLAY

  const filterBar = (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField
        size="small"
        sx={{ width: 180 }}
        placeholder="包含文本..."
        value={filterText}
        onChange={(e) => setFilterText(e.target.value)}
      />
      <FormControl size="small" sx={{ minWidth: 160 }}>
        <Select value={filterNotebook} onChange={(e) => setFilterNotebook(e.target.value)} displayEmpty>
          <MenuItem value="">全部笔记本</MenuItem>
          {notebooks.map((nb) => (
            <MenuItem key={nb} value={nb}>
              {nb}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {filterActive && (
        <Box
          component="button"
          onClick={() => {
            setFilterText('')
            setFilterNotebook('')
          }}
          sx={{ fontSize: 12, border: 'none', background: 'none', color: 'primary.main', cursor: 'pointer' }}
        >
          清除过滤
        </Box>
      )}
    </Box>
  )

  /** 点击条目 → IPC → PowerShell 桥接 COM NavigateTo 跳转页面。 */
  const openPage = async (page) => {
    setNavError(null)
    try {
      const res = await window.api?.openOneNotePage?.(page.id)
      if (res && !res.ok) {
        setNavError(res.error || 'OneNote 页面跳转失败。')
      }
    } catch (err) {
      setNavError(String(err && err.message ? err.message : err))
    }
  }

  /** 单条结果的基础内容（折叠/放大共用）。 */
  const renderItem = (page) => (
    <ListItemButton key={page.id} onClick={() => openPage(page)} title="点击在 OneNote 中打开该页面">
      <ListItemIcon>
        <MenuBookIcon fontSize="small" />
      </ListItemIcon>
      <ListItemText
        primary={<HighlightText text={page.title} query={query} filterQuery={filterQuery} />}
        secondary={
          <Box sx={{ fontSize: 13 }}>
            <Chip
              size="small"
              label={<HighlightText text={page.path || '(未归类)'} query={query} filterQuery={filterQuery} />}
              variant="outlined"
              sx={{ maxWidth: '100%' }}
            />
            {/* 放大视图：显示命中内容摘抄（关键字可能在正文而非标题） */}
            {expanded && page.excerpt && (
              <Box
                sx={{
                  mt: 0.5,
                  p: 0.5,
                  pl: 1,
                  borderLeft: 3,
                  borderColor: 'warning.light',
                  bgcolor: 'grey.50',
                  fontSize: 12,
                  color: 'text.secondary',
                  wordBreak: 'break-all',
                }}
              >
                <HighlightText text={page.excerpt} query={query} filterQuery={filterQuery} />
              </Box>
            )}
          </Box>
        }
        secondaryTypographyProps={{ component: 'div' }}
      />
    </ListItemButton>
  )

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
        <SearchOffIcon /> 在 OneNote 中未找到与“{query}”匹配的页面。
      </Box>
    )
  } else if (filtered.length === 0) {
    content = (
      <Box className="text-gray-500 mt-4 flex items-center gap-2">
        <SearchOffIcon /> 过滤条件下没有匹配的结果。
      </Box>
    )
  } else {
    content = <List dense>{shown.map(renderItem)}</List>
  }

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
        title="OneNote 笔记"
        expanded={expanded}
        onToggleExpand={onToggleExpand}
        filterOpen={filterOpen}
        onToggleFilter={() => setFilterOpen((v) => !v)}
        filterActive={filterActive}
        filterBar={filterBar}
      />
      <Typography variant="caption" color="text.secondary">
        共 {items.length ? `${filtered.length} / ${items.length}` : '0'} 条结果（点击条目跳转到 OneNote 页面）
        {truncated && '（仅渲染前 300 条，请输入过滤缩小范围）'}
      </Typography>
      {navError && (
        <Alert severity="error" sx={{ mt: 1 }} onClose={() => setNavError(null)}>
          {navError}
        </Alert>
      )}
      <Box sx={{ flex: 1, minHeight: 0, overflowY: expanded ? 'auto' : 'visible' }}>{content}</Box>
    </Paper>
  )
}
