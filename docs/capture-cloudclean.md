<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# What CloudClean knows about the MetroY Ultra and its turntable

Read on 25 December 2026 from github.com/pranch555/CloudClean (public, no licence file). Its last push was on
13 October 2026.

These are facts in our own words. No text and no code was copied. Nothing from the repository was run. Nothing
was sent to the scanner or the turntable. **Nothing here has been tried by us** unless the "Ours" column or the
text says it was seen on your scanner.

It adds to `docs/capture-usb.md` (your scanner on the cable) and `docs/capture-frames-file.md` (Revo Scan's
project file).

## How to read it

**Where a fact came from:**

| Mark | Meaning |
|---|---|
| T | Their recordings of USB traffic (USBPcap, Revo Metro on Windows) |
| E | Their own experiments, mostly on Linux (an NVIDIA DGX Spark) |
| P | Taking apart Revopoint's program, Revo Metro 5.8.7.415 (files, settings, machine code) |
| W | Their web research |
| C | A choice made in CloudClean, not a fact about the scanner |

**Which file** (short names):

| Short | File |
|---|---|
| PR | `docs/metroy-protocol.md` |
| IN | `docs/revo-metro-internals.md` (labels its facts verified, inferred or unknown) |
| HO | `docs/metroy-handoff.md` |
| TT | `docs/turntable.md` |
| RS | `docs/laser-scanning-research.md` |
| AC, AI | `docs/accuracy.md`, `docs/accuracy-investigation-2026-09-24.md` |
| DE | `DECISIONS.md` |
| hid, v4l2, scanner, exposure, camera, laserfile, stripes, markers | `cloudclean/capture/metroy/*.py` |
| usb, fusion, session | `cloudclean/capture/drivers/metroy_usb.py`, `capture/fusion.py`, `capture/session.py` |
| tt-code | `cloudclean/capture/turntable/*.py` |
| tools | `tools/metroy/*`, `tools/turntable/*` |

**Ours:** *same* = seen on your scanner too. *differs* = yours does or shows something else. *new* = not known
to us before, and unchecked.

Their program is Revo Metro. Yours is Revo Scan 6. Their scanner had firmware `v2.9.10.20260520`, the same as
yours (IN §2.2).

## Read this first: what can do harm

| Danger | What happens | Source | Ours |
|---|---|---|---|
| `0x483` is **not** a harmless status read. PR lists it as a read, and their documented start-up sends it twice | On your scanner it stops the picture stream | PR | differs. Do not send it as a poll. Their code (`hid` `startup`) leaves it out |
| `0x910` (frame time) sent alone | The stream stalls until the watchdog resets the scanner | E: PR, hid | new. Revo Scan always sends `0x911` with it |
| Four register writes chained in one shell command | The scanner drops off the USB bus and comes back | E: PR, HO | new |
| Writes closer together than about 0.15 s | Treated by them as the same danger | C from E: hid, exposure | new |
| After such a reset | It comes back with start-up defaults and a dim laser (about 7,000 points a frame became 6) | E: PR, DE | new |
| On Linux: the Y16 picture types, or UVC control writes | They reset the scanner | E: PR, HO | differs on Windows: Y16 800×1800 opened fine |
| Laser pulses (`0xb08`) longer than 245 | They have never written them. Their code holds them back | C: exposure, HO | Revo Scan sends up to 802 on yours |
| `0x4a0` | Raw bytes to the laser driver | P: IN §6.2 | never to be sent |
| A preview left open | The laser stays on. CloudClean ends a preview after 6 s without a viewer | C: camera | the depth camera and the laser are one switch on yours too |
| A turntable that starts by itself | CloudClean never starts turning after a restart until a scan runs | C: TT §5.5, DE | see Y79 |

Our rules stay as `docs/capture-usb.md` and `CAPTURE.md` have them. Send only commands seen from Revo Scan,
with its values. Write nothing under `/data`. Never read the activation file or the Wi-Fi files. Never send
`mount -o remount,rw /`, `mkdir`, file writes or `sync`. CloudClean itself sends nothing that writes a file.

## What matters most for our plan

1. **The laser pulse has a formula** (§7). With rounding, it gives all the `0xb08` values Revo Scan sent on
   your scanner. (Y26, Y35)
2. **The turntable's commands are known** (§14), with real replies from their two-axis table. That is most of
   what Y100 set out to find. (Y100 to Y103)
3. **How Revo matches laser lines** is known step by step (§8): 1.5 pixels, checked both ways, the point from
   the two cameras. (Y29)
4. **Marker finding and tracking** have numbers and tested fixes (§9): fitting the marker's edge instead of its
   centre of light cut their marker noise from 0.17 to 0.007 mm. (Y30, Y60 to Y68, Y85)
5. **Averaging the frames** instead of keeping points cut their surface thickness from 0.243 to 0.075 mm on the
   same replayed data (§10).
   (Y19, Y31)
6. **A warning:** their notes call `0x483` a status read. On yours it stops the picture stream (§3).

## 1. USB identity and interfaces (Y3, Y4, Y58)

| Fact | From | Ours |
|---|---|---|
| Composite USB 3 device `2207:110c`. The scanner is a small Rockchip Linux computer | T: PR | same |
| Interface 0: UVC, the two infrared cameras. Linux gives `/dev/video0` and a metadata node | T: PR | same (one function, interfaces 0 and 1) |
| Interface 2: UVC, the colour camera, MJPEG 1600×1200 | T: PR | same |
| Interface 4: HID, the command channel. Interrupt OUT `0x01`, IN `0x85`, 1,024-byte reports | T: PR | same |
| UVC extension unit 4 on the cameras, which Revo Metro never uses. PR writes its GUID as `6d1a21c2-7e78-4a3a-ac06-7e434b676f9a` | T: PR | same unit and never used. Its first three groups are written with the bytes the other way round from ours (`c2211a6d-787e-3c4a-…`) |
| On Linux the HID channel is a `hidraw` node, found by vendor and product. A write starts with one extra zero byte (the report number) | E: hid | new (Linux) |

## 2. The HID channel: framing and command kinds (Y7, Y23)

Every report is 1,024 bytes and starts `5a 5a 5a 5a`.

**To the scanner** (T: PR; E: hid):

| Bytes | Holds | Ours |
|---|---|---|
| 0 to 3 | `5a 5a 5a 5a` | same |
| 4 | command (`00`, `01`, `04`, `05`, `06`) | same |
| 5 | group (`05` file and system, `01` acquisition) | same |
| 6 onward | arguments. Revo Metro leaves the rest as stale memory. CloudClean sends zeros | same |
| 7 | `0x10` for shell commands and `05 05` | same (we saw `00 00` or `00 10` at 6 and 7) |
| 40 to 43 | length, little-endian | same |
| 44 onward | payload | same |

