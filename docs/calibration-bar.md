<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# The calibration bar

Reference objects to make yourself, for checking the scanner's accuracy
(`CAPTURE.md`, items Y86, Y87 and Y90): balls on a stiff bar. What is measured
is the distance between the balls' centres.

**What is made:** two bars, each a white ceramic ball of 20 mm on each end of
a carbon-fibre tube, 150 and 450 mm between centres. They lie on saddles on a
flat plate that carries the marker dots, and the whole kit packs into one
rugged case. Bars, plate and case are to cost under $200 (your limit of 2
December). Made as CNC Kitchen made his bars, to this plan's figures. A third,
small bar of Revopoint's size, 97 mm, is drawn up in two versions as an option
(5 December).

Written and redrawn on 2 December 2026. Nothing has been made or scanned yet;
the sizes are a design, and the first bar will show what to change. The
earlier design, one bar with three balls on posts, is kept at the end.

![The two bars, the marker plate, the seat and the case](calibration-bar.svg)

## Why it is made this way

- **Balls, because a centre is found from the whole surface.** Thousands
  of points go into each centre, so it is known far better than any one
  point, and a thin even coat of scanning spray does not move it.
- **A short and a long length.** The stated accuracy grows with length (0.015
  + 0.04 mm × L): 0.021 mm is allowed at 150 mm and 0.033 at 450. A short and
  a long length together tell a scale error from an error that piles up along
  a scan.
- **Carbon fibre, because it hardly grows with warmth.** Over 500 mm, for
  each degree: carbon-fibre tube about 0.001 mm or less, steel 0.006 mm,
  aluminium 0.012 mm. The whole allowance at 500 mm is 0.035 mm.
- **The ball rests on an edge, not on glue.** Each ball sits on the sharp
  inner edge of the tube's end, touching it all the way round. Epoxy inside
  the tube holds the ball there; it does not decide where the ball is, so
  nothing moves as the glue ages.
- **Held at one point only.** A bar is gripped on one saddle and merely rests
  on the other. A plate that grows or bends cannot then stretch or bend the
  bar.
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

**Ceramic bearing balls are polished, and that is the risk.** They are rounder
than any reference sphere (grade 25 is round within 0.0006 mm) and cost a
small part of the price, but they shine: the laser throws one bright glint off
them, and the dark ones (silicon nitride) give little else. White ones still
send back plenty of light scattered from within, so they may read well bare;
CNC Kitchen scanned glossy ones.

**Under $200, polished white balls it is, on trial.** Certified matt spheres
cost more each than the whole limit. So the buying list asks for white ceramic
bearing balls, matt if they can be had at the price and polished if not. The
trial: the scanner must read each ball's true diameter and roundness, which
the ball's grade gives to 0.0025 mm. A ball that does not gets a thin, even
coat of scanning spray at each check. Matt reference spheres stay on the list
as the later betterment.

**A certificate for the balls is not one for the bar.** It gives each ball's
diameter and roundness, so the app can check the size it reads for a ball
against a true value. The distance between the centres is still unknown until
it is given in one of the ways below.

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

**On the ends of the rod, or on posts as drawn?** On the ends: it is what you
asked about, what CNC Kitchen did, and what the buying list is for.

| | Balls on the ends | Balls on posts, as drawn |
|---|---|---|
| Making | Easiest: no lathe. The ball sits on the tube's own inner edge | Three posts to turn |
| What is seen of each ball | 93 % | 94 % |
| Lengths from one bar | One, so two bars are made | Three |
| Reflections | The tube's end is straight behind the ball: the tube is thinner than the ball and sanded matt, and no glue shows outside it | The post and the tube are below the ball: the same care |
| Knocks | The balls stick out at the ends | The balls stand above the bar |
| Warmth | No metal in the line between the balls at all | Posts stand across the line, so the same |
| Tilted | By propping its plate | By propping its plate |

## How CNC Kitchen did it

Looked up on 2 December at your asking. Stefan Hermann of CNC Kitchen tested a
Creality Raptor Pro against a Revopoint MetroY Pro with ball bars he made
himself (article of 6 September 2026), and a Raptor two years before with a
cruder one (14 September 2024). Both articles are in the plan's sources.

**What he made.**

- In 2024: two 10 mm bearing balls with a carbon-fibre rod between them.
- In 2026: two bars. Each is two precision ceramic balls glued with epoxy onto
  the ends of a carbon-fibre rod, the centres roughly 150 and 250 mm apart.
  Round each rod is a printed housing covered in marker dots, so the markers
  travel with the bar. His photographs show a tripod thread in the middle of
  the housing and a bar being scanned on a tripod. One bar in them has glossy
  black balls and the other matt white ones; he does not say which read
  better. His diagram is drawn with 20 mm balls.

