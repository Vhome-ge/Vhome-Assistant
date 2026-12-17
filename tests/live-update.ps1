# Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
# SPDX-License-Identifier: GPL-3.0-only
# Opt-in Windows integration test: use only a disposable profile, extension ID and host.
param([string]$From = '1.0.3', [string]$To = '1.0.4')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
function ApprovedHash([version]$version) {
    (Get-Content -LiteralPath "$root\release\approved\v$version.json" -Raw | ConvertFrom-Json).sha256
}
$zip = "$root\dist\Vhome-Assistant-$From.zip"
if ((Get-FileHash -LiteralPath $zip).Hash -ne (ApprovedHash $From)) { throw 'Unapproved start version' }
$channel = Get-Content -LiteralPath "$root\release\channel.json" -Raw | ConvertFrom-Json
$latest = Invoke-RestMethod "https://github.com/$($channel.repository)/releases/latest/download/assistant.json"
if ($latest.version -ne $To -or $latest.sha256 -ne (ApprovedHash $To)) { throw "Feed does not offer approved $To" }
$temp = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('VhomeLive-' + [guid]::NewGuid()))
$dir = Join-Path $temp.FullName 'extension'
$hostFile = Join-Path $temp.FullName 'host.json'
$exe = Join-Path $temp.FullName 'UpdateTestHost.exe'
try {
    Expand-Archive -LiteralPath $zip -DestinationPath $dir
    $compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    & $compiler /nologo /target:exe /define:ISOLATED_UPDATE_TEST /reference:System.Web.Extensions.dll /reference:System.IO.Compression.dll "/out:$exe" "$root\build\Channel.cs" "$root\installer\ExtensionFiles.cs" "$root\installer\UpdateHost.cs"
    if ($LASTEXITCODE) { throw 'Failed to build isolated host' }
    # Chromium derives the unpacked ID from the normalized UTF-16 Windows path.
    $hex = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::Unicode.GetBytes($dir)))
    $id = -join ($hex.Substring(0,32).ToCharArray() | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_,16)) })
    $name = "ge.assistant.updates.$id"
    $key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$name"
    if (Test-Path -LiteralPath $key) { throw 'Refusing to overwrite existing host' }
    @{ name=$name; description='Vhome temporary integration test'; path=$exe; type='stdio'
       allowed_origins=@("chrome-extension://$id/") } | ConvertTo-Json | Set-Content -LiteralPath $hostFile -Encoding utf8NoBOM
    New-Item -Path $key -Value $hostFile | Out-Null
    try {
        & node "$PSScriptRoot\open-tabs.cjs" $dir $id $From $To
        if ($LASTEXITCODE) { throw 'Live update failed' }
        if ((Get-Content "$dir\manifest.json" -Raw | ConvertFrom-Json).version -ne $To) { throw 'Disk update failed' }
        $backup = Get-ChildItem "$($temp.FullName)\backups" -Directory
        if ((Get-Content "$($backup.FullName)\manifest.json" -Raw | ConvertFrom-Json).version -ne $From) { throw 'Missing backup' }
        Write-Host "PASS Chrome alarm, native messaging, GitHub download, backup and upgrade $From -> $To"
    } finally {
        if ((Get-Item -LiteralPath $key).GetValue('') -eq $hostFile) { Remove-Item -LiteralPath $key }
    }
} finally {
    if ($temp.Name -match '^VhomeLive-[0-9a-f-]{36}$' -and $temp.Parent.FullName -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath())) {
        Remove-Item -LiteralPath $temp.FullName -Recurse -Force
    }
}
