[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$certDir = Join-Path $repoRoot '.dev-certs'
$caKey = Join-Path $certDir 'ca-key.pem'
$caCert = Join-Path $certDir 'ca.pem'
$serverKey = Join-Path $certDir 'mysql-server-key.pem'
$serverCert = Join-Path $certDir 'mysql-server-cert.pem'
$serverCsr = Join-Path $certDir 'mysql-server.csr'
$extensions = Join-Path $certDir 'mysql-server-extensions.cnf'
$requiredFiles = @($caKey, $caCert, $serverKey, $serverCert)

$presentFiles = @($requiredFiles | Where-Object { Test-Path -LiteralPath $_ })
if ($presentFiles.Count -eq $requiredFiles.Count) {
    Write-Output 'Local MySQL TLS files already exist; verifying them without overwriting.'
} elseif ($presentFiles.Count -gt 0) {
    throw 'A partial certificate set exists in .dev-certs. Inspect it before generating; this script never overwrites existing keys.'
} else {
    $opensslCommand = Get-Command openssl.exe -ErrorAction SilentlyContinue
    if (-not $opensslCommand) {
        $gitOpenSsl = 'C:\Program Files\Git\usr\bin\openssl.exe'
        if (Test-Path -LiteralPath $gitOpenSsl) {
            $opensslPath = $gitOpenSsl
        } else {
            throw 'OpenSSL was not found. Install Git for Windows or OpenSSL, then rerun this script.'
        }
    } else {
        $opensslPath = $opensslCommand.Source
    }

    New-Item -ItemType Directory -Path $certDir -Force | Out-Null
    @(
        'basicConstraints=critical,CA:FALSE'
        'keyUsage=critical,digitalSignature,keyEncipherment'
        'extendedKeyUsage=serverAuth'
        'subjectAltName=DNS:mysql,DNS:localhost,IP:127.0.0.1'
    ) | Set-Content -LiteralPath $extensions -Encoding ascii

    function Invoke-OpenSsl {
        param([Parameter(Mandatory)][string[]]$Arguments)
        & $script:opensslPath @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "OpenSSL failed on '$($Arguments[0])' with exit code $LASTEXITCODE."
        }
    }

    Invoke-OpenSsl @('genrsa', '-out', $caKey, '4096')
    Invoke-OpenSsl @('req', '-x509', '-new', '-sha256', '-days', '3650', '-key', $caKey, '-out', $caCert, '-subj', '/CN=SMART-STOCK-Local-Development-CA', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign')
    Invoke-OpenSsl @('genrsa', '-out', $serverKey, '2048')
    Invoke-OpenSsl @('req', '-new', '-sha256', '-key', $serverKey, '-out', $serverCsr, '-subj', '/CN=mysql')
    Invoke-OpenSsl @('x509', '-req', '-in', $serverCsr, '-CA', $caCert, '-CAkey', $caKey, '-CAcreateserial', '-out', $serverCert, '-days', '825', '-sha256', '-extfile', $extensions)

    Remove-Item -LiteralPath $serverCsr, $extensions -Force
    $serialFile = Join-Path $certDir 'ca.srl'
    if (Test-Path -LiteralPath $serialFile) {
        Remove-Item -LiteralPath $serialFile -Force
    }
}

$opensslCommand = Get-Command openssl.exe -ErrorAction SilentlyContinue
if (-not $opensslCommand) {
    $opensslPath = 'C:\Program Files\Git\usr\bin\openssl.exe'
} else {
    $opensslPath = $opensslCommand.Source
}
if (-not (Test-Path -LiteralPath $opensslPath)) {
    throw 'OpenSSL disappeared before certificate verification.'
}

& $opensslPath verify -CAfile $caCert -verify_hostname mysql -purpose sslserver $serverCert
if ($LASTEXITCODE -ne 0) {
    throw 'The MySQL server certificate did not verify against the local CA and DNS:mysql hostname.'
}
& $opensslPath verify -CAfile $caCert -verify_hostname localhost -purpose sslserver $serverCert
if ($LASTEXITCODE -ne 0) {
    throw 'The MySQL server certificate did not verify against the local CA and localhost hostname.'
}

Write-Output 'Generated and verified local MySQL TLS certificates.'
Write-Output 'CA private key is host-only: .dev-certs/ca-key.pem'
Write-Output 'Backend CA mount: /run/smart-stock-certs/ca.pem'
