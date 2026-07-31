param(
  [Parameter(Mandatory = $true)][string]$InstallerPath,
  [string]$EvidencePath = "",
  [ValidateSet("stable", "beta", "development")][string]$Channel = "stable"
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$installer = (Resolve-Path -LiteralPath $InstallerPath).Path
if (-not $installer.StartsWith($repoRoot, [StringComparison]::OrdinalIgnoreCase)) {
  throw "The installer must be inside the Orrbit repository"
}
if (-not $EvidencePath) {
  $EvidencePath = Join-Path $repoRoot "apps/desktop/release/windows-installer-validation.json"
}

$resultDirectory = Join-Path ([IO.Path]::GetTempPath()) "OrrbitSandbox-$([Guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $resultDirectory | Out-Null
$configPath = Join-Path $resultDirectory "validation.wsb"
$relativeInstaller = $installer.Substring($repoRoot.Length).TrimStart("\")
$expectedRelativeInstaller = "apps\desktop\release\$([IO.Path]::GetFileName($installer))"
if ($relativeInstaller -ne $expectedRelativeInstaller) {
  throw "The installer must be in apps/desktop/release"
}
@{ installer = [IO.Path]::GetFileName($installer); channel = $Channel } |
  ConvertTo-Json -Compress |
  Set-Content -LiteralPath (Join-Path $resultDirectory "request.json") -Encoding utf8
$command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Orrbit\scripts\desktop\validate-windows-installer-sandbox-run.ps1"
$escapedRepo = [Security.SecurityElement]::Escape($repoRoot)
$escapedResult = [Security.SecurityElement]::Escape($resultDirectory)
$escapedCommand = [Security.SecurityElement]::Escape($command)
$configuration = @"
<Configuration>
  <VGpu>Disable</VGpu>
  <Networking>Disable</Networking>
  <MappedFolders>
    <MappedFolder><HostFolder>$escapedRepo</HostFolder><SandboxFolder>C:\Orrbit</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>
    <MappedFolder><HostFolder>$escapedResult</HostFolder><SandboxFolder>C:\OrrbitResult</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>
  </MappedFolders>
  <LogonCommand><Command>$escapedCommand</Command></LogonCommand>
</Configuration>
"@
Set-Content -LiteralPath $configPath -Value $configuration -Encoding utf8

$sandbox = $null
$existingSandboxPids = @(
  Get-Process -Name "WindowsSandboxRemoteSession" -ErrorAction SilentlyContinue |
    ForEach-Object Id
)
if ($existingSandboxPids.Count -gt 0) {
  throw "Close all running Windows Sandbox sessions before installer validation"
}
try {
  $sandboxExecutable = Join-Path $env:WINDIR "System32\WindowsSandbox.exe"
  if (-not (Test-Path -LiteralPath $sandboxExecutable)) {
    throw "Windows Sandbox is not installed"
  }
  $sandbox = Start-Process -FilePath $sandboxExecutable -ArgumentList "`"$configPath`"" -PassThru
  $deadline = [DateTime]::UtcNow.AddMinutes(6)
  $successPath = Join-Path $resultDirectory "success"
  $errorPath = Join-Path $resultDirectory "error.txt"
  $lastObserved = "Windows Sandbox started"
  while ([DateTime]::UtcNow -lt $deadline) {
    if (Test-Path -LiteralPath $errorPath) {
      Set-Content -LiteralPath (Join-Path $resultDirectory "host-acknowledged") -Value "ok" -NoNewline
      throw (Get-Content -Raw -LiteralPath $errorPath)
    }
    if (Test-Path -LiteralPath $successPath) {
      if (-not (Test-Path -LiteralPath (Join-Path $resultDirectory "windows-installer-validation.json"))) {
        throw "Sandbox completed without validation evidence"
      }
      Copy-Item -LiteralPath (Join-Path $resultDirectory "windows-installer-validation.json") `
        -Destination $EvidencePath -Force
      Set-Content -LiteralPath (Join-Path $resultDirectory "host-acknowledged") -Value "ok" -NoNewline
      Write-Host "Windows Sandbox installer lifecycle validation passed."
      return
    }
    $sessions = @(
      Get-Process -Name "WindowsSandboxRemoteSession" -ErrorAction SilentlyContinue |
        Where-Object { $_.Id -notin $existingSandboxPids }
    )
    $lastObserved = if ($sessions.Count) {
      "Sandbox session $($sessions[0].Id) is running"
    } else {
      "waiting for the Sandbox session"
    }
    Start-Sleep -Seconds 1
  }
  throw "Windows Sandbox validation timed out after 6 minutes. Last observed: $lastObserved"
} finally {
  if ($sandbox -and -not $sandbox.HasExited) {
    $sandbox.CloseMainWindow() | Out-Null
    if (-not $sandbox.WaitForExit(10000)) { Stop-Process -Id $sandbox.Id -Force }
  }
  Get-Process -Name "WindowsSandboxRemoteSession" -ErrorAction SilentlyContinue |
    Where-Object { $_.Id -notin $existingSandboxPids } |
    ForEach-Object {
      $_.CloseMainWindow() | Out-Null
      if (-not $_.WaitForExit(10000)) { Stop-Process -Id $_.Id -Force }
  }
  if (Test-Path -LiteralPath $resultDirectory) {
    $cleanupDeadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
      try {
        Remove-Item -LiteralPath $resultDirectory -Recurse -Force
        break
      } catch {
        Start-Sleep -Seconds 1
      }
    } while ([DateTime]::UtcNow -lt $cleanupDeadline)
    if (Test-Path -LiteralPath $resultDirectory) {
      Write-Warning "Sandbox result directory remains locked: $resultDirectory"
    }
  }
}
