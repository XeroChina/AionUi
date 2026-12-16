param(
  [string]$Source = (Join-Path $PSScriptRoot '..' 'launcher/AionUi.Launcher.cs'),
  [string]$OutputPath = (Join-Path $env:TEMP 'AionUi.Launcher.exe')
)

# Compile the portable launcher with the .NET Framework compiler shipped with Windows.
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "csc.exe not found: $csc" }

$sourcePath = [System.IO.Path]::GetFullPath($Source)
if (-not (Test-Path $sourcePath)) { throw "Launcher source not found: $sourcePath" }

& $csc /nologo /target:winexe /out:$OutputPath /reference:System.Windows.Forms.dll $sourcePath
exit $LASTEXITCODE
