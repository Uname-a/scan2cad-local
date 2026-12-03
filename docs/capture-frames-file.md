<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Revo Scan 6's frames file, read

What `CAPTURE.md` item Y6 found on 2 December 2026, by your decision 1 of that
day: the frames file read on copies, for your own use. Nothing built on it
goes to a client before the lawyer's read (Y2). The projects folder was only
read; every file opened was a copy in a scratch folder. Nothing of Revopoint's
programs was opened.

The probe that reads it and makes the test below is
`scripts/capture-frames-probe.mjs`. It is not shipped. Y18's reader, written
from this page, is `server/src/capture/frames.js` (3 December).

## The answer

- **The file is readable, and route 2 is a go for the laser modes and the
  full-size depth modes.** Each frame's points, placed by the pose stored with
  it, land on Revo Scan's own fused cloud: a median of 0.03 mm from its
  surface for laser frames, 0.05 mm for full-size depth frames, about what one
  frame scatters by itself.
- **No camera pictures are kept.** Laser frames are stored as points already
  worked out, full-field frames as depth. So own fusion can start, but the
  early trial of the line matching (Y106) cannot be run from saved scans: it
  needs the scanner's own pictures (Y4).
- **One mode is not yet understood.** Frames stored as depth at half size (800
  × 600; line type 64 in the project file) do not agree with each other on
  their stored poses: 0.18 to 0.47 mm between neighbouring frames, against
  0.05 mm in the full-size mode. Revo Scan must improve those poses while
  fusing and not save the result. Route 2 for that mode needs its own placing
  of frames (Y63, Y64) before it can be compared.
- **Some frames are kept that Revo Scan's cloud does not use.** In a laser
  scan of 714 frames, 79 landed wholly away from the fused part: 58 on the
  surroundings that Revo Scan's cleanup cut away, and 21 on nothing Revo Scan
  kept at all. The last are the frames Y71 is for: placed wrongly, or of
  nothing, and not yet told apart.

## What was tried

| Project | Frames | Stored as | Frames on Revo Scan's cloud | Median distance to its surface |
|---|---|---|---|---|
| Full-field, 15 frames | 15 | Depth, 1600 × 1200 | 15 of 15 | 0.049 mm (each frame 0.044 to 0.069) |
| Laser, line type 2 | 714 with points | Points | 635 of 714; 58 on cut-away surroundings, 21 on nothing kept | 0.031 mm |
| Laser, line type 7 | Every fifth of about 1,060 | Points | 196 of 213 | 0.032 mm |
| Line type 64 | Every fifth of 250 | Depth, 800 × 600 | 36 of 45 | 0.25 mm; neighbouring frames 0.18 to 0.47 mm apart |

Checks besides: in the full-field project the 17 markers that frame 0 saw sit
0.07 mm (median) from the depth surface round them, which ties the depth, the
camera model and the markers together; and frame placed on frame agrees to
0.05 to 0.06 mm there. The other 69 projects were surveyed only for which
tables they hold.

## The layout

A SQLite database whose first 16 bytes read `RPAlgo_file_sys` in place of
SQLite's own; with those put back on a copy, any SQLite reader opens it. All
numbers are little-endian; lengths are in millimetres, and the world is frame
0's camera.

