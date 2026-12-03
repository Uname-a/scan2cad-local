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

## Ceramic balls, and reflections

Added 2 December, on your question whether calibrated ceramic balls on the
ends of a carbon-fibre rod would work best, and your worry about their
reflections.

**Yes, if they are the matt kind.** Matt white ceramic balls on a carbon-fibre
body are what bought test bars for optical scanners are made of. Ceramic is
hard, does not rust and hardly grows with warmth, and a matt white surface
sends the laser back evenly from every side. They are sold as reference
spheres, 25 mm among the sizes, on a threaded shaft, with a certificate of
diameter and roundness. Hexagon sells matt white ones for laser scanners;
ZEISS's are made for touch probes, so ask about the finish before buying any.

**Not ceramic bearing balls.** Those are polished to a mirror: the laser comes
back as one bright glint and is lost everywhere else. The dark ones (silicon
nitride) are the worst of all.

**A certificate for the balls is not one for the bar.** It gives each ball's
diameter and roundness, so the app can check the size it reads for a ball
against a true value. The distance between the centres is still unknown until
it is given in one of the three ways below.

**The worries, and what is done about each.** How much each matters on this
scanner is not known until it is tried. The tell is what the app reads for
each ball: its diameter against the certificate, and how round it comes out.

| Worry | What it does | Kept out by |
|---|---|---|
| A glint, from any gloss on the ball | The laser line mirrors off one spot: a burnt-out patch, false points round it, gaps beside it | A matt finish and no other. A ball that still glints gets a thin even coat of scanning spray. Exposure set on the ball, not on the plate |
| Light sinking in: white ceramic lets a little light through | The line glows just under the surface, so the ball reads a little small. Seen from all round, the centre hardly moves; seen from one side only, it can | Blue light sinks in less than red. Scan each ball from all round. If its diameter reads small against the certificate by more than the scanner's stated error, spray it |
| Light bouncing between the ball and what is near it: the rod's end, the shaft or post, the plate | A second, fainter line on the underside of the ball or on the plate below it; false points that pull the fit | Nothing glossy near a ball. A carbon-fibre tube is glossy as bought: sand it matt or paint it matt black. Shaft, post and plate matt too. Each ball at least 40 mm clear of everything but its own shaft |
| A white ball beside a black rod | An exposure right for the ball leaves the rod dark; one right for the rod burns out the ball | Expose for the ball. The rod need not be seen: the markers are on the plate |
| Marker dots close by | A dot is far brighter than the ball and flares | None within 15 mm of a ball, as before |

The app's side of it is in the plan (Y86): the fit of each ball leaves out the
belt of points next to its shaft and the plate, throws out points that do not
belong and counts them, and reports each ball's diameter and roundness. A ball
that reads wrong is named, and the check does not count it.

**On the ends of the rod, or on posts as drawn?** Not decided; the drawing
still shows posts.

| | Balls on the ends | Balls on posts, as drawn |
|---|---|---|
| Making | Easier: no lathe. An insert with a thread is bonded into each end of a round tube and the ball's shaft screws in, shoulder to shoulder, with thread lock | Three posts to turn |
| What is seen of each ball | Nearly all of it | 94 % |
| Lengths from one bar | One | Three |
| Reflections | The rod's end is straight behind the ball: a thin matt shaft of 20 mm or more between them | The post and the tube are below the ball: the same care |
| Knocks | The balls stick out at the ends | The balls stand above the bar |
| Warmth | Two short steel shafts in line add about 0.001 mm per degree | The same order |

What I would make: balls A and C on the ends of a round carbon-fibre tube, 500
mm between centres, and ball B on a short post or a collar 100 mm from A. That
keeps the three lengths, which is what tells a wrong scale from an error that
piles up along a scan. A ball on a shaft needs no bored seat; its post gets a
thread and a flat shoulder.

## Parts

| | Part | Notes |
|---|---|---|
| 3 | Ball, Ø25 or 25.4 mm | First choice: matt white ceramic reference spheres on a threaded shaft, with a certificate (see above). Or stainless (440C) or chrome steel bearing balls, grade 25 or better: round to under 0.001 mm and cheap, made matt as in step 1. Not polished ceramic bearing balls, not plastic, not printed |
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
| Ball diameter | 25.4 mm, or each ball's own from its certificate |
| Centre distances | A to B, B to C, A to C, in mm to 0.001 |
| How well they are known | ± mm |
| Known from | The scanner itself, a gauge block, or a lab |
| Material of the bar | Carbon fibre |
| Date, and temperature then | |

The accuracy check's report then says what that check can prove: with a
bar known only from the scanner, "unchanged since" and "as good as Revo
Scan"; with a certified length behind it, "within the stated accuracy".
