$ErrorActionPreference = 'Stop'
$browser = $env:NC_WEB_BROWSER
if (-not $browser) {
    $roots = @([Environment]::GetFolderPath('ProgramFilesX86'), [Environment]::GetFolderPath('ProgramFiles'), $env:LOCALAPPDATA)
    foreach ($relative in @('Microsoft\Edge\Application\msedge.exe','Google\Chrome\Application\chrome.exe')) {
        foreach ($root in $roots) {
            if (!$root) { continue }
            $candidate = Join-Path $root $relative
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $browser = $candidate; break }
        }
        if ($browser) { break }
    }
}
if (!$browser -or !(Test-Path -LiteralPath $browser -PathType Leaf)) {
    throw 'Edge or Chrome not found. Set NC_WEB_BROWSER to the full executable path.'
}
$index = Get-Item -LiteralPath (Join-Path $PSScriptRoot 'index.html')
$url = ([Uri]$index.FullName).AbsoluteUri + '?nc-web-full=1'
$profile = Join-Path $PSScriptRoot '.web-profile'
if (Test-Path -LiteralPath $profile) {
    $item = Get-Item -LiteralPath $profile -Force
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unsafe .web-profile path. Extract a fresh copy.'
    }
}
[void][IO.Directory]::CreateDirectory($profile)
$flags = @('--disable-web-security','--allow-file-access-from-files',('--user-data-dir="' + $profile + '"'),
    '--no-first-run','--no-default-browser-check','--disable-extensions','--disable-sync')
foreach ($option in $args) {
    if ($option -notmatch '^--[a-z0-9-]+(=[^\s"]+)?$' -or $option -match '^--(user-data-dir|profile-directory|load-extension|restore-last-session)(=|$)') {
        throw 'Pass browser flags as --name or --name=value. Profile overrides are not supported.'
    }
    $flags += $option
}
Start-Process -FilePath $browser -ArgumentList ($flags + @('"' + $url + '"'))
