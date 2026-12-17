# Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
# SPDX-License-Identifier: GPL-3.0-only
param(
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$')][string]$Repository,
    [string]$ChannelFile = (Join-Path $PSScriptRoot 'channel.json'),
    [string]$KeyDirectory = (Join-Path $env:LOCALAPPDATA 'AssistantPublisher')
)
$ErrorActionPreference = 'Stop'
$keyPath = Join-Path $KeyDirectory 'release-key.dpapi'
if ($Repository -eq 'test-only/assistant-fixture' -and
    (!$PSBoundParameters.ContainsKey('KeyDirectory') -or !$PSBoundParameters.ContainsKey('ChannelFile'))) {
    throw 'Use separate test key and channel paths.'
}
if ((Test-Path -LiteralPath $keyPath) -or (Test-Path -LiteralPath $ChannelFile)) {
    throw 'Signing key or channel already exists. Never overwrite an existing signing identity.'
}
New-Item -ItemType Directory -Path $KeyDirectory -Force | Out-Null
$rsa = [Security.Cryptography.RSACryptoServiceProvider]::new(3072,[Security.Cryptography.CspParameters]::new(24))
try {
    $rsa.PersistKeyInCsp = $false
    $private = $rsa.ExportCspBlob($true)
    $encrypted = [Security.Cryptography.ProtectedData]::Protect($private,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    $stream = [IO.File]::Open($keyPath,'CreateNew','Write','None')
    try { $stream.Write($encrypted,0,$encrypted.Length) } finally { $stream.Dispose() }
    $public = [Convert]::ToBase64String($rsa.ExportCspBlob($false))
    [IO.File]::WriteAllText($ChannelFile,(@{repository=$Repository;publicKey=$public} | ConvertTo-Json))
} finally {
    if ($private) { [Array]::Clear($private,0,$private.Length) }
    $rsa.Dispose()
}
Write-Host "Public channel: $ChannelFile. Signing key protected for this Windows user in $KeyDirectory."
