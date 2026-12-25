<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# The MetroY Ultra on the cable, as it describes itself

What `CAPTURE.md` item Y3 found on 3 December 2026, with the scanner on its
USB-C cable and Revo Scan closed. Everything here was read with Windows' own
means: the hub's view of its port, the configuration descriptor (the standard
request Windows itself makes when the scanner is plugged in), and the HID
report layout Windows parsed then. No vendor request was made, no picture was
started, and no string descriptor was read: the serial is one, and it is not
written here.

Read again with `scripts/capture-usb-probe.ps1`, and the descriptor taken
apart with `scripts/capture-usb-parse.mjs`. Neither is shipped.

## The answer

- **It is a USB 3.2 device running at SuperSpeed (5 Gb/s)** on this PC's
  port, not SuperSpeedPlus. Windows' older speed field says "high speed",
  as it does for every SuperSpeed device; the newer flags say SuperSpeed.
- **It is self-powered** (attributes 0xC0, 0 mA asked of the cable).
- **Vendor ID 0x2207 is Rockchip's**: the scanner is built on a Rockchip chip,
  product 0x110C, firmware revision 5.10. The device reports a serial number
  (17 characters).
- **Three functions, all on Windows' own drivers**: two UVC 1.0 cameras
  (`usbvideo`) and one HID channel (`HidUsb`), under the composite driver.
  Nothing of Revopoint's is installed for it.
- **Both cameras' names end in a newline** ("METROY-REVO-DepthCam⏎"), so a
  program has to open them by device path, not by name.

## The two cameras

| | Interface 0 and 1: "DepthCam" | Interface 2 and 3: "RGBCam" |
| --- | --- | --- |
| Formats | YUY2 1600×1200 and 800×600; `Y16` (16-bit grey) 800×600, 800×1200, 800×1800, 1600×1200, 1600×2400, 1600×3600 | MJPEG 1600×1200 |
| Rate offered | 5 frames a second, every format | 10 frames a second |
| Stream | isochronous endpoint 0x82, 1024 B × burst 14 × 3 a service interval: 43,008 bytes every 125 µs, about 344 MB/s reserved | isochronous endpoint 0x84, 3,072 bytes every 125 µs, about 25 MB/s |
| Control | interrupt endpoint 0x81 | interrupt endpoint 0x83 |

The `Y16` heights come in one, two and three times 1200 (or 600): pictures
stacked one above another. Two high is most likely the two cameras of the
stereo pair; what the third picture is (a depth map worked out on the
scanner, or the colour camera's grey) is Y4's question, which needs a picture
started. The largest, 1600×3600 at 5 a second, is 58 MB/s, well inside what
the stream reserves. Whether the scanner sends faster than the 5 a second it
offers once set through its extension unit is also for Y4.

Each camera's chain is the usual one: a camera terminal (two controls:
auto-exposure mode and exposure time), a processing unit (eleven of the standard
controls), and **an extension unit, the vendor's own, with the same GUID on
both cameras**:

- `{c2211a6d-787e-3c4a-ac06-7e434b676f9a}`, 14 controls, bitmap
  `11111111 01000101 11100001` (control 1 first).

That unit looked the likeliest place for the scanner's own settings
(exposure, laser, projector, the stacked picture chosen); Y7 later found that
Revo Scan never uses it, and sends them over the HID channel instead. Which control does what is
not known and is not read here: reading a control is a request to the
scanner, and it waits for decision 1's watching of what Revo Scan sends (Y7).

## The HID channel

Interface 4: one input and one output report of 1,024 bytes each (no report
number), on interrupt endpoints 0x85 in and 0x01 out, every 125 µs at most;
no feature reports. Windows lists it as a "bar code badge reader" because its
report descriptor (33 bytes) puts it on the bar-code usage page (0x8C), usages
3 and 4. That is a label, not a bar-code reader: in layout it is a plain
message channel, 1 KB each way, and most likely where Revo Scan's commands to
the scanner go. Route 3 would speak on it; what it carries is Y7's and Y23's.

## Opened as cameras (Y4)

On 3 December 2026, with someone in the room, the cameras were opened as an
ordinary program opens a webcam: through Media Foundation (Windows' own camera
interface) and DirectShow (ffmpeg), and the HID channel listened to with a
handle opened for reading only. **No vendor request and no HID message was sent.**
Read again with `scripts/capture-camera-probe.ps1`; sample frames are kept
outside git in `testdata/capture/y4` (they show the desk).

- **The laser comes on as soon as the depth camera streams.** No command is
  needed, and it stops with the stream. A program that opens the depth camera
  switches on the laser: Y105's rule applies from the very first preview.
- **The rates in the descriptor are not the real ones.** Every type says 5 a
  second; YUY2 runs at 29.3 to 29.6 a second, measured by the samples' own
  timestamps over 85 s.
- **"YUY2" and "Y16" are labels, not what the bytes hold.** Every type carries
  8-bit grey pictures packed end to end: YUY2 1600×1200 is two 1600×1200
  pictures, Y16 1600×3600 is six. The samples' sizes match exactly.
- **A change of type takes about 12 s** before the first picture (11.5 to
  12.4 s, every time). Opening the same type as last time takes about 0.55 s.