**From the scanner** (T: PR; E: hid):

| Bytes | Holds | Ours |
|---|---|---|
| 0 to 3 | `5a 5a 5a 5a` | same |
| 4, 5 | command and group echoed | same |
| 6 | status: `01` fine, `07` not found or not ready | same |
| 8 to 39 | `ff` | same |
| 40 to 43 | payload length, little-endian | same |
| 44 onward | first 980 bytes of the payload. The rest follows in further 1,024-byte reports, with no new header | same frame. The split is worth noting |

**Command kinds:**

| Kind | What it does | Details | From | Ours |
|---|---|---|---|---|
| `00 05` | read a file | byte 41 = `01`; path at byte 44, ended by a zero byte. No reply body on `07`. CloudClean tries up to 8 times, 0.1 s apart | T: PR; E: hid | same kind |
| `00 01` | write a file | Revo Metro writes `/tmp/.longCmd.sh` | T: PR | same. Never send |
| `01 01` | run a shell command | byte 7 = `0x10`; bytes 40 to 43 = length **with** the ending zero; text at 44. No reply | T: PR; E: hid | same |
| `04 01` | ask the motion sensor | `imu&get_IMUStatus`, `imu&get_IMUVersion` | T: PR | same commands. Yours never answered |
| `05 05` | set a numbered property | four u32 from byte 40: 256, code, 1, value | T: PR; hid | same. CloudClean did not know the codes' names |
| `06 05` | (read a property) | not used by CloudClean's code. Its early prototype sent one as a greeting | tools `metroy_hid.py` | same kind; we infer it reads a property |

E: over Linux `hidraw` the scanner often does not answer that greeting. File reads work all the same (tools).

## 3. Registers, properties and commands (Y23, Y26, Y35, Y36)

Registers are written as `echo s <register> <values> > /dev/rk_preisp` in a `01 01` shell command. Meanings
marked P come from a help table and log texts inside Revo Metro's `3DCamera.dll` (IN §6.2).

| Register | Values | Meaning | From | Ours |
|---|---|---|---|---|
| `0x103` | 0 | texture-mode pair. P lists it as a `SetCmd` code; their replay writes it to `rk_preisp` | P, T: IN, PR, hid | new |
| `0x3001` | 7 cross, 9 single, 11 parallel | laser pattern. Other Revopoint models use 8 for single and 9 for parallel; 12 is speckle. Revo Metro retries 3 times | P: IN §6.1 | same (7, 9, 11) |
| `0x3010 0x17` | 1 / 0 | enter or leave the laser-line group | P | `0x3010 0x17 0` seen |
| `0x481`, `0x484`, `0x487` | | soft triggers | P | `0x481 1` and `0x484 1` seen |
| `0x483` | no value | PR: "status query (read)". **Yours: stops the picture stream** | P, T: PR | differs |
| `0x488` | 0 / 1 | return-trip scan off or on | P | seen, 0 and 1 |
| `0x48b` | | digital zoom | P | not seen |
| `0x48c` | 1 / 0 | enter or leave laser mode for the PRCZ stream format | P | not seen |
| `0x48d` | 0 to 255; also `0x48d v 1/2/3` for each laser | laser brightness. Revo Metro always writes 255 | P, T, E | differs: Revo Scan sends 200 in parallel |
| `0x4a0` | raw bytes | laser driver (frequencies, cross exposure). **Never** | P | not seen |
| `0x701` | 1 | resume the infrared stream | P, T | same |
| `0x702` | width height | resolution | P | seen (`800 600`) |
| `0x705` | 0 to 40 | background threshold | P | seen (5) |
| `0x706` | 0 to 1000 | gradient threshold | P | not seen |
| `0x707` | near far, mm (`200 600`, `230 630`) | depth range | P, T | same |
| `0x903` | `0x10`, `0x20`, … | analogue gain, `0x10` per 1×. `0x20` doubled the signal above the black level of 16 | P, E: PR | same |
| `0x910` | microseconds (7000, 8000) | frame time. **Only together with `0x911`.** Their program's SDK uses 6600 for firmware below 2.9.45, else 6200 | P, E | same (7000, 50000) |
| `0x911` | microseconds (200, 800, 1000, 5000) | exposure | P, E | same (200, 800, 1000, 3000, 6000) |
| `0x912` | 0 off, 1 frame rate, 2 quality, 3 near | auto exposure | P | never sent by Revo Scan |
| `0x913` | x y width height, in % | depth region | P | not seen |
| `0x914`, `0x916` | 0 off, 1 reflective, 2 dark, 3 mixed; then levels | HDR | P | not seen |
| `0xa00` | 1 | start the stream (with `0x701`, `0xb01`) | T: PR | not seen |
| `0xa04` | | multi-frame fusion (double exposure) | P | seen (0) |
| `0xa05` | | fringe pattern | P | seen: 3 shape, 1 markers |
| `0xb01` | 1 | start or resume the stream | T: PR | same |
| `0xb04` | 1 / 0 | laser on or off. They saw the lines go and return | P, T, E | same |
| `0xb06` | | fill-light exposure times | P | not seen |
| `0xb07` | 0 to 255; `0xb07 v 0/1` picks blue or red fill | infrared fill light for the markers. At exposure 0, 30, 60 their background read 26, 86, 118 | P, E | same register; other values |
| `0xb08` | 217 and others | laser exposure time, the pulse (§7) | P, T | same (yours 218) |
| `0xb10` | `5 15 0 1 2 4` (L R O P W); `2 15 4` (P W) | order of frame types (§5) | P, T | same (the first) |
| `0xb1b` | | takes the place of `0x48d` when the stream format is `0x10b` | P | not seen |

Your cold-start session also showed `0x904 0`, `0xb00 0` and `0xb05 1`. Their tables do not list these.

**`SetCmd s <code> <value>`** (P: IN §6.2): `0x101` to `0x104` change the depth stream format (`0x102`), the
texture-mode pair (`0x103`) and the colour transfer switch (`0x104`). Yours: `0x104` seen.

**Order in which Revo Metro applies a preset** (P: IN §6.2): `0x910`, `0x911`, gain (a property), `0xb07`,
`0x48d`, `0xb08`, `0xb06`.

**Property codes** (`05 05`): CloudClean saw 102, 103, 111 and 113. It could not name them. Code 113 had
the value 4 once and 8 another time (T: PR). Its start-up sets 103 to 1 and 102 to 0.

**Other shell commands seen** (T: PR): `sync`, `mkdir /data/deviceactive`, `sh /tmp/.longCmd.sh` (it records the
USB speed). All three are on our never-send list.