**How he gave a bar its length.** By hand: the diameter of each ball, and the
length over both balls. The centre distance is that length less half of each
diameter; his example is 277.91 − 10 − 10 = 257.91 mm. In 2024 he used
calipers. The 2026 article does not say which tool.

**How he tested.** Each bar scanned several times with each scanner, in every
mode (parallel lines, cross lines, full-field), on different days and in
different attitudes. Each scan exported as a mesh, a sphere fitted to each
ball in his own program ScanRuler (GOM Inspect in 2024), and the distance
between the two centres read off.

**What he found.** The Raptor Pro: all readings but one inside its maker's
figure, about ±0.02 mm from his reference. The MetroY Pro: within ±0.03 mm,
with two readings on the short bar a little outside its maker's figure. He
shows frayed edges on a ball scanned with the MetroY, and notes that scanning
spray adds a layer that can be thicker than the errors he measured.

**What is taken from it here, and what is done differently.**

| His way | Here |
|---|---|
| A ball glued on each end of a carbon-fibre rod | Taken. The ball rests on the tube's own inner edge, so the epoxy holds it and does not place it |
| Markers on a housing round the bar, and a tripod thread | Not taken. The dots go on a flat plate the bars lie on: see "A flat sheet for the dots" |
| Two bars, about 150 and 250 mm | Two bars, 150 and 450 mm. The scanner's stated error grows with length, so a long bar is needed to test it; 450 is the longest that lies corner to corner in a common case. Both lengths over the balls fall inside a micrometer's range |
| Valued by hand over the balls | Taken as a fourth way of giving the bar its length, with micrometers at a known temperature. Calipers read to 0.02 or 0.03 mm, which is as coarse as the error looked for (0.021 mm at 150 mm, 0.033 at 450), so a bar valued with calipers cannot tell the scanner's error from its own |
| Glossy black balls on one bar, matt white on the other | Matt white only, for the reasons in the section above |
| Every mode, several days, several attitudes | Taken; it is what Y86 does |
| Frayed edges on the MetroY's balls | The fit leaves out the belt next to the tube and throws out stray points (Y86) |

## The two bars, and the plate they lie on

What the drawing shows and the buying list is for. No lathe and no printer are
needed.

| | Bar S | Bar L |
|---|---|---|
| Between the ball centres | 150 mm | 450 mm |
| Allowed by the scanner's stated accuracy | 0.021 mm | 0.033 mm |
| Length over both balls (20 mm balls) | 170 mm | 470 mm |
| Micrometer that would take it, later | 150 to 175 mm | 450 to 475 mm |
| Tube cut to, with a 10 mm bore | 132.7 mm | 432.7 mm |
| Tube cut to, with an 8 mm bore | 131.7 mm | 431.7 mm |
| Saddles | One, 40 wide, in the middle | Two, 20 wide, 100 mm in from each end of the tube |

A ball of radius R on the inner edge of a tube whose bore has radius r sits
with its centre √(R² − r²) beyond the tube's end: 8.7 mm for a 20 mm ball on a
10 mm bore (93 % of the ball in view), 9.2 mm on an 8 mm bore (96 %). The tube
is cut to the centre distance wanted less twice that. Work it out again from
the balls and the tube that arrive. Within a millimetre is enough; the true
lengths are measured afterwards.

**The plate**, 420 × 300 mm, with everything on it measured from its top left
corner as drawn:

| What | Where, in mm (across, down) | Size |
|---|---|---|
| Bar L, ball centres | (27, 19) and (393, 281): corner to corner | 50 above the plate |
| Bar S, ball centres | (230, 60) and (380, 60) | 50 above the plate |
| Bar L's saddles | On its line, 100 mm in from each end of the tube | 20 along the bar, 36 across |
| Bar S's saddle | (305, 60) | 40 along the bar, 36 across |
| Four blocks | (60, 120), (60, 225), (140, 262), (305, 150) | 30 × 30, and 20, 30, 40 and 50 high |
| Dots | About 45 on the plate and one on each block | 40 to 60 apart, scattered, none within 15 of a ball |

The saddles and blocks are wood offcuts, or printed if you have a printer:
nothing to buy. Each saddle has a V cut in its top that carries the tube with
its axis 50 mm above the plate, which leaves every ball 40 mm clear of the
plate. They are glued or screwed to the plate and painted matt black with it.

**Making it.**

1. Cut each tube a millimetre long with a fine saw or an abrasive disc. Wear a
   dust mask: carbon dust is bad to breathe.
2. Sand each end flat and square, on abrasive paper laid on a flat surface,
   the tube held upright against a square block, down to length.
3. Leave the inner edge sharp. Take off loose fibres with fine paper and no
   more: this edge is where the ball rests.
