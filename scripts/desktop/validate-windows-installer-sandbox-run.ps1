$ErrorActionPreference = "Stop"
$ResultDirectory = "C:\OrrbitResult"
function Wait-HostAcknowledgement {
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  $acknowledgement = Join-Path $ResultDirectory "host-acknowledged"
  while ([DateTime]::UtcNow -lt $deadline) {
    if (Test-Path -LiteralPath $acknowledgement) { return }
    Start-Sleep -Seconds 1
  }
}

try {
  $request = Get-Content -Raw -LiteralPath (Join-Path $ResultDirectory "request.json") |
    ConvertFrom-Json
  if ($request.installer -notmatch '^Orrbit-\d+\.\d+\.\d+-win-x64\.exe$') {
    throw "Sandbox validation request contains an invalid installer name"
  }
  if ($request.channel -notin @("stable", "beta", "development")) {
    throw "Sandbox validation request contains an invalid channel"
  }
  $installerPath = Join-Path "C:\Orrbit\apps\desktop\release" $request.installer
  $evidencePath = Join-Path $ResultDirectory "windows-installer-validation.json"
  & "C:\Orrbit\scripts\desktop\validate-windows-installer.ps1" `
    -InstallerPath $installerPath -EvidencePath $evidencePath -Channel $request.channel
  Set-Content -LiteralPath (Join-Path $ResultDirectory "success") -Value "ok" -NoNewline
  Wait-HostAcknowledgement
} catch {
  Set-Content -LiteralPath (Join-Path $ResultDirectory "error.txt") `
    -Value $_.Exception.Message -NoNewline
  Wait-HostAcknowledgement
} finally {
  shutdown.exe /s /t 0 | Out-Null
}
