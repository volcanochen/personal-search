# OneNote 搜索 PowerShell 桥接脚本
# ------------------------------------------------------------------
# 由 Electron 主进程通过 spawn 调用：
#   powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass ^
#     -File onenote-search.ps1 -Keyword "<关键词>"
#
# 设计要点：
#   1. 关键词仅通过 -Keyword 参数传入，绝不拼接进脚本文本，避免注入/转义问题。
#   2. 结果以 OneNote FindPages 返回的层级 XML 直接输出到 stdout。
#   3. 任何异常以 "__ONENOTE_ERROR__" 前缀输出，便于主进程识别并转为友好提示。
param([string]$Keyword)

$ErrorActionPreference = 'Stop'

try {
    # 输出编码设为 UTF-8，保证中文页面标题在主进程按 utf8 解码不乱码。
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8

    $onenote = New-Object -ComObject OneNote.Application

    # FindPages(bstrStartNodeID, bstrSearchTerm, [out] pbstrHierarchyXmlOut)
    # 首参传 '' 表示从整棵层次树根开始搜索。
    # out 参数取值方式因 COM 桥而异，做两级回退（实测本机 PowerShell 5.1 + OneNote C2R：
    # [ref] 方式拿不到数据，返回值方式有效）：
    $xml = ''
    try {
        # 方式 1：[out] 参数被 PowerShell 包装为函数返回值
        $xml = $onenote.FindPages('', $Keyword)
    } catch {
        $xml = ''
    }
    if ([string]::IsNullOrWhiteSpace([string]$xml)) {
        # 方式 2：显式 [ref] 接收 out 参数
        $xmlRef = ''
        $null = $onenote.FindPages('', $Keyword, [ref]$xmlRef)
        $xml = $xmlRef
    }
    if ([string]::IsNullOrWhiteSpace([string]$xml)) {
        Write-Output "__ONENOTE_ERROR__FindPages 未返回任何内容（关键词：$Keyword）"
        exit 0
    }

    Write-Output ([string]$xml)

    # ------------------------------------------------------------------
    # 内容摘抄：FindPages 可能因正文命中而返回页面（标题不含关键词）。
    # 对命中的页面逐个 GetPageContent，提取正文文本中关键词附近的摘抄，
    # 以 "__ONENOTE_EXCERPTS__" 标记 + JSON（pageId -> 摘抄）追加输出。
    # 摘抄属于增强功能，任何失败都静默跳过，不影响搜索结果本身。
    # ------------------------------------------------------------------
    try {
        $pageMatches = [regex]::Matches([string]$xml, '<one:Page\s[^>]*?ID="([^"]+)"')
        $excerpts = @{}
        $maxPages = 15
        $count = [Math]::Min($pageMatches.Count, $maxPages)
        $words = @($Keyword -split '\s+' | Where-Object { $_ })

        for ($i = 0; $i -lt $count; $i++) {
            $pageId = $pageMatches[$i].Groups[1].Value
            try {
                # GetPageContent 的 out 参数取值方式与 FindPages 相同：先试返回值方式，再试 [ref]
                $content = ''
                try {
                    $content = [string]$onenote.GetPageContent($pageId)
                } catch {
                    $content = ''
                    try {
                        $null = $onenote.GetPageContent($pageId, [ref]$content)
                    } catch {
                        $content = ''
                    }
                }
                if (-not $content) { continue }

                # 提取 <one:T> 文本节点：去掉 CDATA 包裹与内嵌 HTML 标签，再反转义 HTML 实体
                $textParts = [regex]::Matches($content, '<one:T[^>]*>(.*?)</one:T>', 'Singleline') |
                    ForEach-Object { $_.Groups[1].Value }
                $raw = $textParts -join ' '
                $raw = $raw -replace '<!\[CDATA\[', ' ' -replace '\]\]>', ' '
                $raw = $raw -replace '<[^>]+>', ' '
                $raw = [System.Net.WebUtility]::HtmlDecode($raw)
                $text = ($raw -replace '\s+', ' ').Trim()
                if (-not $text) { continue }

                # 定位关键词：先整串，再逐词（与 OneNote 的分词命中行为兼容）
                $idx = -1
                foreach ($w in (@($Keyword) + $words)) {
                    if (-not $w) { continue }
                    $idx = $text.IndexOf($w, [System.StringComparison]::OrdinalIgnoreCase)
                    if ($idx -ge 0) { break }
                }
                if ($idx -lt 0) { continue }

                # 关键词前后各取约 60 字符，共约 160 字符
                $start = [Math]::Max(0, $idx - 60)
                $len = [Math]::Min(160, $text.Length - $start)
                $excerpt = ''
                if ($start -gt 0) { $excerpt += '…' }
                $excerpt += $text.Substring($start, $len)
                if ($start + $len -lt $text.Length) { $excerpt += '…' }
                $excerpts[$pageId] = $excerpt
            } catch {
                continue
            }
        }

        Write-Output "__ONENOTE_EXCERPTS__"
        if ($excerpts.Count -gt 0) {
            Write-Output ($excerpts | ConvertTo-Json -Compress)
        } else {
            Write-Output "{}"
        }
    } catch {
        # 摘抄失败不影响搜索结果
    }
} catch {
    Write-Output ("__ONENOTE_ERROR__" + $_.Exception.Message)
}
