import { Box } from '@mui/material'

/**
 * 按关键词把文本切分为 高亮/普通 片段。
 * - 不区分大小写；
 * - query / filterQuery 均支持空格分隔的多个关键字，任意命中即标记；
 * - 多个命中区间自动合并（避免嵌套标记）；
 * - 重叠时搜索关键词（黄色）优先于过滤条件（蓝色）。
 * @param {string} text 原始文本
 * @param {string} query 搜索关键词
 * @param {string} [filterQuery] 过滤条件文本（高亮颜色不同）
 * @returns {Array<{text: string, hit: false|'keyword'|'filter'}>}
 */
export function splitHighlight(text, query, filterQuery) {
  const str = text == null ? '' : String(text)
  const keywordTerms = [...new Set((query || '').trim().toLowerCase().split(/\s+/).filter(Boolean))]
  const filterTerms = [...new Set((filterQuery || '').trim().toLowerCase().split(/\s+/).filter(Boolean))]
    .filter((t) => !keywordTerms.includes(t))
  if (!str || (keywordTerms.length === 0 && filterTerms.length === 0)) {
    return [{ text: str, hit: false }]
  }

  const lower = str.toLowerCase()
  const collect = (terms) => {
    const ranges = []
    for (const kw of terms) {
      let idx = 0
      while ((idx = lower.indexOf(kw, idx)) !== -1) {
        ranges.push([idx, idx + kw.length])
        idx += kw.length
      }
    }
    ranges.sort((a, b) => a[0] - b[0])
    const merged = []
    for (const [s, e] of ranges) {
      const last = merged[merged.length - 1]
      if (last && s < last[1]) {
        last[1] = Math.max(last[1], e)
      } else {
        merged.push([s, e])
      }
    }
    return merged
  }

  const keywordRanges = collect(keywordTerms)
  // 过滤区间先合并，再挖去关键词已覆盖的部分（关键词优先）
  const rawFilterRanges = collect(filterTerms)
  const filterRanges = []
  for (const [s, e] of rawFilterRanges) {
    let cur = s
    for (const [ks, ke] of keywordRanges) {
      if (ks >= e || ke <= cur) continue
      if (ks > cur) filterRanges.push([cur, ks])
      cur = Math.max(cur, ke)
      if (cur >= e) break
    }
    if (cur < e) filterRanges.push([cur, e])
  }

  const segments = []
  const emit = (start, end) => {
    if (end <= start) return
    // 检查 [start, end) 是否整体落在某类区间内（区间互不重叠）
    const isKeyword = keywordRanges.some(([s, e]) => s <= start && e >= end)
    const isFilter = !isKeyword && filterRanges.some(([s, e]) => s <= start && e >= end)
    segments.push({ text: str.slice(start, end), hit: isKeyword ? 'keyword' : isFilter ? 'filter' : false })
  }
  const points = [
    ...new Set(
      [0, str.length,
        ...keywordRanges.flat(),
        ...filterRanges.flat()].filter((p) => p >= 0 && p <= str.length)
    ),
  ].sort((a, b) => a - b)
  for (let i = 0; i < points.length - 1; i++) {
    emit(points[i], points[i + 1])
  }
  return segments
}

/** 两级高亮的颜色：搜索关键词黄色，过滤条件蓝色。 */
const HIT_COLORS = {
  keyword: '#ffe58f',
  filter: '#90caf9',
}

/**
 * 关键字高亮文本：搜索关键词黄色底纹、过滤条件蓝色底纹。
 * 让用户直观看到"为什么这条结果被搜索到 / 为什么被过滤出来"。
 * @param {{text: string, query: string, filterQuery?: string, sx?: object}} props
 */
export default function HighlightText({ text, query, filterQuery, sx }) {
  return (
    <>
      {splitHighlight(text, query, filterQuery).map((seg, i) =>
        seg.hit ? (
          <Box
            key={i}
            component="mark"
            sx={{
              bgcolor: HIT_COLORS[seg.hit],
              color: 'inherit',
              borderRadius: 0.5,
              px: 0.25,
              ...sx,
            }}
          >
            {seg.text}
          </Box>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  )
}