## 4. Start-up and stop (Y23, Y26)

Their start-up, in order (T: PR; replayed by `hid` `startup`, and seen to work on their scanner, E: HO):

| Step | Sent | Step | Sent |
|---|---|---|---|
| 1 | `0xa00 1` | 12 | `0x701 1` |
| 2 | `0xb07 1` | 13 | `0xb01 1` |
| 3 | property 103 = 1 | 14 | `0x910 8000` |
| 4 | property 102 = 0 | 15 | `0x911 200` |
| 5 | `0x103 0` | 16 | `0x903 0x10` |
| 6 | (`0x483`, see the warning) | 17 | `0xb07 30` |
| 7 | `0x3001 7` | 18 | `0x48d 255` |
| 8 | (`0x483`) | 19 | `0xb08 217` |
| 9 | `0x707 200 600` | 20 | `0x707 230 630` |
| 10 | `0x903 0x10` | then | `0xb04 1` to scan |
| 11 | `0x910 7000`, `0x911 5000` | stop | `0xb04 0` |

- CloudClean leaves steps 6 and 8 out. It sends each pair 7000 with 5000 and 8000 with 200 as one command
  (steps 11, 14 and 15), one command per register otherwise, 0.15 s apart (E: hid).
- On stopping it also writes `0xb07 0` (C: scanner).
- **Against yours:** your cold start showed property 102 set to 1, 111 to −10 (six times), 113 to 1, `0xb10`,
  `0x3010 0x17 0`, `0xb01 1`, `0xb00 0`. No `0xa00`. Revo Scan's cross settings are close to theirs, with frame
  time 7000, fill light 36 and pulse 218. Revo Scan stops the preview with `0xb04 0`, `0x910 50000`,
  `0x701 1`.

## 5. Streaming, formats and the frame header (Y4, Y28, Y34, Y106, Y108)

| Fact | From | Ours |
|---|---|---|
| Revo Metro opens UVC format 1, frame 1: "YUY2 1600×1200", 3,840,000 bytes a frame | T: PR | same |
| It is really 8-bit grey 1600×2400: left camera on top, right below | E: PR | same |
| The camera advertises 5 frames a second. It sends about 28 in its start-up state and about 89 after Revo's start-up (frame time 8000 µs), with no gaps | E: PR | same (29.3 to 29.6, and 88.8) |
| This type streams on Linux with no handshake at all | E: PR | same on Windows |
| Y16 through plain V4L2 works once after plugging in, then times out and the scanner resets | E: PR | Linux: unchecked here |
| In cross mode frames take turns between the two line families. In the straightened left picture the two slopes were about +0.66 and −0.49 | E: PR | same turns |
| A full pair is moved by USB 3 isochronous bursts of 43,008 bytes, about 5.5 MB a transfer block. A USBPcap limit of 65,535 bytes cuts frames off | E: PR | same burst size |

**Frame "direction" byte** (P: IN §6.3). Revo Metro reads a signed byte at offset `0x12` (18) of its frame
information. It accepts only 0, 1, 2, 4 and 15. They never found where it travels on USB. **On your scanner it
is byte 18 of the picture header, confirmed.**

| Value | Letter in `0xb10` | Frame | Laser calibration section used |
|---|---|---|---|
| 0 | L | cross, first family | 0 |
| 1 | R | cross, second family | 1 |
| 2 | O | single line | the last section with one line |
| 4 | P | parallel | 2, if there are more than three sections, else the last |
| 15 | W | fill light, for markers (inferred) | none |

CloudClean's documents describe no other header byte. Your bytes 8, 9, 12 to 15 and 20 to 23 (buttons and clock)
are your own find.

The maker's network and file frame format also carries a frame type, flags, time stamps, a format, the size,
and extras such as motion-sensor turns and key events (P: IN §6.3). The USB path for these was not traced.

## 6. Files on the scanner and calibration formats (Y27, Y38, Y111)

| File | What | From | Ours |
|---|---|---|---|
| `/data/camparam/camparam.yaml` | factory stereo calibration (OpenCV text format; about 2 kB) | T: PR | same |
| `/data/camparam/metroExtra.bin` | laser line calibration | T: PR | same file, newer version |
| `/data/brightnessGainMap.json` | fill-light brightness per gain, per surface | T: PR | same |
| `/data/camparam/calibTemperature.json` | temperature at calibration | T: PR | differs: absent on theirs (status 7), present on yours |
| `/data/rtnFile`, `/tmp/fpga.ing` | asked for, absent | T: PR | same |
| `/data/camparam_blue/…` | calibration for the blue-light mode | P: IN §3 | never seen read |

Two facts from P (IN §3): `3DCamera.dll` reads the first two files, and in-app laser calibration
(`RPACalibLaser.dll`) keeps its own writer for `metroExtra.bin`.

### `camparam.yaml` (format only; E: PR, stripes)

Keys: `cameraMatrixL`, `distCoeffL`, `cameraMatrixR`, `distCoeffR`, `steroRotation`, `steroTranslation` (spelt
so), `width`, `height` (kept as text), `pL`, `pR`, `Q`. Each camera is 1600×1200. `Q` turns disparity into
millimetres. The cameras toe in toward each other by about 20° in all.

`cv::stereoRectify` with `flags=0` reproduces Revopoint's own `pL` and `pR`. With `alpha=0` it zooms about 1.9×
and loses most of the scene. Straightened this way, features line up on rows within 0.17 pixel (median); with
the cameras swapped, 6.6 pixels (E: PR).

### `metroExtra.bin` (Y111)

All little-endian. P: IN §4, checked by them against their own file; also `laserfile`.

| Bytes | Holds |
|---|---|
| 0 to 17 | zero on their factory file (yours holds the serial text here) |
| 18 to 31 | time of calibration as text, `YYYYMMDDhhmmss` |
| 32 | version |
| 33 | number of sections (4) |
| 34 onward | the sections |

Each section: u16 header length (10; skip any extra), u16 payload length in bytes, u8 laser kind (1 cross, 2
parallel, 0 single; inferred), u8 lines, u8 values in a record, u8 section number, u8 2 (perhaps the two
cameras), u8 element type (0 int8, 1 uint16, 2 int32, 3 float32, 4 float64). Then 2 × lines records: first the
left-to-right records, then the right-to-left ones, one per line.

**Version rules in Revo Metro** (P): 1 uses its first reader, 2 to 4 the second, 5 to 7 the third, 8 and 9 their
own. Re-calibration in the program needs version 8 or 9.

