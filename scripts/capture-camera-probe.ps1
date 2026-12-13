# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# CAPTURE.md Y4: a Revopoint scanner's cameras opened as cameras, with no vendor command (docs/capture-usb.md, "Opened").
# Media Foundation, Windows' own camera interface, reads what each camera gives; the HID channel is listened to,
# opened for reading only. Nothing is ever written to the scanner. Not shipped.
#   .\scripts\capture-camera-probe.ps1 -Which mi_00 -List                       the depth camera's types
#   .\scripts\capture-camera-probe.ps1 -Which mi_00 -Type 0 -Seconds 10 -Keep 5 -Every 30 -Out <folder>
#   .\scripts\capture-camera-probe.ps1 -Which mi_00 -Type 0 -Seconds 60 -Heads 64 -Out <folder>   every frame's first 64 B
#     (-Tails 64 likewise keeps every frame's last 64 B; -Hid runs the HID listen INSTEAD of a camera)
#   .\scripts\capture-camera-probe.ps1 -Hid 60 -Out <folder>                    what the HID channel sends unasked
# mi_00 is the depth camera, mi_02 the colour camera. THE LASER IS ON WHILE THE DEPTH CAMERA STREAMS: someone must be
# in the room (Y105). Each run goes in a child process stopped after -Limit seconds, so a read that never returns
# cannot hold the camera or the laser. Type changes take about 12 s before the first picture.
param([string]$Which = 'mi_00', [switch]$List, [int]$Type = -1, [int]$Seconds = 4, [int]$Keep = 0, [int]$Every = 1,
  [int]$Hid = 0, [int]$Heads = 0, [int]$Tails = 0, [string]$Out = $env:TEMP, [int]$Limit = 0, [switch]$Inner)