| Type | What it holds | Rate measured |
| --- | --- | --- |
| YUY2 1600×1200 | The stereo pair, left above right, **laser lines**: two crossing line sets that take turns frame by frame, both cameras on the same set in the same frame. That is the cross mode, each set about 15 times a second | 29.3 to 29.6 a second |
| YUY2 800×600 | The same pair at half size | 29.5 a second |
| Y16 800×600 | Two pictures, both empty (all zero) | 4.2 a second |
| Y16 800×1200 | Four: two empty, then a pair lit evenly (no lines) | 4.1 a second |
| Y16 800×1800 | Six: two empty, the evenly lit pair, then a second pair dimmer and lit from another side | 2.6 a second |
| Y16 1600×1200 | Two pictures, both empty | 2.7 a second |
| Y16 1600×2400 | Four, as 800×1200 at full size | 3.1 a second |
| Y16 1600×3600 | Six, as 800×1800 at full size | 3.1 a second |

The evenly lit pairs show the markers bright and no line or pattern at full
size: most likely the light used for marker tracking or texture. The two empty
pictures leading every Y16 type are a place kept for something the scanner
fills only when told to (a projected pattern, or depth worked out on the
scanner). **Parallel lines, the single line and the full-field blue structured
light did not appear in any type**: choosing them takes a command.

**The colour camera sends no picture** without a command: its NV12 and MJPG
types open but nothing arrives in 40 s (Media Foundation), and DirectShow gets
empty samples about once a second.

**The buttons report nothing unasked.** Start, +, M and − were pressed twice,
in that order, while the HID channel was listened to and the depth camera
streamed: no HID report came, the stream ran on without a gap, and the
pictures kept a frame every 2 s showed no change of line set or brightness.
The presses most likely travel as UVC button events on the cameras' interrupt
endpoints, which Windows' own camera driver keeps, or the scanner sends them
only once Revo Scan has switched them on. Watching the traffic (Y7) tells
which. **Temperature and the fan** were not seen either: reading them is a
request to the scanner, so they wait for Y7 too.

**One program at a time.** While one program streamed the depth camera, a
second (ffmpeg) was refused: "device already in use". So the app and Revo
Scan cannot both have the scanner (Y104). **Windows' camera privacy
switches** were all on here (for the user, for desktop programs, for the
computer; no policy set); they were read and left as they were.

## What Revo Scan sends, by its headers (Y7, cable)

On 3 December 2026 a Revo Scan 6 session was traced with Windows' own USB
tracing (`scripts/capture-usb-trace.ps1`, read with
`scripts/capture-usb-trace-read.mjs`), with nothing installed. You went
through connecting, the cross preview, parallel, single line, full-field,
colour on and off, brightness up and down, and the four buttons. Windows'
tracing keeps every control request's setup packet and each message's
length, direction and time, **but not the bytes**.