4. Drill a 2 mm hole through one wall near the middle, so air can leave when
   the second ball goes on. Sand the whole tube matt and wipe it with alcohol.
5. Push a plug of foam 8 mm down each end, so the epoxy stays at the end.
6. Stand the tube upright. A little epoxy inside the end, the ball set on the
   edge and turned a quarter to seat it, then left under its own weight for a
   day. Wipe away at once any epoxy that comes out round the ball: a glue
   fillet there shines and spoils the fit. Turn the tube over and do the other
   end the same way.
7. Leave the bars a week in the room where they will be used.
8. Cut the plate to 420 × 300 mm. Make the saddles and blocks, fix them where
   the table says, and paint plate, saddles and blocks matt black unless the
   panel is matt black already.
9. Stick the dots: scattered, never in rows, one on top of each block.
10. Lay each bar on its saddles. Bar L gets a rubber band over the tube at one
    saddle only; at the other it just lies. Bar S gets a band at its one
    saddle.
11. Scribe a name on each tube: BAR-S, BAR-L.
12. Give the bars their lengths, as under "Giving the bar its lengths".

## A third, small bar: Revopoint's size

Added 5 December, on your question whether a smaller one could be made to
match Revopoint's. Revopoint's Accuracy Verification Ball Plate has two matt
steel balls of 25.4 mm, 97 mm between centres, on a carbon-fibre base of
190 × 90 × 60 mm (its [page](https://www.revopoint3d.com/products/ball-plate),
seen 5 December, and two sellers'). It comes with the MetroY Ultra CMM
edition and is sold alone at about $450 to $500.

**It can be made, as a third bar, BAR-R:** a ball on each end of a carbon-fibre
tube, 97 mm between centres, made as bars S and L are. Two versions, both
given here; which to make is yours.

| | A: 20 mm ceramic balls, as the other bars | B: 25.4 mm steel balls, as Revopoint's |
|---|---|---|
| Balls | 2 more of B1, so 6 in that order (B16) | 2 of 1-inch 440C stainless, made matt (B17) |
| Between the ball centres | 97 mm | 97 mm |
| Allowed by the scanner's stated accuracy | 0.019 mm | 0.019 mm |
| Length over both balls | 117 mm | 122.4 mm |
| Tube cut to, with a 10 mm bore | 79.7 mm | 73.7 mm |
| Tube cut to, with an 8 mm bore | 78.7 mm | 72.9 mm |
| Share of each ball in view (10 / 8 mm bore) | 93 / 96 % | 96 / 97 % |
| Tube axis above the plate, for 40 mm under each ball | 50 mm: bar S's saddle as it is | 53 mm: bar S's saddle with a 3 mm shim |
| Finish | White ceramic, on trial as the other bars' balls | Blasted matt, or sprayed at each check |
| Getting the balls | The same order as B1. Goodfellow lists grade 25 alumina up to 20 mm | 1-inch alumina of grade 25 had no listed price anywhere seen; 1-inch 440C balls are common. Neither priced yet |
| What it is good for | Nothing new to find or learn: the same balls, the same making, the same fit | The same object as Revopoint's, ball for ball, so its readings stand beside theirs without a word of explanation |

The centre offsets are worked out as for bars S and L: √(R² − r²) beyond the
tube's end, 8.7 and 9.2 mm for the 20 mm ball on a 10 and an 8 mm bore, 11.7
and 12.1 mm for the 25.4 mm ball. Work them out again from what arrives.

**What it adds.**

- **Revopoint's length.** Readings of BAR-R stand beside readings of their
  plate: Revo Measure's ball-plate test and what users report on Revopoint's
  forum (about 0.02 mm, in one thread).
- **A third length.** 97, 150 and 450 mm: a scale error is told from one that
  piles up along a scan more surely with three lengths than with two.
- **A cheaper micrometer.** Both versions measure 117 to 122.4 mm over the
  balls, inside one micrometer of 100 to 125 mm (B18), which costs less than
  bar S's of 150 to 175 mm.

**What it does not do.**

- **Stand in for bar L.** One short length cannot show how the error grows
  with length, which is what bar L is for.
- **Track on its own base.** A base of Revopoint's 190 × 90 mm is too small to
  spread marker dots across the scanner's view, so BAR-R is scanned on the big
  plate (or a marker mat), not on a base by itself.

**Where it lies.** On bar S's saddle at (305, 60), in bar S's place, one bar
at a time. Its balls then fall at (256.5, 60) and (353.5, 60): 75 mm from the
nearest block and far from bar L. Keep the dots 15 mm off those two places as
well as off bar S's. Version B wants a 3 mm shim in the saddle's V (without
it, 37 mm under each ball).

**A base of its own, Revopoint's size, if wanted.** An offcut of 190 × 90 mm
with one saddle 40 mm wide in the middle, its V carrying the tube 50 mm up (53
for version B), painted matt black. Something to carry it on and stand it on a
shelf; it is still scanned lying on the big plate.

**Making it.**

1. The tube is cut from what is left of B2 after bars S and L (1000 mm less
   132.7 and 432.7 leaves about 430 mm); nothing more to buy.
2. Version B only: make the balls matt first. Blast them lightly with fine
   glass bead, turning them so the finish is even, as for the earlier bar's
   steel balls (stainless only: blasted chrome steel rusts); or leave them
   polished and give them a thin coat of scanning spray (B11) at each check.
3. Then as steps 1 to 7 above, for one bar.
4. Scribe BAR-R on the tube, and say which version on the app's record (its
   ball diameter tells them apart).
5. Its length is given as the others' are, under "Giving the bar its lengths".

**In the case.** In the bar layer, in a slot 20 mm wide with a pocket 40 mm
across round each ball, in whichever half beside bar L's diagonal has room.
Check it against the foam that comes. The 30 mm bar layer takes either ball.

## A flat sheet for the dots, and whether it should be carbon fibre

Your question of 2 December: would a flat sheet of carbon fibre holding the
tracking points, like the one in Revopoint's measuring kit, work best?

**A flat sheet: yes.** It does better than the housing round the bar that CNC
Kitchen printed, which was in the last version of these notes.

- Tracking wants its dots spread wide and not in a line. Dots on a slim
  housing lie nearly along one line, which is the layout the plan's own marker
  check (Y66) warns against. A sheet of 420 × 300 mm spreads them across the
  scanner's whole view.
- The bars stay bare: nothing grips the tube but a band, and nothing stands
  near a ball.
- One plate serves both bars, and any small part scanned afterwards.
- What a sheet lacks is height: all its dots lie in one plane, which is weak
  when the scanner looks along the plate. The four raised blocks answer that.
- What is given up is holding a bar at any angle on a tripod. With a scanner
  held in the hand that matters little, since the scanner goes round the bar.
  For a tilted bar, prop the plate.

**Carbon fibre for it: no.**

- In Revopoint's ball plate (two matt steel balls of 25.4 mm, 97 mm apart, on
  a carbon-fibre base of 190 × 90 × 60 mm, about $450 to $500) the balls are
  fixed to the base. The base sets the distance between them, so it must not
  grow with warmth. That is why it is carbon fibre.
