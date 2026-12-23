# Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
# SPDX-License-Identifier: GPL-3.0-only
param([string]$ChannelFile = (Join-Path $PSScriptRoot '..\release\channel.json'), [string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$workspace = Split-Path $PSScriptRoot -Parent
$release = Join-Path $workspace 'extension'
$dist = if ($OutputDirectory) { $OutputDirectory } else { Join-Path $workspace 'dist' }
$build = if ($OutputDirectory) { Join-Path $dist 'build' } else { Join-Path $workspace 'build' }
$manifest = Get-Content -Raw -LiteralPath (Join-Path $release 'manifest.json') | ConvertFrom-Json
$version = $manifest.version
if ($version -cnotmatch '^(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){2}\z' -or
    ($version.Split('.') | Where-Object { [int]$_ -gt 65535 }) -or $version -eq '0.0.0' -or
    $manifest.name -cne "Vhome-Assistant-$version") { throw 'Invalid manifest version/name.' }
$channel = Get-Content -LiteralPath $ChannelFile -Raw | ConvertFrom-Json
$repo = $channel.repository
if ($repo -eq 'test-only/assistant-fixture' -and (!$OutputDirectory -or
    [IO.Path]::GetFullPath($dist).TrimEnd('\') -eq [IO.Path]::GetFullPath((Join-Path $workspace 'dist')))) {
    throw 'Test channels require an isolated output directory.'
}
if ($repo -cnotmatch '^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_][a-zA-Z0-9._-]{0,99}$') { throw 'Set a valid GitHub OWNER/REPO.' }
$key = [Convert]::FromBase64String($channel.publicKey)
if ($key[0] -ne 6) { throw 'Expected a PUBLICKEYBLOB only.' }
$rsa = [Security.Cryptography.RSACryptoServiceProvider]::new([Security.Cryptography.CspParameters]::new(24))
try {
    $rsa.PersistKeyInCsp = $false
    $rsa.ImportCspBlob($key)
    if (!$rsa.PublicOnly -or $rsa.KeySize -lt 3072) { throw 'Invalid RSA public key.' }
} finally { $rsa.Dispose() }
$public = [Convert]::ToBase64String($key)
$output = Join-Path $dist "$($manifest.name)-Setup.exe"
# Existing update helpers require the original script list and ZIP filenames.
# Use the source manifest as the single ordering for development and release.
$panel = $manifest.content_scripts[0]
$parts = @($panel.js | Where-Object { $_ -clike 'content/*' })
if (!$parts.Count -or ($parts | Where-Object { $_ -cnotmatch '^content/[a-z0-9-]+\.js$' }) -or
    ($panel.js -join ',') -cne ('address-db.js,korter-address-db.js,vhome-adapter.js,' + ($parts -join ','))) {
    throw 'Unexpected content script paths or order.'
}
$bundle = ($parts | ForEach-Object { [IO.File]::ReadAllText((Join-Path $release $_)).TrimEnd() }) -join "`n`n"
$panel.js = @('address-db.js','korter-address-db.js','vhome-adapter.js','content.js')
$packedManifest = $manifest | ConvertTo-Json -Depth 20 -Compress
$runtime = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
if (!(Test-Path -LiteralPath $runtime)) { $runtime = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319' }
$files = @('manifest.json', 'background.js', 'content.js', 'vhome-adapter.js', 'address-db.js', 'korter-address-db.js', 'updates.js', 'popup.html', 'popup.js', 'vhome.png', 'LICENSE', 'NOTICE.txt')
New-Item -ItemType Directory -Path $build,$dist -Force | Out-Null
$payload = Join-Path $dist "$($manifest.name).zip"
# Keep the signed bytes independent of checkout timestamps and Windows line endings.
$stream = [IO.File]::Create($payload)
try {
    $archive = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in $files) {
            $folder = if ($name -in 'LICENSE','NOTICE.txt') { $workspace } else { $release }
            $source = Join-Path $folder $name
            $bytes = if ($name -eq 'vhome.png') { ,([IO.File]::ReadAllBytes($source)) } else {
                $text = switch ($name) {
                    'content.js' { $bundle }
                    'manifest.json' { $packedManifest }
                    default { [IO.File]::ReadAllText($source) }
                }
                ,([Text.Encoding]::UTF8.GetBytes($text.Replace([string][char]13 + [char]10, [string][char]10)))
            }
            $entry = $archive.CreateEntry($name, [IO.Compression.CompressionLevel]::NoCompression)
            $entry.LastWriteTime = [DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)
            $entry.ExternalAttributes = 0
            $item = $entry.Open()
            try { $item.Write($bytes,0,$bytes.Length) } finally { $item.Dispose() }
        }
    } finally { $archive.Dispose() }
} finally { $stream.Dispose() }
$channelCode = Join-Path $build 'Channel.cs'
@"
namespace AssistantSetup {
    internal static class Channel {
        internal const string Repository = "$repo";
        internal const string PublicKey = "$public";
        internal const string Version = "$version";
    }
}
"@ | Set-Content -Encoding ascii -LiteralPath $channelCode
$shared = @(
    '/nologo', '/platform:anycpu', '/optimize+', '/reference:System.Web.Extensions.dll',
    '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll'
)
$sources = @($channelCode, (Join-Path $PSScriptRoot 'ExtensionFiles.cs'))
$helper = Join-Path $build 'AssistantUpdates.exe'
& (Join-Path $runtime 'csc.exe') @shared '/target:exe' "/out:$helper" @sources (Join-Path $PSScriptRoot 'UpdateHost.cs')
if ($LASTEXITCODE -ne 0) { throw 'Update host compilation failed.' }
$arguments = @(
    '/target:winexe', "/resource:$helper,Assistant.Updates.exe", "/win32icon:$(Join-Path $PSScriptRoot 'vhome.ico')",
    "/out:$output", "/resource:$payload,Assistant.payload.zip",
    '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Drawing.dll', '/reference:Accessibility.dll',
    '/reference:System.Windows.Forms.dll',
    "/reference:$(Join-Path $runtime 'WPF\WindowsBase.dll')",
    "/reference:$(Join-Path $runtime 'WPF\UIAutomationClient.dll')",
    "/reference:$(Join-Path $runtime 'WPF\UIAutomationTypes.dll')",
    '/main:AssistantSetup.Program', (Join-Path $PSScriptRoot 'UpdateHost.cs'),
    (Join-Path $PSScriptRoot 'Installer.cs')
)
& (Join-Path $runtime 'csc.exe') @shared @arguments @sources
if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }
Copy-Item -LiteralPath $output -Destination (Join-Path $dist 'Vhome-Assistant-Setup.exe') -Force
Get-Item -LiteralPath $output | Select-Object FullName, Length
