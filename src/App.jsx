import { useState } from 'react'
import { Box, Container, Grid, Typography, CircularProgress } from '@mui/material'
import SearchBar from './components/SearchBar'
import EverythingResults from './components/EverythingResults'
import OneNoteResults from './components/OneNoteResults'
import ProjectsResults from './components/ProjectsResults'

/**
 * 应用根组件：顶部统一搜索框 + 三列结果区（Everything / OneNote / 项目速查）。
 * 负责调用 window.api.search 并分发三路结果给对应展示组件。
 * 某一面板"放大"时在该列原位占满整行（xs=12），不再弹出对话框。
 * 放大状态下搜索：先执行放大面板这一路并立即显示，其余两路延后执行（提高首响速度）。
 */
const PANELS = ['everything', 'onenote', 'projects']

export default function App() {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [query, setQuery] = useState('')
  const [expandedPanel, setExpandedPanel] = useState(null)

  const toggleExpand = (name) => setExpandedPanel((cur) => (cur === name ? null : name))

  const handleSearch = async (keyword) => {
    if (!keyword || !keyword.trim()) {
      return
    }
    setQuery(keyword)
    setLoading(true)
    setResult(null)
    const kw = keyword.trim()
    try {
      if (expandedPanel) {
        // 第一阶段：只执行放大面板的搜索路，先出结果
        const first = await window.api.search(kw, [expandedPanel])
        setResult({
          everything: null,
          onenote: null,
          projects: null,
          [expandedPanel]: first[expandedPanel],
          errors: first.errors,
        })
        setLoading(false)
        // 第二阶段：延后执行其余两路，返回后自动补齐
        const rest = PANELS.filter((p) => p !== expandedPanel)
        const restRes = await window.api.search(kw, rest)
        setResult((prev) => ({
          ...prev,
          ...restRes,
          errors: [...(prev?.errors || []), ...(restRes.errors || [])],
        }))
      } else {
        const res = await window.api.search(kw)
        setResult(res)
      }
    } catch (err) {
      const msg = String(err && err.message ? err.message : err)
      const errRes = () => ({ items: [], error: msg })
      setResult({ everything: errRes(), onenote: errRes(), projects: errRes(), errors: [msg] })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box className="min-h-screen bg-slate-50">
      <Container maxWidth="xl" sx={{ py: 4 }}>
        <Typography variant="h4" gutterBottom>
          个人集成搜索
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          一次搜索，同时检索本机文件（Everything）、OneNote 笔记与本地项目。
        </Typography>

        <SearchBar onSearch={handleSearch} loading={loading} />

        {loading && (
          <Box sx={{ display: 'flex', justifyContent: 'center', my: 6 }}>
            <CircularProgress />
          </Box>
        )}

        {result && !loading && (
          <Grid container spacing={3} sx={{ mt: 1 }}>
            {/* 某面板放大时只显示该面板（其余暂时隐藏），未放大时三列并排 */}
            {(expandedPanel === null || expandedPanel === 'everything') && (
              <Grid item xs={12} md={expandedPanel === 'everything' ? 12 : 4}>
                <EverythingResults
                  data={result.everything}
                  query={query}
                  pending={result.everything == null}
                  expanded={expandedPanel === 'everything'}
                  onToggleExpand={() => toggleExpand('everything')}
                />
              </Grid>
            )}
            {(expandedPanel === null || expandedPanel === 'onenote') && (
              <Grid item xs={12} md={expandedPanel === 'onenote' ? 12 : 4}>
                <OneNoteResults
                  data={result.onenote}
                  query={query}
                  pending={result.onenote == null}
                  expanded={expandedPanel === 'onenote'}
                  onToggleExpand={() => toggleExpand('onenote')}
                />
              </Grid>
            )}
            {(expandedPanel === null || expandedPanel === 'projects') && (
              <Grid item xs={12} md={expandedPanel === 'projects' ? 12 : 4}>
                <ProjectsResults
                  data={result.projects}
                  query={query}
                  pending={result.projects == null}
                  expanded={expandedPanel === 'projects'}
                  onToggleExpand={() => toggleExpand('projects')}
                />
              </Grid>
            )}
          </Grid>
        )}
      </Container>
    </Box>
  )
}
