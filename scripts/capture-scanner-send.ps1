# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# CAPTURE.md Y7: send the scanner one of the commands Revo Scan itself sends, over the HID channel, in the frame
# Revo Scan uses (docs/capture-usb.md, "What the HID messages say"). It knows ONLY the commands in $Allowed: nothing
# else can be sent with it, and nothing is ever written to a file on the scanner. Agreed with the user, 3 December 2026,
# as a register read; sent twice that day, it STOPPED the running picture stream (opening the camera again starts it).
#   .\scripts\capture-scanner-send.ps1 -Command stop483 [-Times 1] [-Every 1.0] [-Log <file>]
# Not shipped.
param([string]$Command = 'stop483', [int]$Times = 1, [double]$Every = 1.0, [string]$Log = '')
$Allowed = @{
  # Revo Scan sends this before each stream stop and around starts (Y7 capture). Not a read: it stops the stream.
  stop483 = 'echo s 0x483 >/dev/rk_preisp'
}
if (-not $Allowed.ContainsKey($Command)) { "not an allowed command: $Command (allowed: $($Allowed.Keys -join ', '))"; return }
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class ScannerHid {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool WriteFile(SafeFileHandle h, byte[] b, int n, out int done, IntPtr ov);
  /// One 1,024-byte message: 5a5a5a5a, kind 01 01 (a shell command), 00 10, zeros, the text's length at byte 40,
  /// the text at 44; sent as an output report with report number 0 in front.
  public static string Send(string path, string text) {
    var t = Encoding.ASCII.GetBytes(text);
    var m = new byte[1025];
    m[1] = m[2] = m[3] = m[4] = 0x5a; m[5] = 0x01; m[6] = 0x01; m[7] = 0x00; m[8] = 0x10;
    BitConverter.GetBytes(t.Length).CopyTo(m, 1 + 40);
    t.CopyTo(m, 1 + 44);
    using (var h = CreateFile(path, 0x40000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return "open failed " + Marshal.GetLastWin32Error();
      int done; if (!WriteFile(h, m, m.Length, out done, IntPtr.Zero)) return "write failed " + Marshal.GetLastWin32Error();
      return "sent " + done + " B";
    }
  }
}
'@
$d = Get-PnpDevice -PresentOnly -Class HIDClass | Where-Object { $_.InstanceId -match '^HID\\VID_2207' } | Select-Object -First 1
if (-not $d) { 'the scanner''s HID channel was not found'; return }
$path = '\\?\' + ($d.InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}'
$sw = [Diagnostics.Stopwatch]::StartNew()
for ($i = 0; $i -lt $Times; $i++) {
  $r = [ScannerHid]::Send($path, $Allowed[$Command])
  $line = '{0:yyyy-MM-dd HH:mm:ss.fff}  {1,8:F3} s  {2}: {3}' -f (Get-Date), $sw.Elapsed.TotalSeconds, $Command, $r
  $line
  if ($Log) { Add-Content $Log $line }
  if ($i -lt $Times - 1) { Start-Sleep -Milliseconds ([int]($Every * 1000)) }
}
