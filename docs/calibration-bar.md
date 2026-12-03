<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# The calibration bar

A reference object to make yourself, for checking the scanner's accuracy
(`CAPTURE.md`, items Y86, Y87 and Y90). Three balls on a stiff bar. What
is measured is the distance between the balls' centres: 100, 400 and
500 mm.

Written 2 December 2026. It has not been made or scanned yet; the sizes
are a design, and the first bar will show what to change. The body is
carbon fibre, by your choice of that day.

![The calibration bar](calibration-bar.svg)

## Why it is made this way

- **Balls, because a centre is found from the whole surface.** Thousands
  of points go into each centre, so it is known far better than any one
  point, and a thin even coat of scanning spray does not move it.
- **Three balls, so one bar gives three lengths.** The stated accuracy
  grows with length (0.015 + 0.04 mm × L): 0.019 mm is allowed at 100 mm,
  0.031 at 400 and 0.035 at 500. A short and a long length together tell
  a scale error from an error that piles up along a scan.
- **Carbon fibre, because it hardly grows with warmth.** Over 500 mm, for
  each degree: carbon-fibre tube about 0.001 mm or less, steel 0.006 mm,
  aluminium 0.012 mm. The whole allowance at 500 mm is 0.035 mm.
- **The ball rests on metal, not on glue.** Each ball sits on the sharp
  edge of a round bore, touching it all the way round. Epoxy fills the
  bore and holds the ball there; it does not decide where the ball is, so
  nothing moves as the glue ages.
- **Held at one point only.** The bar is fixed to its plate at one
  support and merely rests on the other. A plate that grows or bends
  cannot then stretch or bend the bar.
- **The spacings need not be exact.** Within a millimetre is plenty. The
  true values are measured once the bar is finished; they are what the
  app is given.

## Parts

| | Part | Notes |
|---|---|---|
| 3 | Ball, Ø25.4 mm (1 inch), grade 25 or better | Stainless (440C) or chrome steel bearing balls: round to under 0.001 mm and cheap. Matt ceramic reference balls are better and dearer. Not plastic, not printed: laser light sinks into them |
| 1 | Carbon-fibre square tube, 25 × 25 mm, wall 2 mm, 560 mm long | Pultruded, the fibres running lengthwise. A round tube of 25 to 30 mm works if the posts are given a saddle. Not a woven, roll-wrapped tube: it grows more with warmth |
| 3 | Post, stainless steel or anodised aluminium, from Ø25 round bar, 30 long | Turned: see the seat below. Bare aluminium touching carbon fibre corrodes in damp air |
| | Slow-setting structural epoxy | A 24-hour kind, not five-minute |
| 1 | Plate, about 700 × 250 mm | Stiff and matt: 18 mm plywood or MDF painted matt black, or aluminium |
| 2 | Supports, about 20 mm high | One that holds the tube, one it only rests on |
| 30 to 40 | Marker dots, 6 mm | From the scanner's box |
| 4 | Small blocks, 20 to 50 mm high | Each with a dot on top, so dots are seen from low angles too |

For the bar's length to be known better than the scanner itself can tell
(see "Giving the bar its lengths"), also:

| | Part | Notes |
|---|---|---|
| 1 | Gauge block, 100 mm, with its certificate | Grade 1 or 2 |
| 2 | Balls as above | From the same batch |
| 1 | Micrometer, 25 to 50 mm, reading to 0.001 mm | To measure those two balls |

## The post and its seat

From Ø25 bar, 30 mm long:

1. Face both ends square.
2. Turn the top 15 mm down to Ø16.
3. Bore the top Ø12, 4 mm deep. Leave the edge sharp; take off the burr
   and no more. This edge is where the ball rests.
4. Drill Ø3 through, down the middle: air and spare epoxy leave by it.

A Ø25.4 ball on a Ø12 edge sits with its centre 11.2 mm above the top of
the post, and 94 % of its surface stays in view.

## Making it

1. **Make the balls matt**, if they are steel. Either blast them lightly
   with fine glass bead, turning them so the finish is even (use
   stainless balls for this: blasted chrome steel rusts); or leave them
   polished and give them a thin coat of scanning spray before each
   check. Blasting costs a ball a thousandth or two of roundness, which
   does not matter to its centre.
2. **Mark the tube**: ball A 30 mm from one end, B 100 mm further, C
   400 mm further still, on one face. Scribe an arrow from A to C and a
   name ("BAR-01").
