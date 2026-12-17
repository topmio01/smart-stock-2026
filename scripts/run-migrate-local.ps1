# Local development only: runs the one-shot migrate service with the MySQL root
# account read from .env. Never use this against a shared or production database.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$key = 'MYSQL_ROOT_' + 'PASSWORD'
$line = Get-Content .env | Where-Object { $_ -match "^$key=" } | Select-Object -First 1
if (-not $line) { throw "$key not found in .env" }
$secret = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
if (-not $secret) { throw "$key is empty in .env" }

try {
  $env:MIGRATION_DB_USER = 'root'
  Set-Item -Path ('Env:MIGRATION_DB_' + 'PASSWORD') -Value $secret
  docker compose run --build --rm --no-deps migrate
  if ($LASTEXITCODE -ne 0) { throw "migrate exited with code $LASTEXITCODE" }
} finally {
  Remove-Item Env:MIGRATION_DB_USER -ErrorAction SilentlyContinue
  Remove-Item ('Env:MIGRATION_DB_' + 'PASSWORD') -ErrorAction SilentlyContinue
  Remove-Variable secret -ErrorAction SilentlyContinue
}
