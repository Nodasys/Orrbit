param(
  [string]$InstallerPath = "",
  [string]$EvidencePath = "",
  [ValidateSet("stable", "beta", "development")]
  [string]$Channel = "stable"
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$releaseDir = Join-Path $repoRoot "apps/desktop/release"
if (-not $InstallerPath) {
  $installer = Get-ChildItem -LiteralPath $releaseDir -Filter "*.exe" |
    Where-Object { $_.Name -notmatch "uninstall" -and $_.Length -gt 1MB } |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
} else {
  $installer = Get-Item -LiteralPath $InstallerPath
}
if (-not $installer) { throw "NSIS installer is missing" }
if (-not $EvidencePath) {
  $EvidencePath = Join-Path $releaseDir "windows-installer-validation.json"
}

$expectedVersion = (Get-Content -Raw -LiteralPath (Join-Path $repoRoot "apps/desktop/package.json") |
  ConvertFrom-Json).version
$suffix = [Guid]::NewGuid().ToString("N")
$installDir = Join-Path ([IO.Path]::GetTempPath()) "OrrbitInstaller-$suffix"
$userDataDir = Join-Path ([IO.Path]::GetTempPath()) "OrrbitData-$suffix"
$marker = Join-Path $userDataDir "validation-marker.txt"
$protocolBackup = Join-Path ([IO.Path]::GetTempPath()) "OrrbitProtocol-$suffix.reg"
$existingInstall = Join-Path $env:LOCALAPPDATA "Programs\Orrbit\Orrbit.exe"
$existingRegistration = Get-ChildItem `
  "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" `
  -ErrorAction SilentlyContinue |
  Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -eq "Orrbit" } |
  Select-Object -First 1
if ((Test-Path -LiteralPath $existingInstall) -or $existingRegistration) {
  throw "An existing Orrbit installation was found in this Windows profile. Run installer lifecycle validation in Windows Sandbox or another clean Windows profile."
}
$hadProtocol = Test-Path "HKCU:\Software\Classes\orrbit"
if ($hadProtocol) {
  & reg.exe export "HKCU\Software\Classes\orrbit" $protocolBackup /y | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not back up the existing orrbit:// registration" }
}
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$startupBackup = @()
if (Test-Path $runKey) {
  $startupBackup = (Get-ItemProperty $runKey).PSObject.Properties |
    Where-Object {
      $_.Name -notmatch "^PS" -and
      ($_.Name -like "*Orrbit*" -or [string]$_.Value -like "*Orrbit*")
    } |
    ForEach-Object { [pscustomobject]@{ Name = $_.Name; Value = [string]$_.Value } }
}
$appProcess = $null
$secondProcess = $null
$installed = $false

function Stop-TestProcess([Diagnostics.Process]$Process) {
  if ($Process -and -not $Process.HasExited) {
    & taskkill.exe /PID $Process.Id /T /F | Out-Null
    $Process.WaitForExit(10000) | Out-Null
  }
}

function Wait-Until([scriptblock]$Condition, [int]$TimeoutSeconds, [string]$Failure) {
  $started = [DateTime]::UtcNow
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  $lastObserved = "condition not checked"
  Write-Host "Waiting: $Failure"
  do {
    try {
      $ready = [bool](& $Condition)
      $lastObserved = "condition returned $ready"
    } catch {
      $ready = $false
      $lastObserved = $_.Exception.Message
    }
    if ($ready) {
      Write-Host "Ready after $([math]::Round(([DateTime]::UtcNow - $started).TotalSeconds, 1))s"
      return
    }
    Start-Sleep -Milliseconds 250
  } while ([DateTime]::UtcNow -lt $deadline)
  $elapsed = [math]::Round(([DateTime]::UtcNow - $started).TotalSeconds, 1)
  throw "$Failure after ${elapsed}s. Last observed: $lastObserved"
}

function Get-PeMachine([string]$Path) {
  $stream = [IO.File]::OpenRead($Path)
  $reader = [IO.BinaryReader]::new($stream)
  try {
    $stream.Position = 0x3c
    $peOffset = $reader.ReadInt32()
    $stream.Position = $peOffset + 4
    return $reader.ReadUInt16()
  } finally {
    $reader.Dispose()
    $stream.Dispose()
  }
}

