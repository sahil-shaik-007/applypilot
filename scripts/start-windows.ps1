# Run by start.cmd: makes sure Node.js 24+ is available (installs it for this user if not), then hands over to launch.js.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes Invoke-WebRequest very slow on Windows PowerShell 5
$Root = Split-Path -Parent $PSScriptRoot
$MinMajor = 24
$LocalNode = Join-Path $env:LOCALAPPDATA 'Offerglide\node'
# Before the product rename this lived under ...\ApplyPilot\node; move it once so Node.js is not downloaded again.
$OldLocalNode = Join-Path $env:LOCALAPPDATA 'ApplyPilot\node'
if ((Test-Path $OldLocalNode) -and -not (Test-Path $LocalNode)) {
  try { New-Item -ItemType Directory -Path (Split-Path $LocalNode) -Force | Out-Null; Move-Item $OldLocalNode $LocalNode } catch { }
}

function Get-NodeMajor($exe) {
  try { return [int](& $exe -p "process.versions.node.split('.')[0]") } catch { return 0 }
}

$found = Get-Command node -ErrorAction SilentlyContinue
$candidates = @($env:OFFERGLIDE_NODE, $(if ($found) { $found.Source }), (Join-Path $LocalNode 'node.exe')) | Where-Object { $_ -and (Test-Path $_) }
$node = $candidates | Where-Object { (Get-NodeMajor $_) -ge $MinMajor } | Select-Object -First 1

if (-not $node) {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
  Write-Host "Node.js $MinMajor+ was not found. Installing it for this user in $LocalNode (one time, no admin rights)..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $base = "https://nodejs.org/dist/latest-v$MinMajor.x"
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("offerglide-node-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    $sums = [string](Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content
    $line = ($sums -split "`n") | Where-Object { $_ -match "node-v[\d.]+-win-$arch\.zip\s*$" } | Select-Object -First 1
    if (-not $line) { throw "No Node.js build for win-$arch." }
    $hash, $file = $line.Trim() -split '\s+'
    $zip = Join-Path $tmp $file
    Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash) { throw 'The Node.js download failed its checksum and was not installed.' }
    Expand-Archive $zip -DestinationPath $tmp -Force
    New-Item -ItemType Directory -Path (Split-Path $LocalNode) -Force | Out-Null
    if (Test-Path $LocalNode) { Remove-Item $LocalNode -Recurse -Force }
    Move-Item (Join-Path $tmp ($file -replace '\.zip$', '')) $LocalNode
  } finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
  $node = Join-Path $LocalNode 'node.exe'
}

$env:Path = (Split-Path $node) + ';' + $env:Path
& $node (Join-Path $Root 'scripts\launch.js') @args
exit $LASTEXITCODE
