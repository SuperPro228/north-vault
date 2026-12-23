$ErrorActionPreference = "Stop"
$Host.UI.RawUI.WindowTitle = "North Vault - Firebase setup"
Set-Location (Join-Path $PSScriptRoot "..")
New-Item -ItemType Directory -Force work | Out-Null
function Set-SetupStatus([string]$Status) {
  Set-Content -LiteralPath work/setup-status.txt -Value $Status
}
try {
  Set-SetupStatus "Checking GitHub"
  $gh = & (Join-Path $PSScriptRoot "get-gh.ps1")
  & $gh auth status 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Complete GitHub sign-in in your browser."
    & $gh auth login --hostname github.com --git-protocol https --web
    if ($LASTEXITCODE -ne 0) { throw "GitHub login failed" }
  }
  $owner = (& $gh api user --jq .login)
  if ($LASTEXITCODE -ne 0 -or !$owner) { throw "Cannot identify GitHub account" }
  $projectId = "north-vault-" + ([guid]::NewGuid().ToString("N").Substring(0,12))
  $repo = "$owner/north-vault"
  Write-Host "Firebase project: $projectId"
  Write-Host "Public GitHub repository: $repo"
  Set-SetupStatus "Signing in to Firebase and configuring project"
  & (Join-Path $PSScriptRoot "setup-firebase.ps1") -ProjectId $projectId
  Set-SetupStatus "Publishing GitHub repository"
  & (Join-Path $PSScriptRoot "publish-github.ps1") -Repository $repo
  Set-SetupStatus "Complete"
  Write-Host "Setup complete. Check GitHub Actions for the Pages address."
} catch {
  Set-SetupStatus ("Failed: " + $_.Exception.Message)
  Write-Host ("Setup stopped: " + $_.Exception.Message) -ForegroundColor Red
}
Read-Host "Press Enter to close"
