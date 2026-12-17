# Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
# SPDX-License-Identifier: GPL-3.0-only
param(
    [switch]$Approve,
    [string]$OutputDirectory,
    [string]$ChannelFile = (Join-Path $PSScriptRoot 'channel.json'),
    [string]$KeyDirectory = (Join-Path $env:LOCALAPPDATA 'AssistantPublisher')
)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$channel = Get-Content -Raw -LiteralPath $ChannelFile | ConvertFrom-Json
$version = (Get-Content -Raw -LiteralPath (Join-Path $project 'extension\manifest.json') | ConvertFrom-Json).version
$dist = if ($OutputDirectory) { $OutputDirectory } else { Join-Path $project 'dist' }
if ($Approve -and ($OutputDirectory -or $PSBoundParameters.ContainsKey('ChannelFile') -or $PSBoundParameters.ContainsKey('KeyDirectory'))) {
    throw 'Approval is only allowed for the default production build.'
}
$build = Join-Path $project 'installer\Build.ps1'
& $build -ChannelFile $ChannelFile -OutputDirectory $OutputDirectory
$zip = Join-Path $dist "Vhome-Assistant-$version.zip"
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
$bytes = [Text.Encoding]::UTF8.GetBytes((@('assistant-v1',$channel.repository,$version,$hash) -join [char]10))
$encrypted = [IO.File]::ReadAllBytes((Join-Path $KeyDirectory 'release-key.dpapi'))
$rsa = [Security.Cryptography.RSACryptoServiceProvider]::new([Security.Cryptography.CspParameters]::new(24))
try {
    $rsa.PersistKeyInCsp = $false
    $private = [Security.Cryptography.ProtectedData]::Unprotect($encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    $rsa.ImportCspBlob($private)
    if ([Convert]::ToBase64String($rsa.ExportCspBlob($false)) -cne $channel.publicKey) { throw 'Wrong signing key.' }
    $signature = [Convert]::ToBase64String($rsa.SignData($bytes,'SHA256'))
    $release = [ordered]@{version=$version;sha256=$hash;signature=$signature}
    [IO.File]::WriteAllText((Join-Path $dist 'assistant.json'),($release | ConvertTo-Json))
} finally {
    if ($private) { [Array]::Clear($private,0,$private.Length) }
    $rsa.Dispose()
}
& (Join-Path $PSScriptRoot 'Verify.ps1') -ChannelFile $ChannelFile -OutputDirectory $dist
if ($Approve) {
    $approvals = Join-Path $PSScriptRoot 'approved'
    New-Item -ItemType Directory -Force -Path $approvals | Out-Null
    [IO.File]::Copy((Join-Path $dist 'assistant.json'),(Join-Path $approvals "v$version.json"),$false)
}
Write-Host "Prepared v$version for $($channel.repository). No files published."