New-Item -ItemType Directory -Force $Out | Out-Null
if (-not $Inner) {
  if ($Limit -le 0) { $Limit = [Math]::Max($Seconds, $Hid) + 25 }
  $a = @('-NoProfile', '-File', "`"$PSCommandPath`"", '-Inner', '-Which', $Which, '-Type', $Type, '-Seconds', $Seconds,
    '-Keep', $Keep, '-Every', $Every, '-Hid', $Hid, '-Heads', $Heads, '-Tails', $Tails, '-Out', "`"$Out`"") + $(if ($List) { @('-List') } else { @() })
  $log = Join-Path $Out 'capture-camera-probe.log'
  $p = Start-Process pwsh -ArgumentList $a -RedirectStandardOutput $log -RedirectStandardError "$log.err" -NoNewWindow -PassThru
  if (-not $p.WaitForExit($Limit * 1000)) { Stop-Process -Id $p.Id -Force; "stopped at the $Limit s limit" }
  Get-Content $log, "$log.err" -ErrorAction SilentlyContinue
  return
}
$pad = (0..29 | ForEach-Object { "void a$_();" }) -join ' '
Add-Type -TypeDefinition (@'
using System; using System.Runtime.InteropServices; using System.Text; using System.IO; using System.Diagnostics; using System.Collections.Generic;
[ComImport, Guid("2cd2d921-c447-44a7-a13c-4adabfc247e3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMFAttributes {
  void GetItem(); void GetItemType(); void CompareItem(); void Compare();
  [PreserveSig] int GetUINT32([In, MarshalAs(UnmanagedType.LPStruct)] Guid k, out int v);
  [PreserveSig] int GetUINT64([In, MarshalAs(UnmanagedType.LPStruct)] Guid k, out long v);
  void GetDouble();
  [PreserveSig] int GetGUID([In, MarshalAs(UnmanagedType.LPStruct)] Guid k, out Guid v);
  void GetStringLength(); void GetString();
  [PreserveSig] int GetAllocatedString([In, MarshalAs(UnmanagedType.LPStruct)] Guid k, [MarshalAs(UnmanagedType.LPWStr)] out string v, out int n);
  void GetBlobSize(); void GetBlob(); void GetAllocatedBlob(); void GetUnknown(); void SetItem(); void DeleteItem(); void DeleteAllItems();
  [PreserveSig] int SetUINT32([In, MarshalAs(UnmanagedType.LPStruct)] Guid k, int v);
  void SetUINT64(); void SetDouble();
  [PreserveSig] int SetGUID([In, MarshalAs(UnmanagedType.LPStruct)] Guid k, [In, MarshalAs(UnmanagedType.LPStruct)] Guid v);
  void SetString(); void SetBlob(); void SetUnknown(); void LockStore(); void UnlockStore(); void GetCount(); void GetItemByIndex(); void CopyAllItems();
}
[ComImport, Guid("7FEE9E9A-4A89-47a6-899C-B6A53A70FB67"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMFActivate { PAD
  [PreserveSig] int ActivateObject([In, MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IntPtr ppv);
  [PreserveSig] int ShutdownObject(); void DetachObject(); }
[ComImport, Guid("44ae0fa8-ea31-4109-8d2e-4cae4997c555"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMFMediaType { PAD void GetMajorType(); void IsCompressedFormat(); void IsEqual(); void GetRepresentation(); void FreeRepresentation(); }
[ComImport, Guid("045FA593-8799-42b8-BC8D-8968C6453507"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMFMediaBuffer { [PreserveSig] int Lock(out IntPtr p, out int max, out int cur); [PreserveSig] int Unlock(); [PreserveSig] int GetCurrentLength(out int n); void SetCurrentLength(); void GetMaxLength(); }
[ComImport, Guid("c40a00f2-b93a-4d80-ae8c-5a1c634f58e4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMFSample { PAD void GetSampleFlags(); void SetSampleFlags(); void GetSampleTime(); void SetSampleTime(); void GetSampleDuration(); void SetSampleDuration();
  [PreserveSig] int GetBufferCount(out int n); void GetBufferByIndex(); [PreserveSig] int ConvertToContiguousBuffer(out IMFMediaBuffer b); }
[ComImport, Guid("70ae66f2-c809-4e4f-8915-bdcb406b7993"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMFSourceReader {
  void GetStreamSelection(); void SetStreamSelection();
  [PreserveSig] int GetNativeMediaType(int stream, int index, out IMFMediaType t);
  void GetCurrentMediaType();
  [PreserveSig] int SetCurrentMediaType(int stream, IntPtr reserved, IMFMediaType t);
  void SetCurrentPosition();
  [PreserveSig] int ReadSample(int stream, int flags, out int actual, out int streamFlags, out long ts, out IMFSample s);
  void Flush(); void GetServiceForStream(); void GetPresentationAttribute(); }
public static class MfCam {
  [DllImport("mfplat.dll")] static extern int MFStartup(int v, int f);
  [DllImport("mfplat.dll")] static extern int MFCreateAttributes(out IMFAttributes a, int n);
  [DllImport("mf.dll")] static extern int MFEnumDeviceSources(IMFAttributes a, out IntPtr arr, out int n);
  [DllImport("mfreadwrite.dll")] static extern int MFCreateSourceReaderFromMediaSource(IntPtr src, IMFAttributes a, out IMFSourceReader r);
  static readonly Guid SourceType = new Guid("c60ac5fe-252a-478f-a0ef-bc8fa5f7cad3"), Vidcap = new Guid("8ac3587a-4ae7-42d8-99e0-0a6013eef90f"),
    Link = new Guid("58f0aad8-22bf-4f8a-bb3d-d2c4978c6e2f"), Subtype = new Guid("f7e34c9a-42e8-4714-b74b-cb29d72c35e5"),
    Size = new Guid("1652c33d-d6b2-4012-b834-72030849a37d"), Rate = new Guid("c459a2e8-3d2c-4e44-b132-fee5156c7bb0"),
    NoConverters = new Guid("98d5b065-1374-4847-8d5d-31520fee7156"), MediaSource = new Guid("279a808d-aec7-40c8-9c6b-a6b492c78a66");
  const int First = unchecked((int)0xFFFFFFFC);
  static void Ok(int hr, string what) { if (hr < 0) throw new Exception(what + " failed 0x" + hr.ToString("X8")); }
  static string Four(Guid g) { var b = g.ToByteArray(); var s = Encoding.ASCII.GetString(b, 0, 4); foreach (char c in s) if (c < 32 || c > 126) return "0x" + BitConverter.ToUInt32(b, 0).ToString("X"); return s; }
  public static string Describe(IMFMediaType t) {
    var a = (IMFAttributes)t; Guid st; long sz, rt; a.GetGUID(Subtype, out st); a.GetUINT64(Size, out sz); a.GetUINT64(Rate, out rt);
    return string.Format("{0} {1}x{2} {3}/{4} fps", Four(st), sz >> 32, sz & 0xFFFFFFFF, rt >> 32, rt & 0xFFFFFFFF);
  }
  public static IMFSourceReader Open(string which, out IMFActivate act) {
    Ok(MFStartup(0x20070, 0), "MFStartup");
    IMFAttributes q; Ok(MFCreateAttributes(out q, 1), "attributes"); q.SetGUID(SourceType, Vidcap);
    IntPtr arr; int n; Ok(MFEnumDeviceSources(q, out arr, out n), "enumerate");
    act = null;
    for (int i = 0; i < n; i++) {
      var o = (IMFActivate)Marshal.GetObjectForIUnknown(Marshal.ReadIntPtr(arr, i * IntPtr.Size));
      string link; int len; ((IMFAttributes)o).GetAllocatedString(Link, out link, out len);
      if (link.ToLowerInvariant().Contains("vid_2207") && link.ToLowerInvariant().Contains(which)) act = o;
    }
    if (act == null) throw new Exception("camera " + which + " not found among " + n);
    IntPtr src; Ok(act.ActivateObject(MediaSource, out src), "activate");
    IMFAttributes ra; MFCreateAttributes(out ra, 1); ra.SetUINT32(NoConverters, 1);
    IMFSourceReader r; Ok(MFCreateSourceReaderFromMediaSource(src, ra, out r), "source reader");
    return r;
  }
  public static List<string> Types(IMFSourceReader r) {
    var l = new List<string>(); IMFMediaType t;
    for (int i = 0; r.GetNativeMediaType(First, i, out t) >= 0; i++) l.Add(i + ": " + Describe(t));
    return l;
  }
  public static int Every = 1; public static int Heads = 0; public static int Tails = 0;
  public static List<string> Read(IMFSourceReader r, int type, int seconds, int keep, string outDir, string tag) {
    var l = new List<string>(); IMFMediaType t; Ok(r.GetNativeMediaType(First, type, out t), "type " + type);
    Ok(r.SetCurrentMediaType(First, IntPtr.Zero, t), "set type");
    l.Add("reading " + Describe(t));
    FileStream hf = Heads > 0 ? new FileStream(Path.Combine(outDir, tag + "-heads.bin"), FileMode.Create, FileAccess.Write, FileShare.Read, 1) : null;
    FileStream tf = Tails > 0 ? new FileStream(Path.Combine(outDir, tag + "-tails.bin"), FileMode.Create, FileAccess.Write, FileShare.Read, 1) : null;
    var sw = Stopwatch.StartNew(); int got = 0, empty = 0; long firstTs = -1, lastTs = 0; var sizes = new Dictionary<int, int>(); double firstMs = -1;
    while (sw.ElapsedMilliseconds < seconds * 1000L) {
      int actual, flags; long ts; IMFSample s;
      Ok(r.ReadSample(First, 0, out actual, out flags, out ts, out s), "read");
      if ((flags & 3) != 0) { l.Add("stream flags 0x" + flags.ToString("X")); break; }
      if (s == null) { empty++; continue; }
      IMFMediaBuffer b; s.ConvertToContiguousBuffer(out b); IntPtr p; int max, cur; b.Lock(out p, out max, out cur);
      if (got % Every == 0 && got / Every < keep) { var bytes = new byte[cur]; Marshal.Copy(p, bytes, 0, cur); File.WriteAllBytes(Path.Combine(outDir, tag + "-" + got.ToString("D5") + "-" + sw.Elapsed.TotalSeconds.ToString("F1") + "s.raw"), bytes); }
      if (hf != null) { var hb = new byte[Math.Min(Heads, cur)]; Marshal.Copy(p, hb, 0, hb.Length); var tb = BitConverter.GetBytes(sw.Elapsed.TotalSeconds); hf.Write(tb, 0, 8); hf.Write(hb, 0, hb.Length); }
      if (tf != null) { int n = Math.Min(Tails, cur); var tl = new byte[n]; Marshal.Copy(IntPtr.Add(p, cur - n), tl, 0, n); tf.Write(BitConverter.GetBytes(sw.Elapsed.TotalSeconds), 0, 8); tf.Write(tl, 0, n); }
      b.Unlock(); Marshal.ReleaseComObject(b); Marshal.ReleaseComObject(s);
      if (firstTs < 0) { firstTs = ts; firstMs = sw.Elapsed.TotalMilliseconds; } lastTs = ts; got++;
      int c; sizes.TryGetValue(cur, out c); sizes[cur] = c + 1;
    }
    if (hf != null) hf.Close();
    if (tf != null) tf.Close();
    double span = (lastTs - firstTs) / 1e7;
    l.Add(string.Format("{0} samples in {1:F1} s ({2:F1} a second by their timestamps), first after {3:F0} ms, {4} empty reads", got, sw.Elapsed.TotalSeconds, got > 1 ? (got - 1) / span : 0, firstMs, empty));
    foreach (var kv in sizes) l.Add("  " + kv.Value + " samples of " + kv.Key + " bytes");
    return l;
  }
  public static List<string> Run(string which, bool list, int type, int seconds, int keep, string outDir) {
    IMFActivate act; var r = Open(which, out act); var l = new List<string>();
    try { if (list) l.AddRange(Types(r)); if (type >= 0) l.AddRange(Read(r, type, seconds, keep, outDir, "mf-" + which + "-type" + type)); }
    catch (Exception e) { l.Add(e.Message); }
    Marshal.ReleaseComObject(r); act.ShutdownObject();
    return l;
  }
}
'@ -replace 'PAD', $pad)
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles; using System.Threading; using System.Diagnostics; using System.Text;
public static class HidListen {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  public static void Run(string path, int seconds, string outFile) {
    var h = CreateFile(path, 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
    if (h.IsInvalid) { File.WriteAllText(outFile, "open failed " + Marshal.GetLastWin32Error()); return; }
    var fs = new FileStream(h, FileAccess.Read, 1025, false);
    var w = new StreamWriter(outFile) { AutoFlush = true };
    var sw = Stopwatch.StartNew(); w.WriteLine("listening " + seconds + " s");
    var t = new Thread(() => {
      var buf = new byte[1025];
      try { while (true) { int n = fs.Read(buf, 0, buf.Length); var sb = new StringBuilder();
        int last = n - 1; while (last > 0 && buf[last] == 0) last--;
        for (int i = 0; i <= Math.Min(last, 127); i++) sb.Append(buf[i].ToString("x2")).Append(' ');
        w.WriteLine(string.Format("{0,8:F3} s  {1} B, nonzero to byte {2}: {3}", sw.Elapsed.TotalSeconds, n, last, sb)); } }
      catch (Exception e) { w.WriteLine("read ended: " + e.Message); }
    }) { IsBackground = true };
    t.Start(); Thread.Sleep(seconds * 1000); w.WriteLine("done at " + sw.Elapsed.TotalSeconds.ToString("F1") + " s");
  }
}
'@
if ($Hid -gt 0) {
  $d = Get-PnpDevice -PresentOnly -Class HIDClass | Where-Object { $_.InstanceId -match '^HID\\VID_2207' } | Select-Object -First 1
  $f = Join-Path $Out 'hid-listen.log'
  [HidListen]::Run('\\?\' + ($d.InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}', $Hid, $f)
  Get-Content $f
} else {
  [MfCam]::Every = $Every
  [MfCam]::Heads = $Heads
  [MfCam]::Tails = $Tails
  [MfCam]::Run($Which, [bool]$List, $Type, $Seconds, $Keep, $Out)
}
