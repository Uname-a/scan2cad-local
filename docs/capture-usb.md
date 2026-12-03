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

That unit is where the scanner's own settings (exposure, laser, projector,
the stacked picture chosen) are most likely set. Which control does what is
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

## What it means for the plan

- Route 3 needs no driver of its own on Windows: the pictures come as UVC
  through Windows' camera stack and the commands through HID, both open to an
  ordinary program. On Linux the same: `uvcvideo` and `hidraw` (Y58, Y23).
- The cable is SuperSpeed, so a USB 2 port or hub would not carry the larger
  stacked pictures: the app should say so when it finds the scanner on one.
- The colour camera is plain MJPEG, which any camera library reads.