- **No extension-unit setting and no vendor request.** The 14 extension-unit
  controls of Y3 were never touched. Apart from the standard ones (each
  stream's probe and commit, the alternate setting, the USB 3 power states)
  and four standard colour-camera controls read once (two camera-terminal
  ones, exposure among them, and white balance), **everything Revo Scan asks
  of the scanner goes over the HID channel**, in 1,024-byte messages: about
  160 out, about 120 back, in 4 minutes.
- **On connecting** it reads three string descriptors (the maker's name, the
  product's, and one more, most likely the serial), then takes about 97
  messages (some 97 KB) from the scanner in under a second: most likely its
  calibration and settings.
- **Each mode change is a short exchange of messages** (16 out, none back,
  for two of them), with no change to the stream. Two changes stopped the
  depth stream and started it again with a fresh probe and commit: changes
  of the picture type, as Y4 found for Y16.
- **Colour on** starts the colour camera's stream; it has no other switch.
- **Once streaming with colour**, a regular exchange about once a second
  (4 to 8 out, 2 back) ran to the end: most likely status polled (the
  buttons, the temperature).

So the modes, the laser, the light, the buttons and the temperature all live
in the HID messages, and **their bytes are what is missing**. Windows'
tracing cannot give them.

## The bytes, with USBPcap

With your go-ahead (3 December 2026), USBPcap 1.5.4.0 was installed: the
official release, signed by its author (Tomasz Moń, Certum, timestamped),
SHA-256 `87a7edf9bbbcf07b5f4373d9a192a6770d2ff3add7aa1e276e82e38582ccb622`.
It is a filter driver on the USB hubs. Its last release is from 2020; a
kernel-memory fix was merged in 2025 but never released, and one crash on
Windows 11 was reported in 2026. Instead of restarting the computer, only the
scanner's root hub was restarted (`pnputil /restart-device`), which also
dropped the mouse and keyboard receiver on it for a moment. Other hubs join
at the next restart. To take it off: `C:\Program Files\USBPcap\Uninstall.exe`,
then restart.

- `scripts/capture-usb-pcap.ps1 -Run` (admin) finds the scanner's hub and
  address and records **that device only**, so the keyboard and mouse on the
  same hub are never in the file. Each packet is cut at 1,100 bytes: a whole
  HID message and every control request fit, while the pictures stay a
  header each (0.4 MB for 3 s of streaming).
- `scripts/capture-usb-pcap-read.mjs` reads it as a timeline: each control
  request named, with its bytes; each HID message with its bytes; the
  picture streams as transfers a second.

Checked on the camera start: the stream settings read as format 1, frame 1,
an interval of 0.2 s (the "5 a second" it states) and a frame of 3,840,000
bytes.

## What the HID messages say (Y7, cable, with USBPcap)

The same Revo Scan session, repeated under USBPcap on 3 December 2026
(connect, cross, parallel, single line, full-field, colour on and off,
brightness up and down, the four buttons, close). The raw capture was
deleted the same day, because it holds the scanner's activation file and
serial. What follows is what was read from it.

**The frame.** Every message, both ways, is 1,024 bytes:

| Bytes | Holds |
| --- | --- |
| 0–3 | `5a 5a 5a 5a` |
| 4–5 | the kind of message (below) |
| 6–7 | `00 00` or `00 10` from Revo Scan; the scanner answers with a status here (`01 00`) |
| 8–39 | from Revo Scan: whatever was in its memory (old pointers, scraps of its log text such as "SDK TRACE"): not cleared, so meaningless |
| 40–43 | the payload's length, little-endian |
| 44– | the payload; the scanner pads its answers with `ff` |

**The kinds.** Revo Scan does not send settings as numbers: it works the
scanner's own Linux, by text.

| Kind (bytes 4–5) | What it does | Seen |
| --- | --- | --- |
| `00 05` | read a file on the scanner; the file comes back in 1 KB pieces | the calibration under `/data/camparam/` (`camparam.yaml` in OpenCV's format, `LC_RT.bin`, `Distort.bin`, `Pl.bin`, `camparamLR/Q.bin`, `mapparamL.bin`, `mapparamR.bin`, `Prgb.bin`, `metroExtra.bin`), `/data/brightnessGainMap.json`, `/data/camparam/calibTemperature.json`, `/data/deviceactive/activation`, `/data/rtnFile`, `/tmp/fpga.ing` |
| `00 01` | write a file on the scanner | `/tmp/.longCmd.sh`, a script that copies the USB speed into `/tmp/webroot/.currentSpeed` |
| `01 01` | run a shell command | `echo s <register> <value> > /dev/rk_preisp` (also `_1`, `_2`, one for each camera), `echo 0` or `1 >/dev/zx_misc`, `SetCmd s 0x104 0` or `1`, `mkdir /data/deviceactive`, `sync`, `sh /tmp/.longCmd.sh` |
| `04 01` | ask the motion sensor | `imu&get_IMUStatus`, `imu&get_IMUVersion` |
| `05 05`, `06 05` | short binary commands, one letter and a few bytes | `o`, `q`, `f` when a preview starts; `t` and `o` every 3 s with colour; `g`, `w` |

Shell commands get no answer over HID. The `06 05` ones are echoed back.
**The scanner sends nothing unasked**: no button, no temperature.

**The modes and settings**, by what was sent at each of your steps:

| Step | Sent |
| --- | --- |
| Preview on (any laser mode) | `0x707 200 600`, then `o`, `q`, `f`, then the mode and its settings |
| Cross | `0x3001 7`; `0x48d 255`, `0xb08 218`, `0xb07 36`, `0x488 0`, `0x903 0x10`, `0x910 7000`, `0x911 200` |
| Parallel | `0x3001 11`; `0x48d 200`, `0xb08 151`, `0xb07 17`, `0x488 1`, `0x903 0x20` |
| Single line | `0x3001 9`; `0xb08 61`, `0xb07 36`, `0x488 0`, `0x903 0x10` |
| Full-field | the picture stream restarted; `0x904 0`; `0x702 800 600` on each camera (`_1`, `_2`); `0x481 1`; `0xa05 1` and `0x705 5`, `0xa04 0` on each camera; `0x911 3000`; on leaving it, `echo 0 >/dev/zx_misc` (and `echo 1` on entering a laser mode again) |
| Colour on | `SetCmd s 0x104 1`, `0x484 1`, then every 3 s `t`, `o`, `SetCmd s 0x104 0` and `1`: the colour camera taking a picture between laser frames, most likely; `0x911 6000` |
| Brightness up, down | `0xb08` 218 → 237 → 218 |
| Buttons | after "start", `0xb04 1`; after **M**, Revo Scan sent `0x3001 11` (parallel): M changes the mode, by way of Revo Scan |
| Before each stream stop, and around starts | `echo s 0x483 >/dev/rk_preisp` (no value), with `0xb01` and `0xb05` set to 0: it **stops the picture stream** (below) |

Which register is which is read from the order of your steps, not from any
document: `0x3001` is the laser pattern (7 cross, 11 parallel, 9 single
line), `0xb08` the brightness. `zx_misc` was taken for the laser's power;
others' notes (below, "What others found") name `0xb04` the laser on/off,
`0x48d` its brightness, and more, and leave `zx_misc` unknown.

**The mode stays.** After Revo Scan closed, the depth camera, opened as in Y4,
ran at **88.8 frames a second** (not 29.5) with a new mark in its pictures:
the scanner keeps the last mode set (parallel, from the M press) until told
otherwise or switched off.

**The pictures carry a header** over the first pixels of each frame:

| Bytes | Holds |
| --- | --- |
| 4–7 | a value different in every frame, like a check value |
| 8 | **the last button pressed**, as a Linux key code: start `0x72`, + `0x73`, M `0x9e`, − `0x8b`; zero until a first press |
| 9 | **1 while that button is held**, 0 once released |
| 12–15 | the time of that press or release (ms, little-endian; a clock of its own, not bytes 20–23) |
| 18 | the line set: 00 and 01 in turn in cross mode (the two line families), 02 seen in single line, 04 after a session |
| 20–23 | the scanner's clock in milliseconds since it started (little-endian) |

**The first command sent from here (3 December 2026).** With your go-ahead,
`0x483` was sent twice, by `scripts/capture-scanner-send.ps1` (which can
send nothing but that one command), in the frame Revo Scan uses, while the
depth camera streamed. It was taken for a register read, and is not one:
**the picture stream stopped** at the first send and sent nothing more;
opened again, the camera streamed at once (89 a second), unharmed. In Revo
Scan's session it comes just before each stream stop, never on its own as a
poll.

**The buttons are still not found.** A minute of streaming with the buttons
pressed, the whole first row of every frame kept (3,200 bytes) and the HID
channel listened to, showed no button: nothing on HID, and no byte of the
row stepping with a press (only the clock). Yet Revo Scan reacted to M (it
switched to parallel). So the scanner most likely reports its buttons only
once Revo Scan has set something up, perhaps by one of the short binary
commands (`05 05`, `06 05`), whose answers carry a few bytes not yet read.
The temperature is in the same state: `calibTemperature.json` is read on
connecting, but no live reading has been seen.

A second try the same day settled the unasked case: the HID channel alone
listened to for 155 seconds (camera closed) while every button was pressed
33 times in order — start, +, M, − — received nothing at all. The scanner
does not send its buttons on its own, streaming or not. They must be asked
for, or switched on, and only a Revo Scan session watched with USBPcap
while the buttons are pressed can show how.

**Found: the buttons ride in the depth camera's frame header** (3 December
2026, 17:13). Revo Scan's session under USBPcap showed why the HID watch
saw nothing: + changed the scan mode in Revo Scan (cross, parallel, single
line) with no HID message from the scanner and nothing on the cameras'
status endpoints (0x81, 0x83), so the press had to come with the pictures.
The depth camera opened here, no command sent, every frame's first and last
3,200 bytes kept for 90 seconds while + was pressed: eight presses, each
one setting byte 9 to 1 for the frames while held (about 0.1 to 0.4 s) and
writing the scanner's clock at the press, and again at the release, into
bytes 12–15. The clock there agrees with the computer's to a few ms (a
press of 104 ms against 97 ms seen; the next one 4,250 ms later against
4,256 ms). Byte 8 stayed `73` through all eight; the frame ends held
nothing. So the scanner's buttons can be read by anything that streams the
depth camera, without Revo Scan and without sending anything. (The first
such watch, at 16:54, most likely ran before the presses.)

Read one button at a time (17:21, each pressed three or four times, in
order): byte 8 is the button, and its values are the scanner's Linux key
codes — the buttons are ordinary keys to its system, and each key event is
copied into the frame header:

| Button | Byte 8 | Linux key of that number |
| --- | --- | --- |
| start | `0x72` (114) | KEY_VOLUMEDOWN |
| + | `0x73` (115) | KEY_VOLUMEUP |
| M | `0x9e` (158) | KEY_BACK |
| − | `0x8b` (139) | KEY_MENU |

Each press shows as one run of frames with byte 9 at 1 (0.1–0.2 s for a
tap), byte 8 keeps the last button afterwards, and bytes 12–15 step at
every press and release (their difference is the hold time, to the ms).
A press shorter than one frame (11 ms at 89 a second) could fall between
frames; the change of bytes 12–15 still shows it. Reading a press is
therefore: byte 9 rising, or bytes 12–15 changing, with byte 8 saying
which button. Revo Scan
6.4.5 itself crashed (an access violation in its window library) about two
seconds after its second mode change by +; the scanner was unharmed.

**What others found (searched 3 December 2026).** Several people have
taken other Revopoint models apart over USB, and their notes agree with
ours: the same `5a5a5a5a` frame, the same shell commands to
`/dev/rk_preisp`, the same `2207:110c` device, so the Metro series and its
cousins share one command set. Facts only were taken from them; no code.

- *MetroY Ultra notes* (github.com/pranch555/CloudClean,
  `docs/metroy-protocol.md`, no licence given; Revo Metro captured with
  USBPcap in September 2026). New to us: `0xb04` 1/0 is the **laser
  projector on/off** (seen to light and drop the stripes), `0xb07` the
  infrared fill light for the markers (0–255), `0x910` the frame time and
  `0x911` the exposure (µs), `0x903` the analogue gain (`0x10` per 1×),
  `0x48d` the laser brightness, `0x707` the depth range in mm. The
  "YUY2 1600×1200" picture is really **8-bit grey 1600×2400, the left
  camera on top and the right below**. In cross mode frames alternate
  between the two line families, and the byte saying which was not found
  there: it is most likely our byte 18. **Their warnings:** `0x910` sent
  alone stalled the stream until the scanner's watchdog reset it (send it
  with `0x911` in one command); four writes chained in one command made
  the scanner drop off the bus; after a reset the laser comes back dim
  until the start-up settings are sent again.