| | Theirs (version 7, factory) | Yours (version 8) |
|---|---|---|
| File size | 16,074 bytes | 37,930 bytes |
| Lines per section | 17, 17, 15, 1 | same |
| Record, sections 0 to 2 | 20 doubles: map A (6), map A' (6), 4 corners (8) | 48 doubles: five row bands of 240 rows, each with limits and 6 numbers, then 4 corners |
| Row bands | one (inferred) | five |

- **Map** (sections 0 to 2): x_other = c0·x² + c1·x·y + c2·y² + c3·x + c4·y + c5, at a line point (x, y) in the
  straightened picture, giving x in the other camera on the same row.
- Revo Metro knows a kind it calls `UV2UV_SEGMENT`, one map per row band, the band being row ÷ (height ÷ number
  of bands). That is what yours is.
- **A and A'** (version 7): the original and the adjusted map. They differ only in the constant term, by a
  fraction of a pixel to a few pixels on their unit. Revo Metro uses A' for all live work. It also nudges the
  constant while scanning (`useAdjustLaserPlane=1`; inferred from names).
- On their file, mapping left to right and back returns within 0.22 pixel (cross) and 0.004 pixel (parallel).
- **Corners:** four (x, y) points in the straightened picture, cut to whole numbers, filled as a polygon. The
  long sides are the line at the far and near ends of the range (about 218 to 430 mm on theirs). From all of
  them the program builds four images of the lowest and highest possible line number at each pixel (25 means
  none).

**Single line (section 3): a curved sheet in mm, not a picture map.**
X = p0·Y² + p1·Y·Z + p2·Z² + p3·Y + p4·Z + p5, in the straightened left camera. The right record is the same sheet
in the right camera: only p5 differs, by the baseline. Yours agrees.

To cut a pixel's ray with the sheet (P: IN §4.4, from `RPALaserMatch.dll`):

1. xn = (u − cx) / fx and yn = (v − cy) / fy. For a vertical baseline, swap xn and yn.
2. a = p0·xn² + p1·xn + p2. b = p3·xn + p4 − yn. c = p5.
3. Solve a·Z² + b·Z + c = 0. If the discriminant is under 1e−5 in size, Z = −b / 2a. Else take the root between
   0 and 1,000 mm, the smaller if both.
4. The point is (xn·Z, yn·Z, Z). For a vertical baseline, swap its X and Y back.

This is how IN writes it. Its steps 2 to 4 do not sit easily with the X = f(Y, Z) form above (which variable is
swapped when). Check against your own single-line points before using it; `docs/capture-frames-file.md` already
does this another way, to 0.0000 mm.

### Other calibration files (P: IN §2.2)

- `calibration/stepInfo/…/metroy_ultra*.json` (in Revo Metro): the factory's re-calibration steps, heights 210
  to 333 mm with exposures, and laser brightness per step (cross 90 to 145, parallel 170 to 270, single 15 to
  40).
- `calibration/0L8/calibration.json`: the calibration board, coded targets in 13×13 cells of 20 mm, 12-bit
  codes, centre circle radius 1.5 (units not stated). (Y38, Y114)
- `0L8` is the model code their program uses for the MetroY Ultra (inferred). The SDK calls the camera type
  `0x24`, `MetroY_Ultra`.

## 7. Exposure, gain, laser and presets (Y26, Y35, Y75)

### Revo Metro's presets for this model (P: IN §2.2)

Exposure in µs. "Laser" is the level and its top. All have a range of 200 to 400 mm.

| Lines | Surface | Exposure | Gain | Laser | Fill light | Target quality |
|---|---|---|---|---|---|---|
| cross | general | 200 | 1 | 44 / 51 | 30 | 8 |
| cross | dark | 1000 | 2 | 193 / 255 | 3 | 18 |
| cross | reflective | 800 | 1 | 90 / 204 | 6 | 18 |
| parallel | general | 200 | 2 | 27 / 51 | 30 | 8 |
| parallel | dark | 1000 | 3 | 179 / 255 | 2 | 18 |
| parallel | reflective | 800 | 1 | 204 / 204 | 6 | 18 |
| single | general | 200 | 1 | 4 / 51 | 30 | 8 |
| single | dark | 1000 | 1 | 80 / 255 | 5 | 18 |
| single | reflective | 800 | 1 | 28 / 204 | 6 | 18 |

- "Accuracy" and "fast" modes hold the same values. Your scanner's traffic agrees.
- Presets exist only for tracking by markers (`marker`, `globalMarker`) in laser modes.
- Other fields of a preset: four histogram values (cross 230, 280, 330, 380; parallel 205, 260, 330, 380), gain
  steps 5, threshold 10, multi-frame fusion off, auto depth exposure off, region height and width 0.7, fill
  light 30 with limits 47 to 58, preview laser weight 8 (12 for two single presets), preview extract weight 2.
- **Full-field (not laser)**, `param.json` (P, inferred): exposure 3000, gain 1, gain steps 10, 200 to 400 mm,
  threshold 5. Yours: full-field sent `0x911 3000`, gain `0x10`. They agree.

**Against yours.** General and dark cross: exposure and gain match. Fill light 36 in general (theirs 30), 9 in
reflective (theirs 6), 17 in parallel general (theirs 30).

### The laser pulse (`0xb08`)

Theirs (P and T: `exposure`, HO): **0xb08 = 45 + level × exposure ÷ level_max**, the fraction cut off. They
checked four pairs from Revo Metro's logs, general preset only: level 44 gives 217, 38 gives 194, 48 gives
233, 51 gives 245. For dark and reflective it is their inference.

**Our reading, not yet tested:** Revo Scan seems to round to the nearest instead of cutting. Then every value
seen on yours follows:

| Preset | level × exposure ÷ top | Theirs | Yours |
|---|---|---|---|
| cross general | 44 × 200 ÷ 51 = 172.5 | 217 | 218 |
| cross dark | 193 × 1000 ÷ 255 = 756.9 | 801 | 802 |
| cross reflective | 90 × 800 ÷ 204 = 352.9 | 397 | 398 |
| parallel general | 27 × 200 ÷ 51 = 105.9 | 150 | 151 |
| single general | 4 × 200 ÷ 51 = 15.7 | 60 | 61 |
| your "brightness up" | level 49 (our guess): 192.2 | 237 | 237 |

So the levels in Revo Metro's table are very likely Revo Scan's too.

### Caps and write rules (C: exposure, camera; HO)

- Most ever asked: 1045 (dark at 255). Most CloudClean has really written: 245. Until a check on their scanner
  passes, their code holds every pulse at 245.
- `0x910` and `0x911` in one command. Every other register alone. At least 0.15 s between commands. A register
  is not written with the value it already holds.
