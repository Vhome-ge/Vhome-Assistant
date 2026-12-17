# Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
# SPDX-License-Identifier: GPL-3.0-only
param(
    [string]$ChannelFile = (Join-Path $PSScriptRoot 'channel.json'),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\dist'),
    [switch]$FromApproval
)
$ErrorActionPreference = 'Stop'
$channel = Get-Content -LiteralPath $ChannelFile -Raw | ConvertFrom-Json
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\extension\manifest.json') -Raw | ConvertFrom-Json).version
$index = Join-Path $OutputDirectory 'assistant.json'
if ($FromApproval) {
    $approval = Join-Path $PSScriptRoot "approved\v$version.json"
    $release = Get-Content -LiteralPath $approval -Raw | ConvertFrom-Json
} else {
    $release = Get-Content -LiteralPath $index -Raw | ConvertFrom-Json
}
$zip = Join-Path $OutputDirectory "Vhome-Assistant-$version.zip"
$setup = Join-Path $OutputDirectory 'Vhome-Assistant-Setup.exe'
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
if ($release.version -cne $version -or $release.sha256 -cne $hash) { throw 'Release version or ZIP checksum mismatch.' }
$bytes = [Text.Encoding]::UTF8.GetBytes((@('assistant-v1',$channel.repository,$version,$hash) -join [char]10))
$rsa = [Security.Cryptography.RSACryptoServiceProvider]::new([Security.Cryptography.CspParameters]::new(24))
try {
    $rsa.PersistKeyInCsp = $false
    $rsa.ImportCspBlob([Convert]::FromBase64String($channel.publicKey))
    if (!$rsa.PublicOnly -or $rsa.KeySize -lt 3072 -or !$rsa.VerifyData($bytes,'SHA256',[Convert]::FromBase64String($release.signature))) {
        throw 'Invalid publisher signature.'
    }
} finally { $rsa.Dispose() }
if ($FromApproval) { Copy-Item -LiteralPath $approval -Destination $index -Force }
$report = Join-Path $OutputDirectory 'self-test.txt'
$process = Start-Process -FilePath $setup -ArgumentList ('--self-test "'+$report+'"') -WindowStyle Hidden -Wait -PassThru
if ($process.ExitCode -ne 0 -or !(Select-String -LiteralPath $report -Pattern '^PASS embedded payload' -Quiet)) {
    throw 'Release installer self-test failed.'
}
$checksums = @($zip,$setup,$index) | ForEach-Object {
    (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($_)
}
[IO.File]::WriteAllLines((Join-Path $OutputDirectory 'SHA256SUMS'), [string[]]$checksums, [Text.UTF8Encoding]::new($false))
Write-Host "Verified Vhome-Assistant-$version, signature, ZIP hash and Setup."
