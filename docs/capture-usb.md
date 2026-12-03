<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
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

## What it means for the plan

- Route 3 needs no driver of its own on Windows: the pictures come as UVC
  through Windows' camera stack and the commands through HID, both open to an
  ordinary program. On Linux the same: `uvcvideo` and `hidraw` (Y58, Y23).
- The cable is SuperSpeed, so a USB 2 port or hub would not carry the larger
  stacked pictures: the app should say so when it finds the scanner on one.
- The cross mode's pictures are free to read with no command: Y106 and Y54
  can start on the kept frames. Every other mode, the colour camera, the
  buttons and the temperature need the commands Revo Scan sends, seen first
  (Y7).
- The depth camera and the laser are one switch: opening the camera to look
  is switching the laser on.