- Here the tube sets the distance. The sheet only has to keep the dots still
  for the few minutes of one scan, and any stiff, flat sheet does that.
- A carbon-fibre sheet of this size was not priced; by my reckoning it would
  take a third to a half of the $200 by itself. It also comes glossy, which is
  the reflection worry over again.
- So the plate is aluminium composite panel, 3 mm, matt black: the
  sign-makers' panel with two thin aluminium skins on a plastic core. It is
  flat, stiff, light and cheap. Plywood or MDF of 12 mm painted matt black
  does as well, and is heavier.

A plate with the balls fixed to it, as Revopoint's has, would be a different
object: the plate itself must then be carbon fibre and the balls need posts.
It is not what is drawn here and would not come in under $200.

## The case

So that a rugged case can be bought before anything is made. Section 5 of the
drawing shows it packed.

| | |
|---|---|
| What goes in | The plate with its saddles and blocks fixed (420 × 300, 62 high); bar L (470 over the balls); bar S (170); dots and a cloth |
| Inside, at least | 450 × 320 × 130 mm (17.8 × 12.6 × 5.2 in), measured between the walls at their narrowest |
| Shell | Hard moulded plastic, with a rubber seal in the lid and a pressure valve; sold as watertight and dust-tight (IP67 where a rating is given) |
| Foam | Cubed ("pick and pluck") foam for the full depth of the base, in two layers or more, and convoluted foam in the lid |
| One that fits, seen 2 December | Harbor Freight's Apache 4800, listed inside as 17⅞ × 12⅞ × 6⅛ in (454 × 327 × 156 mm), at about $60 new. Check that foam comes with it |
| Roomier, and dearer | Cases of the Pelican 1550 size (about 468 × 356 × 193 mm inside) |

**How it is packed**, from the bottom up, 130 mm in all:

1. Base foam, 10 mm.
2. The bar layer, 30 mm. Bar L lies corner to corner and bar S beside it. Each
   tube lies in a slot 20 mm wide; round each ball the foam is plucked away to
   a pocket 40 mm across, so that the foam holds the tube and nothing touches
   a ball.
3. A foam sheet, 10 mm.
4. The plate, saddles and blocks upward, 62 mm.
5. The lid's foam, pressing lightly on the saddles and blocks.

In a deeper case, fill the spare depth with foam so the plate cannot lift. The
bars never travel on their saddles.

