# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# CAPTURE.md Y3: a Revopoint scanner's own description, read on Windows with the system's own means (docs/capture-usb.md).
# Run with the scanner on the cable and Revo Scan closed: .\scripts\capture-usb-probe.ps1 [-Out <folder>]
# It reads the hub's view of its port, the configuration descriptor (a standard GET_DESCRIPTOR, as Windows sends at
# plug-in), the HID report layout Windows parsed, and the cameras' formats. No string descriptor is read (the serial is
# one), no vendor request is made, and no picture is started. Not shipped.
param([string]$Out = $env:TEMP)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class UsbPeek {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inb, int inl, byte[] outb, int outl, out int got, IntPtr ov);
  public static byte[] ConnInfo(string hub, int port) {
    using (var h = CreateFile(hub, 0x40000000, 2, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) throw new Exception("hub open " + Marshal.GetLastWin32Error());
      var buf = new byte[4096]; BitConverter.GetBytes(port).CopyTo(buf, 0); int got;
      if (!DeviceIoControl(h, 0x220448, buf, buf.Length, buf, buf.Length, out got, IntPtr.Zero)) throw new Exception("conn info " + Marshal.GetLastWin32Error());
      var r = new byte[got]; Array.Copy(buf, r, got); return r;
    }
  }
  public static byte[] ConnInfoV2(string hub, int port) {
    using (var h = CreateFile(hub, 0x40000000, 2, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      var buf = new byte[16]; BitConverter.GetBytes(port).CopyTo(buf, 0); BitConverter.GetBytes(16).CopyTo(buf, 4); BitConverter.GetBytes(7).CopyTo(buf, 8); int got;
      if (!DeviceIoControl(h, 0x22045C, buf, 16, buf, 16, out got, IntPtr.Zero)) return null;
      return buf;
    }
  }
  public static byte[] Config(string hub, int port) {
    using (var h = CreateFile(hub, 0x40000000, 2, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      int len = 12 + 4096; var buf = new byte[len];
      BitConverter.GetBytes(port).CopyTo(buf, 0);
      // USB_DESCRIPTOR_REQUEST: ConnectionIndex(4), SetupPacket: bmRequest(1) bRequest(1) wValue(2) wIndex(2) wLength(2)
      buf[4] = 0x80; buf[5] = 6; buf[6] = 0; buf[7] = 2; buf[8] = 0; buf[9] = 0; BitConverter.GetBytes((ushort)4096).CopyTo(buf, 10);
      int got;
      if (!DeviceIoControl(h, 0x220410, buf, len, buf, len, out got, IntPtr.Zero)) throw new Exception("descriptor " + Marshal.GetLastWin32Error());
      var r = new byte[got - 12]; Array.Copy(buf, 12, r, 0, got - 12); return r;
    }
  }
}
'@
$dev = Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^USB\\VID_2207&PID_110C\\' }
$hubId = (Get-PnpDeviceProperty -InstanceId $dev.InstanceId -KeyName DEVPKEY_Device_Parent).Data
$port = [int](((Get-PnpDeviceProperty -InstanceId $dev.InstanceId -KeyName DEVPKEY_Device_LocationInfo).Data) -replace '^Port_#0*(\d+)\..*$', '$1')
$hub = '\\?\' + ($hubId -replace '\\', '#') + '#{f18a0e88-c30c-11d0-8815-00a0c906bed8}'
$ci = [UsbPeek]::ConnInfo($hub, $port)
$speed = @('low (1.5 Mb/s)', 'full (12 Mb/s)', 'high (480 Mb/s)', 'super (5 Gb/s or more)')[$ci[23]]
$dd = $ci[4..21]
"port $port; speed $speed; bcdUSB {0:X2}.{1:X2}; bcdDevice {2:X2}.{3:X2}; max packet 0 = {4}; configurations {5}" -f $dd[3], $dd[2], $dd[13], $dd[12], $dd[7], $dd[17]
$v2 = [UsbPeek]::ConnInfoV2($hub, $port)
if ($v2) { $sp = [BitConverter]::ToUInt32($v2, 8); $fl = [BitConverter]::ToUInt32($v2, 12); "protocols the port and device support (bit 0 USB 1.1, 1 USB 2, 2 USB 3): 0x{0:X}; flags (bit 0 operating at SuperSpeed or more, 1 capable of SuperSpeed or more, 2 at SuperSpeedPlus, 3 capable of SuperSpeedPlus): 0x{1:X}" -f $sp, $fl }
$cfg = [UsbPeek]::Config($hub, $port)
[IO.File]::WriteAllBytes((Join-Path $Out 'scanner-config.bin'), $cfg)
"configuration descriptor: $($cfg.Length) bytes, saved to $(Join-Path $Out 'scanner-config.bin') (take it apart with scripts/capture-usb-parse.mjs)"

# The HID channel's report layout, from the copy Windows parsed at plug-in: the handle is opened with no read or
# write rights, so nothing reaches the scanner.
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles; using System.Text;
public static class HidPeek {
  [StructLayout(LayoutKind.Sequential)] public struct CAPS { public ushort Usage, UsagePage, InputReportByteLength, OutputReportByteLength, FeatureReportByteLength; [MarshalAs(UnmanagedType.ByValArray, SizeConst=17)] public ushort[] Reserved; public ushort NumberLinkCollectionNodes, NumberInputButtonCaps, NumberInputValueCaps, NumberInputDataIndices, NumberOutputButtonCaps, NumberOutputValueCaps, NumberOutputDataIndices, NumberFeatureButtonCaps, NumberFeatureValueCaps, NumberFeatureDataIndices; }
  [StructLayout(LayoutKind.Explicit, Size=72)] public struct VCAPS { [FieldOffset(0)] public ushort UsagePage; [FieldOffset(2)] public byte ReportID; [FieldOffset(15)] public byte IsRange; [FieldOffset(18)] public ushort BitSize; [FieldOffset(20)] public ushort ReportCount; [FieldOffset(36)] public int LogicalMin; [FieldOffset(40)] public int LogicalMax; [FieldOffset(56)] public ushort UsageMin; [FieldOffset(58)] public ushort UsageMax; }
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  [DllImport("hid.dll")] static extern bool HidD_GetPreparsedData(SafeFileHandle h, out IntPtr p);
  [DllImport("hid.dll")] static extern bool HidD_FreePreparsedData(IntPtr p);
  [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr p, out CAPS c);
  [DllImport("hid.dll")] static extern int HidP_GetValueCaps(int type, [Out] VCAPS[] v, ref ushort n, IntPtr p);
  public static string Read(string path) {
    var sb = new StringBuilder();
    using (var h = CreateFile(path, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return "open failed " + Marshal.GetLastWin32Error();
      IntPtr p; if (!HidD_GetPreparsedData(h, out p)) return "no preparsed data";
      CAPS c; HidP_GetCaps(p, out c);
      sb.AppendFormat("usage page 0x{0:X4} usage 0x{1:X4}; input {2} B, output {3} B, feature {4} B\n", c.UsagePage, c.Usage, c.InputReportByteLength, c.OutputReportByteLength, c.FeatureReportByteLength);
      string[] kinds = {"input","output","feature"}; ushort[] counts = {c.NumberInputValueCaps, c.NumberOutputValueCaps, c.NumberFeatureValueCaps};
      for (int k = 0; k < 3; k++) { if (counts[k] == 0) continue; ushort n = counts[k]; var v = new VCAPS[n]; HidP_GetValueCaps(k, v, ref n, p);
        for (int i = 0; i < n; i++) sb.AppendFormat("  {0}: report id {1}, page 0x{2:X4}, usage 0x{3:X4}, {4} x {5} bits\n", kinds[k], v[i].ReportID, v[i].UsagePage, v[i].UsageMin, v[i].ReportCount, v[i].BitSize); }
      HidD_FreePreparsedData(p);
    }
    return sb.ToString();
  }
}
'@
foreach ($d in Get-PnpDevice -PresentOnly -Class HIDClass | Where-Object { $_.InstanceId -match '^HID\\VID_2207' }) {
  "HID $($d.FriendlyName): " + [HidPeek]::Read('\\?\' + ($d.InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}')
}

# Each camera's picture formats, as DirectShow lists them (by device path: the cameras' names end in a newline).
$ff = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
if ($ff) {
  $alts = & $ff -hide_banner -list_devices true -f dshow -i dummy 2>&1 | ForEach-Object { "$_" } | Select-String -Pattern 'Alternative name "(@device_pnp_[^"]+vid_2207[^"]+)"' | ForEach-Object { $_.Matches[0].Groups[1].Value }
  foreach ($a in $alts) {
    "camera $(if ($a -match 'mi_00') { 'MI_00' } else { 'MI_02' }):"
    & $ff -hide_banner -list_options true -f dshow -i "video=$a" 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -match 'pixel_format|vcodec|compression' -and $_ -notmatch '\(tv|\(pc' } | ForEach-Object { '  ' + ($_ -replace '^\[[^\]]+\]\s*', '') } | Sort-Object -Unique
  }
} else { 'ffmpeg not found: the cameras'' formats are in the configuration descriptor too.' }
