<!-- SPDX-License-Identifier: AGPL-3.0-only -->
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
  fusing and not save the result. Fusion places those frames on each other
  first since 24 December (CAPTURE.md, Y19); each frame's own depth is also
  wavy by 0.1 to 0.2 mm, which placing cannot mend.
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

**The write-ahead log.** Revo Scan keeps the file in SQLite's write-ahead
mode, and the last frames it wrote can still sit in `frames.dataset-wal`
beside it: 19 of 80 projects have one, and some keep nearly everything
there (a file of 6 pages beside a log of 21 MB). The log's copy of page 1
carries the renamed header too, so SQLite cannot be left to read it: the
reader replays the log into its copy (pages up to the last commit, salts and
checksums checked) and marks the copy as having no log (5 December 2026).

**Sections.** A scan resumed in sections numbers its frames section ·
2^32 + frame. The later sections' poses are a product of matrices, and their
corner value is 1 less a few 1e-15: still a placement.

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
| `Frame_Attr_rgbd` | One a depth frame | int32 width, height and count n, a flag, a float32 scale (0.01); a bit mask of width × height bits, most significant bit first, row by row; then n uint16 depths, one per set bit, times the scale. When bit 0 of the flag is set (262145; a scan in colour), n × three bytes of colour follow, one per point, red, green, blue (checked against Revo Scan's own textured export, 7 December). In the left rectified camera |
| `Frame_Attr_rgb` | One a frame, in projects scanned in colour | int32 1, int32 0, int32 the length, then a JPEG of the colour camera, 1600 × 1200, baseline (the app's own reader decodes it). Read on 7 December, below |

**The camera model** is in the project's `param` folder as plain float32:
`Pl.bin`, a leading 0 and then the left rectified camera (focal length 1820.98
pixels, centre 384.60, 599.52) for 1600 × 1200; `Q.bin`, the usual
reprojection matrix of a rectified pair (a baseline of 128.5 mm); `Prgb.bin`
the colour camera; `LC_RT.bin` the colour camera's rotation and offset;
`Distort.bin` and `mapparamL.bin`, `mapparamR.bin` the lenses. Depth stored at
800 × 600 uses the same camera halved. `camparam.bin` (2 kB) is not
decoded. `metroExtra.bin` (37 kB) is the laser lines' calibration, read in
part on 3 December (below).

## The colour pictures (7 December 2026)

Two of the projects on this computer keep them (`Frame_Attr_rgb`), both
also storing each depth point's colour. Read on a copy of the smaller
(30 frames, 34 MB), for the texture made from them (CLEANUP.md K63); the
original only read.

- Each row is 12 bytes, then a JPEG: 1600 × 1200, about 0.6 MB. Of the 30
  frames, 10 pictures differ; the rest repeat the one before (the colour
  camera is slower than the depth).
- **Where a picture falls on the frame's points.** The colour camera is
  `Prgb.bin` (ten float32 laid out as `Pl.bin`: 1563.78 pixels, centre
  788.57, 643.42) and `LC_RT.bin` (twelve float32: a rotation, row by row,
  then an offset in mm, −27.26, 0.31, −4.57). A depth point p in the left
  rectified camera falls at rot · p + offset in the colour camera, then on
  the picture by that camera alone. Tried four ways on frames 3 and 15
  against the colours the frame stores for its points: this way every
  point falls inside the picture and its colour is 5.6 and 7.4 of 255 from
  the stored one (each channel, on average); taking the left camera as it
  is first, or the rotation the other way, 44 to 78 and points outside.
  `Distort.bin`'s lens numbers made it worse (8.8 and 13.7): the picture is
  stored already straightened, or Revo Scan samples it so.
- **The picture is kept blue, green, red; the stored colours red, green,
  blue.** Read as they are, the two are 12.1 apart; one swapped, 5.6 to
  7.4. Which one was settled on the larger project: its pictures, as they
  decode, show the part blue, where Revo Scan's own textured export and
  preview show it amber. `readColourCamera` says `bgr: true`, and the
  texture swaps each picture back; `decodeDepth` gives the stored colours
  as they are.
- So a texture can be made from the pictures without the scanner: each
  frame's pose places its picture's camera in the world, and a triangle of
  the mesh takes the colour of the frames that see it best. Built the same
  day (CLEANUP.md K63).
- **A picture fits a later frame's pose.** Placed by the pose of the
  first frame it is kept with, the markers' white dots in it lie 10 to
  14 px from where the markers fall; by the next frame's, 2 to 4 (frames
  3, 15 and others). The colour camera takes its picture a frame or two
  after the depth it is stored with. The colours Revo Scan stores for each
  point are taken by the frame's own pose, so its dots come out as dark
  crescents. The texture made here places each picture by the pose, of
  its frame and the next three, that puts its dots nearest their markers.

## The calibration files, read further (3 December 2026)

Read on copies of one project's `param` folder, and tried against twelve
frames of a cross scan read through `frames.js`. Nothing of Revopoint's
programs was opened, and no scanner was needed. The scratch scripts are not
kept; what they showed is here.

**The two cameras are fully described by plain numbers.**

- `mapparamL.bin` and `mapparamR.bin` (148 bytes each): three int32 (1200,
  1600, 5), then float32: a 3 × 3 identity; the camera's centre and focal
  length as it is (left 793.56, 596.32 and 1824.94 pixels); five lens
  numbers in OpenCV's order (k1, k2, p1, p2, k3); seven zeros; and a 3 × 3
  matrix that takes a pixel of the straightened picture to a ray of the
  camera as it is. That matrix is a rotation times the inverse of the
  straightened camera: its rows come out of length 1.00000 for both cameras.
- The cameras are turned in towards each other by about 10.5° each, 128.545
  mm apart. Straightened, the left camera's centre is at 384.60 and the
  right's at 1200.76, with one focal length (1820.98) and one row for both.
- `Distort.bin` is the colour camera's five lens numbers and `LC_RT.bin` its
  rotation and place (27 mm to the side).
- `Stream.bin` holds the depth scale (0.01) and the picture sizes.
- `camparam.bin` (2 kB) is scrambled and is left alone. The same content is
  on the scanner as plain text (`camparam.yaml`), which Revo Scan reads at
  every connect.

**`metroExtra.bin` is the laser lines' calibration** (37,930 bytes).

- *Head, 34 bytes:* the scanner's serial as text (17 characters, not written
  here), then **the time of the calibration** as text, `20261118173159`: 18
  November 2026, 17:31:59. Then `08 04`: four sections follow.
