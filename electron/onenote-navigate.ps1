# Navigate to a OneNote page by its hierarchy object ID (page ID).
# Usage: powershell -File onenote-navigate.ps1 -PageId <guid>
# Output: "__ONENOTE_ERROR__<message>" on failure; nothing on success.
param([Parameter(Mandatory = $true)][string]$PageId)

$ErrorActionPreference = 'Stop'

try {
    $OneNote = New-Object -ComObject OneNote.Application
    try {
        # NavigateTo(bstrHierarchyObjectID, bstrObjectID, fNewWindow)
        # bstrObjectID = empty string means navigate to top of the page.
        $OneNote.NavigateTo($PageId, [string]::Empty, $false)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ReleaseComObject($OneNote) | Out-Null
    }
} catch {
    Write-Output ("__ONENOTE_ERROR__" + $_.Exception.Message)
    exit 1
}
