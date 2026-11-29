import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf'
import SlideshowIcon from '@mui/icons-material/Slideshow'
import TableChartIcon from '@mui/icons-material/TableChart'
import CodeIcon from '@mui/icons-material/Code'
import DescriptionIcon from '@mui/icons-material/Description'
import FolderZipIcon from '@mui/icons-material/FolderZip'
import AudioFileIcon from '@mui/icons-material/AudioFile'
import VideoFileIcon from '@mui/icons-material/VideoFile'
import MemoryIcon from '@mui/icons-material/Memory'
import ArticleIcon from '@mui/icons-material/Article'
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile'

/**
 * 扩展名 → 图标与颜色映射：从图标即可直观看出文件类型。
 */
const ICON_RULES = [
  { exts: ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg', '.webp', '.ico'], Icon: ImageOutlinedIcon, color: '#7c4dff' },
  { exts: ['.pdf'], Icon: PictureAsPdfIcon, color: '#e53935' },
  { exts: ['.doc', '.docx', '.rtf', '.odt'], Icon: DescriptionIcon, color: '#1976d2' },
  { exts: ['.ppt', '.pptx', '.odp'], Icon: SlideshowIcon, color: '#f57c00' },
  { exts: ['.xls', '.xlsx', '.ods', '.csv'], Icon: TableChartIcon, color: '#388e3c' },
  { exts: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso'], Icon: FolderZipIcon, color: '#8d6e63' },
  { exts: ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac'], Icon: AudioFileIcon, color: '#d81b60' },
  { exts: ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm'], Icon: VideoFileIcon, color: '#5c6bc0' },
  {
    exts: ['.py', '.js', '.ts', '.jsx', '.tsx', '.c', '.cpp', '.h', '.hpp', '.go', '.rs', '.java',
      '.cs', '.sh', '.ps1', '.bat', '.cmd', '.lua', '.rb', '.php', '.sql', '.json', '.xml', '.yml', '.yaml',
      '.toml', '.ini', '.cfg', '.conf'],
    Icon: CodeIcon,
    color: '#0288d1',
  },
  { exts: ['.exe', '.dll', '.msi', '.so', '.dylib', '.sys'], Icon: MemoryIcon, color: '#546e7a' },
  { exts: ['.txt', '.md', '.rst', '.log'], Icon: ArticleIcon, color: '#455a64' },
]

/** 取路径的小写扩展名（无扩展名返回 ''）。 */
export function extOf(filePath) {
  const dot = String(filePath).lastIndexOf('.')
  const sep = Math.max(String(filePath).lastIndexOf('\\'), String(filePath).lastIndexOf('/'))
  return dot > sep ? String(filePath).slice(dot).toLowerCase() : ''
}

/**
 * 按文件路径的扩展名返回对应的 {Icon, color}；未知类型返回通用文件图标。
 * @param {string} filePath 文件完整路径
 * @returns {{Icon: *, color: string}}
 */
export function getFileIcon(filePath) {
  const ext = extOf(filePath)
  for (const rule of ICON_RULES) {
    if (rule.exts.includes(ext)) {
      return { Icon: rule.Icon, color: rule.color }
    }
  }
  return { Icon: InsertDriveFileIcon, color: '#9e9e9e' }
}