- *MINI* (github.com/bcrute/revoscan-linux, `docs/dsp-protocol.md`, no
  licence given): from the scanner's own log lines, `0x483` is
  `id_msg_proj_stop_trigger_t` — **stop the projector trigger**, which is
  what we saw it do — and `0x484` fires one trigger, `0x485` catches a
  frame. `0xb04` is the laser enable there too.
- *INSPIRE 2* (github.com/vybesforge/revopointinspire2-forge, Apache-2.0)
  and *POP 4* (github.com/radimklaska/All3DScan, MIT): the same frame and
  registers; `0xb04` again the pattern projector.

None of them mentions the physical buttons or a live temperature, so the
frame-header buttons above are new. (A MetroX repository offering patched
copies of Revo Scan was not opened.) In Revo Scan's session above, the
`0xb04 1` it sent every few seconds is it keeping the laser on, and
`zx_misc`, taken for the laser's power, is unknown again. Revo Scan sets it
to 0 on entering full-field and to 1 on going back to a laser mode, so it
may choose between the laser and the full-field projector.

**The lights around the buttons flash the whole time the depth camera
streams from here** (with nothing sent; seen 3 December 2026, 17:21).
Under Revo Scan they are steady while it sits in its menu, connected but
not capturing, and they flash while it scans. So the flashing is the
scanner's own sign that it is streaming (the laser on), set by the scanner
itself: nothing has to be sent for it, and our own scans will show the
same lights as Revo Scan's.

