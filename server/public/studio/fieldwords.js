// SPDX-License-Identifier: AGPL-3.0-only
// What the fields of the commonest tools are for, in the app's own words: a
// field's tooltip, and what a screen reader says of it. Every other field has
// the first sentence of the engine's description (plaintext.js shortHelp), and
// the engine's whole text is under "More about these fields" in the form.

import { mark, t } from '../i18n.js'

const NAME = mark('What it is called in the History. Left empty, it gets a name with a number.')
const BODY = mark('The body to change.')
const FACES = mark('The faces to change. Press Pick and click them in the view.')
const SKETCH = mark('The sketch to use. Its lines must close.')
const REGIONS = mark('Which closed outlines of the sketch to use. With only one, leave this empty. An outline inside another that is not chosen stays a hole.')
const OP = mark('Join adds to the bodies it meets, cut takes away from them, new makes a separate body.')
const TARGET = mark('Join or cut this body only. Left empty, every body it meets.')
const EDGES = mark('The edges to change. Press Pick and click them in the view.')
const CHAIN = mark('Goes on along the edges that run smoothly on from the ones picked.')
const SKIP = mark('Does the edges that can be done and leaves out the others, in place of failing.')
const REACH = mark('Only when the size is fitted: how far from the edge the scan is read.')
const AXIS = mark('The line to turn about, or to go along.')
const AT = mark('A place on the scan. Press Pick and click it in the view.')
const WITHIN = mark('Only the scan inside this box is used.')
const SIGMA = mark('Leaves out points that lie far off. A lower number leaves out more; 0 uses all.')
const ORIENT = mark('Turns the result exactly square to a plane, or into it. What was measured is kept beside it.')
const EXTEND = mark('Draws it longer than what was measured.')

