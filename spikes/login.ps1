# DISPOSABLE SPIKE - not production code.
# Signs in to an isolated CLI profile. The official CLI handles the credentials.
# Usage: .\login.ps1 codex a | .\login.ps1 codex b | .\login.ps1 copilot c
param([Parameter(Mandatory)][ValidateSet('codex','copilot')][string]$Cli, [Parameter(Mandatory)][ValidatePattern('^[a-z]$')][string]$Profile)
$home_ = Join-Path $PSScriptRoot ".local\$Cli-$Profile"
New-Item -ItemType Directory -Force $home_ | Out-Null
$saved = @{}; 'CODEX_HOME','COPILOT_HOME','GH_CONFIG_DIR','PATH' | ForEach-Object { $saved[$_] = [Environment]::GetEnvironmentVariable($_) }
try {
  if ($Cli -eq 'codex') {
    $cfg = Join-Path $home_ 'config.toml'
    if (-not (Test-Path $cfg)) { Set-Content $cfg 'cli_auth_credentials_store = "keyring"' }
    $env:CODEX_HOME = $home_
    codex login
    if (Test-Path (Join-Path $home_ 'auth.json')) { Write-Warning 'auth.json exists: credentials were stored in plain text.' }
  } else {
    $exe = (Get-Command copilot).Source
    $env:COPILOT_HOME = $home_
    $env:GH_CONFIG_DIR = Join-Path $home_ 'empty-gh'
    $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
    & $exe login
  }
} finally { $saved.Keys | ForEach-Object { [Environment]::SetEnvironmentVariable($_, $saved[$_]) } }
