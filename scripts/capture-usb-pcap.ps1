# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# CAPTURE.md Y7: the scanner's USB traffic with its bytes, recorded with USBPcap (installed 3 December 2026 with the
# user's go-ahead; docs/capture-usb.md). Needs admin:
#   .\scripts\capture-usb-pcap.ps1 -Run [-Out <folder>] [-Minutes 20] [-Snap 1100]
# Finds the root hub the scanner (METROY) hangs on and its address there, and records THAT DEVICE ONLY, so the
# keyboard and mouse on the same hub are never in the file. Each packet is cut at -Snap bytes: enough for a whole
# HID message (1,024 B) and any control request, while the pictures (about 115 MB/s) stay a header each.
# Runs until a file named "stop" appears in -Out, or -Minutes pass. Read with scripts/capture-usb-pcap-read.mjs.
# Not shipped.
param([switch]$Run, [string]$Out = (Join-Path $env:TEMP 's2c-usb-pcap'), [int]$Minutes = 20, [int]$Snap = 1100)
$x = 'C:\Program Files\USBPcap\USBPcapCMD.exe'
if (-not (Test-Path $x)) { 'USBPcap is not installed'; return }
New-Item -ItemType Directory -Force $Out | Out-Null
Remove-Item (Join-Path $Out 'stop') -ErrorAction SilentlyContinue
$hub = $null; $address = $null
foreach ($i in 1..16) {
  $d = "\\.\USBPcap$i"
  $lines = & $x --extcap-interface $d --extcap-config 2>$null | Where-Object { $_ -match '^value' }
  $cam = $lines | Where-Object { $_ -match 'display=METROY' } | Select-Object -First 1
  # The camera's name ends in a newline, so its line is cut there: its value, "<address>_<n>", gives the address.
  if ($cam -and $cam -match 'value=(\d+)_') { $hub = $d; $address = $Matches[1]; break }
}
if (-not $hub) { 'the scanner was not found on any hub USBPcap watches (a hub joins after a restart of it or of the computer)'; return }
"scanner at address $address on $hub"
if (-not $Run) { return }
$pcap = Join-Path $Out ("scanner-{0:yyyyMMdd-HHmmss}.pcap" -f (Get-Date))
$p = Start-Process $x -ArgumentList @('-d', $hub, '--devices', $address, '-s', $Snap, '-b', 16777216, '-o', "`"$pcap`"") -PassThru -WindowStyle Hidden
"recording to $pcap (pid $($p.Id))"
$end = (Get-Date).AddMinutes($Minutes)
while (-not (Test-Path (Join-Path $Out 'stop')) -and (Get-Date) -lt $end -and -not $p.HasExited) { Start-Sleep -Milliseconds 500 }
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
"stopped; $([math]::Round((Get-Item $pcap).Length / 1MB, 1)) MB"