| Table | Rows | What a row holds |
|---|---|---|
| `FrameVersion` | 1 | The file's version: 2 |
| `TableAttributes` | 19 | The kinds of frame data the program knows: info, pose, rgbd, depth, depth_weight, points, marker, rgb, imu, gray, laser_gray, rgb_mask, three kinds of feature, rgbd_mask, laser_center, gray_image_marker_center, laser_gray_mjpg. A file has tables for only a few of them |
| `table_camera_params` | 1 | 1,440 bytes: picture sizes (1600 × 1200), the depth scale 0.01 and more. Not needed so far and not decoded further |
| `Frame_Attr_info` | One a frame | 75 bytes: a version, the frame's number counted from 1, and a few small codes not yet named |
| `Frame_Attr_pose` | One a frame | An int32 version (1), then a 4 × 4 matrix of doubles, row by row. A frame's point goes into the world as pose × point |
| `table_pose_optimized` | One a frame | Laid out as the pose. Identical to it in every project tried |
| `Frame_Attr_marker` | One a frame | An int32 version (2), an int32 count, then per marker nine float32: position, normal, a quality from 0 to 1, the radius (3 mm), 0. In the frame's camera |
| `table_global_markers` | 1 | An int32 version (3), a count, then 104 bytes a marker: position and normal as doubles, in the world; a −1; a float; the marker's centre in the left and right pictures as doubles (the same row in both: the pictures are rectified); then sizes |
| `Frame_Attr_points` | One a laser frame | An int32 version (4), an int32 count n; a block [0][8 + 12n][1][0] and n × float32 x, y, z in the frame's camera; then a block of n float32 weights (1.0 in every frame read) |
| `Frame_Attr_rgbd` | One a depth frame | int32 width, height and count n, a flag, a float32 scale (0.01); a bit mask of width × height bits, most significant bit first, row by row; then n uint16 depths, one per set bit, times the scale. In the left rectified camera |
| `Frame_Attr_rgb` | In 2 projects | Colour pictures; not read |

**The camera model** is in the project's `param` folder as plain float32:
`Pl.bin`, a leading 0 and then the left rectified camera (focal length 1820.98
pixels, centre 384.60, 599.52) for 1600 × 1200; `Q.bin`, the usual
reprojection matrix of a rectified pair (a baseline of 128.5 mm); `Prgb.bin`
the colour camera; `LC_RT.bin` the colour camera's rotation and offset;
`Distort.bin` and `mapparamL.bin`, `mapparamR.bin` the lenses. Depth stored at
800 × 600 uses the same camera halved. `camparam.bin` (2 kB) and
`metroExtra.bin` (37 kB) are not decoded; the second is likely the laser
planes, which only the direct route would need.

## What each project holds

Read from the tables each file declares, over the 73 frames files of your
projects on this computer, originals only read: 41 hold points, 22 depth, 10
neither. Which line-type number is which mode in Revo Scan is not yet known;
Y5 settles it with the scanner.

| Line type in the project file | Projects | Frames stored as |
|---|---|---|
| 2 | 23 | Points |
| 6 | 5 | Points |
| 7 | 5 | Points |
| 4 | 1 | Points |
| 512 | 5 | Points, without stored global markers or optimised poses |
| 1024 | 1 | Points, the same |
| 16 | 10 | Depth, 1600 × 1200; one also with colour pictures |
| 64 | 4 | Depth, 800 × 600 |
| 4096 | 4 | Depth; one also with colour pictures |
| 16384 | 4 | Depth |
| None given | 1 | Points: a frames file with no project file beside it |
| Any | 10 | No points or depth: empty files, and a global-marker frame's own file, with markers and poses only |

## What it changes in the plan

- **Route 2 can start** (phase 2): Y18 writes the reader from this page in the
  service, Y19 fuses at any point distance, and Y71 mends Revo Scan's scans.
  For laser and full-size depth frames the stored poses are good enough to
  fuse on as they are.
- **Y106 waits for the scanner.** The frames file has no pictures, so the
  trial of the line matching needs Y4's pictures, with the scanner plugged in.
- **The half-size depth mode** goes into phase 2 with its own question:
  placing its frames ourselves, measured against Revo Scan's fused cloud.
- **Y10 can be written in part** now: route 2's question is answered.

## Not known yet

- Which line type is which mode, and why some modes keep no global markers or
  optimised poses.
- Why the stored poses and the optimised poses are identical everywhere:
  whether the second is filled only in some cases, such as after global
  markers are solved.
- What the 21 frames on nothing are: placed wrongly, or of something cut away
  before the fusion.
- Whether Revo Scan's fusion weights points by anything stored here: the laser
  weights were all 1.0.
- `camparam.bin`, `metroExtra.bin` and the camera table, beyond the sizes
  read.