## What it costs: under $200

Your limit of 2 December. Each line has a cap for the buying agent; the caps
add up to $185 and leave $15 over.

| | What | Cap, delivered | Price seen 2 December |
|---|---|---|---|
| B1 | 4 white ceramic balls, 20 mm, grade 25 | $50 | None found: the one price I could not confirm |
| B2 | 2 pultruded carbon-fibre tubes, 12 mm, 1 m | $30 | $14.99 each for 12 × 8 mm |
| B3 | Epoxy | $10 | Not looked up |
| B4 | Aluminium composite panel for the plate | $20 | Not looked up |
| B5 | Rugged case with foam | $65 | $59.99 before delivery |
| B6 | Abrasive paper, alcohol, matt black paint | $10 | Not looked up |
| | Saddles and blocks | $0 | Wood offcuts, or printed |
| | Marker dots | $0 | From the scanner's box |
| | **In all** | **$185** | |

**BAR-R is outside the $185.** Version A adds up to $25 (B16), version B up to
$35 (B17) and a blasting or a can of spray. Either takes the caps to $210 to
$220, over the limit unless B1 or the case comes in under its cap. They are
priced, not bought, until you say which.

**What $200 does not buy**, and what follows from that:

- No micrometers and no laboratory. So the bars' lengths are given by the
  scanner itself (the first way below), and the kit proves two things: that
  the scanner has not changed since that day, and whether this app's points
  are as good as Revo Scan's. It does not prove "within the stated accuracy"
  for a length.
- The balls' size is known all the same, from their grade, to 0.0025 mm. So
  the diameter the scanner reads for a ball is checked against a true value
  from the first day.
- No certified matt spheres. The balls are polished white ceramic, on trial as
  said above. If they glint, a can of scanning spray is about $30 more and
  takes the total a little over the limit: say whether to buy it then.
- The first step beyond: a micrometer of 150 to 175 mm and one of 0 to 25 mm
  give bar S a length tied to a certified one (the fourth way below). They are
  in group B of the buying list, to be priced and not bought.

## Buying list

Written to be handed to a buying agent as it stands.

- **For the agent.** Every line under "Must" has to hold. If one cannot be
  met, or a price cap cannot be kept, report back; do not buy a substitute.
- For each item report the seller, the exact product name and number, the
  price with delivery and tax, the delivery time, and any certificate or data
  sheet.
- **Group A is to be bought, and must come to under $200 in all.** Groups B,
  C and D are to be priced only: buy nothing from them until told to.
- Sizes are in millimetres; inch sizes are given where a seller is likely to
  list them so.

**Group A: buy. Under $200 in all**

### B1 · Balls: white ceramic, 20 mm

- **How many:** 4. A fifth as a spare if the cap allows.
- **Price cap, delivered:** $50 for four.
- **Must:**
  - Material: aluminium oxide (alumina, Al₂O₃, 99 % or purer), white or ivory.
    Zirconia (ZrO₂), white, is accepted.
  - Diameter 20 mm. All the balls from one lot.
  - A precision ball, grade 25 or better (G25, G16, G10, G5) to ISO 3290 or
    ABMA: round within 0.0006 mm, diameter within ±0.0025 mm. The grade is
    stated in the listing.
  - A plain ball: no hole, no thread, no shaft.
- **Prefer:** A matt or satin finish, if any seller offers one at this price.
  The seller's data sheet or lot certificate.
- **Refuse:** Grinding or milling balls ("grinding media", sold by the
  kilogram, 92 % or 95 % alumina): they are not round. Silicon nitride (dark
  grey or black). Glass, plastic, resin, hollow or painted balls. Any ball
  with no grade stated.
- **Search words:** "20mm alumina ceramic ball G25", "Al2O3 ceramic bearing
  ball 20mm grade 25", "20mm zirconia ceramic ball G10", "ceramic precision
  ball 20 mm".
- **Note:** If 20 mm cannot be had under the cap, report the price of 19.05 mm
  (¾ inch) and of 15 mm balls of the same kind; do not buy them unasked, since
  the tube lengths change with the ball.

### B2 · Carbon-fibre tube

- **How many:** 2 lengths of 1000 mm. Both bars come out of one; the second is
  for a spoilt cut.
- **Price cap, delivered:** $30 for two.
- **Must:**
  - Pultruded: every fibre running lengthwise. The seller says "pultruded" or
    "unidirectional".
  - Round. Outer diameter 12 mm; 11 to 14 mm is accepted.
  - Bore (inner diameter) 10 mm; 8 to 10 mm is accepted.
  - Each length 1000 mm, or one length of 500 mm or more with one of 150 mm or
    more.
- **Prefer:** Straightness and bore stated by the seller. A matt or sanded
  finish.
