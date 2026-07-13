param(
  [Parameter(Mandatory = $true)][string]$Script
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent
$bash = (Get-Command bash -ErrorAction SilentlyContinue)?.Source

if (-not $bash) {
  Write-Error "Git Bash (bash) is required on Windows. Install Git for Windows or run scripts from WSL."
}

Push-Location $repoRoot
try {
  & bash "deploy/raspberry/scripts/$Script"
} finally {
  Pop-Location
}
