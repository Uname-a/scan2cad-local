// SPDX-License-Identifier: AGPL-3.0-only
// Studio's ribbon as a list (STUDIO.md W22): each entry names one of the
// engine's tools or a kind of feature and gives it a plain name, an icon, a tab
// and a group. ribbon.js draws it, toolbox.js opens an entry's box, palette.js
// searches it, context.js offers the entries for what is picked. A tool or a
// kind this engine does not list is left out (available), and a tool in no
// entry is still under "All tools" and in the search.
//
// An entry, past id, tab, group, label, icon, tip, also, tool | kind, preset, hide, again, needs:
//   mainGroup  its group's name on the Main tab
//   takes      with needs: only these kinds of face or element
//   first      the fields shown first, in this order; the others go under "More"
//   labels, picks, lists, need, oneOf, show   the form's hints (formmodel.js); need: fields the engine calls optional that this use wants; oneOf: fields of which it wants one, the first marked; oneOfWhen(what the form holds): whether it wants it now, where it does not always
//   places     a field that takes a place on the scan, drawn as a point to pick (1) or as at least so many (3)
//   enums      the words a text field takes, where only its description lists them
//   reshape    the schema as the form is to draw it; args turns what the form holds into what the tool takes
//   start      the first Pick is begun as the box opens
//   answer     a tool that changes something and whose answer is worth reading: the box stays, showing it
//   now        fields given at once from the part as it stands: () => { field: value }
//   told       a preview's own line on what came of it, from the engine's JSON
//   lead       what its answer comes to, said before the rest: from the engine's JSON, [{ head, rest }]
//   alone      the lead is all that is shown; what more the engine answered is in the copy
//   offers     what the feature chosen gives the other fields to choose from, read off the engine: (call, what the form holds) => { lists, marks }
//   file       a file is chosen in the box and sent beside the scan first: { accept, field }
//   wall       under this field stands the wall read off the scan (wallread.js); sheet: beside the surface chosen, not of the whole scan
//   uses       the engine's tools an action stands for: without them it is left out, and they stand under it, not under "All tools"
//   choose     fields of which the engine takes but one, chosen by its word: { label, of: [{ key, label, without: the fields not for that one }] }
//   rows       the words of a field's rows, where there are always so many: { field: [word, …] }
//   off        fields that are not this use of the kind, hidden in a feature opened again too, where it is of this use
//   prepare    done on the part before what is made is added, one step with it: (what the form holds) => { said? } or { error } (thinends.js)
//   action     no tool of the engine's alone: 'cutaway' (the view's), 'dock' and 'shape' (the panels down the right, dockhead.js), 'sketch' (the sketch editor, sketch-edit.js), 'cut', 'align', 'measure' and 'wizard-…' (a form of its own in the box, sketch-cut.js, align.js, measure.js, wizards.js), 'select' and 'region' (regions.js, do says what), 'refer' (refer.js, a menu)
//   over       field: the one that holds points of the scan, which regions can be given for (overregions.js); instead: those it then stands for
//   draws      the sketch it makes begins empty and is opened in the editor

import { patternOn } from './repeatmaths.js'
import { mark, t } from '../i18n.js'
import { caliperSaid, dimensionSaid, partedSaid, referencesSaid, replacedSaid, roundsSaid, untrimmedSaid } from './answersaid.js'
import { NETWORK_LISTS, networkOffers } from './networkparts.js'
import { refitSaid } from './refitsaid.js'
import { session } from './session.js'
import { carryOn } from './thinends.js'

/** The ribbon's tabs in order; ribbon.js puts "All tools" after them. */
export const TABS = [
  { id: 'main', label: mark('Main') },
  { id: 'scan', label: mark('Scan') },
  { id: 'regions', label: mark('Regions') },
  { id: 'mesh', label: mark('Mesh') },
  { id: 'reference', label: mark('Reference') },
  { id: 'sketch', label: mark('Sketch') },
  { id: 'solid', label: mark('Solid') },
  { id: 'modify', label: mark('Modify') },
  { id: 'surface', label: mark('Surface') },
  { id: 'inspect', label: mark('Inspect') },
]

const ALIGN = mark('Align')
const READ = mark('Read')
const FIND = mark('Find')
const SELECT = mark('Select')
const SELECTED = mark('The selection')
const REGIONS = mark('Regions')
const REPAIR = mark('Repair')
const RESHAPE = mark('Even out')
const PARTED = mark('Edges and parts')
const FIT = mark('Fit to the scan')
const MAKE = mark('Make')
const NEW = mark('New sketches')
const CHANGE = mark('Change')
const CREATE = mark('Create')
const WIZARDS = mark('From regions')
const REPEAT = mark('Repeat')
const BRING_IN = mark('Bring in')
const EDGES = mark('Edges and walls')
const FACES = mark('Faces and bodies')
const FREE = mark('Free shapes')
const AGAINST = mark('Against the scan')
const BODY = mark('The body')
const FILE = mark('File')

/** What a fitted element's box never shows: what is fitted is the button itself, and marking is for the tools under All tools. */
const FIT_HIDE = ['kind', 'rim', 'mark']
const ROUND_HIDE = [...FIT_HIDE, 'extend']

const METHODS = {
  point: ['point-coords', 'point-centroid', 'point-midpoint', 'point-line-plane', 'point-center', 'point-three-planes', 'point-line-line', 'point-project', 'point-furthest'],
  line: ['line-two-points', 'line-axis', 'line-plane-plane', 'line-plane-point', 'line-project', 'line-parallel-point', 'line-turned-axis', 'line-pull-direction', 'line-coords'],
  plane: ['plane-offset', 'plane-three-points', 'plane-offset-point', 'plane-midplane', 'plane-mean', 'plane-line-point', 'plane-angle', 'plane-line-plane', 'plane-two-lines', 'plane-tangent-sphere', 'plane-tangent-cylinder', 'plane-furthest', 'plane-coords', 'plane-symmetry'],
  circle: ['circle-plane-cylinder', 'circle-plane-sphere', 'circle-coords'],
  cylinder: ['cylinder-coords'],
  cone: ['cone-coords'],
  sphere: ['sphere-coords'],
}
const MEASURES = ['dist-point-point', 'dist-point-axis', 'dist-point-plane', 'dist-axis-axis', 'dist-axis-plane', 'dist-plane-plane', 'angle-axis-axis', 'angle-axis-plane', 'angle-plane-plane', 'size-diameter', 'size-slot-length', 'size-slot-width', 'form-flatness', 'form-cylindricity', 'form-circularity', 'form-sphericity', 'orient-parallelism', 'orient-perpendicularity', 'orient-angularity', 'loc-coaxiality', 'loc-position', 'form-straightness', 'form-straightness-axis', 'runout-circular', 'runout-total']

/** The numbers of a construction as a plain list: they also go by name, which no box needs. */
const numbersInOrder = (schema) => ({ ...schema, properties: { ...schema.properties, params: { type: 'array', items: { type: 'number' }, description: schema.properties.params?.description } } })

/** A new sketch in this box: its plane and its name. What is in it is drawn. */
function planeOnly(schema) {
  const { name, plane } = schema.properties
  return { ...schema, names: undefined, required: ['plane'], properties: { plane, name } }
}