- **Refuse:** Roll-wrapped tube and woven ("3K", "twill") tube: they grow more
  with warmth. Solid rod. Fibreglass, "carbon look", telescopic or tapered
  tube.
- **Search words:** "pultruded carbon fiber tube 12mm x 10mm 1000mm",
  "pultruded carbon fiber tube 12mm 8mm", "pultruded carbon tube 0.5 inch".

### B3 · Epoxy

- **How many:** One pack of 25 ml or more.
- **Price cap, delivered:** $10.
- **Must:**
  - Two-part epoxy that cures at room temperature.
  - Working time 30 minutes or longer.
  - At least six months left before its use-by date.
- **Prefer:** Examples that meet this: Devcon 2 Ton Epoxy, J-B Weld Original,
  Araldite Standard, 3M Scotch-Weld DP460.
- **Refuse:** Five-minute epoxy, superglue, polyurethane glue, flexible
  sealants, UV resin.

### B4 · Plate: aluminium composite panel

- **How many:** 1 sheet, from which 420 × 300 mm can be cut. 12 × 18 inches
  (305 × 457 mm) is the smallest stock size that does.
- **Price cap, delivered:** $20.
- **Must:**
  - Aluminium composite panel (also sold as ACM, ACP or Dibond): aluminium
    skins on a plastic core.
  - 3 mm thick (⅛ inch).
  - Flat, not rolled for posting.
- **Prefer:** Matt black on one face at least. Cut to 420 × 300 mm by the
  seller.
- **Refuse:** Acrylic, foam board, corrugated plastic, hardboard; any
  carbon-fibre sheet (not needed, and over the cap).
- **Search words:** "aluminum composite panel 3mm matte black 12x18", "ACM
  sign panel 3mm black", "Dibond 3mm black sheet".

### B5 · Rugged case

- **How many:** 1.
- **Price cap, delivered:** $65.
- **Must:**
  - Inside, at the narrowest: 450 mm long or more, 320 mm wide or more, 130 mm
    deep or more with the lid shut (17.8 × 12.6 × 5.2 in). The seller's inside
    sizes, not the outside ones.
  - Hard moulded shell; lid with a rubber seal; pressure valve; sold as
    watertight and dust-tight.
  - Comes with cubed ("pick and pluck") foam for the full depth of the base,
    in two layers or more, and foam in the lid. If the foam is sold apart, its
    price counts inside the cap.
- **Prefer:** An IP67 rating stated. Two latches or more, and holes for a
  padlock.
- **Refuse:** Soft cases; aluminium-framed "flight" cases with thin board
  walls; long gun cases (far too large); any case sold with no foam and none
  to be had.
- **Search words:** "Apache 4800 weatherproof protective case", "waterproof
  hard case pick and pluck foam 18 x 13 x 6 interior", "hard camera case foam
  interior 18 inch IP67".
- **Note:** One that fits, seen on 2 December: Harbor Freight's Apache 4800,
  listed inside as 17⅞ × 12⅞ × 6⅛ in, at $59.99 before delivery. Confirm the
  inside sizes and that the foam is included.

### B6 · Small things

- **How many:** One of each unless said. Leave out anything already owned.
- **Price cap, delivered:** $10 for the lot.
- **Must:**
  - Wet-and-dry abrasive paper, grits 240 and 400, 2 sheets each.
  - Isopropyl alcohol, 90 % or purer, a small bottle.
  - Matt (flat) black spray paint, 1 can.
- **Note:** Also wanted, and likely owned: a 2 mm drill bit, a dust mask, a
  scrap of soft foam for the plugs, rubber bands, wood offcuts for the saddles
  and blocks.

**Group B: price only. To give the bars their lengths with micrometers**

### B7 · Micrometer for the balls, 0 to 25 mm

- **How many:** 1.
- **Must:**
  - Outside micrometer, range 0 to 25 mm (0 to 1 inch).
  - Reads to 0.001 mm, on a scale or a display.
  - The maker's stated greatest error is ±0.002 mm or less.
  - Flat anvils faced with carbide; a ratchet or friction thimble.
- **Prefer:** A calibration certificate. Makers of known standing, such as
  Mitutoyo, Mahr, Tesa or Starrett; a cheaper make is accepted if its stated
  error meets the line above.
- **Refuse:** Calipers of any kind. Micrometers with ball, point, blade or
  disc anvils.
- **Search words:** "outside micrometer 0-25mm 0.001mm".

### B8 · Micrometer for bar S, 150 to 175 mm

- **How many:** 1.
- **Must:**
  - Outside micrometer, range 150 to 175 mm (6 to 7 inch).
  - Reads to 0.001 mm, or to 0.01 mm with a vernier to 0.001.
  - The maker's stated greatest error is ±0.005 mm or less.
  - Flat anvils; a ratchet or friction thimble.
  - Its 150 mm setting rod comes with it.