- A longer exposure goes before the longer pulse. A shorter pulse goes before the shorter exposure.
- Ranges their sliders allow: exposure 100 to 2000 µs, gain 1 to 5, fill light 0 to 255, level from 5% to the top.
- Their hardware check for dark (HO, not run): use a matte black target at about 300 mm; raise the level in steps
  and see that stripe brightness above black (16) grows with (pulse − 45). Stop if the scanner resets.

### Fill light per gain

The scanner's `/data/brightnessGainMap.json` has four lists: `lineGeneral` (10 gains), `lineDark` (5),
`lineReflect` (5) and `surface` (10), each entry a gain and a brightness. The scanner's copy differs from the
one installed with Revo Metro and is taken first (inferred). The installed copy (P: IN §2.2):

| Gain | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| general | 37 | 18 | 13 | 10 | 8 | 6 | 6 | 5 | 4 | 3 |
| dark | 28 | 14 | 9 | 7 | 6 | | | | | |
| reflective | 28 | 14 | 9 | 7 | 5 | | | | | |

### Auto exposure

- Revo Metro (`RPALaserAutoExposure.dll`, P and T): every 0.8 s or so, only when the part is 220 to 380 mm away
  on average. It moves the laser level, then the gain (up to 5), and never the exposure. The fill light follows
  the gain. Its target grey level was not found.
- On their black screw it ended at level 213, gain 3, with 2,667 points; the general preset gave 153 to 725
  (DE).
- Yours: `0x912` is never sent, so Revo Scan works it out on the computer too.
- CloudClean's own loop (C): 95th percentile of the stripe centres' grey level, aim 200 of 255, hold between 175
  and 230, at most 3% saturated (250 and over), central 70% of the left picture, at least 40 centres and 3
  frames, at most a factor of 2 per step.
- With 200 µs, matte things read 16 to 19 under the fill light, while lines and markers shine. With the
  longer start-up exposure, white paper lit up and clipped stripes on it passed for markers (E: PR).

## 8. Laser lines, stereo matching and the point (Y28, Y29, Y55)

### Revo Metro (P: IN §5)

- Both pictures are straightened first (`stereoRectify`, `remap`).
- Then: an optional direction filter (FFT), an adaptive threshold, the **Steger** ridge detector (kernel size 11;
  a centre is kept within half a pixel), gathering, and splitting or merging of large blobs.
- **Matching** (read from the graphics card code, verified). For each left centre and each line k of the
  section: predict x in the right picture with the map. A right centre on the same row must lie within 1.5
  pixels in x and in y. Map that prediction back with **every** right-to-left map; exactly one left centre may
  answer within 1.5 pixels, and on the same line k. Only one line may pass. The 1.5 is fixed in the code.
- **The point comes from the two cameras** (disparity through `Q`), not from the laser map. The map only names
  the line.
- A second pass (`useSecondMatch=1`, inferred) takes the leftovers with the corner polygons and the lowest and
  highest line images, then a majority vote over joined centres. The CPU has steps that follow a stripe along.
  The single line has its own matcher that uses the sheet.

### CloudClean (E, C: PR, stripes)

- Steger with Gaussian sigma 2 px; floor 18 (black is 16); prominence 4 within 6 px each side; anisotropy 0.5;
  rows linked with a gap up to 1.2; tracks of 9 rows or more; smoothing over 13 rows; a point further than 0.6 px
  from the smoothed curve is dropped; 4 rows cut from each track end.
- A line wins for a whole track: tolerance 6 px at first, 2.5 px after removing the frame's own offset; half the
  track must support it; neighbours must agree within 1.5 mm in cells of 24 px; depth 190 to 450 mm.
- On their board frames the maps predict the partner within about 1 px after an offset of 1 to 2 px per frame.
  The next line is about 180 px away, so the line is never in doubt.
- Track ends: left ends are accurate (0.05 mm median, 1.8% over 0.3 mm); right ends used as partners are worse
  (0.07 mm, 12%).
- **Order-preserving matching is wrong** at steps and shadows: one stripe off is 11 to 44 mm and still looks like
  a surface. A flatness test cannot catch it. Look at a height map.
- Speed (E): 150 to 200 ms of processor time a frame; 12 worker processes keep up about 45 frames a second, 6 to
  14 thousand points each. Under load the newest frame wins.

## 9. Markers and tracking (Y30, Y59 to Y68, Y95)

### What Revo Metro does (P: IN §2.2, §7)

- In laser modes it tracks by **markers only** (verified in its settings). Geometry matching is for full-field
  and for aligning finished scans (inferred).
- Markers are found in the same laser frames, on their own thread: region, gradient, blocks by brightness,
  ellipse fit, four-quadrant check, fit error, then a finer position. Stereo: same row, similar radius. The
  normal comes from a local plane.
- A global marker map with frames that can be taken out again; matching by triangles; outliers dropped; refined
  by the error on the pictures.
- Your Revo Scan frames file says what their 3.0 is: a radius of 3 mm (`docs/capture-frames-file.md`).

| Setting | Value |
|---|---|
| `sdkConfig_win.ini` [marker] | `ellipseAb` 0.5, `fitAvgError` 0.3 (built-in default 0.5), `fitMaxError` 0.5, `fitAvgMaxError` 0.5 (default 1.0), `zoomInScale` 3, least brightness 30 |
| [markerMatch] | `epipolarError` 1.0 px (default 0.5), `markerDiameter` 3 |
| [algSdk] | 8 threads, `useSecondMatch` 1, `useAdjustLaserPlane` 1, `stegerSize` 11 (default), `auditGap` 10 |
| `laser_param_config.json`, high accuracy / standard | least grey 30 / 20; blob fills more than 0.5 / 0.3 of its box; axis ratio at least 0.5 / 0.2; fit error most 0.5 and mean 0.3 / 1.0 and 0.5; same-row 1.0 / 2.0 px; left and right radius within twice 1.5 / 4.0 px |
| `algoParameters.json`, markers | axis ratio 0.4, mean fit error 0.1, most 0.2, least width and height 5 px, same-row 1.5, diameter 5, axis threshold 0.4 |

### What CloudClean does (E, C: markers)

- Find: 25 grey levels above the picture's median, at least 40; opening 9 px removes laser stripes; area 40 to
  6,000 px; blob fills 0.6 of its ellipse; axis ratio 0.25 or more.
- Pair: same row within 1.5 px; sizes within 1.6×; at least 2.5 mm across at its depth; 150 to 500 mm. Real plate
  markers measured 3.3 to 5.5 mm; laser spots taken for markers about 1.4 mm.
- **Centre from the edge** ("rim fit"): brightness profiles across the rim, one per pixel of rim, reaching up to
  5 px, two passes, a robust ellipse fit. Laser lines crossing a marker had moved its centre of light by 2.5 px
  (0.34 mm).

