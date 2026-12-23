param(
  [Parameter(Mandatory=$true)][string]$ProjectId,
  [switch]$ExistingProject,
  [string]$Location = "eur3"
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
function Invoke-FirebaseCommand {
  param([string[]]$Arguments)
  & npx.cmd --yes firebase-tools @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Firebase command failed: $($Arguments[0])" }
}
function Invoke-FirebaseJson {
  param([string[]]$Arguments)
  $output = & npx.cmd --yes firebase-tools @Arguments --json
  if ($LASTEXITCODE -ne 0) { throw "Firebase command failed: $($Arguments[0])" }
  return (($output -join "`n") | ConvertFrom-Json)
}
Write-Host "Sign in to the Google account that should own the Firebase project."
& (Join-Path $PSScriptRoot "ensure-firebase-login.ps1")
if (!$ExistingProject) {
  Invoke-FirebaseCommand @("projects:create", $ProjectId, "--display-name", "North Vault")
}
& node (Join-Path $PSScriptRoot "enable-firestore.cjs") $ProjectId
if ($LASTEXITCODE -ne 0) { throw "Could not enable Cloud Firestore API" }
$databases = Invoke-FirebaseJson @("firestore:databases:list", "--project", $ProjectId)
if (!($databases.result | Where-Object { $_.name -like "*/databases/(default)" })) {
  Invoke-FirebaseCommand @("firestore:databases:create", "(default)", "--location", $Location, "--project", $ProjectId)
}
$apps = Invoke-FirebaseJson @("apps:list", "WEB", "--project", $ProjectId)
$app = $apps.result | Where-Object { $_.displayName -eq "North Vault" } | Select-Object -First 1
if (!$app) {
  Invoke-FirebaseCommand @("apps:create", "WEB", "North Vault", "--project", $ProjectId)
  $apps = Invoke-FirebaseJson @("apps:list", "WEB", "--project", $ProjectId)
  $app = $apps.result | Where-Object { $_.displayName -eq "North Vault" } | Select-Object -First 1
}
if (!$app) { throw "Web app was not found" }
$sdk = Invoke-FirebaseJson @("apps:sdkconfig", "WEB", $app.appId, "--project", $ProjectId)
$config = $sdk.result.sdkConfig
if (!$config) { $config = $sdk.result }
if (!$config.apiKey -or !$config.authDomain -or !$config.appId) { throw "Unexpected SDK config response" }
$config | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8 src/firebase-config.json
Invoke-FirebaseCommand @("deploy", "--only", "firestore:rules,auth", "--project", $ProjectId)
& (Join-Path $PSScriptRoot "build-windows.ps1")
if ($LASTEXITCODE -ne 0) { throw "Windows build failed" }
Write-Host "Firebase configured. Rebuild the Windows executable and publish the updated source to GitHub."