- *Each section* opens with ten bytes: `0a 00`, its length in bytes, a kind
  (1, 1, 2, 3), the number of lines, the doubles in a record, its own number
  (0 to 3), the number of directions (2), and a 4.

| Section | Lines | Records | What |
|---|---|---|---|
| 0 | 17 | 34 | one family of the cross |
| 1 | 17 | 34 | the other family of the cross |
| 2 | 15 | 30 | the parallel lines |
| 3 | 1 | 2 | the single line, in a shorter form (14 doubles): a sheet in mm, then its corners |

- *A record is 384 bytes for one line,* all doubles. Five pieces, one for
  each band of 240 rows of the picture (0–240 up to 960–1200), each with its
  two limits and six numbers a to f. Then eight more numbers: four corners (below).
  A section holds its lines left to right, then the same lines the other
  way round, from the right picture to the left.
- *What the six numbers are:* for a point on that laser line seen at (x, y)
  in the straightened left picture, its place in the right picture is
  x_right = a·x² + b·x·y + c·y² + d·x + e·y + f, on the same row.
- *Checked on twelve frames of a cross scan:* Revo Scan's own points, taken
  back into both pictures with the cameras above, land on a curve of their
  own family and on none of the others. Eight frames were of the first
  family: a median of 0.45 to 0.77 of a pixel from a curve of section 0, 68
  to 91% of the points within one pixel, and 30 pixels or more from every
  other section. Four frames were of the second family: 1.1 to 1.2 pixels
  from section 1, and 45 or more from the others. Six other readings of the
  numbers were tried first and none came near.