| Measured on still recordings | Centre of light | Rim fit |
|---|---|---|
| centre spread, px | 0.89 and 0.75 | 0.025 and 0.019 |
| 3D marker noise, mm | 0.17 and 0.15 | 0.007 |
| distance between markers, mm | 0.108 and 0.092 | 0.007 |
| position jitter at 220 mm, mm | 0.074 and 0.064 | 0.013 and 0.007 |

- Stripe finding masks the disc of each believable marker (1.8 × its radius + 4 px).
- **Tracker:** take the nearest map marker within 5 mm of the predicted place; an inlier lands within 0.5 mm; 3
  needed while tracking, 4 to find itself again; half of the frame's markers must register; triangle sides agree
  within 0.6 mm, sides under 8 mm ignored; a new marker joins after 3 sightings; the prediction is dropped after
  10 lost frames; a marker's place averages up to 50 sightings; markers nearly in a line (second spread under
  2 mm) are refused; finding itself tries the best 200 triangles and keeps a pose only if no other differs by
  more than 2 mm or 1°. (Y60 to Y62, Y66)
- A frame with no certain pose is thrown away, never placed by guess.

**Faults they met, worth testing for** (E: HO):

| Fault | Fix |
|---|---|
| A map begun with 4 markers stayed at 4: later frames were asked to place half their markers on it, which they could not | hold a pose only against markers that fall close to a mapped one and still do not match |
| Far markers on a plate, seen at a low angle, were dim (60 to 110 grey) and flat | threshold 40 to 25, axis ratio 0.4 to 0.25: 10.2 to 17.8 paired a frame, jitter 0.141 to 0.058 mm |
| Seen again a little out of place, a marker went in a second time: about 30 markers became 444 | no new marker within 5 mm of one; least size 2.5 mm (150 to 30) |
| Markers at one distance share a row; several partners fit and all are dropped | open. Their idea: try each against the map (Y30) |
| The wall behind a turntable was 90% of each frame's points | keep points above the plate and within the markers' area plus 5 mm |
| The part was nearer than 190 mm, so its lines were never matched, while the distance shown said 285 mm | take the distance from the part's points; warn under 200 mm |

After the fixes, a live turning test tracked 2,944 of 2,949 frames at 53 s a turn (6.89° a second, steady to
0.15°). Position jitter on a still scene: 0.066 mm, markers 0.16 mm each (before the rim fit).

**Table frame** (C: usb): with 4 or more markers on a flat plate the scan stands on it, Z up. Rules: plane fit
within 0.5 mm, no marker more than 1.5 mm off, spread 20 mm or more, tilt 75° at most; points under 0.5 mm above
the plate are the plate; crop only when the markers surround the part with gaps of 120° at most.

## 10. Fusion and session rules (Y19, Y20, Y31, Y65, Y68)

**Averaging** (E, C: fusion, DE). For each 0.2 mm cell keep ten running sums (count, position, second moments).
When saving, fit a plane to the 3×3×3 block around a point, correct for curvature from a 0.4 mm level, and move
the point along the normal. Limits: weight 10, spread 0.5 cell, sigma 0.5 cell, outlier factor 6, curvature 0.3
per cell.

| On their bust, replayed | Thickness, median (90th) mm | Local RMS mm | Even against odd frames, median mm |
|---|---|---|---|
| keep 3 points a 0.2 mm cell | 0.243 (0.355) | 0.065 | 0.037 |
| average, 0.2 mm cells | 0.075 (0.162) | 0.020 | 0.0097 |
| average, 0.25 mm cells | 0.061 (0.139) | 0.016 | 0.0085 |

- A plain mean per 0.05 or 0.1 mm cell barely helps: the cell is thinner than the noise.
- Where the noise is: frame to frame 0.038 mm, within a frame 0.032 mm, one still frame of the scanner 0.010 to
  0.015 mm. Weighting by viewing angle gained under 0.002 mm.
- Keeping stripe ends and judging neighbours by slope gave 6.3% more points on the part. The points won back
  agree with other table angles to 0.042 mm (median). They rejected: right-picture ends as partners, and points
  seen by one camera only (DE).

**Session** (C: session): at most 3 points per point-distance cell; frames skipped after a gap over 0.5 s; top
speed 150 mm/s; guidance cells 2.5 mm. Geometry tracking (ICP) on laser frames alone failed about half the time:
the stripes are about 12 mm apart and it slides along them (HO).

## 11. Accuracy findings (Y8, Y35, Y84 to Y86, Y90)

### Their direct capture (E: PR, HO)

| Check | Result |
|---|---|
| flat board, 5 frames | 31 to 40 µm RMS (random 19 to 28, systematic 23 to 31). A 3-pixel parabola gave 330 to 360 µm (270 µm in IN) |
| points of a board frame on a real surface | 99.4 to 100% |
| recessed panel of a lidded box, 6 frames | 103.6 to 104.0 × 74.1 to 74.2 mm |
| made-up step scene through the real straightening | 99.5% within 0.1 mm |
| **open:** box rim, 8 frames | 59.9 mm high (calipers 62), 121.9 mm long (calipers 120.65). Not a scale error; the reference was soft |
| **open:** the two cross families on one spot | about 0.16 mm apart |
| stereo row error from markers | −0.05 px at the centre, sloping −0.33 px per 1,000 px (about 0.33 mrad of roll). Not corrected |

A row error of dy shifts a stripe of slope s by s·dy in disparity. The two families slope opposite ways, so they
part. Markers measure dy directly. (Y85)

### Their tests on Revo Metro's own exports (E: AC, AI)

A 1"-8 bolt, two scans:

- the two scans' length scale differs by +310 to +400 parts per million (0.03 to 0.04 mm over 107 mm), locally up
  to about 1,000;
- diameters against nominal: crest +0.03, root −0.09, across flats −0.14 mm;
- pitch long by +473 and +785 ppm if the bolt is exact (0.05 to 0.08 mm per 100 mm);
- noise on a plane fit 0.007 and 0.018 mm; merged skins 0.08 mm apart (median), dimples to 0.5 mm;
- an uncertain pose could give 0.26 mm of length on a flat 30°.

What processing did to size: cleaning at most 0.003 mm; Poisson meshing at most 0.008 mm; ball pivoting
+0.015 mm; denoising −0.13 mm on crests; Laplacian smoothing −0.04 mm. Removing the table plane took 0.17 to
0.32 mm of the part with it. Extents trimmed by percentile read about 2.5 sigma long at each end. They say only a
gauge block or ball bar settles it.

