param(
  [Parameter(Mandatory = $true)][string]$InstallerPath,
  [Parameter(Mandatory = $true)][string]$EvidencePath,
  [ValidateSet("stable", "beta", "development")][string]$Channel = "stable",
  [Parameter(Mandatory = $true)][string]$ResultDirectory
)

$ErrorActionPreference = "Stop"
function Wait-HostAcknowledgement {
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  $acknowledgement = Join-Path $ResultDirectory "host-acknowledged"
  while ([DateTime]::UtcNow -lt $deadline) {
    if (Test-Path -LiteralPath $acknowledgement) { return }
    Start-Sleep -Seconds 1
  }
}

try {
  & "C:\Orrbit\scripts\desktop\validate-windows-installer.ps1" `
    -InstallerPath $InstallerPath -EvidencePath $EvidencePath -Channel $Channel
  Set-Content -LiteralPath (Join-Path $ResultDirectory "success") -Value "ok" -NoNewline
  Wait-HostAcknowledgement
} catch {
  Set-Content -LiteralPath (Join-Path $ResultDirectory "error.txt") `
    -Value $_.Exception.Message -NoNewline
  Wait-HostAcknowledgement
} finally {
  shutdown.exe /s /t 0 | Out-Null
}
