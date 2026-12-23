param([Parameter(Mandatory=$true)][string]$Repository)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$gh = & (Join-Path $PSScriptRoot "get-gh.ps1")
& $gh auth status 2>$null
if ($LASTEXITCODE -ne 0) {
  & $gh auth login
  if ($LASTEXITCODE -ne 0) { throw "GitHub login failed" }
}
if (!(Test-Path .git)) {
  & git init -b main
  if ($LASTEXITCODE -ne 0) { throw "Git init failed" }
}
& git add .
if ($LASTEXITCODE -ne 0) { throw "Git add failed" }
& git diff --cached --quiet
if ($LASTEXITCODE -eq 1) {
  $identity = (& $gh api user | ConvertFrom-Json)
  if ($LASTEXITCODE -ne 0 -or !$identity.login) { throw "Cannot read GitHub identity" }
  $email = "$($identity.id)+$($identity.login)@users.noreply.github.com"
  & git -c "user.name=$($identity.login)" -c "user.email=$email" commit -m "Add North Vault wallet"
  if ($LASTEXITCODE -ne 0) { throw "Configure git user.name and user.email, then retry." }
}
& $gh repo create $Repository --public --source . --remote origin --push
if ($LASTEXITCODE -ne 0) { throw "Repository creation failed. Check whether the repository or origin already exists." }
& $gh api --method POST "repos/$Repository/pages" -f "build_type=workflow"
if ($LASTEXITCODE -ne 0) { throw "Enable Pages with GitHub Actions in repository settings." }
& $gh workflow run pages.yml --repo $Repository
if ($LASTEXITCODE -ne 0) { throw "Start the Pages workflow from the Actions tab." }
Write-Host "Pages deployment started for $Repository"