**Ways to check** (tools): a row-offset scan, row error from image features, marker row differences, marker
noise on still frames, family against family, board dot pitch, flatness split into random and systematic (4 mm
cells), a keyboard's 19.05 mm key pitch, rim and box sizes. (Y86, Y106)

**Maker's stated figures** (W: RS): single frame 0.01 mm; accuracy 0.015 mm; volumetric 0.015 + 0.04 mm per
metre; point distance to 0.05 mm; 200 to 400 mm; 90 frames a second; 34 cross, 15 parallel, 1 line; 10 minutes
of warm-up before accuracy work.

## 12. Revo Metro itself (P: IN)

This section is what their reading of Revopoint's program found. It tells what the maker does. The app must not
ship, load or take apart those files (REQ-68).

| Library | Job |
|---|---|
| `3DCamera.dll` | the camera SDK: USB and HID, register writes, pairing frames; reads the calibration off the scanner |
| `3dcameraAlg.dll` | glue to the algorithms |
| `RPALaserRecon.dll` | the laser pipeline (two pictures, direction, then points and markers) |
| `RPALineDetect.dll`, `RPALaserMatch.dll` | stripe centres; line matching and triangulation |
| `RPAGPUAlgorithm.dll` | the same on NVIDIA cards (CUDA code for compute levels 75, 86, 89, 90) |
| `RPAModelIO.dll`, `RPACalibLaser.dll`, `RPACamera.dll` | calibration files; laser re-calibration; `camparam.bin` |
| `RPALaserAutoExposure.dll` | auto exposure |
| `RPAMarkerDetect.dll`, `markerDetectionForMetroX.dll`, `RPAMarkerRecon.dll`, `markerMatchByEpipolar.dll` | markers |
| `RPAFusionLandmark.dll`, `RPARegisterLandmark.dll`, `markerAlignByTriangle.dll`, `markerFusionByTriangle.dll` | the marker map |
| `cspcpp.dll` | older SLAM back end: fusion, ICP, texture |
| `RPAFusionTracker.dll`, `TrackerScanner.dll` | the optical-tracker product, not used by this scanner |
| `RPAPipeline.dll` | frame and project containers |

**Point-cloud settings** (`algoParameters.json`): credible ratio 1.0; 3 frames per point; isolation 0.005; least
point spacing 0.1 (0.05 in fast mode); stray points: rate 0.002, 5 neighbours, 40°, at most 5% removed; denoise:
16 neighbours, strength 0.72, most move 0.35; detail put back: radius ratio 2.5, strength 0.35. Your project's
fused spacing: 0.15.

**Revo Metro's project cache** (`Projects/<name>/data/<id>/cache/frames.dataset`; verified). An SQLite file whose
first 16 bytes read `RPAlgo_file_sys`. Work on a copy with the usual SQLite head put back. **It differs from your
Revo Scan 6 layout.**

| Table | Holds |
|---|---|
| `FrameInfo` | id, version, sequence, dropped, colour gap, pose, optimised, marker count, marker data, a binary block |
| `FrameRGBD` | id, version, type, width, height, data, weights. Data: u64 count, then x y z float32 in the sensor's mm |
| `FrameColor`, `FrameVersion` | colour; version |

The binary block: u32 counter at 0; bytes `01 04 00 02` at 4; u32 at 12, like a time stamp; a 4×4 pose of doubles,
row by row, at 16; a marker block header at 144; from 172, records of 8 float32 (x, y, z, normal, quality, 3.0).
In one project: 4 to 8 markers and about 3,400 points a frame. Its results are `raw_preview.ply`, `fuse.ply`,
`mark.ply`, `marker_framework.mkf`.

**Settings files are scrambled.** All files under its `config/` folder are, except `paramCarriedbyPacket.json`,
the AppData `revoscan.cfg` and `partSetting.json`, and `cameraparam/brightnessGainMap.json`. CloudClean documents
the key in `docs/revo-metro-internals.md`, section 2.1, and uses it in `cloudclean/capture/metroy/exposure.py`. A
local copy is kept outside the repository's history. The values above that came from scrambled files are quoted
as CloudClean states them. We decoded nothing (REQ-69 stands).

## 13. Linux (Y23, Y58)

- Cameras: plain V4L2, 4 memory-mapped buffers; the node of interface `:1.0`, index 0. Read a buffer's time stamp
  and sequence number **before** giving it back: giving it back clears them. Skip short buffers (not 3,840,000
  bytes). Time stamps are the monotonic clock. (E: v4l2, scanner)
- Commands: `hidraw`. The serial number is read from sysfs (scanner).
- Rights without root: a udev rule for `hidraw` and `video4linux` with vendor `2207`, product `110c`, mode 0660,
  group `plugdev` and the `uaccess` tag (`deploy/install-scanner-access.sh`). Compare
  `docs/scanner-addons.md`.
- Worker processes must be started fresh ("spawn"), not forked, under a many-threaded server.
- Their service after 5 s without frames reports it; after a reset the scanner is back in about 15 s.
- Revopoint publishes no MetroY SDK that gives point data, they say (`drivers/revopoint_sdk.py`).

## 14. The turntable (Y100 to Y103, Y33, Y70)

Facts from their two-axis table (firmware 3.28) and Revo Metro. P: TT, checked against Revo Metro's logs; E: the
table itself, 6 October 2026. `tt-code` for CloudClean's choices.

### Finding and connecting

| Fact | |
|---|---|
| Link | Bluetooth Low Energy, no pairing. One program at a time. A connected table stops advertising. Range about 10 m |
| Advertised names (matched exactly) | `REVO_DUAL_AXIS_TABLE` two-axis; `REVO_TA500` large; `REVO_STABILIZER` or a name holding `RevoStabilizer`, the handheld stabiliser |
| Data characteristic | the first whose UUID starts `0000ffe1` (stabiliser: `ffb1`). Service `0000ffe0-0000-1000-8000-00805f9b34fb` (inferred; not checked by Revo Metro) |
| Writing | plain ASCII, **write without response**; cut into pieces of the MTU size, 10 ms apart. No framing; the `;` is part of the command |
| Reading | notifications on the same characteristic, one reply each. Replies are not tied to requests |
| CloudClean's timeouts | find 10 s, connect 25 s, reply 2.5 s; an unfinished reply is taken after 80 ms of quiet |

**Revo Metro's connect:** asks the version, then the speed range, then **sets** turn speed to the middle (53) and
tilt speed to 10, which firmware 3.28 refuses. **CloudClean's connect sends questions only.** For Y100's one
harmless question, `+QR,VERSION;` fits.

### Commands, two-axis table

"CT" turns, "CR" tilts; "QT" and "QR" ask. All values are whole numbers (Revo Metro cuts off the fraction;
CloudClean rounds).

