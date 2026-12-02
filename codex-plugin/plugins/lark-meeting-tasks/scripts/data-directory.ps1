# Keep user credentials outside the installed plugin, including across upgrades.
function Get-LarkMeetingDataDirectory {
    if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        throw 'LOCALAPPDATA is required. This plugin supports Windows desktop only.'
    }
    return Join-Path $env:LOCALAPPDATA 'LarkMeetingTasks'
}