**The live temperature is most likely the `06 05` query with code `0x13`**
(read from the 17:06 Revo Scan recording; nothing sent from here). Revo
Scan sends `13 00 00 00 01` and the scanner answers with a count, 4, and
four little-endian values that read as thousandths of a degree:

| When | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| on connecting | 44.375 °C | 27.984 °C | 28.704 °C | 28.343 °C |
| 15 s into streaming | 47.777 °C | 28.138 °C | 28.704 °C | 28.343 °C |

The first rose 3.4 °C once the stream ran (a chip, or the laser's
driver), and the others sit by the 29.27 °C kept in
`calibTemperature.json` from the calibration, which is what such a
temperature would be compared with.

Confirmed the same day (17:30), still with nothing sent: the HID channel
listened to, read-only, while Revo Scan ran and showed **29 °C**. Revo
Scan asks `0x13` **once a minute**, and the answers were 54.375, 29.117,
29.429, 29.429 °C, then a minute later 55.000, 29.429, 29.794, 29.429 °C.
Revo Scan's 29 °C is one of values 2–4 (the scanner's body and its
cameras, most likely); value 1, 25 °C hotter and rising while streaming,
is most likely the scanner's processor. Which of 2–4 Revo Scan shows is
not known. No fan reading has been seen.

**Sent from here (17:34, with your go-ahead), Revo Scan closed, camera
closed:** `scripts/capture-scanner-send.ps1 -Command temp` sends exactly
Revo Scan's query (`06 05`, length 256 at byte 40, then `0x13` and `1` as
u32; bytes 8–39 zero, where Revo Scan leaves stale memory). Three sends 5 s
apart were each answered within a few milliseconds, status `01`: 50.000,
29.585, 29.950, 29.585 °C, then 50.000, 29.585, 30.160, 29.429, then
49.444, 29.481, 29.950, 29.585 — value 1 cooling from the 55 °C it had
while streaming. The scanner stayed connected and sent nothing else. So
the temperature can be read at any time without Revo
Scan, and reading it once a minute is what Revo Scan does.

**In the app (Y88, 3 December).** A small helper, `s2c-revopoint`
(`native/revopoint-hid/`, built by `scripts/build-revopoint-hid.mjs`),
opens the HID channel, because Node cannot open a Windows HID path. It
sends only that query, and only when asked on its input. It passes on only
two things: answers to the query, and `calibTemperature.json` when Revo Scan
reads it. Everything else the scanner sends, the activation file and the
serial among them, is dropped inside the helper. With the Revopoint add-on
on, the server asks once a minute while Revo Scan is closed. While Revo
Scan is open it sends nothing and only listens to Revo Scan's own minute
queries. The scanner's temperature shown is the mean of values 2–4, and
value 1 is kept as the processor's. Tried on the scanner the same evening:
29.1 °C shown beside "Scan with Revo Scan", with the processor at 46 °C. The
Linux half of the helper (hidraw) compiles clean and comes with a udev
rule, so the person at the computer may open the scanner (docs/scanner-addons.md),
but it has not yet been tried on a scanner.

**What it means for driving the scanner.** The HID channel accepts any shell
command and file write on the scanner's Linux, so whatever is sent runs as
is. A wrong command could change or damage the scanner's own files, the
calibration among them. Lines proposed before route 3 sends anything: send
only commands seen from Revo Scan, with the values it used; never write
under `/data`; never read or touch the activation file. The scanner streams
without any answer from the program (Y4), so no authorisation needs
answering.

## The commands still to find (3 December 2026)

Everything CloudClean knows about the scanner and its turntable, with the
source of each fact and how it compares with yours, is in
`docs/capture-cloudclean.md` (read 25 December 2026).

Read against the MetroY notes in github.com/pranch555/CloudClean, in two
files:

- `docs/metroy-protocol.md`, from USB captures, already used above.
- `docs/revo-metro-internals.md`. Its author took apart Revopoint's Revo
  Metro program, its libraries, and its scrambled settings files, which we
  decided not to do ourselves.

Facts were taken from both, never code, and nothing in the second file has
been checked on our scanner. In the tables below,
"theirs" marks what comes from those notes.

**Two of their open questions are answered here.**

- *Which family a cross-mode frame belongs to.* Their program reads a
  "direction" value: 0 and 1 for the two cross families, 2 single line, 4
  parallel, 15 a fill-light (marker) frame. They did not find where it
  travels on USB. It is our frame-header **byte 18**, which reads 00 and 01
  in turn in cross, 02 in single line, and 04 after the parallel session.
- *Their `05 05` codes 102, 103, 111 and 113, never mapped.* These are our
  "one-letter" commands: `f` = 102, `g` = 103, `o` = 111, `q` = 113, and
  `t` = 116 and `w` = 119 besides. We read them as letters, but they are
  numbers in the same slot. Both kinds carry the fields 256, code, 1, and
  `05 05` adds a value. So `05 05` most likely **sets** a scanner property
  and `06 05` **reads** one. The temperature, code `0x13` (19), is one of
  these readings. (Inferred: no names are known for these codes.)