/** The number of a kind's that is read off the scan: the engine knows by itself only those fitted since the part was opened. */
const FITTED = { fillet: 'radius', chamfer: 'distance', draft: 'angleDeg', extrude: 'extent.to' }
/** What is fitted again where the box names no number: the one its feature has. */
function refitArgs(a) {
  const field = FITTED[session.state?.features?.find((f) => f.id === a.feature || f.name === a.feature)?.kind]
  return a.fields?.length || !field ? a : { ...a, fields: [field] }
}

/** An axis a hole's size can be read off: a round face, or a fitted element but a line. One into a flat face is given its size. */
const hasSize = ({ axis } = {}) => axis?.kind === 'face' || (axis?.kind === 'element' && session.state?.elements?.find((e) => e.id === axis.id || (axis.name && e.name === axis.name))?.kind !== 'line')
/** What is made of numbers alone, or of the scan. */
const FROM_NUMBERS = /-coords$|^(point-centroid|plane-symmetry)$/
const madeOfOthers = ({ method } = {}) => Boolean(method) && !FROM_NUMBERS.test(method)

/** The surface made last, of which there is as a rule but one: the one meant. */
const lastSurface = () => ({ sheet: session.state?.bodies?.findLast((b) => !b.solid)?.id })

/** The regions to fill, each by a point in it: on a scan with no open edge the engine's "all" takes the outside for one and may leave out the only region. */
const filledAt = (schema) => ({ ...schema, properties: { ...schema.properties, fill: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'A point on the scan, mm.' }, minItems: 1, description: 'A point inside each region the curves close.' } } })

/** An alignment takes what is modelled along, and a reference the scan lies on; one it was not laid on stays (align.js). */
const carried = (a) => ({ ...a, carry: Boolean(!session.state?.reference || session.state.reference.laid || session.state.features?.length) })

/** What a round is put on: the engine takes one of them. A whole face's round has its radius from the face's own width. */
const ROUNDED = {
  label: mark('What to round'),
  of: [
    { key: 'edges', label: mark('Edges') },
    { key: 'full', label: mark('A whole face'), without: ['radius', 'reach', 'chain', 'skipFailing'] },
    { key: 'between', label: mark('Between faces'), without: ['reach', 'chain', 'skipFailing'] },
  ],
}

/** Thin wall: whether its line's ends are carried on is this box's own question, and the engine's no field. */
const withCarry = (schema) => ({ ...schema, properties: { ...schema.properties, carry: { type: 'boolean', default: false, description: 'The line’s ends go on, in its sketch, as far as the part.' } } })
const withoutCarry = ({ carry: _, ...a }) => a
/** What a thin wall is called in the History, unless it is given a name: the engine's would be an extrude's. */
const wallName = () => {
  const taken = new Set((session.state?.features ?? []).map((f) => f.name))
  for (let n = 1; ; n++) if (!taken.has(t('Thin wall {n}', { n }))) return t('Thin wall {n}', { n })
}
/** Into the part where there is one; by itself where there is none. */
const thinNow = () => (session.state?.bodies?.length ? {} : { op: 'new', carry: false })

/**
 * The ribbon's tools. Those of Main come in the order of the work, so an entry's place here is its place there: from
 * the reference geometry to the check of the body.
 */