function Find-StartupEntry([string]$Executable) {
  if (-not (Test-Path $runKey)) { return $null }
  return (Get-ItemProperty $runKey).PSObject.Properties |
    Where-Object { $_.Name -notmatch "^PS" -and [string]$_.Value -like "*$Executable*" } |
    Select-Object -First 1
}

try {
  if ($hadProtocol) {
    & reg.exe delete "HKCU\Software\Classes\orrbit" /f | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not isolate the existing orrbit:// registration" }
  }
  $installResult = Start-Process -FilePath $installer.FullName `
    -ArgumentList @("/S", "/D=$installDir") -Wait -PassThru
  if ($installResult.ExitCode -ne 0) { throw "Installer exited $($installResult.ExitCode)" }
  $installed = $true

  $executable = Join-Path $installDir "Orrbit.exe"
  if (-not (Test-Path -LiteralPath $executable)) { throw "Installed Orrbit.exe is missing" }
  $info = Get-Item -LiteralPath $executable
  $productName = $info.VersionInfo.ProductName
  if ($productName -ne "Orrbit") { throw "Installed product identity is invalid" }
  if ($info.VersionInfo.ProductVersion -notlike "$expectedVersion*") {
    throw "Installed version $($info.VersionInfo.ProductVersion) does not match $expectedVersion"
  }
  if ((Get-PeMachine $executable) -ne 0x8664) { throw "Installed executable is not x64" }

  $protocol = Get-Item -ErrorAction SilentlyContinue "Registry::HKEY_CLASSES_ROOT\orrbit"
  if (-not $protocol) { throw "orrbit:// protocol registration is missing" }
  $protocolCommand = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\orrbit\shell\open\command")."(default)"
  if ($protocolCommand -notlike "*$executable*") { throw "orrbit:// command is invalid" }

  New-Item -ItemType Directory -Path $userDataDir -Force | Out-Null
  Set-Content -LiteralPath $marker -Value "preserve on uninstall" -NoNewline
  Set-Content -LiteralPath (Join-Path $userDataDir "machine-settings.json") `
    -Value '{"startWithWindows":true,"startMinimized":true,"showTray":true}' -NoNewline

  $appProcess = Start-Process -FilePath $executable `
    -ArgumentList "--hidden", "--user-data-dir=`"$userDataDir`"" -PassThru
  Wait-Until { -not $appProcess.HasExited } 5 "Packaged application exited during launch"
  if ($appProcess.WaitForExit(2000)) { throw "Packaged application exited early" }
  Wait-Until { $null -ne (Find-StartupEntry $executable) } 10 `
    "Start-with-Windows registration was not created"
  $startupEntry = Find-StartupEntry $executable
  if ([string]$startupEntry.Value -notlike "*--hidden*") {
    throw "Start-with-Windows registration does not preserve minimized startup"
  }

  $secondProcess = Start-Process -FilePath $executable `
    -ArgumentList "--user-data-dir=`"$userDataDir`"", "orrbit://open" -PassThru
  if (-not $secondProcess.WaitForExit(10000)) {
    throw "Second instance did not yield to the existing instance"
  }
  if ($appProcess.HasExited) { throw "Primary instance exited during single-instance test" }
  Stop-TestProcess $appProcess

  Set-Content -LiteralPath (Join-Path $userDataDir "machine-settings.json") `
    -Value '{"startWithWindows":false,"startMinimized":true,"showTray":true}' -NoNewline
  $appProcess = Start-Process -FilePath $executable `
    -ArgumentList "--hidden", "--user-data-dir=`"$userDataDir`"" -PassThru
  Wait-Until { $null -eq (Find-StartupEntry $executable) } 10 `
    "Start-with-Windows registration was not removed"
  Stop-TestProcess $appProcess

  $uninstaller = Get-ChildItem -LiteralPath $installDir -Filter "*ninstall*.exe" |
    Select-Object -First 1
  if (-not $uninstaller) { throw "Uninstaller is missing" }
  $uninstallResult = Start-Process -FilePath $uninstaller.FullName `
    -ArgumentList "/S" -Wait -PassThru
  if ($uninstallResult.ExitCode -ne 0) { throw "Uninstaller exited $($uninstallResult.ExitCode)" }
  Wait-Until { -not (Test-Path -LiteralPath $executable) } 30 `
    "Installed executable remains after uninstall"
  $installed = $false
  if (Test-Path "Registry::HKEY_CLASSES_ROOT\orrbit") {
    throw "orrbit:// registration remains after uninstall"
  }
  if (-not (Test-Path -LiteralPath $marker)) {
    throw "Uninstaller removed user data contrary to the retention policy"
  }

  $signature = Get-AuthenticodeSignature -FilePath $installer.FullName
  $authenticodeRequired = $Channel -ne "development"
  if ($authenticodeRequired -and $signature.Status -ne "Valid") {
    throw "$Channel release blocked: installer Authenticode status is $($signature.Status)"
  }
  if (-not $authenticodeRequired -and $signature.Status -notin @("Valid", "NotSigned")) {
    throw "Internal release blocked: installer Authenticode status is $($signature.Status)"
  }
  $evidence = [ordered]@{
    validatedAtUtc = [DateTime]::UtcNow.ToString("o")
    installer = $installer.Name
    sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $installer.FullName).Hash.ToLowerInvariant()
    version = $expectedVersion
    architecture = "x64"
    productName = $productName
    authenticodeStatus = [string]$signature.Status
    signer = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { $null }
    channel = $Channel
    authenticodeRequired = $authenticodeRequired
    publicRelease = $Channel -eq "stable"
    internalRelease = $Channel -eq "development"
    publisherNotice = if ($Channel -eq "development") { "Publisher identity is not publicly verified. Package integrity is verified by Orrbit's signed manifest and SHA-256." } else { $null }
    protocolRegistration = "passed"
    startupWithWindows = "passed"
    singleInstance = "passed"
    launch = "passed"
    uninstall = "passed"
    userDataRetention = "passed"
  }
  $evidence | ConvertTo-Json | Set-Content -LiteralPath $EvidencePath
  Write-Host "Windows installer validation passed. Authenticode: $($signature.Status)"
} finally {
  Stop-TestProcess $secondProcess
  Stop-TestProcess $appProcess
  if ($installed -and (Test-Path -LiteralPath $installDir)) {
    $uninstaller = Get-ChildItem -LiteralPath $installDir -Filter "*ninstall*.exe" |
      Select-Object -First 1
    if ($uninstaller) {
      Start-Process -FilePath $uninstaller.FullName -ArgumentList "/S" -Wait | Out-Null
    }
  }
  if (Test-Path -LiteralPath $userDataDir) {
    $resolvedData = (Resolve-Path -LiteralPath $userDataDir).Path
    $resolvedTemp = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path
    if ($resolvedData.StartsWith($resolvedTemp, [StringComparison]::OrdinalIgnoreCase)) {
      Remove-Item -LiteralPath $resolvedData -Recurse -Force
    }
  }
  if (Test-Path $runKey) {
    (Get-ItemProperty $runKey).PSObject.Properties |
      Where-Object {
        $_.Name -notmatch "^PS" -and
        ($_.Name -like "*Orrbit*" -or [string]$_.Value -like "*Orrbit*")
      } |
      ForEach-Object { Remove-ItemProperty -Path $runKey -Name $_.Name -ErrorAction SilentlyContinue }
  }
  foreach ($entry in $startupBackup) {
    New-ItemProperty -Path $runKey -Name $entry.Name -Value $entry.Value `
      -PropertyType String -Force | Out-Null
  }
  if ($hadProtocol -and (Test-Path -LiteralPath $protocolBackup)) {
    & reg.exe import $protocolBackup | Out-Null
  }
  if (Test-Path -LiteralPath $protocolBackup) {
    Remove-Item -LiteralPath $protocolBackup -Force
  }
}
