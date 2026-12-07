# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# CAPTURE.md Y7: send the scanner one of the commands Revo Scan itself sends, over the HID channel, in the frame
# Revo Scan uses (docs/capture-usb.md, "What the HID messages say"). It knows ONLY the commands in $Allowed: nothing
# else can be sent with it, and nothing is ever written to a file on the scanner. Each was agreed with the user
# before its first send (3 December 2026):
#   stop483  the shell command 0x483, agreed as a register read; it STOPS the running picture stream.
#   temp     the binary query 06 05, code 0x13, that Revo Scan sends once a minute: the answer carries four
#            temperatures in thousandths of a degree. Read the answer with capture-camera-probe.ps1 -Hid.
#   .\scripts\capture-scanner-send.ps1 -Command temp [-Times 1] [-Every 1.0] [-Log <file>]
# Not shipped.
param([string]$Command = 'temp', [int]$Times = 1, [double]$Every = 1.0, [string]$Log = '')
$Allowed = @{
  # Revo Scan sends this before each stream stop and around starts (Y7 capture). Not a read: it stops the stream.
  stop483 = @{ Kind = 0x0101; Flag = 0x10; Text = 'echo s 0x483 >/dev/rk_preisp' }
  # 06 05, length 256 at byte 40, then code 0x13 and 1 (as u32): exactly Revo Scan's temperature query.
  temp = @{ Kind = 0x0605; Flag = 0x00; Length = 256; Words = @(0x13, 1) }
}
if (-not $Allowed.ContainsKey($Command)) { "not an allowed command: $Command (allowed: $($Allowed.Keys -join ', '))"; return }
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class ScannerHid {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool WriteFile(SafeFileHandle h, byte[] b, int n, out int done, IntPtr ov);
  /// One 1,024-byte message: 5a5a5a5a, the kind (two bytes), 00, a flag, zeros, the payload's length (u32) at byte
  /// 40, the payload at 44; sent as an output report with report number 0 in front.
  public static string Send(string path, int kind, int flag, int length, byte[] payload) {
    var m = new byte[1025];
    m[1] = m[2] = m[3] = m[4] = 0x5a; m[5] = (byte)(kind >> 8); m[6] = (byte)kind; m[7] = 0x00; m[8] = (byte)flag;
    BitConverter.GetBytes(length).CopyTo(m, 1 + 40);
    payload.CopyTo(m, 1 + 44);
    using (var h = CreateFile(path, 0x40000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return "open failed " + Marshal.GetLastWin32Error();
      int done; if (!WriteFile(h, m, m.Length, out done, IntPtr.Zero)) return "write failed " + Marshal.GetLastWin32Error();
      return "sent " + done + " B";
    }
  }
}
'@
$c = $Allowed[$Command]
if ($c.Text) { $payload = [Text.Encoding]::ASCII.GetBytes($c.Text); $length = $payload.Length }
else { $payload = [byte[]]($c.Words | ForEach-Object { [BitConverter]::GetBytes([int]$_) } | ForEach-Object { $_ }); $length = $c.Length }
$d = Get-PnpDevice -PresentOnly -Class HIDClass | Where-Object { $_.InstanceId -match '^HID\\VID_2207' } | Select-Object -First 1
if (-not $d) { 'the scanner''s HID channel was not found'; return }
$path = '\\?\' + ($d.InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}'
$sw = [Diagnostics.Stopwatch]::StartNew()
for ($i = 0; $i -lt $Times; $i++) {
  $r = [ScannerHid]::Send($path, $c.Kind, $c.Flag, $length, $payload)
  $line = '{0:yyyy-MM-dd HH:mm:ss.fff}  {1,8:F3} s  {2}: {3}' -f (Get-Date), $sw.Elapsed.TotalSeconds, $Command, $r
  $line
  if ($Log) { Add-Content $Log $line }
  if ($i -lt $Times - 1) { Start-Sleep -Milliseconds ([int]($Every * 1000)) }
}