export const COMMANDS = [
  // ---- Scan
  { id: 'align', tab: 'scan', group: ALIGN, also: ['main'], mainGroup: ALIGN, label: mark('Align the scan'), icon: 'axes', action: 'align', tip: mark('Turns the scan by a flat face, a line and a zero point, and shows it as you pick.') },
  { id: 'align-on', tab: 'scan', group: ALIGN, label: mark('On a CAD part or scan'), icon: 'importStep', action: 'reference', tip: mark('Takes a STEP, or another scan, as a reference to model against, lays the scan on it by best fit, by pairs of points or by three of its faces, and compares the two.') },
  { id: 'align-references', tab: 'scan', group: ALIGN, label: mark('On reference points'), icon: 'refPoint', tool: 'align_references', hide: ['detail', 'carry'], args: carried, first: ['references'], answer: true, lead: referencesSaid, alone: true, tip: mark('Lays the scan on balls, circles or points whose places the drawing gives, each held the ways you name. What is modelled goes along.') },
  { id: 'align-frame', tab: 'scan', group: ALIGN, label: mark('Zero, Z and X by hand'), icon: 'axes', tool: 'align_frame', hide: ['detail', 'carry'], args: carried, first: ['origin', 'z', 'x'], oneOf: ['origin', 'z', 'x'], labels: { origin: mark('Zero point'), z: mark('Z direction'), x: mark('X direction') }, tip: mark('Turns the scan onto a coordinate system of your own, from fitted elements or typed numbers. What is modelled goes along.') },
  { id: 'scan-check', tab: 'scan', group: READ, label: mark('Check the scan'), icon: 'check', tool: 'scan_qa', tip: mark('What the scan will and will not give: its holes, its noise, how thick the part is.') },
  { id: 'mesh-inspect', tab: 'scan', group: READ, label: mark('Inspect the mesh'), icon: 'inspect', tool: 'mesh_inspect', tip: mark('Counts the scan’s triangles, loose pieces and holes.') },
  { id: 'mesh-faults', tab: 'scan', group: READ, label: mark('Find faults'), icon: 'faults', tool: 'mesh_doctor', tip: mark('Lists what is wrong with the scan as a surface, and where.') },
  { id: 'thickness', tab: 'scan', group: READ, label: mark('Thickness'), icon: 'thickness', tool: 'thickness_measure', answer: true, first: ['method', 'maxThickness'], tip: mark('Measures how thick the scanned walls are.') },
  { id: 'flat-regions', tab: 'scan', group: FIND, label: mark('Flat regions'), icon: 'flat', tool: 'scan_segment', hide: ['kind', 'mark', 'list'], first: ['limit', 'minArea'], tip: mark('Finds the scan’s flat faces, all at once.') },
  { id: 'curvature', tab: 'scan', group: FIND, label: mark('Curvature'), icon: 'curvature', tool: 'scan_curvature', hide: ['show'], places: { at: 1 }, first: ['at', 'quantity', 'radius'], tip: mark('Reads how the scan bends: over all of it, or at a point you pick.') },
  { id: 'outline', tab: 'scan', group: FIND, label: mark('Outline'), icon: 'outline', tool: 'scan_outline', first: ['axis', 'tolerance', 'loops'], tip: mark('Reads the scan’s outline as seen along an axis.') },
  { id: 'heights', tab: 'scan', group: FIND, label: mark('Height map'), icon: 'heights', tool: 'scan_heightmap', preset: { picture: true, grid: false }, first: ['axis', 'of', 'cell', 'levels', 'picture'], tip: mark('Maps how high the scan is, seen along an axis.') },
  { id: 'repeats', tab: 'scan', group: FIND, label: mark('Repeats round an axis'), icon: 'repeats', tool: 'scan_pattern', preset: { axis: 'Z' }, first: ['axis', 'maxCount'], goOn: patternOn, tip: mark('Counts what repeats round an axis: holes, blades, teeth.') },
  { id: 'scan-draft', tab: 'scan', group: FIND, label: mark('Draft of the walls'), icon: 'draft', tool: 'scan_draft', preset: { pull: [0, 0, 1] }, first: ['pull', 'nearDeg', 'patches'], labels: { pull: mark('Pull direction') }, tip: mark('Reads how far the walls lean from the way a mould opens.') },
  { id: 'gears', tab: 'scan', group: FIND, label: mark('Gears'), icon: 'gear', tool: 'scan_gear', preset: { axis: 'Z' }, first: ['axis', 'teeth'], tip: mark('Reads the gears that turn on an axis: teeth, module, angles.') },
  { id: 'thread-read', tab: 'scan', group: FIND, label: mark('Read a thread'), icon: 'thread', tool: 'reverse_thread_read', preset: { axis: { kind: 'element' } }, first: ['axis', 'standard'], needs: 'element', takes: ['cylinder'], tip: mark('Says whether a bore or a shaft of the scan is threaded, and which thread it is.') },
  { id: 'tube', tab: 'scan', group: FIND, label: mark('Tube centreline'), icon: 'tube', tool: 'reverse_scan_tube_trace', first: ['start', 'dir', 'both'], labels: { dir: mark('Along the tube') }, tip: mark('Follows a bent tube through the scan and reads its middle line.') },

  // ---- Regions: what is selected on the scan's triangles, and its faces (regions.js, regiontools.js)
  { id: 'select-flood', tab: 'regions', group: SELECT, also: ['mesh'], label: mark('Flood'), icon: 'flood', action: 'select', do: 'flood', tip: mark('A click selects the face it is on, up to its creases.') },
  { id: 'select-brush', tab: 'regions', group: SELECT, also: ['mesh'], label: mark('Brush'), icon: 'brush', action: 'select', do: 'brush', tip: mark('Selects what you paint over.') },
  { id: 'select-rect', tab: 'regions', group: SELECT, also: ['mesh'], label: mark('Rectangle'), icon: 'rectangle', action: 'select', do: 'rect', tip: mark('Selects what lies in a rectangle you drag.') },
  { id: 'select-lasso', tab: 'regions', group: SELECT, also: ['mesh'], label: mark('Lasso'), icon: 'lasso', action: 'select', do: 'lasso', tip: mark('Selects what lies in a line you draw.') },
  { id: 'select-polygon', tab: 'regions', group: SELECT, also: ['mesh'], label: mark('Polygon'), icon: 'polygon', action: 'select', do: 'polygon', tip: mark('Selects what lies between corners you click.') },
  { id: 'select-piece', tab: 'regions', group: SELECT, also: ['mesh'], label: mark('Piece'), icon: 'piece', action: 'select', do: 'piece', tip: mark('Selects all that hangs together with the triangle you click.') },
  { id: 'select-grow', tab: 'regions', group: SELECTED, also: ['mesh'], label: mark('Grow'), icon: 'grow', action: 'region', do: 'grow', tip: mark('The selection a ring of triangles larger.') },
  { id: 'select-shrink', tab: 'regions', group: SELECTED, also: ['mesh'], label: mark('Shrink'), icon: 'shrink', action: 'region', do: 'shrink', tip: mark('The selection a ring of triangles smaller.') },
  { id: 'select-invert', tab: 'regions', group: SELECTED, also: ['mesh'], label: mark('Invert'), icon: 'invert', action: 'region', do: 'invert', tip: mark('Selects what is not selected, and the other way round.') },
  { id: 'select-none', tab: 'regions', group: SELECTED, also: ['mesh'], label: mark('Clear'), icon: 'close', action: 'region', do: 'none', tip: mark('Nothing selected.') },
  { id: 'region-new', tab: 'regions', group: REGIONS, label: mark('New region'), icon: 'regionNew', action: 'region', do: 'new', tip: mark('The selection, as a region of its own.') },
  { id: 'region-add', tab: 'regions', group: REGIONS, label: mark('Add to it'), icon: 'regionAdd', action: 'region', do: 'add', tip: mark('The selection goes to the region picked.') },
  { id: 'region-take', tab: 'regions', group: REGIONS, label: mark('Take from it'), icon: 'regionTake', action: 'region', do: 'take', tip: mark('The selection is taken out of the region picked.') },
  { id: 'region-split', tab: 'regions', group: REGIONS, label: mark('Split'), icon: 'regionSplit', action: 'region', do: 'split', tip: mark('What is selected of the region picked becomes a region of its own. With nothing selected, draw a line across it.') },
  { id: 'region-merge', tab: 'regions', group: REGIONS, label: mark('Merge'), icon: 'regionMerge', action: 'region', do: 'merge', tip: mark('The regions picked, with Shift held, made one.') },
  { id: 'region-larger', tab: 'regions', group: REGIONS, label: mark('Larger'), icon: 'grow', action: 'region', do: 'larger', tip: mark('The region picked a ring of triangles larger.') },
  { id: 'region-smaller', tab: 'regions', group: REGIONS, label: mark('Smaller'), icon: 'shrink', action: 'region', do: 'smaller', tip: mark('The region picked a ring of triangles smaller.') },
  { id: 'region-kind', tab: 'regions', group: REGIONS, label: mark('Set its kind'), icon: 'region', action: 'region', do: 'kind', tip: mark('Says what the region picked is, where the app took it for something else.') },
  { id: 'region-delete', tab: 'regions', group: REGIONS, label: mark('Delete region'), icon: 'delete', action: 'region', do: 'delete', tip: mark('Its triangles belong to no region.') },

  // ---- Mesh: the scan's triangles edited (meshform.js, src/studiomesh.js); what is selected with the Regions tab's tools
  { id: 'mesh-fill', tab: 'mesh', group: REPAIR, label: mark('Fill holes'), icon: 'meshFill', action: 'mesh-fill', uses: ['mesh_fill_holes', 'mesh_fill_holes_preview'], tip: mark('Closes the holes of the scan up to a size, or the one you click.') },
  { id: 'mesh-repair', tab: 'mesh', group: REPAIR, label: mark('Repair'), icon: 'faults', action: 'mesh-repair', uses: ['mesh_repair'], tip: mark('Mends what is wrong with the triangles themselves: more than two on an edge, doubled, without a size, or facing the wrong way. The shape stays.') },
  { id: 'mesh-islands', tab: 'mesh', group: REPAIR, label: mark('Remove islands'), icon: 'islands', action: 'mesh-islands', uses: ['mesh_remove_islands'], tip: mark('Takes away the loose pieces up to a size.') },
  { id: 'mesh-flip', tab: 'mesh', group: REPAIR, label: mark('Flip'), icon: 'flip', action: 'mesh-flip', uses: ['mesh_flip_normals'], tip: mark('Turns the triangles over, where the scan is inside out: the selection, or all of them.') },
  { id: 'mesh-delete', tab: 'mesh', group: REPAIR, label: mark('Delete'), icon: 'delete', action: 'mesh-delete', uses: ['mesh_delete_marked'], tip: mark('Deletes the triangles selected on the scan and leaves the place open.') },
  { id: 'mesh-smooth', tab: 'mesh', group: RESHAPE, label: mark('Smooth'), icon: 'smooth', action: 'mesh-smooth', uses: ['mesh_smooth'], tip: mark('Takes bumps up to a size out of the selection, or of the whole scan; no point moves further than you say.') },
  { id: 'mesh-brush', tab: 'mesh', group: RESHAPE, label: mark('Smooth brush'), icon: 'smoothBrush', action: 'mesh-brush', uses: ['mesh_smooth'], tip: mark('Smooths the scan where you paint, each stroke as you let go.') },
  { id: 'mesh-defeature', tab: 'mesh', group: RESHAPE, label: mark('Take a feature off'), icon: 'defeature', action: 'mesh-defeature', uses: ['mesh_defeature'], tip: mark('Takes off the boss, dent or lettering selected on the scan and carries the surface round it across.') },
  { id: 'mesh-remesh', tab: 'mesh', group: RESHAPE, label: mark('Remesh evenly'), icon: 'remesh', action: 'mesh-remesh', uses: ['mesh_remesh'], tip: mark('Lays triangles of one size over the same surface, its edges kept.') },
  { id: 'mesh-reduce', tab: 'mesh', group: RESHAPE, label: mark('Reduce'), icon: 'reduce', action: 'mesh-reduce', uses: ['mesh_reduce', 'mesh_apply_reduced'], tip: mark('Fewer triangles, within a distance of the scan as it is.') },
  { id: 'mesh-sharpen', tab: 'mesh', group: PARTED, label: mark('Sharpen'), icon: 'sharpen', action: 'mesh-sharpen', uses: ['mesh_sharpen'], tip: mark('Makes the edge between two faces sharp, where the scanner rounded it over.') },
  { id: 'mesh-rim', tab: 'mesh', group: PARTED, label: mark('Open edge'), icon: 'rim', action: 'mesh-rim', uses: ['mesh_edit_rim'], tip: mark('Puts an open edge of the scan right: smooth, a circle, straight between two places, or carried on further.') },
  { id: 'mesh-cut', tab: 'mesh', group: PARTED, label: mark('Cut'), icon: 'cutMesh', action: 'mesh-cut', uses: ['mesh_cut'], tip: mark('Cuts the scan at a plane and takes one side away, closed flat or open.') },
  { id: 'mesh-split', tab: 'mesh', group: PARTED, label: mark('Part the mesh'), icon: 'splitMesh', action: 'mesh-split', uses: ['mesh_split'], tip: mark('Parts the scan at a plane or along a line you click on it, all pieces kept or one.') },

  // ---- Reference
  { id: 'fit-plane', tab: 'reference', group: FIT, also: ['main'], mainGroup: mark('Reference'), label: mark('Fit a plane'), icon: 'refPlane', tool: 'element_fit', preset: { kind: 'plane' }, hide: [...FIT_HIDE, 'side', 'radius', 'axis', 'knownDiameter', 'assumed'], places: { at: 1 }, need: ['at'], labels: { at: mark('On the scan') }, first: ['at'], again: true, start: true, tip: mark('Click a flat place on the scan: a plane is fitted to it.') },
  { id: 'fit-cylinder', tab: 'reference', group: FIT, also: ['main'], mainGroup: mark('Reference'), label: mark('Fit a cylinder'), icon: 'refCylinder', tool: 'element_fit', preset: { kind: 'cylinder' }, hide: FIT_HIDE, places: { at: 1 }, need: ['at'], labels: { at: mark('On the scan'), assumed: mark('Design diameter') }, first: ['at', 'side', 'assumed'], again: true, start: true, tip: mark('Click inside a bore or on a shaft of the scan: a cylinder is fitted to it.') },
  { id: 'fit-cone', tab: 'reference', group: FIT, label: mark('Fit a cone'), icon: 'refCone', tool: 'element_fit', preset: { kind: 'cone' }, hide: [...ROUND_HIDE, 'knownDiameter', 'assumed'], places: { at: 1 }, need: ['at'], labels: { at: mark('On the scan') }, first: ['at', 'side'], again: true, start: true, tip: mark('Click a tapered round face of the scan: a cone is fitted to it.') },
  { id: 'fit-sphere', tab: 'reference', group: FIT, label: mark('Fit a sphere'), icon: 'refSphere', tool: 'element_fit', preset: { kind: 'sphere' }, hide: [...ROUND_HIDE, 'axis', 'orient'], places: { at: 1 }, need: ['at'], labels: { at: mark('On the scan'), assumed: mark('Design diameter') }, first: ['at', 'side', 'assumed'], again: true, start: true, tip: mark('Click a ball or a round hollow of the scan: a sphere is fitted to it.') },
  { id: 'fit-slot', tab: 'reference', group: FIT, label: mark('Fit a slot'), icon: 'refSlot', tool: 'element_fit', preset: { kind: 'slot' }, hide: [...ROUND_HIDE, 'knownDiameter', 'assumed'], places: { at: 1 }, need: ['at'], labels: { at: mark('On its wall'), axis: mark('Its depth, roughly') }, first: ['at', 'side'], again: true, start: true, tip: mark('Click the wall of a slot with round ends, or of a key that shape: its length, width and middle are read.') },
  { id: 'as-meant', tab: 'reference', group: FIT, label: mark('Fit as meant'), icon: 'asMeant', action: 'as-meant', tip: mark('Pick faces of the scan: the round and standard numbers near theirs, and what they keep together, such as one size or a bolt circle, are offered and made exact.') },
  { id: 'fit-circle', tab: 'reference', group: FIT, label: mark('Fit a circle'), icon: 'refCircle', tool: 'element_fit', preset: { kind: 'circle' }, hide: [...ROUND_HIDE, 'side', 'radius', 'axis', 'within', 'knownDiameter'], places: { at: 3 }, need: ['at'], labels: { at: mark('Points on the scan'), assumed: mark('Design diameter') }, first: ['at', 'assumed'], again: true, start: true, tip: mark('Click three places or more round an edge of the scan: a circle goes through them.') },
  { id: 'line', tab: 'reference', group: FIT, label: mark('Line'), icon: 'refLine', tool: 'element_construct', preset: { kind: 'line', method: 'line-two-points' }, hide: ['kind', 'seed', 'vertices', 'assumed'], enums: { method: METHODS.line }, reshape: numbersInOrder, oneOf: ['refs'], oneOfWhen: madeOfOthers, labels: { refs: mark('Made from'), params: mark('Numbers') }, first: ['method', 'refs', 'params'], again: true, tip: mark('Makes a line from what is fitted already: through two points, an axis, where two planes meet.') },
  { id: 'fit-point', tab: 'reference', group: FIT, label: mark('Point'), icon: 'refPoint', tool: 'element_fit', preset: { kind: 'point' }, hide: [...ROUND_HIDE, 'side', 'radius', 'axis', 'within', 'sigma', 'knownDiameter', 'assumed', 'orient'], places: { at: 1 }, need: ['at'], labels: { at: mark('On the scan') }, first: ['at'], again: true, start: true, tip: mark('Click a place on the scan: a point is kept there.') },
  { id: 'fit-patch', tab: 'reference', group: FIT, label: mark('Curved patch'), icon: 'patch', tool: 'scan_fit_surface', over: { field: 'vertices', instead: ['box', 'normal'] }, hide: ['vertices'], need: ['box'], first: ['box', 'normal', 'model'], tip: mark('Measures a sloped or curved part of the scan as a surface, inside a box.') },
  { id: 'refer-plane', tab: 'reference', group: MAKE, label: mark('Plane by…'), icon: 'refPlane', action: 'refer', do: 'plane', tip: mark('The ways to make a plane, each with what it takes: offset, midway, square, touching, drawn across the view.') },
  { id: 'refer-line', tab: 'reference', group: MAKE, label: mark('Line by…'), icon: 'refLine', action: 'refer', do: 'line', tip: mark('The ways to make a line: the axis a region is turned about, the way one is pulled, where planes meet.') },
  { id: 'refer-point', tab: 'reference', group: MAKE, label: mark('Point by…'), icon: 'refPoint', action: 'refer', do: 'point', tip: mark('The ways to make a point: a middle, where things meet, the scan’s furthest.') },
  { id: 'round-numbers', tab: 'reference', group: MAKE, label: mark('Round by numbers'), icon: 'refCylinder', action: 'round', tip: mark('A cylinder, a cone or a ball of sizes you type, drawn as you do. Pick a fitted one or a round region first, and its own numbers are there to be made even.') },
  { id: 'construct', tab: 'reference', group: MAKE, label: mark('Construct'), icon: 'construct', tool: 'element_construct', hide: ['kind', 'vertices'], enums: { method: Object.values(METHODS).flat() }, preset: { method: 'plane-offset' }, reshape: (s) => numbersInOrder({ ...s, required: ['method'] }), args: (a) => ({ ...a, kind: String(a.method ?? '').split('-')[0] }), oneOf: ['refs'], oneOfWhen: madeOfOthers, labels: { refs: mark('Made from'), params: mark('Numbers') }, first: ['method', 'refs', 'params', 'name'], again: true, needs: 'element', tip: mark('Makes a plane, a line, a point or a round shape from others and from numbers.') },
  { id: 'curve', tab: 'reference', group: MAKE, label: mark('Curve'), icon: 'curve', action: 'curve', tip: mark('A line in 3D read off the scan: places clicked, a sharp edge, a rim, where two faces meet, a tube’s middle. It leads a sweep, a loft, a pattern or a cut; it is no body and is not in the STEP.') },
  { id: 'system', tab: 'reference', group: MAKE, label: mark('Coordinate system'), icon: 'axes', tool: 'align_system_add', first: ['name', 'origin', 'z', 'x'], labels: { origin: mark('Zero point'), z: mark('Z direction'), x: mark('X direction') }, tip: mark('Names a set of axes beside the part’s own and moves nothing: a sketch can stand on them, and a STEP be written in them. With a name alone it keeps the axes the part has now.') },
  { id: 'dimension', tab: 'reference', group: MAKE, label: mark('Dimension'), icon: 'dimension', tool: 'dimension_add', enums: { type: MEASURES }, labels: { refs: mark('Between'), position: mark('True position') }, first: ['refs', 'type'], oneOf: ['position'], oneOfWhen: ({ type } = {}) => type === 'loc-position', again: true, answer: true, lead: dimensionSaid, alone: true, needs: 'element', tip: mark('Measures between fitted elements, the size of one, or a tolerance: its form, its position or its run-out.') },
  { id: 'caliper', tab: 'reference', group: MAKE, label: mark('Caliper'), icon: 'caliper', tool: 'dimension_caliper', places: { at: 1, opposite: 1 }, labels: { at: mark('First jaw'), opposite: mark('Second jaw'), mode: mark('Jaws'), direction: mark('Square to'), width: mark('Jaw width') }, first: ['at', 'mode', 'direction', 'opposite'], again: true, start: true, answer: true, lead: caliperSaid, alone: true, tip: mark('Reads a width at one spot of the scan as a hand caliper does, over a wall or across a gap. Nothing has to be fitted.') },

  // ---- Sketch
  { id: 'sketch-from-cut', tab: 'sketch', group: NEW, also: ['main'], mainGroup: mark('Sketch'), label: mark('Sketch from the scan’s cut'), icon: 'sketchFromCut', action: 'cut', tip: mark('Cuts the scan at a plane and makes a sketch of the outline.') },
  { id: 'sketch-new', tab: 'sketch', group: NEW, also: ['main'], mainGroup: mark('Sketch'), label: mark('New sketch'), icon: 'sketchNew', kind: 'sketch', preset: { plane: 'XY' }, reshape: planeOnly, draws: true, first: ['plane', 'name'], needs: 'face', takes: ['plane'], tip: mark('A new sketch on a plane or a flat face, opened to draw in.') },
  { id: 'slices', tab: 'sketch', group: NEW, label: mark('Slices at several heights'), icon: 'slices', tool: 'reverse_section_stack', preset: { plane: 'XY' }, first: ['plane', 'offsets', 'axis'], labels: { offsets: mark('Heights') }, tip: mark('Cuts the scan at several heights and sets the cuts side by side.') },
  { id: 'sketch-edit', tab: 'sketch', group: CHANGE, label: mark('Edit the sketch'), icon: 'sketchEdit', action: 'sketch', needs: 'sketch', tip: mark('Opens a sketch to draw in it and to change its sizes.') },
  { id: 'sketch-refit', tab: 'sketch', group: CHANGE, label: mark('Fit the sketch again'), icon: 'refit', action: 'sketch-refit', needs: 'sketch', tip: mark('Traces a sketch to the scan’s cut anew, as after the scan’s mesh was edited there; what is built on it follows.') },
  { id: 'candidates', tab: 'sketch', group: CHANGE, label: mark('Suggest relations'), icon: 'candidates', tool: 'reverse_sketch_candidates', needs: 'sketch', tip: mark('Reads which lines of a sketch are nearly level, parallel, equal and so on.') },

  // ---- Solid
  { id: 'extrude', tab: 'solid', group: CREATE, also: ['main'], mainGroup: mark('Solid'), label: mark('Extrude'), icon: 'extrude', kind: 'extrude', preset: { extent: { kind: 'distance', from: 0 } }, oneOf: ['sketchId', 'face'], hide: ['thin'], off: ['thin'], first: ['sketchId', 'extent', 'op'], labels: { face: mark('Or a flat face') }, needs: 'sketch', tip: mark('Pulls a sketch into a solid, or cuts it out of one.') },
  { id: 'revolve', tab: 'solid', group: CREATE, also: ['main'], mainGroup: mark('Solid'), label: mark('Revolve'), icon: 'revolve', kind: 'revolve', first: ['sketchId', 'axis', 'angleDeg', 'op'], needs: 'sketch', tip: mark('Turns a sketch about an axis into a solid, or cuts it out of one.') },
  { id: 'thin-wall', tab: 'solid', group: CREATE, label: mark('Thin wall'), icon: 'thinWall', kind: 'extrude', preset: { extent: { kind: 'distance', from: 0 }, thin: { thickness: 2, side: 'both' }, carry: true }, now: thinNow, need: ['sketchId', 'thin'], hide: ['regions', 'face'], off: ['regions', 'face'], reshape: withCarry, args: (a) => ({ name: wallName(), ...withoutCarry(a) }), prepare: carryOn, first: ['sketchId', 'thin', 'extent', 'draftDeg', 'carry', 'op'], labels: { sketchId: mark('Sketch'), thin: mark('The wall'), carry: mark('Carry its ends on to the part') }, needs: 'sketch', tip: mark('Pulls the lines of a sketch into a wall that follows them: so thick, a distance or until it meets the part, with draft, its ends carried on to the part.') },
  { id: 'rib', tab: 'solid', group: CREATE, label: mark('Rib'), icon: 'rib', kind: 'rib', preset: { side: 'both' }, first: ['sketchId', 'thickness', 'side', 'draftDeg', 'body'], labels: { sketchId: mark('Sketch'), draftDeg: mark('Draft'), reverse: mark('Fill to the line’s right, as drawn') }, needs: 'sketch', tip: mark('Fills an open line of a sketch in the sketch’s own plane as far as the part: a rib or a gusset between its walls. Draw the line across, where the rib’s top is.') },
  { id: 'sweep', tab: 'solid', group: CREATE, label: mark('Sweep'), icon: 'sweep', kind: 'sweep', oneOf: ['path', 'route'], first: ['profile', 'path', 'sections', 'guides', 'stand', 'twistDeg', 'op'], lists: { path: 'paths', 'guides.*': 'paths' }, labels: { profile: mark('Section'), route: mark('Or a path by points'), sections: mark('Further sections'), stretch: mark('Between two guides'), stand: mark('How it stands'), twistDeg: mark('Twist') }, tip: mark('Runs a sketch along a path: a bent bar, a handle, a rim. The path is a curve read off the scan, or a second sketch, from the first one’s middle and square to it.') },
  { id: 'loft', tab: 'solid', group: CREATE, label: mark('Loft'), icon: 'loft', kind: 'loft', hide: ['sections', 'fit', 'inner'], need: ['sketches'], first: ['sketches', 'guides', 'start', 'end', 'closed', 'ruled', 'op'], lists: { 'guides.*': 'paths' }, labels: { stretch: mark('Between two guides'), start: mark('At the first'), end: mark('At the last'), closed: mark('Round, the last to the first') }, tip: mark('Joins two sketches or more into one solid, straight or smooth, led by a curve or two beside them where you give any.') },
  { id: 'hole', tab: 'solid', group: CREATE, also: ['main'], mainGroup: mark('Solid'), label: mark('Hole'), icon: 'hole', kind: 'hole', preset: { axis: { kind: 'point' } }, oneOf: ['radius', 'insert'], oneOfWhen: (held) => !hasSize(held), first: ['axis', 'radius', 'depth', 'insert'], labels: { axis: mark('Where') }, again: true, needs: 'face', takes: ['plane', 'cylinder'], tip: mark('Drills a hole into a flat face, down a bore or along an axis.') },
  { id: 'screw-hole', tab: 'solid', group: CREATE, label: mark('Screw hole'), icon: 'screwHole', action: 'screw-hole', needs: 'face', takes: ['plane'], tip: mark('A hole by the screw it takes: plain, counterbored, countersunk or tapped. Click where it goes, or have the scan’s own holes read, head and all.') },
  { id: 'thread', tab: 'solid', group: CREATE, label: mark('Thread'), icon: 'thread', kind: 'thread', first: ['face', 'standard', 'size', 'length'], needs: 'face', takes: ['cylinder'], tip: mark('Cuts a screw thread on a round face: a shaft’s or a bore’s.') },
  { id: 'wizard-all', tab: 'solid', group: WIZARDS, label: mark('Every region'), icon: 'wizardAll', action: 'wizard-all', tip: mark('Goes over every region of the scan with the wizards below and keeps each feature the part fits the scan better by. Lists the regions the part does not go over.') },
  { id: 'wizard-extrude', tab: 'solid', group: WIZARDS, label: mark('Extrude from regions'), icon: 'wizardExtrude', action: 'wizard-extrude', tip: mark('Pick walls or a flat top on the scan: the plane, the outline, the height and the lean are found.') },
  { id: 'wizard-revolve', tab: 'solid', group: WIZARDS, label: mark('Revolve from regions'), icon: 'wizardRevolve', action: 'wizard-revolve', tip: mark('Pick turned faces on the scan: the axis and the half outline are found.') },
  { id: 'wizard-pipe', tab: 'solid', group: WIZARDS, label: mark('Pipe'), icon: 'tube', action: 'wizard-pipe', tip: mark('Click a tube on the scan: its middle line, its bends and its size are found.') },
  { id: 'wizard-loft', tab: 'solid', group: WIZARDS, label: mark('Loft through cuts'), icon: 'wizardLoft', action: 'wizard-loft', tip: mark('Cuts the scan at stations along an axis, fits each into the same pieces, and joins them.') },
  { id: 'wizard-primitive', tab: 'solid', group: WIZARDS, label: mark('Simple solid'), icon: 'wizardPrimitive', action: 'wizard-primitive', tip: mark('Pick a round, coned, ball or ring face, or a flat one of a box: the solid itself, sized and placed.') },
  { id: 'gear', tab: 'solid', group: CREATE, label: mark('Gear'), icon: 'gear', kind: 'gear', first: ['teeth', 'module', 'tipDiameter', 'rootDiameter', 'from', 'to', 'bore', 'op'], tip: mark('Makes a gear from its teeth, module and diameters.') },
  { id: 'sheet', tab: 'solid', group: CREATE, label: mark('Sheet'), icon: 'sheet', kind: 'sheet', first: ['sketchId', 'from', 'to'], tip: mark('Pulls a sketch’s lines into a surface, to split a body with.') },
  { id: 'pattern', tab: 'solid', group: REPEAT, also: ['main'], mainGroup: mark('Solid'), label: mark('Pattern'), icon: 'pattern', kind: 'pattern', preset: { mode: 'circular' }, hide: ['features'], first: ['body', 'mode', 'axis', 'path', 'count', 'step'], lists: { path: 'paths' }, labels: { step: mark('Angle or spacing'), path: mark('Along'), turn: mark('Turn with it') }, tip: mark('Copies a body round an axis, along one, or along a curve or a sketch’s line.') },
  { id: 'repeat-features', tab: 'solid', group: REPEAT, label: mark('Pattern of features'), icon: 'repeatFeature', action: 'repeat', tip: mark('A hole, a pocket or a boss, with what is made on it, repeated round an axis, in a row, a grid or along a curve. Click a copy to leave it out; one the scan does not show is red.') },
  { id: 'variants', tab: 'solid', group: REPEAT, label: mark('Variants'), icon: 'variants', action: 'variants', tip: mark('The part in several sizes: its parameters as a table, a column for each variant, and a file of each under its name. The part itself stays as it is.') },
  { id: 'copy-features', tab: 'solid', group: REPEAT, label: mark('Copy to a face'), icon: 'copyFeature', action: 'copy', tip: mark('A feature with its sketch and what is made on it, copied to another flat face: the copies are edited apart.') },
  { id: 'mirror', tab: 'solid', group: REPEAT, also: ['main'], mainGroup: mark('Solid'), label: mark('Mirror'), icon: 'mirror', kind: 'mirror', preset: { plane: 'YZ' }, first: ['body', 'plane', 'join'], tip: mark('Mirrors a body across a plane.') },
  { id: 'import-step', tab: 'solid', group: BRING_IN, label: mark('Import a STEP'), icon: 'importStep', tool: 'reverse_import_step', hide: ['path', 'detail'], file: { accept: '.step,.stp', field: 'path' }, tip: mark('Brings a STEP file in as bodies of their own, beside the part.') },
  { id: 'refit-body', tab: 'solid', group: BRING_IN, label: mark('Move onto the scan'), icon: 'refitBody', action: 'refit-body', tip: mark('A body brought in from a STEP has its faces moved, turned and resized until they lie on the scan. A row for each face says how far it went, and which ones the scan does not have.') },

  // ---- Modify
  { id: 'round', tab: 'modify', group: EDGES, also: ['main'], mainGroup: mark('Modify'), label: mark('Round'), icon: 'fillet', kind: 'fillet', need: ['radius'], choose: ROUNDED, rows: { between: [mark('These faces'), mark('And these')] }, labels: { full: mark('Faces to round whole'), between: mark('Where they meet') }, first: ['body', 'edges', 'full', 'between', 'radius', 'chain'], needs: 'edge', again: true, tip: mark('Rounds edges at a radius; a wall’s whole top from side to side; or wherever two sets of faces meet.') },
  { id: 'chamfer', tab: 'modify', group: EDGES, also: ['main'], mainGroup: mark('Modify'), label: mark('Chamfer'), icon: 'chamfer', kind: 'chamfer', first: ['body', 'edges', 'distance', 'chain'], needs: 'edge', again: true, tip: mark('Bevels edges.') },
  { id: 'shell', tab: 'modify', group: EDGES, label: mark('Shell'), icon: 'shell', kind: 'shell', first: ['body', 'faces', 'thickness', 'walls'], labels: { faces: mark('Faces left open'), walls: mark('Walls of their own'), 'walls.*.faces': mark('Faces of this wall') }, tip: mark('Hollows a body to a wall, open at the faces you pick. Faces can have a wall of their own, thicker or thinner than the rest.') },
  { id: 'draft', tab: 'modify', group: EDGES, label: mark('Draft angle'), icon: 'draft', kind: 'draft', preset: { neutral: 'XY' }, first: ['body', 'faces', 'neutral', 'angleDeg'], tip: mark('Tilts faces by a draft angle, as a mould needs.') },
  { id: 'thicken', tab: 'modify', group: EDGES, label: mark('Thicken'), icon: 'thicken', kind: 'thicken', first: ['sheet', 'thickness', 'side', 'op'], labels: { sheet: mark('Surface to thicken') }, wall: { field: 'thickness', sheet: true }, tip: mark('Makes a surface into a wall. It needs a surface: Surface fits one to the scan, Sheet pulls one from a sketch.') },
  { id: 'offset-body', tab: 'modify', group: EDGES, label: mark('Offset the body'), icon: 'offsetBody', kind: 'offsetBody', first: ['body', 'distance', 'keep'], tip: mark('Grows a body all round, or shrinks it. A surface is laid again so far beside itself.') },
  { id: 'move-face', tab: 'modify', group: FACES, label: mark('Move a face'), icon: 'moveFace', kind: 'moveFace', first: ['body', 'faces', 'offset'], needs: 'face', tip: mark('Moves faces out or in; a round one gets a larger or smaller radius.') },
  { id: 'delete-face', tab: 'modify', group: FACES, label: mark('Delete a face'), icon: 'deleteFace', kind: 'deleteFace', first: ['body', 'faces', 'whole'], needs: 'face', tip: mark('Takes faces away and closes the gap: a round, a hole, a boss.') },
  { id: 'replace-face', tab: 'modify', group: FACES, label: mark('Replace a face'), icon: 'replaceFace', kind: 'replaceFace', first: ['body', 'faces', 'sheet', 'keep'], labels: { faces: mark('Face, and its rounds'), sheet: mark('By the surface'), keep: mark('Keep the surface too') }, lists: { sheet: 'surfaces' }, now: lastSurface, told: replacedSaid, needs: 'face', tip: mark('Makes a face the surface fitted to the scan there: a flat roof becomes the dome it is. The faces round it are carried on, or cut back, to meet it. Fit a surface makes one.') },
  { id: 'split-face', tab: 'modify', group: FACES, label: mark('Split a face'), icon: 'splitFace', kind: 'splitFace', oneOf: ['sketchId', 'sheet', 'plane'], first: ['body', 'faces', 'sketchId', 'sheet', 'plane'], labels: { sketchId: mark('Along a sketch'), sheet: mark('Or along a surface or a curve'), plane: mark('Or along a plane') }, lists: { sheet: 'sheets' }, told: partedSaid, needs: 'face', tip: mark('Parts a face along a line across it or closed on it, so that one half is picked, moved or given draft alone. The body stays as it is.') },
  { id: 'move-body', tab: 'modify', group: FACES, label: mark('Move the body'), icon: 'moveBody', kind: 'moveBody', oneOf: ['translate', 'rotate', 'copy'], first: ['bodies', 'translate', 'rotate', 'copy'], needs: 'body', tip: mark('Moves and turns bodies, or copies of them.') },
  { id: 'boolean', tab: 'modify', group: FACES, label: mark('Combine bodies'), icon: 'boolean', kind: 'boolean', preset: { op: 'join' }, first: ['op', 'body', 'tool', 'keep'], labels: { tool: mark('With the body') }, tip: mark('Joins bodies, cuts one out of another, or keeps what they share.') },
  { id: 'split', tab: 'modify', group: FACES, label: mark('Split'), icon: 'split', kind: 'split', first: ['body', 'tools', 'keep'], lists: { 'tools.*': 'cutters' }, tip: mark('Splits a body with a surface (Sheet makes one) or another body, and a surface along a curve on it too. Keep says which pieces stay: usually all that lie on the scan.') },
  { id: 'cut-plane', tab: 'modify', group: FACES, label: mark('Cut by a plane'), icon: 'cutPlane', kind: 'cutPlane', preset: { plane: 'XY' }, first: ['body', 'plane', 'keep'], tip: mark('Cuts a body off at a plane.') },
  { id: 'trim', tab: 'modify', group: FACES, label: mark('Trim'), icon: 'trim', kind: 'trim', first: ['tools', 'tolerance', 'take'], preset: { take: true }, labels: { take: mark('Take the surfaces into it') }, tip: mark('Closes surfaces and fitted elements into one solid: enough of them to shut it on every side.') },

  // ---- Surface
  { id: 'freeform', tab: 'surface', group: FREE, label: mark('Freeform body'), icon: 'freeform', tool: 'reverse_freeform_body', hide: ['detail'], first: ['at', 'planes', 'tolerance'], labels: { at: mark('On the scan'), planes: mark('Where it ends') }, answer: true, tip: mark('Fits a solid to a part of the scan no sketch describes. Say where it ends: a plane at its foot, its direction into it.') },
  { id: 'network-auto', tab: 'surface', group: FREE, label: mark('Automatic surface'), icon: 'network', action: 'auto', tip: mark('Covers the whole scan with smooth patches, by the part’s edges or evenly over a freeform shape. It takes minutes, said before it starts.') },
  { id: 'network-sketch', tab: 'surface', group: FREE, label: mark('Draw a patch network'), icon: 'network', action: 'network', tip: mark('Smooth patches between curves you click along the scan; each region they close is filled at once.') },
  { id: 'network-draw', tab: 'surface', group: FREE, label: mark('Patch network by numbers'), icon: 'network', tool: 'reverse_network_create', hide: ['detail', 'curves.*.along', 'curves.*.side'], reshape: filledAt, need: ['fill'], first: ['curves', 'fill'], labels: { fill: mark('Fill the regions at') }, answer: true, tip: mark('Smooth patches between curves you place on the scan.') },
  { id: 'network-edit', tab: 'surface', group: FREE, label: mark('Edit a patch network'), icon: 'rename', tool: 'reverse_network_edit', hide: ['detail', 'set.*.along', 'set.*.side', 'add.*.along', 'add.*.side'], first: ['feature', 'move', 'add', 'remove'], lists: NETWORK_LISTS, labels: { feature: mark('Patch network'), 'move.*.node': mark('Point'), 'remove.nodes': mark('Points') }, offers: networkOffers, answer: true, tip: mark('Moves, adds or removes a patch network’s curves and the points they meet at. Choose the network, and its points are numbered in the view.') },
  { id: 'surface', tab: 'surface', group: FREE, label: mark('Fit a surface'), icon: 'surface', action: 'patch', tip: mark('A smooth surface through regions of the scan: its net follows two sliders, with how far it lies off said as they move.') },
  { id: 'surface-box', tab: 'surface', group: FREE, label: mark('Surface in a box'), icon: 'surface', kind: 'surface', over: { field: 'region' }, preset: { region: { box: {} } }, hide: ['constrain'], first: ['region', 'shape', 'fit'], tip: mark('Fits a surface through the scan inside a box, with every setting the engine has.') },
  { id: 'extend', tab: 'surface', group: FREE, label: mark('Extend'), icon: 'extend', kind: 'extend', first: ['body', 'edges', 'distance', 'way'], labels: { body: mark('Surface to carry on') }, needs: 'edge', tip: mark('Carries a surface on past its open edges, so that it meets the next one: split each by the other, then combine them.') },
  { id: 'untrim', tab: 'surface', group: FREE, label: mark('Untrim a face'), icon: 'untrim', kind: 'untrim', first: ['body', 'faces', 'edges', 'by'], labels: { faces: mark('The face'), edges: mark('Only past these edges'), by: mark('Past the face by') }, told: untrimmedSaid, needs: 'face', tip: mark('A face as a surface of its own beside the body, whole: its holes closed and its sides carried on. To split, sew or replace a face with.') },
  { id: 'close-surfaces', tab: 'surface', group: FREE, label: mark('Cut and sew'), icon: 'cutSew', action: 'close', tip: mark('Surfaces carried on until they cross, each cut by the others and the pieces you choose kept, then sewn: a solid where no edge stays open.') },
  { id: 'fill-opening', tab: 'surface', group: FREE, label: mark('Fill an opening'), icon: 'fillOpening', action: 'fill', tip: mark('Closes a surface’s opening with a patch, laid on the scan there or drawn from its edges alone, touching the faces round it or tangent to them.') },
  { id: 'cut-side', tab: 'surface', group: FREE, label: mark('Cut, keep a side'), icon: 'cutSide', action: 'side', tip: mark('Cuts a body or a surface with another one, or a surface along a curve on it. The pieces are shown, and you click those to keep.') },
  { id: 'extract', tab: 'surface', group: FREE, label: mark('Extract'), icon: 'extract', kind: 'extract', oneOf: ['element', 'section'], first: ['element', 'section', 'thickness', 'op'], labels: { section: mark('Or a shadow section') }, needs: 'element', takes: ['plane', 'cylinder', 'cone', 'sphere', 'torus'], tip: mark('Makes a fitted element into a body.') },
  { id: 'wrap', tab: 'surface', group: FREE, label: mark('Wrap'), icon: 'wrap', kind: 'wrap', over: { field: 'region', instead: ['surface'] }, oneOf: ['surface', 'region'], first: ['sketchId', 'surface', 'depth', 'op'], labels: { region: mark('Or a region of the scan') }, tip: mark('Lays a sketch round a fitted cylinder or cone, raised or sunk: letters, a logo. The sketch is on a plane that touches it.') },

  // ---- Inspect
  { id: 'fit-scan', tab: 'inspect', group: AGAINST, also: ['main'], mainGroup: mark('Check'), label: mark('Fit against the scan'), icon: 'fitScan', tool: 'reverse_body_compare', first: ['tolerance', 'within'], tip: mark('How far the part lies from the scan, and where it is off.') },
  { id: 'volume-error', tab: 'inspect', group: AGAINST, label: mark('Volume error'), icon: 'volume', tool: 'reverse_body_volume_compare', first: ['tolerance', 'regions'], tip: mark('How much material the part has too much or too little, and where.') },
  { id: 'accuracy', tab: 'inspect', group: AGAINST, label: mark('Accuracy'), icon: 'deviation', action: 'dock', tip: mark('How far the scan lies from the part, in a panel that stays open and follows as you drag.') },
  { id: 'review', tab: 'inspect', group: AGAINST, label: mark('Review'), icon: 'review', tool: 'reverse_body_review', first: ['tolerance', 'places', 'picture'], tip: mark('The fit and the volume read together: the worst places, with a picture.') },
  { id: 'rounds-read', tab: 'inspect', group: AGAINST, label: mark('Read the rounds'), icon: 'readRounds', tool: 'reverse_body_fillet_read', first: ['body', 'edges', 'shape'], needs: 'edge', tip: mark('Reads off the scan how large the round along an edge is.') },
  { id: 'rounds-try', tab: 'inspect', group: AGAINST, label: mark('Try a round’s sizes'), icon: 'tryRound', tool: 'reverse_body_fillet_try', lists: { feature: 'rounds' }, labels: { feature: mark('Round or chamfer'), radii: mark('Sizes, mm') }, lead: roundsSaid, alone: true, tip: mark('Tries a round or a chamfer at several sizes and keeps none of them.') },
  { id: 'refit', tab: 'inspect', group: AGAINST, label: mark('Fit a feature again'), icon: 'refit', tool: 'reverse_feature_refit', hide: ['detail'], args: refitArgs, labels: { fields: mark('Only these numbers') }, answer: true, lead: refitSaid, tip: mark('Reads a number off the scan again: a round’s radius, a chamfer’s size, a draft’s angle, how far an extrusion goes.') },
  { id: 'body-check', tab: 'inspect', group: BODY, also: ['main'], mainGroup: mark('Check'), label: mark('Check the body'), icon: 'bodyCheck', tool: 'reverse_body_check', first: ['body', 'tolerance'], needs: 'body', tip: mark('Checks the body for faults that would stop the next step or the export.') },
  { id: 'body-shape', tab: 'inspect', group: BODY, label: mark('Shape'), icon: 'zebra', action: 'shape', tip: mark('How the part bends, mirrors light, meets at its edges, leaves a mould and how thick it is, in colours on the part.') },
  { id: 'body-section', tab: 'inspect', group: BODY, label: mark('Cut at a plane'), icon: 'bodySection', tool: 'reverse_body_section', preset: { plane: 'XY' }, first: ['plane', 'offsets'], tip: mark('The body’s outline at a plane, with its exact sizes.') },
  { id: 'measure', tab: 'inspect', group: BODY, also: ['main'], mainGroup: mark('Check'), label: mark('Measure'), icon: 'probe', action: 'measure', tip: mark('Distance, angle and diameter between any two things you click, on the part and on the scan side by side. Pin it, and it follows the part and is in the report.') },
  { id: 'clearance', tab: 'inspect', group: BODY, label: mark('Clearance'), icon: 'clearance', tool: 'reverse_body_clearance', tip: mark('How far bodies stand from each other, or how deep they run into each other.') },
  { id: 'cutaway', tab: 'inspect', group: BODY, label: mark('Cutaway'), icon: 'cutaway', action: 'cutaway', tip: mark('Cuts the view open to look inside. The part stays as it is.') },
  { id: 'write-step', tab: 'inspect', group: FILE, label: mark('Write a STEP'), icon: 'save', action: 'step', tip: mark('Saves the part as it stands as a STEP: which bodies, solids or their surfaces alone, AP214 or AP242, names, colours, the unit, the coordinate system.') },
]

/** Whether this engine can do an entry: its tool or its kind is listed, or it needs neither. While nothing is open yet, all are. */
export function available(entry) {
  if (entry.tool) return !session.tools?.length || session.tools.some((x) => x.name === entry.tool)
  if (entry.uses) return !session.tools?.length || entry.uses.every((n) => session.tools.some((x) => x.name === n))
  if (entry.kind) return !session.kinds?.length || session.kinds.includes(entry.kind)
  return true
}

export const commandOf = (id) => COMMANDS.find((c) => c.id === id) ?? null