**Already known and seen on our scanner** (from Revo Scan 6's own traffic,
above): the three laser patterns (`0x3001`), the laser brightness (`0xb08`,
`0x48d`), the fill light (`0xb07`), gain (`0x903`), frame time and exposure
(`0x910` with `0x911`), the depth range (`0x707`), the return-trip scan
(`0x488`, theirs), laser on and off (`0xb04`), stopping the stream
(`0x483`), Revo Scan's full-field sequence, colour on (`SetCmd s 0x104`,
`0x484`), the temperature, and the files it reads. The buttons need no
command at all.

**Named in their notes, not yet seen from Revo Scan 6 on ours:**

| Command (theirs) | What they say it does | For |
| --- | --- | --- |
| `0xa00 1`, `0x701 1`, `0xb01 1` | start or resume the stream; their start-up order after a reset, without which the laser comes back dim | Y23, Y26 |
| `0xb10 5 15 0 1 2 4` | the frame-type sequence, including fill-light frames (15) | Y30 (markers on their own frames) |
| `0x912` | auto exposure: off, frame rate, quality, near | Y26 |
| `0x913` | the depth picture's region, in % | Y36 |
| `0x914`, `0x916` | HDR: off, reflective, dark, mixed, and its levels | Y35, Y102 (several exposures per stop) |
| `0x705`, `0x706` | background and gradient thresholds | Y32 (full-field) |
| `0xa04`, `0xa05` | multi-frame fusion (double exposure); fringe pattern | Y32 |
| `0xb06` | fill-light exposure times | Y26, Y30 |
| `0x48d v 1/2/3` | the laser brightness of each laser separately | Y35 |
| `0x481`, `0x484`, `0x487` | soft trigger | Y33 (a shot per turntable stop) |
| `0x48b` | digital zoom | none planned |
| `0x3010 0x17 1/0`, `0x48c` | enter or leave the laser-line group | Y32 (switching modes) |
| `0x4a0 …` | raw bytes to the laser driver | never: too close to the hardware |
| `SetCmd s 0x101`–`0x103` | depth format change, texture pair | Y37 |
| Revo Metro's presets (general, dark, reflective; accuracy and fast) | exposure, gain, laser and fill-light values per mode | Y35 |

**Not known by anyone yet** (for each, the cheapest way to find it):

| What | For | How to find it |
| --- | --- | --- |
| Revo Scan 6's **full start-up from a cold scanner** (switched off and on first), and what fails without it | Y23 | a Revo Scan session under USBPcap from power-on |
| **Accuracy against speed mode**, and the **surface presets** (normal, dark, reflective) as Revo Scan 6 sends them | Y35 | the same session, each switched in turn |
| **HDR** on the Ultra, and **auto exposure** on and off | Y26, Y35 | the same session |
| **Marker against feature tracking**, and the fill-light frames | Y30, Y32 | the same session |
| **The depth range slider** sends only `0x707`, or more | Y36 | the same session |
| **Firmware version**: the file or code Revo Scan reads it from | Y40 | the same session: look at the `00 05` reads and `06 05` codes on connect |
| **The motion sensor's answers** (`04 01` `imu&get_IMUStatus`, `get_IMUVersion`), and whether motion rides in the frames as key presses do | Y65 | read the answers in that session; then the frame header while the scanner is moved, nothing sent |
| **The colour camera's stream on its own** (does `SetCmd s 0x104 1` alone start it?) | Y26, Y37 | the colour part of that session, then one try from here with a go-ahead |
| **Full-field**: its picture format, the blue projector's calibration (`/data/camparam_blue/`, theirs), and what `zx_misc` selects | Y32 | the full-field part of that session (the file read only, nothing written) |
| **Why the Y16 types stop on Linux** after one go (theirs) | Y23, Y58 | on the Steam Deck, with and without the start-up |
| **The fan**: never seen in any answer | Y88 | the `06 05` codes read on connect; else left |
| **Wi-Fi, Host and Client**: the whole network protocol | Y24 | a separate watch of the PC's network while Revo Scan connects by Wi-Fi |

So one more Revo Scan 6 session under USBPcap would cover nearly every
row: started with the scanner switched off, then each setting switched in
turn. Only Wi-Fi needs a watch of its own. As before, nothing from these
lists is sent from here without a go-ahead for that command. That session
was recorded the same evening; what it showed follows.

## The cold-start session (3 December 2026, 18:00)

**How it was recorded.** The scanner was unplugged; it switches off only
that way. A capture started on its own when the scanner was plugged in
again. You then opened Revo Scan 6 and went through the steps:

- the settings page (firmware and Wi-Fi);
- the cross preview;
- accuracy and speed;
- the normal, dark and reflective presets;
- exposure manual, then automatic, then manual (manual is the default);
- the depth range;
- full-field with shape, dot and global tracking (feature tracking is
  offered only there);
- back to markers for parallel, single line and cross;
- full-field with markers;
- turntable mode, with colour scanning switched on, then off.

10 minutes, 1,171 HID messages. The capture was decoded with
`scripts/capture-usb-pcap-read.mjs --hid`, which shows commands as text and
property codes as numbers, and gives any file the scanner sent back only by
its size. Then the raw file was deleted: it held the activation file and the
serial. Revo Scan also read the scanner's two Wi-Fi files (`/data/hostapd.conf`,
`/data/wpa_supplicant.conf`) when the settings page opened. They were kept
out the same way, by size only.

**Connecting, in order** (Y23):

