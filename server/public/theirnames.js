// SPDX-License-Identifier: AGPL-3.0-only
// "Where is it here?" (PARITY.md X45): what Design X and QuickSurface call
// their commands, as PARITY.md names them, each with this app's tool or place.
// Their names stay as they are in every language. The search (studio/palette.js) finds
// a tool by them, and whereis.js shows them all on a page under Help.

import { mark } from './i18n.js'

const D = 'Design X'
const Q = 'QuickSurface'
const B = `${D}, ${Q}`

const IN_SKETCH = mark('in the sketch editor')
const IN_CLEAN = mark('in “Clean the scan”, in the main window')
const ON_REGIONS = mark('“Cut into regions” over the view, on the Regions tab')
const PICKBAR = mark('the bar “What a click takes” under the view')
const HISTORY = mark('the History, at the left')

/**
 * [whose, the names it goes by, where: a ribbon tool's id, or { at: a place in words }, with { item } the entry of
 * PARITY.md that will add what is missing]. `item` alone: there is nothing like it here yet.
 */
export const THEIRS = [
  // Regions and selecting
  [B, ['Auto Segment', 'Segmentation', 'Automatic segmentation', 'Resegment'], { at: ON_REGIONS }],
  [D, ['Geometry Classification'], 'region-kind'],
  [D, ['Region Insert', 'Insert region'], 'region-new'],
  [D, ['Region Merge'], 'region-merge'],
  [D, ['Region Split'], 'region-split'],
  [D, ['Region Separate'], { at: mark('a region’s own menu: “Cut into its joined pieces”') }],
  [D, ['Region Enlarge'], 'region-larger'],
  [D, ['Region Shrink'], 'region-smaller'],
  [Q, ['Magic wand', 'Flood'], 'select-flood'],
  [D, ['Flood Fill Selection', 'Extend to Similar', 'Smart Selection'], 'select-flood'],
  [B, ['Paint Brush Selection', 'Brush'], 'select-brush'],
  [B, ['Freehand Selection', 'Freeform selection', 'Lasso'], 'select-lasso'],
  [D, ['Polyline Selection'], 'select-polygon'],
  [D, ['Rectangle Selection'], 'select-rect'],
  [D, ['Selection Filter'], { at: PICKBAR }],
  [D, ['Quick Modeling'], 'wizard-all'],
  // The mesh
  [D, ['Mesh Buildup Wizard', 'Triangulate'], { at: IN_CLEAN }],
  [D, ['Healing Wizard'], { at: mark('in “Clean the scan”, in the main window: “Check the scan”, then “Repair them”') }],
  [Q, ['Prepare Scan'], { at: IN_CLEAN }],
  [D, ['Fill Holes'], { at: IN_CLEAN }],
  [B, ['Decimate', 'Polygon reduction'], { at: IN_CLEAN }],
  [D, ['Global Remesh', 'Subdivide'], { item: 'X35' }],
  [B, ['Smooth', 'Smart Brush', 'Enhance Shape'], { at: IN_CLEAN, item: 'X35' }],
  [B, ['Defeature', 'De-feature'], { item: 'X35' }],
  [D, ['Remove Markers'], { at: IN_CLEAN }],
  [D, ['Rewrap', 'Shrink Wrap'], { at: IN_CLEAN }],
  [B, ['Edit Boundaries', 'Boundary edit'], { item: 'X35' }],
  [Q, ['Clipping box'], { at: IN_CLEAN }],
  [B, ['Align Between Scan Data', 'N-point alignment', 'Global fine alignment', 'Merge', 'Combine scans'], { at: IN_CLEAN }],
  // Alignment
  [D, ['Align Wizard'], 'align'],
  [Q, ['Quick Align'], 'align'],
  [D, ['Interactive Alignment', '3-2-1 Alignment', 'X-Y-Z Alignment'], 'align'],
  [Q, ['Align with primitives'], 'align'],
  [Q, ['Symmetry Plane', 'Show Mirrored Points'], 'align'],
  [B, ['Quick Fit', 'Best Fit', 'Datum Match', 'N points'], 'align-on'],
  [D, ['Coordinate System'], { item: 'X8' }],
  // Reference geometry
  [D, ['Ref. Plane', 'Plane'], 'refer-plane'],
  [D, ['Ref. Vector', 'Vector', 'Extrusion Axis', 'Revolving Axis'], 'refer-line'],
  [D, ['Ref. Point'], 'refer-point'],
  [D, ['Geometric Primitive', 'Solid Primitive', 'Surface Primitive'], 'wizard-primitive'],
  [Q, ['Extract primitive', 'Primitives'], 'fit-cylinder'],
  [Q, ['Auto constrain primitives'], 'as-meant'],
  // Sketches
  [D, ['Mesh Sketch', 'Mesh Sketch Setup', 'Silhouette Range', 'Rotational Method'], 'sketch-from-cut'],
  [Q, ['Mesh section', 'Cross section', 'Mesh Outline'], 'sketch-from-cut'],
  [Q, ['Stacked sections'], 'slices'],
  [B, ['Auto Sketch', 'Auto Sketcher', 'Sketch Assistant'], 'sketch-from-cut'],
  [D, ['Smart Dimension'], { at: mark('in the sketch editor: Dimension, or “Size it all”') }],
  [Q, ['Corner Trim', 'Auto Fillet'], { at: IN_SKETCH }],
  [D, ['Convert Entities'], { at: mark('in the sketch editor: “Part’s edges”') }],
  [B, ['3D Sketch', '3D Mesh Sketch', 'Feature line', 'Virtual sharp edge'], 'curve'],
  [B, ['Blend curves', 'Spiral'], { item: 'X15' }],
  [B, ['Helix'], 'thread', 'X15'],
  // Solids
  [B, ['Extruded feature', 'Up To Region'], 'extrude'],
  [D, ['Hole with its standard forms'], 'screw-hole'],
  [D, ['Extrusion Wizard'], 'wizard-extrude'],
  [D, ['Revolve Wizard'], 'wizard-revolve'],
  [D, ['Sweep Wizard', 'Pipe Wizard'], 'wizard-pipe'],
  [Q, ['Pipe'], 'wizard-pipe'],
  [D, ['Loft Wizard'], 'wizard-loft'],
  [Q, ['Blend'], 'loft'],
  [B, ['Fillet'], 'round'],
  [D, ['Full round', 'Face round'], 'round'],
  [Q, ['Three-face round'], 'round'],
  [B, ['Variable Fillet', 'Face Fillet', 'Full Round', 'Hold line', 'Conic fillet', 'Three-face round'], { item: 'X18' }],
  [D, ['Estimate radius', 'Radius from mesh'], 'rounds-read'],
  [B, ['Draft', 'Draft a face'], 'draft'],
  [D, ['Linear Pattern', 'Circular Pattern', 'Mirror Pattern'], 'repeat-features'],
  [D, ['Curve Pattern', 'Pattern along a curve'], 'repeat-features'],
  [D, ['Delete Face'], 'delete-face'],
  [D, ['Move Face'], 'move-face'],
  [D, ['Replace Face'], 'replace-face'],
  [D, ['Split Face'], 'split-face'],
  [D, ['Refit'], 'refit-body'],
  [D, ['Untrim'], 'untrim'],
  [D, ['Emboss'], 'wrap'],
  [B, ['Roll'], 'wrap'],
  [B, ['Unroll', 'Flatten'], { at: mark('the main window: the flat pattern of a bent sheet part, among its files') }],
  [D, ['Boolean', 'Merge bodies'], 'boolean'],
  [D, ['Transform Body'], 'move-body'],
  // Surfaces
  [D, ['Mesh Fit'], 'surface'],
  [Q, ['Fit Surface', 'Free-form patch'], 'surface'],
  [B, ['Trim Surface', 'Trim by picking pieces'], 'cut-side'],
  [D, ['Extend Surface'], 'extend'],
  [D, ['Fill Surface', 'Patch'], 'fill-opening'],
  [D, ['Sew', 'Trim and Merge'], 'close-surfaces'],
  [B, ['Auto Surface', 'Auto Surfacing', 'Automatic surface'], 'network-auto', 'X25'],
  [D, ['Exact Surfacing', 'Construct Patches'], 'network-sketch'],
  [Q, ['Free Form', 'Control cage', 'Snap to mesh'], 'network-sketch', 'X27'],
  [D, ['Hybrid modelling'], { item: 'X28' }],
  // Checking
  [D, ['Accuracy Analyzer', 'Deviation', 'In-tolerance'], 'accuracy'],
  [Q, ['Live Deviation Analyzer'], 'accuracy'],
  [D, ['Whiskers'], { at: mark('in the sketch editor: each piece coloured by its distance from the cut') }],
  [B, ['Zebra', 'Curvature', 'Continuity', 'Environment mapping', 'Draft analyser'], 'body-shape'],
  [B, ['Torsion', 'Straightness'], { item: 'X30' }],
  [D, ['Shell', 'Thicken'], 'shell'],
  [B, ['Measure Distance', 'Measure Angle', 'Measure Radius'], 'measure'],
  [D, ['Publish to PDF', 'Screen capture'], { at: mark('the main window: the report, and the inspection PDF') }],
  // The tree and the window
  [B, ['Feature Tree', 'Model Tree', 'Roll back', 'Roll forward', 'Suppress', 'Error list'], { at: HISTORY }],
  [D, ['Mouse Help'], { at: mark('the menu at the top right: Keys') }],
  [D, ['Mesh display', 'Transparency'], { at: mark('the list Objects at the left: a row’s menu, “How it looks”') }],
  // Out
  [D, ['LiveTransfer', 'Live Transfer'], { at: mark('the main window: More files, the scripts that rebuild it in FreeCAD, Fusion or SOLIDWORKS'), item: 'X36' }],
  [Q, ['QSConnect'], { at: mark('the main window: More files, the scripts that rebuild it in FreeCAD, Fusion or SOLIDWORKS'), item: 'X36' }],
  [B, ['STEP export'], 'write-step'],
  [B, ['IGES', 'Parasolid', 'ACIS', 'CATIA'], { at: mark('STEP carries the same shape to any of them') }],
  [D, ['LiveCapture', 'Live Capture'], { at: mark('the main window: a scanner switched on under Settings, Add-ons') }],
  [Q, ['QUICKSURFACE AI'], { at: mark('the main window: drop a scan and the app models it, or your own agent does') }],
].map(([whose, names, to, item]) => ({ whose, names, ...(typeof to === 'string' ? { command: to } : to), ...(item ? { item } : {}) }))
