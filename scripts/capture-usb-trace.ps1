# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# CAPTURE.md Y7: what travels on the scanner's cable, recorded with Windows' own USB tracing (no driver installed).
#   .\scripts\capture-usb-trace.ps1 -Run [-Out <folder>] [-Minutes 20] [-Data full|partial|headers]    needs admin
# -Run starts the trace, waits until a file named "stop" appears in -Out (or -Minutes pass), then stops it: one
# elevated prompt a capture. -Start and -Stop do the halves alone.
# The trace covers EVERY USB device, the keyboard included: type no password while it runs, and delete the .etl once
# scripts/capture-usb-trace-read.ps1 has taken the scanner's part out of it. Not shipped.
param([switch]$Run, [switch]$Start, [switch]$Stop, [string]$Out = (Join-Path $env:TEMP 's2c-usb-trace'),
  [string]$Data = 'full', [int]$MaxMB = 4096, [int]$Minutes = 20)
$name = 's2c-usb'
function Start-UsbTrace {
  New-Item -ItemType Directory -Force $Out | Out-Null
  Remove-Item (Join-Path $Out 'stop') -ErrorAction SilentlyContinue
  $bus = @{ headers = 0x40; partial = 0x80; full = 0x100 }[$Data]
  # Default, USBError and the bus trace chosen, from the controller (USBXHCI: the transfers and their bytes), the
  # controller layer (UCX: each request a driver makes) and the hub (USBHUB3); and the camera driver's own events.
  $kw = '0x{0:X}' -f (0x1 -bor 0x2 -bor 0x40 -bor $bus)
  $pf = Join-Path $Out 'providers.txt'
  @("{30E1D284-5D88-459C-83FD-6345B39B19EC} $kw 5", "{36DA592D-E43A-4E28-AF6F-4BC57C5A11E8} $kw 5",
    "{AC52AD17-CC01-4F85-8DF5-4DCE4333C99B} $kw 5", '{DA1D1DBD-3186-4FA2-BC2D-075EFD9E43E2} 0xFFFFFFFFFFFFFFFF 5') |
    Set-Content $pf -Encoding ascii
  $etl = Join-Path $Out ("usb-{0:yyyyMMdd-HHmmss}.etl" -f (Get-Date))
  logman start $name -ets -pf $pf -o $etl -bs 1024 -nb 128 512 -max $MaxMB -mode sequential
  "tracing to $etl"
}
function Stop-UsbTrace { logman stop $name -ets; 'stopped' }
if ($Run) {
  Start-UsbTrace
  $end = (Get-Date).AddMinutes($Minutes)
  while (-not (Test-Path (Join-Path $Out 'stop')) -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 500 }
  Stop-UsbTrace
} elseif ($Start) { Start-UsbTrace } elseif ($Stop) { Stop-UsbTrace } else { 'say -Run, -Start or -Stop' }