| s | What |
| --- | --- |
| 24 | property 7 read: **the firmware version**, as text in the answer's fields: `v2.9.10.20260520`, as Revo Scan's settings page shows it, then `|v101.8.8.0506` (a second part, most likely the camera chip's) — **Y40 answered** |
| 25 | `/data/rtnFile`, `/tmp/fpga.ing` asked for: neither there (status 7) |
| 26–30 | the calibration files (`/data/camparam/…`, `metroExtra.bin`, `brightnessGainMap.json`, `calibTemperature.json`); property 14 read with 1168, 2328 and 2567 (registers `0x490`, `0x918` and `0xa07`, most likely: answered `0x140222`, 0, 0); the temperature |
| 26–30 | **the motion sensor asked twice and never answered** (2 s each): this MetroY Ultra most likely has no motion sensor that answers (Y65 goes on frames alone) |
| 32 | `mkdir /data/deviceactive`, the activation file read, `.longCmd.sh` written and run: it writes the USB speed to `/tmp/webroot/.currentSpeed`, which reads **`super-speed`** (Y23's port check) |
| 44–61 | property 102 set 1, property 111 set to −10 six times, property 113 set 1 |
| 63 | **`0xb10 5 15 0 1 2 4`** (their frame sequence, now seen from Revo Scan 6 too), `0x3010 0x17 0`, `0xb01 1`, `0xb00 0` (new) |
| 68 | the settings page: `mount -o remount,rw /`, `/vendor/etc/firmware/config.txt` read (the Wi-Fi chip's settings, region `US`: Y24), then the two Wi-Fi files |

**Settings, each confirmed by when it came:**

| Setting | Sent | Agrees with theirs? |
| --- | --- | --- |
| Cross, `general` | `0x707 200 600`, property 102 set 0, `0x3001 7`, `0x488 0`, `0x903 0x10`, `0xb07 36`, `0xb01 1`, `0x910 7000`, `0x911 200`, `0x48d 255`, `0xb08 218` | yes: 200 µs, gain 1 |
| **High accuracy ↔ high speed** | the same `general` set sent again, nothing different | yes: their presets are the same in both modes. The difference is made in Revo Scan, not in the scanner |
| **Dark** | `0x488 1`, gain `0x20`, fill light 3, **exposure 1000 µs**, `0xb08 802` | **yes, exactly** their `metro_dark` (1000 µs, gain 2, fill light 3) |
| **Reflective** | gain `0x10`, **fill light 9**, **exposure 800 µs**, `0xb08 398` | partly: their fill light is 6. Revo Scan 6's value differs |
| **Exposure, manual ↔ auto** | `0xb08` stepped 523 → 649 → 778, with gain `0x20` and `0x30` and fill light 4 and 2 | `0x912` (their auto exposure) was **never sent**: exposure is worked out in Revo Scan and sent as `0xb08`, gain and fill light |
| **Depth range** | only `0x707 <near> <far>`, once per slider step (near 200–240, far 356–400 mm) | yes; **Y36 needs nothing more** |
| **Parallel** | `0x3001 11`, `0x48d 200`, `0xb08 151`, `0xb07 17`, `0x488 1`, gain `0x20` | yes |
| **Single line** | `0x3001 9`, `0xb08 61`, `0xb07 36`, gain `0x10` | yes |
| **Full-field, shape tracking** | `0x904 0`, `0x702 800 600` on each camera, `0x481 1`, **`0xa05 3`** on each camera, gain `0x10`, **fill light 0**, `0x911 3000`, `0xb05 1`, `0x707 200 400`, `0x705 5`, `0xa04 0` on each camera | names theirs: `0xa05` was "fringe pattern" |
| **Full-field, markers** | the same but **`0xa05 1`** and **fill light 14** | so `0xa05` chooses 3 for shape and 1 for markers, and the fill light comes on only for markers |
| Laser preview stopped (tracking changes) | `0xb04 0` (laser off), `0x910 50000` (20 frames a second), then `0x701 1` | their `0x701` "resume" seen |
| **Turntable mode, colour on** | `echo 0 >/dev/zx_misc`, **property 10 set 2**, `SetCmd s 0x104 1`, property 119 set 6, property 111 set −11, property 103 set 1, `0x911 6000`, fill light 1; then every 3 to 4 s `SetCmd s 0x104 1` and property 116 read | |
| **Colour off** | **property 10 set 0**, `0x481 1` | |

**Property 116 is the colour camera's white balance:** while colour ran it
was read every 3 s and answered about 3,550 together with 2,800 and 7,500,
most likely the current value and its range in kelvin.

**`zx_misc` is not laser against full-field:** it went to 1 on entering
cross *and* full-field, and to 0 only for turntable mode. Its meaning is
still open (handheld against turntable, perhaps).

**Still not seen:**

- HDR (`0x914`, `0x916`): never sent. It may not be offered in the modes
  tried.
- The blue projector's own calibration (`/data/camparam_blue/`, theirs):
  never read.
- The fan: no property answered like one.
- Properties 102, 103, 111, 113 and 119 have no name yet. 102 goes to 0
  before each mode is set up and to 1 at start, and 111 is a signed value
  (−10, −11; read back as 11, 2, −13), so 102 is perhaps the stream and
  111 an exposure step.
- Byte 18 in each mode on our own stream: done the same evening, below.

**Byte 18, mode by mode (3 December 2026, 18:15–18:22).**

- *How it was read:* you set each mode in Revo Scan, started its preview,
  and closed it. The scanner keeps the last mode, so a script here then
  streamed the depth camera for 20 seconds (YUY2 1600×1200), sent nothing,
  and kept only the first 32 bytes of each frame.

| Mode set in Revo Scan | Frames | A second | Byte 18 |
| --- | --- | --- | --- |
| Cross | 1,728 | 89 | 0 and 1 in turn (841 and 887; a few frames dropped) |
| Parallel | 1,729 | 89 | 4 in every frame |
| Single line | 1,725 | 89 | 2 in every frame |
| Full-field, markers | 245 | 29 | 0 and 1 in turn: see below |
| Turntable full-field (left by the cold-start session) | 1 | — | 1 |

- *The laser modes:* byte 18 is exactly the "direction" value of
  CloudClean's notes, with 0 and 1 for the two cross families, 2 single
  line and 4 parallel. **Confirmed on our scanner.** So route 3 knows each
  frame's line family, and with it which group of `metroExtra.bin` to match
  against, from the frame itself.
- *Full-field cannot be read this way.* Revo Scan sets it at 800×600 a
  camera (`0x702`). Opening the camera at 1600×1200 changes the picture
  type: the first frame took 11.6 seconds, and the scanner then streamed its
  plain start-up cross at 29 a second, as in Y4. Its value of byte 18
  (perhaps 15, the fill-light frame of `0xb10`) waits for route 3, which
  streams in the type that full-field sets.
- *Turntable full-field* gave a single frame in 12 seconds. In that mode
  the scanner most likely takes a picture only when triggered (`0x481`).

**Full-field in the 800×600 types (18:26–18:30)**, the same way: full-field
with markers set in Revo Scan, then the stream read here with nothing sent.

| Type opened | First frame after | Then |
| --- | --- | --- |
| YUY2 800×600 | 11.6 s | the plain start-up cross at 29 a second, byte 18 alternating 0 and 1 |
| Y16 800×600 | 11.6 s | 4.9 a second, byte 18 at 0 and the header empty but for the clock: the evenly lit mode Y4 saw in the Y16 types |

In each laser mode the type Revo Scan had set opened at once (0.5 s) and
kept its mode. Any other type takes about 12 seconds and **puts the scanner
back to its start-up state**. So full-field's type is not one of these
two. Revo Scan's choice goes as a UVC commit (`SET_CUR` on the depth
stream), which `capture-usb-pcap-read.mjs` without `--hid` names with its
format and frame numbers. A short USBPcap recording of Revo Scan entering
full-field would show it. Until then, full-field's byte 18 and picture
format stay open.

**Full-field's type, found (18:31–18:34).** USBPcap recorded the session
while you chose full-field with markers in Revo Scan. Revo Scan made one
commit on the depth stream: **format 2, frame 3, Y16 800×1800**. Opened in
that type with nothing sent, the stream started at once (first frame after
0.3 s) and kept full-field:

- **7.8 frames a second**, one every 129 ms by the scanner's clock.
- **Byte 18 is 0 in every frame.** So in full-field it does not name a line
  family. Bytes 4–7 change each frame as before, and bytes 20–23 are the
  clock.
- **Each frame is 2,880,000 bytes**, read as one 800-wide picture:
  - **A depth map made on the scanner**, 800×600 in 16 bits, in hundredths
    of a millimetre. It held values from 35,434 to 39,998 (354–400 mm),
    against the far limit of 400 mm that Revo Scan had set (`0x707 200
    400`), and 8.6% of it was filled, where the board lay within range.
    This is the form Revo Scan keeps depth in in its frames file
    (docs/capture-frames-file.md: uint16 × 0.01, with an 800 × 600 mode,
    line type 64, whose frames did not agree with their stored poses). So in
    full-field **the scanner works out depth itself**, and Y32 can take its
    depth maps as they come.
  - **Four grey pictures, 800×600 in 8 bits**, two from each camera by the
    look of them, evenly lit with the markers bright under the fill light.
    Which picture is which camera, and whether the pairs differ in exposure,
    is not settled yet.
- Two frames were looked at to learn this, then deleted with the recording,
  since they show your desk.

So all four modes can be read with nothing sent once Revo Scan has set
them:

| Mode | Type | A second | Byte 18 |
| --- | --- | --- | --- |
| Cross | YUY2 1600×1200 | 89 | 0 and 1 in turn |
| Parallel | YUY2 1600×1200 | 89 | 4 |
| Single line | YUY2 1600×1200 | 89 | 2 |
| Full-field, markers | Y16 800×1800 | 7.8 | 0 |

**Never to be sent from here**, whatever else is agreed:
`mount -o remount,rw /` (Revo Scan makes the scanner's own system writable
when its settings page opens), `mkdir`, file writes, `sync`, and anything
that changes what is under `/data`. Of the reads under `/data`, only the
calibration files Revo Scan reads at every connect (`/data/camparam/…`,
`brightnessGainMap.json`, `calibTemperature.json`) are allowed, since 3
December (`CAPTURE.md`, decision 13); the activation file and the two Wi-Fi
files are never read.

## What it means for the plan

- Route 3 needs no driver of its own on Windows: the pictures come as UVC
  through Windows' camera stack and the commands through HID, both open to an
  ordinary program. On Linux the same: `uvcvideo` and `hidraw` (Y58, Y23).
- The cable is SuperSpeed, so a USB 2 port or hub would not carry the larger
  stacked pictures: the app should say so when it finds the scanner on one.
- The cross mode's pictures are free to read with no command: Y106 and Y54
  can start on the kept frames. Every other mode and the colour camera
  need the commands Revo Scan sends, seen first (Y7). The temperature is
  read now (Y88). The buttons need nothing sent, but they are read from the
  depth stream, so they wait for route 3 to stream (Y34; the reader is
  `brands/revopoint/buttons.js`).
- The depth camera and the laser are one switch: opening the camera to look
  is switching the laser on.
