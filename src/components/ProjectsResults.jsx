import { useMemo, useState } from 'react'
import {
  Paper,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Chip,
  Alert,
  Box,
  TextField,
  FormControl,
  Select,
  MenuItem,
  Button,
} from '@mui/material'
import FolderIcon from '@mui/icons-material/Folder'
import FolderOffIcon from '@mui/icons-material/FolderOff'
import SearchOffIcon from '@mui/icons-material/SearchOff'
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty'
import HighlightText from './HighlightText'
import PanelHeader from './PanelHeader'

/**
 * 项目速查结果展示（来自 myws-mgr proj.ps1 的项目扫描能力）。
 * - 关键字高亮；点击条目在资源管理器中打开项目目录；
 * - 过滤：包含文本 / 位置（根目录）/ 类型标签（动态收集自结果）；
 * - 放大：面板原位放大，显示完整路径 / 标签 / 总结 / 修改时间，支持复制路径。
 * @param {{data?: {items: Array, error: string|null}, query: string,
 *          expanded?: boolean, onToggleExpand?: () => void}} props
 */
export default function ProjectsResults({ data, query, pending, expanded, onToggleExpand }) {
  const items = data?.items ?? []
  const error = data?.error ?? null
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [filterRoot, setFilterRoot] = useState('')
  const [filterTag, setFilterTag] = useState('')

  // 位置 / 标签下拉选项：动态收集
  const roots = useMemo(
    () => [...new Set(items.map((it) => it.root))].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [items]
  )
  const tags = useMemo(
    () =>
      [...new Set(items.flatMap((it) => (it.tags || '').split('/')).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'zh-CN')
      ),
    [items]
  )

  // 客户端过滤：文本（名称/总结/路径）+ 位置 + 标签
  const filtered = useMemo(() => {
    const words = filterText.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return items.filter((it) => {
      const haystack = `${it.name} ${it.summary} ${it.path}`.toLowerCase()
      if (words.length && !words.every((w) => haystack.includes(w))) return false
      if (filterRoot && it.root !== filterRoot) return false
      if (filterTag && !(it.tags || '').split('/').includes(filterTag)) return false
      return true
    })
  }, [items, filterText, filterRoot, filterTag])

  const filterActive = filterText.trim() !== '' || filterRoot !== '' || filterTag !== ''
  // 过滤条件高亮词：文本 + 位置 + 标签（蓝色），让用户看到"为什么被过滤出来"
  const filterQuery = [filterText.trim(), filterRoot, filterTag].filter(Boolean).join(' ')

  // 显示上限：保证输入过滤时实时流畅（超长列表每次按键全量渲染会卡顿）
  const MAX_DISPLAY = 300
  const shown = filtered.slice(0, MAX_DISPLAY)
  const truncated = filtered.length > MAX_DISPLAY

  const filterBar = (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField
        size="small"
        sx={{ width: 170 }}
        placeholder="包含文本..."
        value={filterText}
        onChange={(e) => setFilterText(e.target.value)}
      />
      <FormControl size="small" sx={{ minWidth: 130 }}>
        <Select value={filterRoot} onChange={(e) => setFilterRoot(e.target.value)} displayEmpty>
          <MenuItem value="">全部位置</MenuItem>
          {roots.map((r) => (
            <MenuItem key={r} value={r}>
              {r}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <FormControl size="small" sx={{ minWidth: 130 }}>
        <Select value={filterTag} onChange={(e) => setFilterTag(e.target.value)} displayEmpty>
          <MenuItem value="">全部类型</MenuItem>
          {tags.map((t) => (
            <MenuItem key={t} value={t}>
              {t}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {filterActive && (
        <Box
          component="button"
          onClick={() => {
            setFilterText('')
            setFilterRoot('')
            setFilterTag('')
          }}
          sx={{ fontSize: 12, border: 'none', background: 'none', color: 'primary.main', cursor: 'pointer' }}
        >
          清除过滤
        </Box>
      )}
    </Box>
  )

  const openDir = (it) => window.api?.openPath?.(it.path)

  const copyPath = (it) => {
    try {
      navigator.clipboard?.writeText(it.path)
    } catch (e) {
      /* 忽略剪贴板失败 */
    }
  }

  const renderTags = (tags) =>
    (tags || '')
      .split('/')
      .filter(Boolean)
      .map((t) => (
        <Chip key={t} label={t} size="small" sx={{ height: 20, fontSize: 11 }} />
      ))

  const renderItems = (detailed) => (
    <List dense>
      {shown.map((it) => (
        <ListItemButton
          key={it.path}
          onClick={() => openDir(it)}
          title="点击在资源管理器中打开项目目录"
        >
          <ListItemIcon>
            {it.empty ? (
              <FolderOffIcon fontSize="small" className="text-gray-400" />
            ) : (
              <FolderIcon fontSize="small" color="primary" />
            )}
          </ListItemIcon>
          <ListItemText
            primary={
              <Box component="span" className="flex items-center gap-1 flex-wrap">
                <Box
                  component="span"
                  sx={{ fontWeight: 600, color: it.empty ? 'text.disabled' : 'text.primary' }}
                >
                  <HighlightText text={it.name} query={query} filterQuery={filterQuery} />
                </Box>
                {renderTags(it.tags)}
              </Box>
            }
            secondary={
              detailed ? (
                <Box sx={{ fontSize: 13 }}>
                  <Box>
                    <HighlightText text={it.summary} query={query} filterQuery={filterQuery} />
                  </Box>
                  <Box
                    sx={{
                      color: 'text.secondary',
                      wordBreak: 'break-all',
                      fontFamily: 'Consolas, monospace',
                      fontSize: 12,
                    }}
                  >
                    <HighlightText text={it.path} query={query} filterQuery={filterQuery} />
                  </Box>
                  <Box component="span" sx={{ color: 'text.disabled' }}>
                    位置: {it.root} · 修改: {it.mtime || '未知'}
                  </Box>
                  <Button
                    size="small"
                    variant="outlined"
                    sx={{ ml: 1, py: 0, fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation()
                      copyPath(it)
                    }}
                  >
                    复制路径
                  </Button>
                </Box>
              ) : (
                <>
                  <HighlightText text={it.summary} query={query} filterQuery={filterQuery} />
                  <Box component="span" sx={{ ml: 1, color: 'text.disabled' }}>
                    {it.root} · {it.mtime}
                  </Box>
                </>
              )
            }
            secondaryTypographyProps={
              detailed ? { component: 'div' } : { noWrap: true, title: `${it.summary}（${it.path}）` }
            }
          />
        </ListItemButton>
      ))}
    </List>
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
        <SearchOffIcon /> 未找到与“{query}”匹配的项目。
      </Box>
    )
  } else if (filtered.length === 0) {
    content = (
      <Box className="text-gray-500 mt-4 flex items-center gap-2">
        <SearchOffIcon /> 过滤条件下没有匹配的项目。
      </Box>
    )
  } else {
    content = renderItems(expanded)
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
        title="项目速查"
        expanded={expanded}
        onToggleExpand={onToggleExpand}
        filterOpen={filterOpen}
        onToggleFilter={() => setFilterOpen((v) => !v)}
        filterActive={filterActive}
        filterBar={filterBar}
      />
      <Typography variant="caption" color="text.secondary">
        共 {items.length ? `${filtered.length} / ${items.length}` : '0'} 个项目（点击打开目录）
        {truncated && '（仅渲染前 300 条，请输入过滤缩小范围）'}
      </Typography>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: expanded ? 'auto' : 'visible' }}>{content}</Box>
    </Paper>
  )
}
