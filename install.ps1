# SPDX-License-Identifier: Apache-2.0
# Installs GPU Lens from its GitHub release on Windows (PowerShell 5.1 or newer). No administrator rights needed.
#
#   irm https://raw.githubusercontent.com/Sievehouse/gpu-lens/main/install.ps1 | iex
#
# $env:GPULENS_VERSION  release to install, for example v0.2.0 (default: the latest)

# Everything runs inside a function, so that "iex" does not change the settings of your PowerShell window.
function Install-GpuLens {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $repo = 'Sievehouse/gpu-lens'
    $version = $env:GPULENS_VERSION
    if (-not $version) {
        $version = (Invoke-RestMethod -UseBasicParsing "https://api.github.com/repos/$repo/releases/latest").tag_name
    }
    $number = $version.TrimStart('v')
    if ($number -eq '0.1.0') { throw 'v0.1.0 only runs from its unpacked folder; this script needs v0.2.0 or newer.' }

    $arch = 'amd64'
    if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { $arch = 'arm64' }
    elseif (-not [Environment]::Is64BitOperatingSystem) { throw '32-bit Windows is not supported.' }

    $archive = "gpu-lens_${number}_windows_${arch}.zip"
    $base = "https://github.com/$repo/releases/download/v$number"
    $dir = Join-Path $env:LOCALAPPDATA 'Programs\gpulens'
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('gpulens-' + [Guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
        Write-Host "Downloading $archive"
        $zip = Join-Path $tmp $archive
        $sums = Join-Path $tmp 'checksums.txt'
        Invoke-WebRequest -UseBasicParsing "$base/$archive" -OutFile $zip
        Invoke-WebRequest -UseBasicParsing "$base/checksums.txt" -OutFile $sums

        $line = Get-Content $sums | Where-Object { ($_ -split '\s+')[1] -eq $archive } | Select-Object -First 1
        if (-not $line) { throw "$archive is not listed in checksums.txt" }
        if ((Get-FileHash -Algorithm SHA256 $zip).Hash -ne ($line -split '\s+')[0]) {
            throw "Checksum mismatch for $archive. Nothing was installed."
        }

        $unpacked = Join-Path $tmp 'unpacked'
        Expand-Archive $zip -DestinationPath $unpacked -Force
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        Copy-Item (Join-Path $unpacked 'gpulens.exe') $dir -Force
    }
    finally {
        Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
    }

    # Add the folder to your own PATH. The registry is edited directly so that entries such as %USERPROFILE% survive.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    $userPath = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if (($userPath -split ';') -notcontains $dir) {
        $key.SetValue('Path', (($userPath.TrimEnd(';'), $dir | Where-Object { $_ }) -join ';'), 'ExpandString')
        # Setting and clearing a throwaway variable tells Windows that the environment changed.
        [Environment]::SetEnvironmentVariable('GPULENS_REFRESH', '1', 'User')
        [Environment]::SetEnvironmentVariable('GPULENS_REFRESH', $null, 'User')
    }
    $key.Close()
    if (($env:Path -split ';') -notcontains $dir) { $env:Path = "$env:Path;$dir" }

    Write-Host "Installed GPU Lens $number to $dir"
    Write-Host 'Start it with:  gpulens -listen 127.0.0.1:8080'
}

Install-GpuLens