/** By the ribbon's id (commands.js), the field's path. */
const HELPS = {
  'network-auto': {
    limit: mark('Seconds it may take in all, laying out the scan and building its patches. Past that it is given up. Left empty, five minutes for each.'),
  },
  construct: {
    refs: mark('What it is made of. The furthest place of the scan: one plane or axis, for the direction. A mean: two planes or more.'),
    params: mark('Its numbers, in order: an offset or an angle. For the furthest place: 1 as the direction points, −1 the other way.'),
  },
  extend: {
    name: NAME,
    body: mark('The surface to carry on. It stays the body it was.'),
    edges: mark('The open edges it goes on past. Press Pick and click them in the view; Loop takes the whole rim.'),
    distance: mark('How far it goes on, along the surface and square to each edge.'),
    way: mark('Straight goes on along the slope it has at the edge, curved as it bends there. A flat one stays flat either way.'),
  },
  extrude: {
    name: NAME,
    sketchId: SKETCH,
    regions: REGIONS,
    face: mark('Pulls a flat face of a body in place of a sketch.'),
    extent: mark('Where it starts and ends. Drag a distance, or a plane’s offset, in the view. Up to a face, a body or the scan there is nothing to drag.'),
    'extent.from': mark('Where it starts, measured from the sketch.'),
    'extent.to': mark('Where it ends, measured from the sketch. A minus goes to the other side.'),
    draftDeg: mark('How far the sides lean in. 0 is straight.'),
    direction: mark('The way it goes. Left empty, straight out of the sketch.'),
    op: OP,
    target: TARGET,
  },
  revolve: {
    name: NAME,
    sketchId: SKETCH,
    regions: REGIONS,
    axis: mark('The line to turn about. The sketch must lie on one side of it.'),
    angleDeg: mark('How far to turn. 360 is all the way round. A spring may turn more often: left empty, three times (1080).'),
    pitch: mark('How far it climbs with each turn, for a spring. Left empty, it does not climb. Drag its length in the view, then press Preview.'),
    leftHanded: mark('Winds a spring the other way.'),
    op: OP,
    target: TARGET,
  },
  hole: {
    name: NAME,
    body: mark('The body to drill.'),
    axis: mark('Where the hole goes: a place on a flat face, a round face, or a line.'),
    radius: mark('Half the hole’s diameter. Left empty, the size of the round face or element picked.'),
    depth: mark('How deep it goes. Left empty, all the way through. Along an axis, it goes as deep both ways.'),
    insert: mark('Makes the hole the right size for this heat-set insert, in place of a radius and a depth.'),
  },
  round: { name: NAME, body: BODY, edges: EDGES, full: mark('The tops of walls, ribs or bosses: each becomes one round from side to side. Its radius comes from its width.'), between: mark('Two sets of faces: a round wherever a face of the one meets a face of the other. They are found again when the part changes.'), radius: mark('The radius of the round.'), reach: REACH, chain: CHAIN, skipFailing: SKIP },
  chamfer: {
    name: NAME,
    body: BODY,
    edges: EDGES,
    distance: mark('How far the bevel goes in from the edge.'),
    reach: REACH,
    mode: mark('One size for both faces, a size for each, or a size and an angle.'),
    distance2: mark('The size on the second face.'),
    angleDeg: mark('The bevel’s angle to the first face.'),
    flip: mark('Takes the other face as the first one.'),
    chain: CHAIN,
    skipFailing: SKIP,
  },
  shell: { name: NAME, body: mark('The body to hollow.'), faces: mark('The faces to take away, so that it is open there. With none, it is closed all round.'), thickness: mark('How thick the wall is.'), walls: mark('Faces whose wall is thicker or thinner than the rest. Where two walls run smoothly on into each other they must be equally thick.'), 'walls.*.faces': mark('The faces that have this wall. Press Pick and click them in the view.'), 'walls.*.thickness': mark('How thick the wall behind these faces is.') },
  'thin-wall': {
    name: NAME,
    sketchId: mark('The sketch with the lines the wall follows. They may be open or close on themselves.'),
    thin: mark('How thick the wall is, and where the line lies in it.'),
    'thin.thickness': mark('How thick the wall is. Where it has a draft, at the sketch.'),
    'thin.side': mark('Half to each side of the line, or all of it to one side.'),
    extent: mark('Where it starts and ends. Drag a distance in the view.'),
    draftDeg: mark('How far the sides lean in. 0 is straight.'),
    carry: mark('Makes the line longer in its sketch, straight on from its ends, until the wall is in the part.'),
    op: OP,
    target: TARGET,
  },
  rib: {
    name: NAME,
    sketchId: mark('The sketch with the open line, in the rib’s own plane and not on the face it stands on.'),
    thickness: mark('How thick the rib is, square to the sketch. Where it has a draft, at the line.'),
    side: mark('Half to each side of the sketch’s plane, or all of it to one side.'),
    draftDeg: mark('How far each side leans out from the line towards the part. 0 is straight.'),
    reverse: mark('Left alone, the side of the line that the part closes is filled.'),
    body: mark('The body it goes into. Left empty, the last solid.'),
  },
  sweep: {
    name: NAME,
    profile: mark('The sketch that runs along the path, square to it where it begins. Curve can make an empty one there.'),
    path: mark('A curve read off the scan, or a sketch of one line. A corner between straight stretches is mitred; one beside a bend is not.'),
    sections: mark('More sketches, each square to the path where it lies: the section goes over from one into the next.'),
    guides: mark('One or two lines beside the path that touch the section all along: it is stretched to them.'),
    stretch: mark('Along: only between the two guides. Both: across that by as much.'),
    stand: mark('Square to the path. Parallel: it does not turn with it. Up: one side of it stays towards a direction.'),
    twistDeg: mark('Turned evenly by so much from one end to the other. Not with guides, nor round a closed path.'),
    op: OP,
    target: TARGET,
  },
  loft: {
    name: NAME,
    sketches: mark('The sections, in order.'),
    guides: mark('One or two lines beside it, from the first section to the last, that touch every one of them.'),
    stretch: mark('Along: only between the two guides. Both: across that by as much.'),
    start: mark('Square to the first section, or tangent to a body whose face has the very outline of the section. Left empty, as it comes.'),
    end: mark('Square to the last section, or tangent to a body whose face has the very outline of the section. Left empty, as it comes.'),
    closed: mark('Goes on from the last section to the first: three or more that stand round in a ring, with no guides.'),
    ruled: mark('Straight from one section to the next. With guides or an end said it is smooth all the same.'),
    even: mark('Smooth, but no further out than the sections it runs between: for ones close together, or unlike.'),
    op: OP,
    target: TARGET,
  },
  pattern: {
    name: NAME,
    body: mark('The body to copy.'),
    mode: mark('Round an axis, in a row along one, or along a curve.'),
    axis: AXIS,
    path: mark('The curve or the sketch’s line the copies stand along. They begin where the first lies nearest to it.'),
    turn: mark('Each copy turns as the curve turns, and leans with it. Off, it is only moved.'),
    count: mark('How many in all, with the first one counted.'),
    step: mark('Round an axis: the whole angle. In a row or along a curve: from one to the next; 0 spreads them evenly to its end.'),
    axis2: mark('A second direction, for rows side by side. Only for copies in a row.'),
    count2: mark('How many rows, with the first one counted.'),
    step2: mark('From one row to the next.'),
    features: mark('The features to repeat, in place of the whole body: Pattern of features does it with the copies shown.'),
    skip: mark('The copies left out, by number: 0 is the first, which stays.'),
  },
  mirror: { name: NAME, body: mark('The body to mirror.'), plane: mark('The plane to mirror it across.'), join: mark('Makes one body of the two. Off, the mirrored one is a body of its own.') },
  'move-face': { name: NAME, body: BODY, faces: FACES, offset: mark('How far the faces move out; a minus moves them in. On a round face it changes the radius.') },
  'delete-face': { name: NAME, body: BODY, faces: mark('The faces to take away: all of the round, the hole or the boss. Press Pick and click them in the view.'), whole: mark('Takes the rest of the round, hole or boss a picked face belongs to as well.') },
  'replace-face': {
    name: NAME,
    body: BODY,
    faces: mark('The face to replace. A round at its edge is picked with it: the largest face is replaced, the others are healed over first.'),
    sheet: mark('The surface it becomes. Where it stops short of the body’s sides it is carried on to them.'),
    keep: mark('Leaves the surface beside the body. Off, it goes into the body.'),
  },
  'split-face': {
    name: NAME,
    body: BODY,
    faces: mark('The faces to part. No other is. Press Pick and click them in the view.'),
    sketchId: mark('A line across the face, or an outline closed on it, carried straight through the body.'),
    sheet: mark('Where this surface crosses the face, it stays a body; or along a curve that lies on the face.'),
    plane: mark('Where this plane crosses the face.'),
  },
  untrim: {
    name: NAME,
    body: mark('The body the face is of. It stays as it is.'),
    faces: mark('The one face. Press Pick and click it in the view.'),
    edges: mark('A hole’s edge closes that hole; an outer edge carries the surface on past that side. With none: the whole surface.'),
    by: mark('How far a flat, a cylinder or a cone goes on past the face. Left empty, a tenth of the face’s longest side.'),
  },
  dimension: {
    refs: mark('What is measured, in the order the kind asks: the feature first, then its datums, up to three for a position.'),
    position: mark('Where the drawing has the feature, from its datums, or in the part’s own axes with none.'),
    limit: mark('What the value is held to: the most it may be, or a size with what it may be over and under.'),
    basic: mark('The angle the drawing gives, for an angularity.'),
  },
  'align-references': {
    references: mark('Three or more, not on one line. Each is a fitted ball, circle or point, or a point picked on the scan.'),
    'references.*.nominal': mark('Where the drawing has it. All three numbers, also where fewer are held.'),
    'references.*.hold': mark('The ways it is held. The rest is left to the other references.'),
    'references.*.weight': mark('How much it counts beside the others. 0 only reads how far off it is.'),
  },
  system: {
    name: mark('What it is called: the name chosen under a plane, an axis or a STEP.'),
    origin: mark('Where its 0, 0, 0 lies. Left empty: the part’s own.'),
    z: mark('The way its Z runs: a flat face’s own direction, an axis, or a direction typed. Left empty: the part’s own.'),
    x: mark('The way its X runs. It is turned square to Z where it is not.'),
  },
  'align-frame': {
    origin: mark('The point that is to be 0, 0, 0. With Z or X given it may stay empty: it then stays where it is.'),
    z: mark('What is to run along Z: a flat face’s own direction, an axis, or a direction typed.'),
    x: mark('What is to run along X. It is turned square to Z where it is not.'),
  },
  caliper: {
    name: NAME,
    at: mark('Where the first jaw goes: one side of the wall, or one wall of the gap. Press Pick and click it in the view.'),
    opposite: mark('Where the second jaw goes. Left empty, it is found straight across.'),
    mode: mark('Outside closes the jaws onto the part. Inside opens them in a gap.'),
    direction: mark('What the jaws are square to. Left empty, the surface where they stand.'),
    width: mark('How wide the jaws are across. Left empty, a width that suits the part.'),
    limit: mark('What the width is held to: the most it may be, or a size with what it may be over and under.'),
  },
  'fit-slot': {
    name: NAME,
    at: mark('A place on its wall: a flat side or a round end, not the floor.'),
    side: mark('Inside is a slot, outside is a key.'),
    radius: mark('The least and the greatest radius of its round ends, half its width.'),
    axis: mark('Roughly the way it goes down, where the fit takes the wrong one.'),
    within: WITHIN,
    sigma: SIGMA,
    orient: ORIENT,
  },
  'fit-plane': { name: NAME, at: AT, within: WITHIN, sigma: SIGMA, orient: ORIENT, extend: EXTEND },
  'fit-cylinder': {
    name: NAME,
    at: AT,
    side: mark('Inside is a bore, outside is a shaft.'),
    radius: mark('The least and the greatest radius to look for.'),
    axis: mark('Roughly the way it points, where the fit takes the wrong one.'),
    within: WITHIN,
    sigma: SIGMA,
    knownDiameter: mark('A diameter that is known for certain: it is held, and only the place is fitted.'),
    assumed: mark('The diameter it was designed with. It is drawn at this size; the measured size is kept beside it.'),
    orient: ORIENT,
    extend: EXTEND,
  },
}

/** What the app says of a ribbon tool's fields, by path: { path: text }. */
export const helpsFor = (id) => Object.fromEntries(Object.entries(HELPS[id] ?? {}).map(([path, words]) => [path, t(words)]))
export const HELPED = Object.keys(HELPS)