- **Prefer:** A calibration certificate; heat-insulating grips on the frame.
- **Refuse:** Calipers; micrometers with anything but flat anvils.
- **Search words:** "outside micrometer 150-175mm", "outside micrometer 6-7
  inch".

### B9 · Micrometer for bar L, 450 to 475 mm

- **How many:** 1.
- **Must:**
  - Outside micrometer, range 450 to 475 mm (18 to 19 inch). One with
    interchangeable anvils covering 400 to 500 mm is accepted.
  - The maker's stated greatest error is ±0.010 mm or less (±0.012 mm for the
    interchangeable kind).
  - Flat anvils; a ratchet or friction thimble; heat-insulating grips.
  - Its setting rods come with it.
- **Prefer:** A calibration certificate.
- **Refuse:** Calipers and height gauges of this length: their error is
  several times too large.
- **Search words:** "outside micrometer 450-475mm", "outside micrometer
  400-500mm interchangeable anvil".
- **Note:** The dearest thing here. The other way to value bar L is a
  laboratory (B14).

### B10 · Thermometer

- **How many:** 1.
- **Must:**
  - Digital, reads to 0.1 °C.
  - Stated accuracy ±0.3 °C or better near 20 °C.
  - A probe on a lead that can be laid against the micrometer's frame.
- **Refuse:** Infra-red (non-contact) thermometers.
- **Search words:** "digital thermometer probe 0.1C accuracy 0.3".

**Group C: price only. Later betterments**

### B11 · Scanning spray

- **How many:** 1 can.
- **Must:**
  - The kind that vanishes by itself (sublimating).
  - The maker states the layer's thickness, and it is 0.015 mm or thinner.
- **Refuse:** Chalk and developer sprays that must be washed off.
- **Search words:** "sublimating 3D scanning spray layer thickness".
- **Note:** The first thing to buy from this group, if the balls glint or read
  small.

### B12 · Matt ceramic reference spheres

- **How many:** 4, of 20 mm, or of 25 or 25.4 mm (the tubes are then cut
  afresh).
- **Must:**
  - Aluminium oxide or zirconia, white, with a matt finish stated in writing
    (also sold as matte, satin, diffuse, "for optical scanning").
  - Roundness 0.003 mm or better, and each ball's measured diameter on a
    certificate.
  - Plain. If they can only be had on a threaded shaft, report the thread and
    length.
- **Prefer:** A certificate from a laboratory accredited to ISO/IEC 17025.
- **Search words:** "matte ceramic calibration sphere", "matt ceramic
  reference sphere optical scanner", "laser scanner qualification sphere matt
  white", "Keramik Referenzkugel matt".

### B13 · Gauge block, 100 mm, with two more balls of B1

- **How many:** 1 block, 2 balls.
- **Must:**
  - Steel, 100 mm, grade 1 or better to ISO 3650 (or AS-1 or better to ASME
    B89.1.9).
  - Its own calibration certificate, with its measured length.
- **Refuse:** Blocks sold without a certificate; worn second-hand blocks.
- **Search words:** "gauge block 100mm grade 1 certificate".
- **Note:** For the second way of giving the bars their lengths.

### B14 · A quote from a calibration laboratory

- **How many:** Quotes from two laboratories.
- **Must:**
  - Accredited to ISO/IEC 17025 for length.
  - Measures the distance between the centres of the two balls on each of two
    bars (150 and 450 mm), and each ball's diameter and roundness.
  - Stated uncertainty of the centre distance 0.003 mm or better (k = 2).
  - The certificate states the temperature of the measurement.
- **Search words:** "ISO 17025 CMM calibration ball bar sphere centre
  distance".
- **Note:** Ask the price, the time it takes, and how the bars should be
  packed.

### B15 · A bought bar, in place of making one

- **How many:** Prices and answers only.
- **Must:**
  - Two matt balls on a bar, centres 150 mm apart or more.
  - It comes with the measured distance between the centres and how well that
    is known, from a named laboratory. Ask the seller in writing: without it,
    a bought bar proves no more than a home-made one.
- **Search words:** "ball bar 3D scanner matte calibration", "650mm matte ball
  bar".
- **Note:** Seen on 2 December: Einstar's (Shining 3D) 650 mm matte ball bar,
  listed with 38.1 mm balls of 440C steel, roundness 0.003 mm or better,
  centres 650 ± 0.5 mm; that ± is how it is built, not how well it is known.
  Revopoint's own ball plate, with its file of measured values, covers one
  length of 97 mm at about $450 to $500.

**Group D: price only. The small bar, BAR-R: B16 for version A or B17 for
version B, and B18 for either**

