param(
  [Parameter(Mandatory = $true)][string]$InstallerPath,
  [Parameter(Mandatory = $true)][string]$EvidencePath,
  [ValidateSet("stable", "beta", "development")][string]$Channel = "stable",
  [Parameter(Mandatory = $true)][string]$ResultDirectory
)

$ErrorActionPreference = "Stop"
try {
  & "C:\Orrbit\scripts\desktop\validate-windows-installer.ps1" `
    -InstallerPath $InstallerPath -EvidencePath $EvidencePath -Channel $Channel
  Set-Content -LiteralPath (Join-Path $ResultDirectory "success") -Value "ok" -NoNewline
} catch {
  Set-Content -LiteralPath (Join-Path $ResultDirectory "error.txt") `
    -Value $_.Exception.Message -NoNewline
} finally {
  shutdown.exe /s /t 0 | Out-Null
}

