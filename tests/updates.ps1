# Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
# SPDX-License-Identifier: GPL-3.0-only
param([string]$PreviousPackage)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$folder = Join-Path ([IO.Path]::GetTempPath()) ("AssistantTest-" + [guid]::NewGuid().ToString("N"))
New-Item -Path $folder -ItemType Directory | Out-Null
$channel = Join-Path $folder 'channel.json'
& (Join-Path $root 'release\New-Channel.ps1') -Repository 'test-only/assistant-fixture' -KeyDirectory $folder -ChannelFile $channel
try {
    & (Join-Path $root 'release\Prepare.ps1') -OutputDirectory $folder -ChannelFile $channel -KeyDirectory $folder
} finally {
    Remove-Item -LiteralPath (Join-Path $folder 'release-key.dpapi')
}
$runner = Join-Path $folder 'UpdateTest.exe'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
$code = @((Join-Path $folder 'build\Channel.cs'))
$code += @('installer\ExtensionFiles.cs','installer\UpdateHost.cs','tests\UpdateTest.cs') | ForEach-Object { Join-Path $root $_ }
& $compiler /nologo /target:exe /main:UpdateTest /reference:System.Web.Extensions.dll /reference:System.IO.Compression.dll "/out:$runner" @code
if ($LASTEXITCODE) { throw 'Cannot compile test' }
& $runner $folder
if ($LASTEXITCODE) { throw 'Update tests failed' }
& node (Join-Path $root 'tests\host-protocol.cjs') (Join-Path $folder 'build\AssistantUpdates.exe')
if ($LASTEXITCODE) { throw 'Native host protocol tests failed' }
$setup = Get-Item -LiteralPath (Join-Path $folder 'Vhome-Assistant-Setup.exe')
$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'extension\manifest.json') | ConvertFrom-Json
if ($setup.VersionInfo.FileVersion -ne "$($manifest.version).0") { throw 'Installer and extension versions differ' }
$unpacked = Join-Path $folder 'unpacked'
Expand-Archive -LiteralPath (Join-Path $folder "$($manifest.name).zip") -DestinationPath $unpacked
$packed = Get-Content -Raw -LiteralPath (Join-Path $unpacked 'manifest.json') | ConvertFrom-Json
if (($packed.content_scripts[0].js -join ',') -cne 'address-db.js,korter-address-db.js,vhome-adapter.js,content.js') {
    throw 'Bundled scripts changed: installed updaters would reject the update'
}
& node --check (Join-Path $unpacked 'content.js')
if ($LASTEXITCODE) { throw 'Bundled content script is invalid' }
Write-Host 'PASS unified installer version and compatible content bundle'
$report = Join-Path $folder 'test.txt'
$process = Start-Process -FilePath $setup.FullName -ArgumentList ('--self-test "'+$report+'"') -PassThru -WindowStyle Hidden -Wait
if (!(Test-Path -LiteralPath $report) -or $process.ExitCode -gt 0) {throw 'Setup self-test failed'}
Get-Content -LiteralPath $report
if ($PreviousPackage) {
    $name = (Get-Content -Raw -LiteralPath (Join-Path $root 'extension\manifest.json') | ConvertFrom-Json).name
    $production = Join-Path $folder 'upgrade'
    New-Item -Path $production -ItemType Directory | Out-Null
    Copy-Item -LiteralPath (Join-Path $root "dist\$name.zip"),(Join-Path $root 'dist\assistant.json') -Destination $production
    $code[0] = Join-Path $root 'build\Channel.cs'
    & $compiler /nologo /target:exe /main:UpdateTest /reference:System.Web.Extensions.dll /reference:System.IO.Compression.dll "/out:$runner" @code
    if ($LASTEXITCODE) { throw 'Cannot compile upgrade test' }
    & $runner $production (Resolve-Path -LiteralPath $PreviousPackage).Path
    if ($LASTEXITCODE) { throw 'Production upgrade test failed' }
}
