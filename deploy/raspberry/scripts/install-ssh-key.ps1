param(
  [string]$PiHost = "192.168.1.21",
  [string]$User = "laxyny",
  [string]$KeyPath = "$env:USERPROFILE\.ssh\id_ed25519_orrbit"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $KeyPath)) {
  Write-Error "SSH key not found at $KeyPath. Run: ssh-keygen -t ed25519 -f `"$KeyPath`" -N '""' -C orrbit-rpi-deploy"
}

$pub = Get-Content "$KeyPath.pub" -Raw
Write-Host "Installing public key on ${User}@${PiHost}..."
Write-Host "Enter the SSH password when prompted (not stored)."

$remoteCmd = "mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && grep -qxF '$($pub.Trim())' ~/.ssh/authorized_keys || echo '$($pub.Trim())' >> ~/.ssh/authorized_keys"

ssh -o StrictHostKeyChecking=accept-new "${User}@${PiHost}" $remoteCmd

Write-Host "Testing key-based login..."
ssh -i $KeyPath -o BatchMode=yes -o ConnectTimeout=10 "${User}@${PiHost}" "echo SSH key authentication OK"