### B16 · BAR-R, version A: two more balls of B1

- **How many:** 2, added to B1's order, from the same lot (6 in all, or 7
  with the spare).
- **Price cap, delivered:** $25 for the two.
- **Must:** As B1, every line.
- **Note:** Price it with B1. Buy only when told to make version A.

### B17 · BAR-R, version B: 1-inch steel balls

- **How many:** 2, and a third as a spare if the cap allows.
- **Price cap, delivered:** $35 for the lot. No price seen on 5 December.
- **Must:**
  - Stainless steel 440C. Diameter 25.4 mm (1 inch). All from one lot.
  - A precision ball, grade 25 or better (G25, G16, G10, G5) to ISO 3290 or
    ABMA: round within 0.0006 mm, diameter within ±0.0025 mm. The grade is
    stated in the listing.
  - A plain ball: no hole, no thread, no shaft.
- **Prefer:** Already matt (blasted, satin) from the seller, at a stated grade.
  The seller's data sheet or lot certificate. Also report the price of 1-inch
  white alumina or zirconia balls of grade 25 if any seller lists them.
- **Refuse:** Chrome steel (52100, "bearing steel"): blasted, it rusts.
  Silicon nitride (dark). Plated, hollow or painted balls. Any ball with no
  grade stated. Steel balls sold by weight as shot or media.
- **Search words:** "1 inch 440C stainless steel ball grade 25", "25.4mm 440C
  precision ball G25", "1 inch stainless precision ball grade 10".
- **Note:** Buy only when told to make version B. The balls are blasted matt
  afterwards (by a local blasting shop, if there is no cabinet to hand) or
  sprayed with B11 at each check.

### B18 · Micrometer for BAR-R, 100 to 125 mm

- **How many:** 1.
- **Must:**
  - Outside micrometer, range 100 to 125 mm (4 to 5 inch).
  - Reads to 0.001 mm, or to 0.01 mm with a vernier to 0.001.
  - The maker's stated greatest error is ±0.004 mm or less.
  - Flat anvils; a ratchet or friction thimble.
  - Its 100 mm setting rod comes with it.
- **Prefer:** A calibration certificate; heat-insulating grips on the frame.
- **Refuse:** Calipers; micrometers with anything but flat anvils.
- **Search words:** "outside micrometer 100-125mm 0.001mm", "outside
  micrometer 4-5 inch".
- **Note:** Takes either version over its balls (117 or 122.4 mm).

## The earlier bar with posts: parts

![The earlier bar, three balls on posts](calibration-bar-posts.svg)

This section and the two after it, "The post and its seat" and "Making it",
are for the single bar with three balls on posts in the drawing just above.
From "Giving the bar its lengths" on, the notes hold for both designs.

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
checked. There are four ways. The first three each prove more than the one
before; the fourth stands beside the second.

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

**4. Over the balls, with micrometers. CNC Kitchen's way, done finer.**

For the bars with a ball on each end. It stands beside the second way: it also
ties the bar to a certified length, here the micrometers' own setting rods.

1. Bars, micrometers and room at 20 °C, within a degree, for four hours. Read
   the thermometer laid against the micrometer's frame. The carbon bar does
   not grow with warmth but the steel micrometer does, by 0.005 mm for each
   degree at 470 mm: take that off, or add it, for each degree away from 20.
2. Check each micrometer on its own setting rod first.
3. Each ball's diameter with the small micrometer, in five directions. The
   mean is its diameter; the spread shows how round it is.
4. The length over both balls: the bar on its saddles, the micrometer's flat
   anvils on the two balls, rocked gently until the largest reading is found,
   closed with the ratchet. Five times, taking the micrometer off between.
5. The centre distance is that length less half of each ball's diameter.

How well this knows a bar, by my reckoning from the micrometers' allowed
errors and a careful hand: about 0.007 mm for bar S and 0.013 mm for bar L.
Against the 0.021 and 0.033 mm the scanner is allowed, that is three to one
and two and a half to one: enough to say "within the stated accuracy" to that
margin, and no finer. A laboratory does four or five times better. The
micrometers are not within the $200: see group B of the buying list.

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
| Name | BAR-S, BAR-L, BAR-R |
| Kind | Ball bar, two balls |
| Ball diameter | 20 mm (BAR-R: 20 or 25.4 mm), or each ball's own if measured |
| Centre distances | A to B, B to C, A to C, in mm to 0.001 |
| How well they are known | ± mm |
| Known from | The scanner itself, a gauge block, micrometers, or a lab |
| Material of the bar | Carbon fibre |
| Date, and temperature then | |

The accuracy check's report then says what that check can prove: with a
bar known only from the scanner, "unchanged since" and "as good as Revo
Scan"; with a certified length behind it, "within the stated accuracy".
