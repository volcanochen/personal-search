import { Box, Typography, IconButton, Tooltip } from '@mui/material'
import FilterListIcon from '@mui/icons-material/FilterList'
import OpenInFullIcon from '@mui/icons-material/OpenInFull'
import CloseFullscreenIcon from '@mui/icons-material/CloseFullscreen'

/**
 * 结果面板头部：标题 + 过滤按钮 + 放大/还原按钮。
 * - filterOpen：过滤条是否展开；
 * - filterActive：是否有生效中的过滤条件（用于高亮过滤按钮）；
 * - filterBar：过滤条内容（各面板自定义的输入框/下拉框）。
 * @param {{title: string, expanded?: boolean, onToggleExpand?: () => void,
 *          filterOpen?: boolean, onToggleFilter?: () => void, filterActive?: boolean,
 *          filterBar?: *, extraAction?: *}} props
 */
export default function PanelHeader({
  title,
  expanded,
  onToggleExpand,
  filterOpen,
  onToggleFilter,
  filterActive,
  filterBar,
  extraAction,
}) {
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        <Typography variant="h6" sx={{ flex: 1 }}>
          {title}
        </Typography>
        {extraAction}
        <Tooltip title="过滤结果">
          <IconButton
            size="small"
            onClick={onToggleFilter}
            color={filterActive || filterOpen ? 'primary' : 'default'}
          >
            <FilterListIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title={expanded ? '还原大小' : '放大显示'}>
          <IconButton size="small" onClick={onToggleExpand}>
            {expanded ? <CloseFullscreenIcon fontSize="small" /> : <OpenInFullIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      </Box>
      {filterOpen && filterBar && (
        <Box sx={{ mt: 1, mb: 1 }}>{filterBar}</Box>
      )}
    </Box>
  )
}
