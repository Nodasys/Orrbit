[CmdletBinding()]
param(
  [string]$SshHost = "contabo",
  [string]$Domain,
  [string]$RemoteRoot = "/opt/orrbit"
)

$ErrorActionPreference = "Stop"
$repo = (& git rev-parse --show-toplevel).Trim()
if ($LASTEXITCODE -ne 0) { throw "Run this script from the Orrbit repository." }
if ($RemoteRoot -ne "/opt/orrbit") { throw "RemoteRoot must be /opt/orrbit." }

if (-not $Domain) {
  $Domain = (& ssh $SshHost "test -f /opt/orrbit/config/.env && sed -n 's/^ORRBIT_DOMAIN=//p' /opt/orrbit/config/.env").Trim()
}
if ($Domain -notmatch '^[A-Za-z0-9.-]+$') { throw "Pass a valid -Domain for the first deployment." }

foreach ($command in "ssh", "scp", "tar", "git") {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "$command is required." }
}

$commit = (& git rev-parse --short=12 HEAD).Trim()
$release = "$(Get-Date -Format yyyyMMddHHmmss)-$commit"
$archive = Join-Path ([IO.Path]::GetTempPath()) "orrbit-$release.tar.gz"
$bootstrap = Join-Path $repo "deploy/vps/bootstrap-vps.sh"
$remoteArchive = "/tmp/orrbit-$release.tar.gz"
$webArchive = Join-Path ([IO.Path]::GetTempPath()) "orrbit-web-$release.tar.gz"
$remoteWebArchive = "/tmp/orrbit-web-$release.tar.gz"

try {
  & git -C $repo archive --format=tar.gz --output=$archive HEAD -- . `
    ':(exclude).env*' ':(exclude)**/.env*' `
    ':(exclude)updates/packages' ':(exclude).codex-tmp'
  if ($LASTEXITCODE -ne 0) { throw "Could not create deployment archive." }
  if ((& tar -tzf $archive) -notcontains "apps/api/src/modules/media/storage/index.ts") {
    throw "Deployment archive is missing the API storage module."
  }

  # The web client is built here (the server only serves files) from this working copy.
  if (& git -C $repo status --porcelain -- apps/desktop/src packages/shared/src) {
    Write-Warning "The web client is built from uncommitted changes in apps/desktop or packages/shared."
  }
  & npm --prefix $repo run build:web
  if ($LASTEXITCODE -ne 0) { throw "Could not build the web client." }
  & tar -czf $webArchive -C (Join-Path $repo "apps/desktop/out/web") .
  if ($LASTEXITCODE -ne 0) { throw "Could not package the web client." }

  & ssh $SshHost "test -f '$RemoteRoot/config/.env'"
  if ($LASTEXITCODE -ne 0) {
    & scp $bootstrap "${SshHost}:/tmp/orrbit-bootstrap-vps.sh"
    if ($LASTEXITCODE -ne 0) { throw "Could not upload VPS bootstrap." }
    & ssh $SshHost "bash /tmp/orrbit-bootstrap-vps.sh '$Domain' '$RemoteRoot'"
    if ($LASTEXITCODE -ne 0) { throw "VPS bootstrap failed." }
  }

  & scp $archive "${SshHost}:$remoteArchive"
  if ($LASTEXITCODE -ne 0) { throw "Could not upload release." }
  & scp $webArchive "${SshHost}:$remoteWebArchive"
  if ($LASTEXITCODE -ne 0) { throw "Could not upload the web client." }
  & ssh $SshHost "install -d -m 0755 -o orrbit -g orrbit '$RemoteRoot/releases/$release' && tar -xzf '$remoteArchive' -C '$RemoteRoot/releases/$release' && install -d -m 0755 '$RemoteRoot/releases/$release/web' && tar -xzf '$remoteWebArchive' -C '$RemoteRoot/releases/$release/web' && rm -f '$remoteWebArchive' && chown -R orrbit:orrbit '$RemoteRoot/releases/$release' && chmod -R go-w '$RemoteRoot/releases/$release' && rm -f '$remoteArchive' && cd '$RemoteRoot/releases/$release' && bash 'deploy/vps/configure-voice-firewall.sh' && sudo -u orrbit bash 'deploy/vps/activate-release.sh' '$RemoteRoot/releases/$release' && bash 'deploy/vps/configure-voice-firewall.sh' && sudo -u orrbit bash 'deploy/vps/voice-ops.sh' health"
  if ($LASTEXITCODE -ne 0) { throw "Release activation failed; the previous application image was restored when available." }
} finally {
  if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
  if (Test-Path -LiteralPath $webArchive) { Remove-Item -LiteralPath $webArchive -Force }
}

Write-Host "Orrbit $release is healthy at https://$Domain (web client: https://$Domain/app/)"