3. **Bond the posts** to that face at the three marks, bottoms flat on
   the tube. Roughen and degrease both surfaces first; on the tube, sand
   lightly, only until the gloss is gone, and leave a film of epoxy
   between post and tube all over. Sight along them
   so they stand in a line; within a millimetre is enough.
4. **Bond the balls.** A little epoxy in each bore, the ball pressed down
   onto the edge and turned a quarter to seat it, then left alone with a
   light weight on top. No epoxy on the part of the ball above the post.
5. **Leave it a week** in the room where it will be used. Epoxy goes on
   settling for days.
6. **Make the plate.** One support holds the tube, about 118 mm from the
   A end: a pad the tube is screwed or clamped to. The other, 118 mm
   from the C end, is a V or two pins the tube lies in, held down by an
   elastic band at most. Never fix both.
7. **Stick the dots**: 40 to 60 mm apart, scattered, never in rows or in
   a repeating pattern, on the plate and on the four blocks. None on a
   ball, and none within 15 mm of one.

## Giving the bar its lengths

A bar made at home is stable, but nobody yet knows how long it is.
Calipers read to about 0.02 mm, which is coarser than what is being
checked. There are three ways, each proving more than the one before.

**1. By the scanner itself. No outside help; do this first.**

1. Calibrate the scanner in Revo Scan, warmed up, and see its accuracy
   check on the board pass.
2. Straight after, scan the bar five times, lifting the plate and
   putting it down turned between scans. Fuse at 0.1 mm or finer.
3. On each scan, fit a ball to A, B and C and measure centre to centre.
   Until the accuracy check (Y86) is built, the app's Measure page does
   this by hand: a sphere fitted on each ball, a dimension between two.
4. The mean of the five is the bar's length; how far they scatter is how
   well it is known. More than about 0.005 mm of scatter means something
   moves: find it before going on.

This proves two things from then on: that the scanner has not changed
since that day, and whether this app's own points are as good as Revo
Scan's. It cannot prove the scanner was right on the day.

**2. Tied to a gauge block.**

A gauge block's length is certified to well under 0.001 mm. Its faces
are mirrors, though, and a mirror cannot be scanned, nor sprayed without
the coat adding to its length. So the block is given two balls:

1. Measure each of the two spare balls with the micrometer, in several
   directions.
2. Lay the block in a cradle with one ball touching each end face, the
   two balls and the block in one straight line, held together lightly.
   A ball half a millimetre off the line puts the result out by
   0.001 mm; a whole millimetre, by 0.004.
3. The distance between those two centres is the block's length plus one
   ball's diameter (half of each). This "setting piece" is now known to
   about 0.002 to 0.003 mm.
4. Scan it on the plate beside the bar, in one scan. What the scanner
   reads for the setting piece against its true length gives the scale;
   the bar's lengths are corrected by it.
5. Scan the bar in several attitudes: flat, tilted, on edge, along and
   across. Its lengths must come out the same in all of them.

This supports "within the stated accuracy" to about 0.005 to 0.01 mm at
500 mm.

**3. Measured by a calibration lab**, or on a measuring machine, once,
with a certificate giving the three centre distances and how well they
are known. This is the full proof. Ask for the temperature it was
measured at.

Revopoint also sells its ball plate separately, with its measured values
in a file. It covers one length of 97 mm, and can stand in for the
setting piece of the second way.

## Looking after it

- Lift it by the tube, never by a ball.
- Keep it in the room where it is used, in a box, the balls covered.
  Bring it and the scanner to the room's temperature for two hours
  before a check.
- No fingers on the balls: wipe with alcohol.
- If it is dropped or a ball is knocked, its lengths are no longer
  known. Give them again by the first way and compare with before.
- Give the lengths again once a year in any case.

## What the app is told

For each reference object, kept by name:

| | |
|---|---|
| Name | BAR-01 |
| Kind | Ball bar, three balls |
| Ball diameter | 25.4 mm |
| Centre distances | A to B, B to C, A to C, in mm to 0.001 |
| How well they are known | ± mm |
| Known from | The scanner itself, a gauge block, or a lab |
| Material of the bar | Carbon fibre |
| Date, and temperature then | |

The accuracy check's report then says what that check can prove: with a
bar known only from the scanner, "unchanged since" and "as good as Revo
Scan"; with a certified length behind it, "within the stated accuracy".
