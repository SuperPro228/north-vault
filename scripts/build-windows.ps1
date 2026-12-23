param([string]$Zig = "")
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if (!(Test-Path node_modules)) {
  & npm.cmd ci
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
}
if (!$Zig) {
  $installed = Get-Command zig -ErrorAction SilentlyContinue
  if ($installed) { $Zig = $installed.Source }
  else {
    $tool = Join-Path (Get-Location) "work/toolchain/zig-x86_64-windows-0.14.1/zig.exe"
    if (!(Test-Path $tool)) {
      New-Item -ItemType Directory -Force work/toolchain | Out-Null
      $zip = Join-Path (Get-Location) "work/toolchain/zig.zip"
      Invoke-WebRequest "https://ziglang.org/download/0.14.1/zig-x86_64-windows-0.14.1.zip" -OutFile $zip
      if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne "554f5378228923ffd558eac35e21af020c73789d87afeabf4bfd16f2e6feed2c") { throw "Zig checksum mismatch" }
      Expand-Archive -LiteralPath $zip -DestinationPath work/toolchain -Force
    }
    $Zig = $tool
  }
}
npm run build
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
& $Zig c++ -target x86_64-windows-gnu -Os -I native/generated native/server.cpp native/check_vault.cpp -lws2_32 -lshell32 -lbcrypt -lcrypt32 -o NorthVault.exe
if ($LASTEXITCODE -ne 0) { throw "C++ build failed" }
Write-Host "Built NorthVault.exe"
