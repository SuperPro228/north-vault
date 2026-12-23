$ErrorActionPreference = "Stop"
$listed = & npx.cmd --yes firebase-tools login:list --json
if ($LASTEXITCODE -eq 0) {
  $accounts = ($listed -join "`n") | ConvertFrom-Json
  if ($accounts.result) { Write-Host "Firebase already signed in."; return }
}
Write-Host "Opening Google sign-in for Firebase CLI."
# Capturing the output selects Firebase CLI's remote sign-in flow.
# The authorization code is entered only in this local window.
$output = & npx.cmd --yes firebase-tools login 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) { throw "Could not start Firebase sign-in" }
$match = [regex]::Match($output, 'https://auth\.firebase\.tools/login\?[^\s\x1b]+')
if (!$match.Success) { throw "Firebase did not provide a sign-in URL" }
Start-Process $match.Value
Write-Host "Finish Google sign-in in the browser. Copy the authorization code shown by Firebase."
$secret = Read-Host "Paste the Firebase authorization code here" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
  $code = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  & npx.cmd --yes firebase-tools login $code
  if ($LASTEXITCODE -ne 0) { throw "Firebase sign-in failed" }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $code = $null
  $secret.Dispose()
}