| Command | Does | Reply |
|---|---|---|
| `+CT,TURNANGLE=<n>;` | turn n degrees from here. Positive is Revo's "Clockwise" (not confirmed by eye) | firmware 3.28 and later: `+OK,TURNANGLE=<total, 2 decimals>` when done. Older: `+OK;` at once |
| `+CT,TURNCONTINUE=1;` or `=-1;` | turn until stopped. Revo uses `-1` | `+OK;` |
| `+CT,STOP;`, `+CR,STOP;` | stop that axis | while turning, `+OK,TURNANGLE=<total>`; else `+OK;` (inferred) |
| `+CR,TILTVALUE=<n>;` | tilt **to** n degrees, −30 to 30, 0 level | `+OK;` within 1 s. The end of the move is not announced, as far as known |
| `+CT,TURNSPEED=<s>;` | speed in **seconds per turn** | `+OK;` |
| `+CR,TILTSPEED=<v>;` | tilt speed | `+FAIL,ERR=007;` for 10 on 3.28. Do not send |
| `+CT,TOZERO;`, `+CR,TOZERO;` | go to zero | `+OK;`, later `+OK,TOZERO;` (inferred) |
| `+QR,VERSION;` | versions | `+DATA=HW.V0.02,SW.V3.28;` seen: hardware, then firmware |
| `+QT,CHANGEANGLE;`, `+QR,TILTVALUE;` | where it stands | `+DATA=<degrees>` (inferred) |
| `+QT,TURNANGLE;`, `+QR,TILTANGLE;` | ranges | `+DATA=a,b,c`; tilt seen `-30.0,30.0,0.3`. The third number is unexplained |
| `+QT,TURNSPEED;`, `+QR,TILTSPEED;` | speed ranges | turn seen `+DATA=17.5,90.0,2.0;` |

- Replies may lack the ending `;`. CloudClean also joins a reply split over two notifications.
- Revo's error numbers: `0x3060004` connect failed, `…005` not supported or wrong axis, `…006` question failed,
  `…007` command failed.
- Timing: 10° at 53 to 54 s a turn takes 1.49 to 1.53 s. Tilt is taken as 6° a second. About half a degree of
  play was seen in the tilt (read 0.4 at level, −0.6 before).

### Revo Metro's two programmes

- **Turntable Sync:** scan start sends `TURNCONTINUE=-1`; pause sends stop and then `TILTVALUE=0`.
- **Auto Turntable:** capture the set number of frames; pause the scan; turn one step; wait for the reply; wait
  100 ms; at each new round set that round's tilt and wait the tilt time plus 100 ms; scan again. It stops when
  the total passes rounds × 360 + one step, so it overlaps by one step (10° for one round: 38 moves, 380°). Then
  it levels the tilt.
- Its window allows 25 to 90 s a turn (large table 35 to 90), steps of 5° to 30°, up to 5 rounds with a tilt
  each. `CAPTURE.md` has 35 to 90 s from Revo Scan 6; the table itself answered 17.5 to 90.

### The large table `REVO_TA500` (from the program only, never seen in traffic)

No tilt. `CT+TRUNSINGLE(<d>,<n>);` turns n degrees, d = 1 when the angle is zero or less. `CT+START(0,0,0,1,0,0);`
or `(1,0,0,1,0,0);` turns on and on. `CT+SETSPEED(<level>);` with level 20 above 92 s, 1 under 35 s, else
(s − 32) ÷ 3 cut to a whole number. `CT+SETDIR(<0 or 1>);`, `CT+SETSTOP();`, `CT+TOZERO();`, `CT+SPKMUTE(1);`
(sent after connecting). Reply `CR+OK;`.

### What CloudClean learned by using it (E, C: TT, DE, tt-code)

- **A laser-line scanner must sweep.** Stopping to shoot gave only the same few lines: 12 stops × 3 frames made
  756 points. Its programme turns without stopping for this scanner and pauses only to tilt. (Y33, Y102)
- In a later run the table stayed still after the programme ended: 11,930 frames, only 46,401 points.
- A service restart drops the Bluetooth link. CloudClean reconnects (waits of 1, 5, 15, 40 s), and picks "turn
  while scanning" up again held still until a scan runs. A Stop always wins. It warns when the table stands still
  for more than 2 s during a scan. (Y101)
- Stop is sent at once, not queued behind a waiting command.
- At least five markers should face the scanner at each angle (W: RS). Look down at the plate more steeply: far
  markers at a flat angle are dim. (Y95)
- Still open for them: which way positive turns seen from above; whether a tilt's end is announced; whether
  `TOZERO` resets the total; other error codes; split replies on Linux.

## 15. What other makers do (W: RS) (Y30, Y60, Y64, Y95)

- Markers needed per frame: Creaform 3, Shining 4, Revopoint 5.
- Revopoint's layout advice: 6 to 7 cm apart, irregular, more at edges; under 3 cm confuses it. The MetroY takes
  6 mm markers (10 mm outer); mixing sizes may hurt accuracy.
- All advise scanning the markers first, optimising the map, freezing it, then scanning.
- A pose found again is trusted only if no other start gives a different good pose.
- Fuse by averaging into a volume, weighted by view angle; do not stack every frame's points.
- A wider distance setting (200 to 400 mm) helped marker finding on Revopoint's MetroX.
- Sources they cite: patents US7912673, US9816809, US9325974, US10401142, US7487063; Luhmann 2014; Ouellet and
  Hebert; Curless and Levoy 1996.

## 16. What they could not find, or got wrong

| Point | State with us |
|---|---|
| Where the direction byte is on USB | answered: header byte 18 |
| Names of property codes 102, 103, 111, 113 | partly: see `docs/capture-usb.md` |
| Unit of the marker's 3.0 | answered: radius, mm |
| `0x483` taken for a status read | wrong on yours: it stops the stream |
| How much the online constant adjustment matters | open |
| Exact Steger thresholds and Revo's auto-exposure target | open |
| Bytes +4 and +8 of a `metroExtra` section header | open (kind and camera count, likely) |
| Their first reading of `metroExtra.bin` | one byte off, and two records of a line taken for two depths. Fixed by them |
| Dark and reflective pulse formula | inferred by them; your values support it |
| Dark pulses on their scanner | never tried |

## 17. Left out on purpose

- Serial numbers (theirs appear in their documents).
- Their table's Bluetooth address.
- The calibration files in `tests/data/metroy/` and `tools/metroy/`, and any unit's own calibration numbers
  (focal lengths, centres, lens terms, baseline, single-line constants, calibration dates, the scanner's own
  brightness map).
- Wi-Fi details and the activation file: they give none that we use.
- The key for Revopoint's scrambled files (§12).
