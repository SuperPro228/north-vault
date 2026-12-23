$ErrorActionPreference = "Stop"
$installed = Get-Command gh -ErrorAction SilentlyContinue
if ($installed) { return $installed.Source }
$root = Join-Path $PSScriptRoot "../work/toolchain/gh"
$existing = Get-ChildItem $root -Filter gh.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if ($existing) { return $existing.FullName }
New-Item -ItemType Directory -Force $root | Out-Null
$release = Invoke-RestMethod "https://api.github.com/repos/cli/cli/releases/latest" -Headers @{"User-Agent"="NorthVault-Setup"}
$archive = $release.assets | Where-Object { $_.name -match '^gh_.*_windows_amd64\.zip$' } | Select-Object -First 1
$checksums = $release.assets | Where-Object { $_.name -match '^gh_.*_checksums\.txt$' } | Select-Object -First 1
if (!$archive -or !$checksums) { throw "GitHub CLI release assets not found" }
$zip = Join-Path $root "gh.zip"
$sum = Join-Path $root "checksums.txt"
Invoke-WebRequest $archive.browser_download_url -OutFile $zip
Invoke-WebRequest $checksums.browser_download_url -OutFile $sum
$line = Get-Content $sum | Where-Object { $_ -match ("\s+" + [regex]::Escape($archive.name) + "$") } | Select-Object -First 1
if (!$line -or (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne ($line -split '\s+')[0].ToLower()) { throw "GitHub CLI checksum mismatch" }
Expand-Archive -LiteralPath $zip -DestinationPath $root -Force
$found = Get-ChildItem $root -Filter gh.exe -Recurse | Select-Object -First 1
if (!$found) { throw "gh.exe not found" }
return $found.FullName