- *One scan holds all three kinds of line.* You said so on 3 December
  ("parallel, single and cross can be mixed in one scan and actively
  switched between"), and the saved scans show it. Every frame of two of
  them was tried against each section:

| Project's line type | Cross, family A | Cross, family B | Parallel | Single line | Fit to its own section |
|---|---|---|---|---|---|
| 7 | 1,394 frames | 1,464 | 2,093 | 1,342 | 0.7, 1.3 and 0.8 of a pixel (median) |
| 6 | 2,302 | 2,448 | 2,124 | none | 0.8, 1.5 and 0.8 |

- *So the parallel section is checked too* (0.8 of a pixel), and the
  project's line type is a sum of the kinds used: 1 for the single line, 2
  for the cross, 4 for parallel. 7 is all three, 6 cross and parallel, 2
  the cross alone (three scans of type 2 held cross frames only, a dozen
  frames of each tried). 512 held cross frames too; what its number and
  1024 add is not known.
- *A single-line frame is one flat sheet:* its 490 or so points lie on a
  plane to 0.003 mm (median over 1,342 frames). The section's own 28
  numbers were not needed to see that, and are not read yet.
- *The two cross families do not strictly take turns in the saved frames*
  (runs of one to six of a kind): Revo Scan does not keep every frame.
- *Checked the night of 3 December* (Y111), on the type-7 scan of 1,061
  frames, every point of each frame against the nearest line of its
  section:
  - **The single line's 28 numbers are two sheets in mm.** The first 6 of
    each 14 give X = a·Y² + b·Y·Z + c·Z² + d·Y + e·Z + f in the left
    straightened camera; Revo Scan's single-line points lie on it to
    0.0000 mm (median over 237 frames). The second record is the same
    sheet in the right camera: its f is 48.131 − 128.545, the baseline,
    and the points fit it to 0.0003 mm. So a single-line point needs one
    camera: the pixel's ray meets the sheet. The sheet is all but a plane,
    its normal about (0.9995, −0.012, −0.030), a few hundredths of a
    millimetre of curve over the range.
  - **The eight extra numbers are four corners in pixels,** as others'
    notes say (below). For the single line, the first two lie on the line
    where it is seen at 407 mm and the last two where it is seen at 206 mm:
    the far and near ends of the working range. For the cross and parallel
    lines, a point's place between the two pairs of corners follows 1/Z,
    with the ends at about 410 and 205 mm (cross) and 365 and 231 mm
    (parallel); the fit is loose (a tenth of the way across), so they are
    a bound for the search, not a measure.
  - **Family B is a steady half pixel off its curves.** Taken line by line
    (each point against its nearest line), the misfit is 0.26 of a pixel
    for family A, 0.51 for B and 0.31 for parallel (0.16, 0.33 and 0.27
    the other way round). Signed, it is −0.13, +0.50 and +0.29, and every
    frame carries the same offset, at every row and across the picture. So
    nothing is wrong with B's curves for naming a line: they sit half a
    pixel to one side of where Revo Scan puts the points. That fits others'
    note that the point comes from the two pictures, not from the curve.
    (The 0.7, 1.3 and 0.8 above came from a coarser reading, every point
    against the frame's commonest line.)
- *The file's version:* byte 32 is 8 here, and others' notes say 7 is the
  factory's form (one curve a line) and 9 follows calibration as 8 does.

So the scanner's own calibration says, for each line, where its partner in
the other camera is. That is the table Y29 needs, and it is read from the
project's files with nothing asked of the scanner.

**The app reads it all in one place:** `server/src/capture/brands/revopoint/calibration.js`,
`readCalibration(projectDir)`, gives the date, the straightened pair, both
lenses, every section's lines both ways with their bands and corners, and
the single line's sheets; and `toStraight`, `toRaw`, `partnerOf`,
`pointOfPair` and `pointOnSheet` work with them. The serial in the head is
skipped, never kept. Tried on the type-7 scan: a pixel goes to the
straightened picture and back to within 10⁻¹⁰ of a pixel, and each of Revo
Scan's points comes back from its two pictures to 10⁻¹⁴ mm and lands on the
sheet to 0.0000 mm. Its tests write a made-up rig (`server/test/revocalibration.test.js`).

**Against others' notes** (github.com/pranch555/CloudClean, read the same
evening, after the above was worked out from our own files): they describe
the same file on another MetroY Ultra in its factory form, and agree on the
head, the four sections, the two directions and the six numbers. They add,
unchecked here:

- The file has a version in its head: 7 from the factory, with one curve a
  line, and 8 or 9 once the scanner has been calibrated in Revopoint's
  program. Ours says 8 and has five curves a line, one for each band of
  rows.
- The eight extra numbers are the four corners of the region where the
  line's curve holds.
- The curve only names the line. The point itself comes from the two
  cameras, by the place of the line in each. That fits the half pixel seen
  here.
- The single line is kept as a curved surface in mm, not as a curve in the
  picture.
- A frame's byte 18 picks the section: 0 and 1 the cross families, 4 the
  parallel lines, 2 the single line.

**Tried on real pictures** (the ten cross frames kept from Y4): with the
frame's own section, 583 and 726 of some 2,600 line centres in the left
picture found exactly one partner in the right, within 1.2 pixels; with a
wrong section, 150 to 380, which is chance. The scene was 0.5 to 1.7 m
away, beyond the scanner's range, so this says the pictures and the
calibration belong together (the upper picture is the left camera, the
right way up, and byte 18 of 0 and 1 means sections 0 and 1) and nothing
about accuracy.

**The laser sheets are flat.** Planes fitted to the points of single lines
in those frames (63 of them, each over more than 40 mm of depth) left a
median of 0.023 mm, which is the scatter of the points themselves. So a
calibration of our own (Y38) can describe each line as a plane.

## What each project holds

Read from the tables each file declares, over the 73 frames files of your
projects on this computer, originals only read: 41 hold points, 22 depth, 10
neither. For the laser scans the line type is a sum of the kinds of line
used (1 single, 2 cross, 4 parallel), found on 3 December from the frames
themselves (above); the other numbers wait for Y5.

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

- What line types 512 and 1024 and the depth ones stand for, and why some
  modes keep no global markers or optimised poses.
- Why the stored poses and the optimised poses are identical everywhere:
  whether the second is filled only in some cases, such as after global
  markers are solved.
- What the 21 frames on nothing are: placed wrongly, or of something cut away
  before the fusion.
- Whether Revo Scan's fusion weights points by anything stored here: the laser
  weights were all 1.0.
- `camparam.bin`, `metroExtra.bin` and the camera table, beyond the sizes
  read.
