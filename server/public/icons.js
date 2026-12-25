// SPDX-License-Identifier: AGPL-3.0-only
// The app's icons, one drawing style for all (STUDIO.md W1): lines on a 24 × 24
// grid in the colour of the text beside them, drawn to be read at 18 to 20 px.
// Used by the tools over the 3D views, the cleanup page and Studio. Every one
// is this app's own drawing. A name says what the tool does, not what it looks
// like, so a drawing can be changed in one place.

/** One path, its line whole. */
const p = (d) => `<path d="${d}"/>`
/** One path in dashes: a selection's edge, an axis, what is only thought of. */
const dash = (d, on = '2.5 2.5') => `<path d="${d}" stroke-dasharray="${on}"/>`
const ring = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`
/** A small solid dot. */
const dot = (x, y, r = 1.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`

// Shapes several drawings share.
const EYE = p('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z') + ring(12, 12, 2.8)
const BOX = 'M12 3l8 4.5v9L12 21l-8-4.5v-9z'
const CUBE = p(`${BOX}M4 7.5l8 4.5 8-4.5M12 12v9`)
const SLAB = 'M12 9l9 4.5-9 4.5-9-4.5z'
const AXIS = dash('M12 2v20', '4 2 1 2')

/** The inner SVG markup of every icon, by name (24 × 24 grid). */
export const ICONS = {
  // ---- General
  tool: p('M20.3 7.3a4.8 4.8 0 0 1-6.4 5.6l-6.2 6.2a2 2 0 0 1-2.8-2.8l6.2-6.2a4.8 4.8 0 0 1 5.6-6.4l-3 3 .6 3 3 .6z'),
  search: ring(10.5, 10.5, 6.5) + p('M15.5 15.5L21 21'),
  ask: p('M4 4.5h16v11.5h-9L6.5 20.5V16H4zM8 8.5h8M8 12h5'),
  settings: ring(12, 12, 6) + ring(12, 12, 2.2) + p('M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M5.3 18.7l2.5-2.5M16.2 7.8l2.5-2.5'),
  close: p('M6 6l12 12M18 6L6 18'),
  ok: p('M4.5 12.5l5 5L19.5 7'),
  cancel: ring(12, 12, 9) + p('M5.7 5.7l12.6 12.6'),
  more: dot(5, 12, 1.6) + dot(12, 12, 1.6) + dot(19, 12, 1.6),
  warning: p('M12 3.5L2.5 20h19zM12 10v4.5') + dot(12, 17.3, 1),
  info: ring(12, 12, 9) + p('M12 11v6') + dot(12, 7.6, 1.1),
  help: ring(12, 12, 9) + p('M9.2 9.4a2.8 2.8 0 1 1 4.2 2.4c-1 .6-1.4 1.1-1.4 2.2') + dot(12, 16.9, 1.1),
  undo: p('M8.5 4.5L4 9l4.5 4.5M4 9h10a5.5 5.5 0 0 1 0 11H8'),
  redo: p('M15.5 4.5L20 9l-4.5 4.5M20 9H10a5.5 5.5 0 0 0 0 11h6'),
  delete: p('M4 6.5h16M9 6.5V4h6v2.5M6 6.5L7 20.5h10l1-14M10 10.5v6M14 10.5v6'),
  rename: p('M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5M13 20h7'),
  eye: EYE,
  eyeOff: EYE + p('M4 3.5l16 17'),
  save: p('M4 4h13l3 3v13H4zM8 4v5h7V4M7.5 20v-6.5h9V20'),
  folder: p('M3 19V5h6l2 2.5h10V19z'),
  play: p('M7 4.5l12 7.5-12 7.5z'),
  stop: p('M6 6h12v12H6z'),
  up: p('M6 15l6-6 6 6'),
  down: p('M6 9l6 6 6-6'),
  left: p('M15 6l-6 6 6 6'),
  right: p('M9 6l6 6-6 6'),
  plus: p('M12 5v14M5 12h14'),
  minus: p('M5 12h14'),
  home: p('M3 11.5L12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6'),
  fit: p('M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M8 8h8v8H8z'),
  studio: p('M3 4h18v16H3zM3 8.5h18M8 8.5V20M16.5 8.5V20') + dot(5.5, 6.25, 0.9) + dot(8.5, 6.25, 0.9),
  window: p('M3 5h11v10H3zM3 8h11M18 9h3v10H10v-1'),
  parameters: p('M3.5 8l6 8M9.5 8l-6 8M13.5 10h7M13.5 14h7'),

  // ---- The cleanup's tools
  turn: p('M20.5 12c0 2.5-3.8 4.5-8.5 4.5S3.5 14.5 3.5 12 7.3 7.5 12 7.5h1.5M10.5 4l3.5 3.5-3.5 3.5') + dot(12, 12.3, 1.5),
  rectangle: dash('M4 6h16v12H4z', '3 2.2'),
  polygon: p('M5 9l8-5 7 6-3 9-10-1z') + dot(5, 9) + dot(13, 4) + dot(20, 10) + dot(17, 19) + dot(7, 18),
  lasso: p('M8 15.3C5 14.3 3 12.3 3 10c0-3.6 4-6.5 9-6.5s9 2.9 9 6.5-4 6.5-9 6.5c-.8 0-1.5 0-2.2-.2') + ring(8.5, 16.7, 1.8) + p('M8 18.5c.3 1.5-.5 2.5-2.5 3'),
  piece: p('M3 9.5c0-3 2.5-5 5.5-5s4 2 7 2 3.5 2.5 3 5M3 9.5c0 3.5 2 6 5.5 6') + p('M11 10l9 4-4 1.5-1.5 4z'),
  item: dash('M3.5 3.5h17v17h-17z', '3 2.7') + ring(12, 12, 4.5),
  alike: ring(8.5, 9, 5) + ring(15.5, 15, 5) + dot(12, 12, 1.6),
  clip: p('M3 17.5L21 9.5M10.5 10.5L8 5M6.4 8.3L8 4.7l3.7 1.3') + dot(3, 17.5) + dot(21, 9.5),
  plane: p('M3 16l5-8h13l-5 8zM12 12V3.5M9.7 5.7L12 3.4l2.3 2.3'),
  brush: p('M20.5 3.5c-4 1.5-8.5 5.5-10.5 9l2 2c3.5-2 7-6.5 8.5-11zM9 13.5c-2.5 0-3.5 1.5-3.7 3.5-.1 1.5-.8 2.5-2.3 3 3.5 1 8 .5 8-4'),
  invert: `${p('M4 4h16v16H4z')}<path d="M4 20L20 4v16z" fill="currentColor" stroke="none"/>`,
  keep: p('M7 2.5V17h14.5M2.5 7H17v14.5'),
  through: dash('M4 7h9v9H4z', '2.4 2') + p('M9 11h12M17.5 7.5L21 11l-3.5 3.5'),
  grow: ring(12, 12, 3.5) + p('M12 5.5V2.5M12 21.5v-3M5.5 12h-3M21.5 12h-3M10.5 4L12 2.5 13.5 4M10.5 20l1.5 1.5 1.5-1.5M4 10.5L2.5 12 4 13.5M20 10.5l1.5 1.5-1.5 1.5'),
  shrink: ring(12, 12, 3) + p('M12 2v5M12 22v-5M2 12h5M22 12h-5M10.3 5.3L12 7l1.7-1.7M10.3 18.7L12 17l1.7 1.7M5.3 10.3L7 12l-1.7 1.7M18.7 10.3L17 12l1.7 1.7'),
  smooth: p('M2.5 19.5c2.5 0 2-4 4-4s2 4 4 4c4 0 5-3 11-3M20.5 3c-3 .8-7 4-8.5 6.5l1.8 1.8C16.5 9.5 19.5 6 20.5 3zM11 10.5c-2 0-2.5 1.2-3 3'),
  smoothBrush: p('M2.5 20h19M4 16.5c2-2.5 4-2.5 6 0M20.5 3c-3 .8-7 4-8.5 6.5l1.8 1.8C16.5 9.5 19.5 6 20.5 3zM11 10.5c-2 0-2.5 1.2-3 3'),
  meshFill: p('M3 4h18v16H3zM3 12h4M17 12h4M12 4v3M12 17v3') + ring(12, 12, 5) + p('M9.5 12h5M12 9.5v5'),
  islands: p('M3 19l5-9 5 9z') + dash('M16 5l2 3.5h-4zM19.5 12l1.5 2.6h-3z', '1.5 1.2'),
  flip: p('M4 9l5-5 5 5zM10 15l5 5 5-5z') + dash('M2.5 12h19', '2.5 2'),
  defeature: p('M2.5 17h19') + dash('M8 17V9h8v8', '2 1.6') + p('M12 3v3.5M10.3 5l1.7 1.7L13.7 5'),
  remesh: p('M3 20l4.5-8L12 20l4.5-8L21 20zM7.5 12h9L12 4z'),
  reduce: p('M3 12h6M6 9l3 3-3 3M21 12h-6M18 9l-3 3 3 3') + p('M12 4v16'),
  sharpen: p('M3 20V5h15') + dash('M3 11c0-4 2-6 6-6', '2 1.6') + p('M20 9l-6 6M14 11.5V15h3.5'),
  rim: p('M4 8c0 6-1 9 1 12h14c2-3 1-6 1-12') + '<ellipse cx="12" cy="7" rx="8" ry="3.2"/>',
  cutMesh: p('M4 14l4 6h8l4-6z') + p('M2.5 11.5h19') + dash('M5 8.5L12 3l7 5.5z', '2 1.6'),
  splitMesh: p('M9.5 4L3 12l6.5 8zM14.5 4L21 12l-6.5 8z') + dash('M12 2.5v19', '2.5 2'),
  bridge: p('M2.5 7.5H8v9H2.5M21.5 7.5H16v9h5.5') + dash('M8 9.5h8M8 14.5h8', '2 1.5'),
  points: [[6, 6], [12, 4.5], [18, 7], [4.5, 12], [10, 10.5], [15.5, 12.5], [20, 13.5], [7, 17.5], [12.5, 17], [17.5, 19]].map(([x, y]) => dot(x, y, 1.3)).join(''),
  mesh: p('M3 8l7-4 11 4-4 11-10 1zM3 8l9 4 9-4M10 4l2 8 5 7M12 12l-5 8'),
  sideBySide: p('M3 5h7.5v14H3zM13.5 5H21v14h-7.5z'),
  colour: p('M12 3.5c-3 4-5.5 7-5.5 10.5a5.5 5.5 0 0 0 11 0C17.5 10.5 15 7.5 12 3.5zM9.5 14a2.5 2.5 0 0 0 2.5 2.5'),

  // ---- The part's tools
  measure: p('M2.5 15.5l13-13 6 6-13 13zM6 12l2.5 2.5M9.5 8.5l2 2M13 5l2.5 2.5'),
  deviation: p('M3 20c5-5 13-5 18 0M6 17.7V13M9 16.5V8M12 16.2V4M15 16.5V9.5M18 17.7V14'),
  section: p('M7 4h12v16H7zM7 9h5v6H7M2.5 2.5v19') + dot(2.5, 2.5, 1.2) + dot(2.5, 21.5, 1.2),
  faces: `${p(BOX)}<path d="M4 7.5l8 4.5v9l-8-4.5z" fill="currentColor" fill-opacity="0.35"/>${p('M12 12l8-4.5')}`,
  feature: p('M3 13l6-3.5 6 3.5v5L9 21.5 3 18zM3 13l6 3.5 6-3.5M9 16.5v5M18 3v7M14.5 6.5h7'),
  sketch: p('M3 20.5h18M5 16.5V7a3 3 0 0 1 6 0v9.5z') + p('M14 16l.6-2.6L20 8l2 2-5.4 5.4z'),
  axes: p('M9 14V3M9 14l11 3M9 14l-5.5 6.5M7 5l2-2.2L11 5M18 14.7l2.2 2.3-3 1M3.7 17.5L3.3 20.7l3.2-.4'),
  hints: p('M12 21.5S5 15 5 9.5a7 7 0 0 1 14 0C19 15 12 21.5 12 21.5z') + p('M10.3 8a1.8 1.8 0 1 1 2.5 1.7c-.6.3-.8.7-.8 1.3') + dot(12, 13.3, 0.9),
  prepare: dash('M4 4h16v16H4z', '3 2.7') + p('M12 7.5l4 2.2v4.6l-4 2.2-4-2.2V9.7z'),
  regions: p('M4 5h16v14H4zM4 12c4-3 6 2 9-1s4-2 7-2M11.5 12l1 7'),
  cutaway: p('M12 3l8 4.5v9L12 21l-8-4.5v-9L12 12zM12 12v9M12 12l8-4.5M12 3v9'),

  // ---- Studio: the scan
  check: p('M20 12.5V20H4V4h11M8 11l4 4 9-10'),
  inspect: ring(10.5, 10.5, 7.5) + p('M16 16l5 5M10.5 6.5l4 6.5h-8z'),
  faults: p('M4 4h16v16H4zM13 4l-3 5 4 2.5-3.5 4L12 20'),
  thickness: p('M8.5 3v18M15.5 3v18M1.5 12h6M22.5 12h-6M5.2 9.7L7.5 12l-2.3 2.3M18.8 9.7L16.5 12l2.3 2.3'),
  flat: p(SLAB) + dash('M12 2.5v8') + p('M7 7.5v2M17 7.5v2'),
  curvature: p('M3 19C5 9 11 5 21 5') + ring(15.3, 14, 5.2) + p('M15.3 14l-3-4.2') + dot(15.3, 14, 1),
  zebra: p('M3 12a9 9 0 0 1 18 0 9 9 0 0 1-18 0M7 4.8c-2 4.5-2 10 0 14.4M12 3c-1.6 6-1.6 12 0 18M17 4.8c2 4.5 2 10 0 14.4') + '<path d="M7 4.8C8.5 3.7 10 3.2 12 3c-1.6 6-1.6 12 0 18-2-.2-3.5-.7-5-1.8-2-4.4-2-9.9 0-14.4z" fill="currentColor" fill-opacity="0.35" stroke="none"/>',
  outline: p('M5 19.5V9.5l4-5h5l2 5 4 2v8z') + dash('M8.5 16.5v-6l2-3h2l1.5 4.5 3 1.5v3z', '1.8 1.8'),
  heights: p('M3 20.5h18M5 20.5v-5M9 20.5V9M13 20.5V4.5M17 20.5v-8M21 20.5v-4'),
  repeats: [0, 60, 120, 180, 240, 300].map((a) => ring(+(12 + 7.5 * Math.cos((a * Math.PI) / 180)).toFixed(1), +(12 + 7.5 * Math.sin((a * Math.PI) / 180)).toFixed(1), 2)).join('') + dot(12, 12, 1.3),
  draft: p('M3 20.5h18M6 20.5L10 4h7v16.5') + dash('M6 20.5V4') + p('M6 9.5a11 11 0 0 1 2.5.6'),
  gear: p('M10.3 5L11 2.5h2l.7 2.5 2 .9 2.3-1.3 1.4 1.4-1.3 2.3.9 2 2.5.7v2l-2.5.7-.9 2 1.3 2.3-1.4 1.4-2.3-1.3-2 .9-.7 2.5h-2l-.7-2.5-2-.9-2.3 1.3-1.4-1.4 1.3-2.3-.9-2-2.5-.7v-2l2.5-.7.9-2-1.3-2.3L6 4.6l2.3 1.3z') + ring(12, 12, 3.2),
  thinWall: p('M3 21V11.5l5-4h6l6-4.5M6 21v-8l3.2-2.5h6L21 6.2M3 21h3M20 3l1 3.2') + dash('M6 21l15-8V6.2', '2 1.8'),
  variants: p('M3 4h18v16H3zM3 9h18M9 4v16M15 4v16'),
  screwHole: p('M2.5 5h4v5h3v11M21.5 5h-4v5h-3v11M2.5 5v16h7M21.5 5v16h-7') + dash('M12 2.5v19', '3 2 1 2'),
  thread: p('M8 3h8M8 21h8M8 3L6.5 5.5 17.5 8.5M6.5 5.5v2M6.5 9.5l11 3M6.5 13.5l11 3M6.5 17.5L16 21M17.5 8.5l-11 1M17.5 12.5l-11 1M17.5 16.5l-11 1'),
  tube: p('M4 20.5V13a7 7 0 0 1 7-7h7.5M10 20.5V13.5a1.5 1.5 0 0 1 1.5-1.5h7') + '<ellipse cx="18.5" cy="9" rx="1.8" ry="3"/>' + p('M4 20.5h6'),

  // ---- Studio: regions
  flood: p('M3 9l8.5-6L20 8.5 11.5 15zM3 9v6l8.5 6V15M20 8.5v6L11.5 21') + `<path d="M3 9l8.5-6L20 8.5 11.5 15z" fill="currentColor" fill-opacity="0.35" stroke="none"/>`,
  region: p('M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9') + `<path d="M4 7.5l8 4.5v9l-8-4.5z" fill="currentColor" fill-opacity="0.35" stroke="none"/>`,
  regionNew: dash('M3 5l9-2 5 4-1 8-8 2-6-5z', '2.5 2') + p('M18.5 15v6.5M15.3 18.2h6.5'),
  regionAdd: p('M3 5l9-2 5 4-1 8-8 2-6-5z') + p('M18.5 15v6.5M15.3 18.2h6.5'),
  regionTake: p('M3 5l9-2 5 4-1 8-8 2-6-5z') + p('M15.3 18.2h6.5'),
  regionSplit: p('M3 6l7-2.5L8 20l-5-5zM14 3.5l7 3-1 9-8 5z'),
  regionMerge: p('M3 6l9-3 9 3.5-1 9-8 5-9-5.5z') + dash('M12 3l-1.5 17', '2 2'),

  // ---- Studio: what a click takes
  edge: p(`${BOX}M11 12.4v8.2M12 12v9M13 12.4v8.2`),
  corner: p(BOX) + dot(12, 12, 2.8),
  chain: p('M3 18h6c5 0 4-10 9-10h3') + dot(9, 18, 1.6) + dot(18, 8, 1.6),
  loop: p('M7 5h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z') + dot(7, 5, 1.6) + dot(17, 5, 1.6) + dot(17, 19, 1.6) + dot(7, 19, 1.6),

  // ---- Studio: reference
  refPlane: p('M3 17l4.5-10H21l-4.5 10z') + dot(12, 12, 1.2),
  asMeant: '<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="8" stroke-dasharray="2.6 2.4"/><circle cx="12" cy="4" r="1.6"/><circle cx="18.9" cy="16" r="1.6"/><circle cx="5.1" cy="16" r="1.6"/>',
  refCylinder: '<ellipse cx="12" cy="6" rx="6" ry="2.5"/>' + p('M6 6v12c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6'),
  refCone: p('M12 3L5 18c0 1.5 3 2.7 7 2.7s7-1.2 7-2.7z') + dash('M5 18c0-1.5 3-2.5 7-2.5s7 1 7 2.5', '2 2'),
  refSphere: ring(12, 12, 8.5) + '<ellipse cx="12" cy="12" rx="8.5" ry="3"/>',
  refSlot: p('M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z') + dash('M8 12h8', '2 2'),
  refCircle: ring(12, 12, 8) + dot(12, 12, 1.3),
  refLine: p('M5 19L19 5') + dot(5, 19, 1.8) + dot(19, 5, 1.8),
  refPoint: dot(12, 12, 2) + p('M12 3.5v4.5M12 16v4.5M3.5 12H8M16 12h4.5'),
  patch: p('M3 9c4-5 8 1 18-4l-1 11c-7 5-11-1-16 4zM3.5 14.5c5-5 9 1 17-4M11.3 6.7l-.3 10.8'),
  construct: p('M12 6L6 21M12 6l6 15M8.5 15.5c2 1.5 5 1.5 7 0') + ring(12, 4.5, 1.8),
  caliper: p('M3 4h18v4H3zM7 8v11l3-3V8M17 8v11l-3-3V8M13 4v2M17 4v2M9 4v2'),
  dimension: p('M4 5v14M20 5v14M4 12h16M7 9.5L4.3 12 7 14.5M17 9.5l2.7 2.5-2.7 2.5'),

  // ---- Studio: sketch
  sketchNew: p('M3 18l4-9h14l-3.9 9zM12 2v5M9.5 4.5h5') + p('M9 15.5l2-4 2.5 4 2-4'),
  sketchFromCut: p('M3 15.5L7 9h14l-4 6.5z') + dash('M7 6c1.5-3 8-3.5 10-.5M7 18.5c1.5 3 8 3 9.5 0', '2 1.8') + p('M8.5 12.5c1.5-2.5 6-2.5 7-.8s-4 3-7 .8z'),
  slices: p('M12 3l8 3-8 3-8-3zM4 11l8 3 8-3M4 16l8 3 8-3'),
  sketchEdit: p('M10 19H4V5h16v5M7.5 8.5h6M7.5 12h3') + p('M12 20l.8-3.3L19 10.5l2.5 2.5-6.2 6.2z'),
  candidates: p('M3 18C6 8 11 5 20 5') + dash('M3 19.5L20 7', '2.5 2') + p('M15 16a1.9 1.9 0 1 1 2.7 1.8c-.6.3-.9.7-.9 1.4') + dot(16.8, 21.3, 0.9),

  // ---- Studio: solid
  extrude: p('M4 17.5l8 3.5 8-3.5-8-3.5z') + dash('M4 17.5V11M20 17.5V11', '2 1.8') + p('M12 14V3.5M8.5 7L12 3.5 15.5 7'),
  revolve: AXIS + p('M14.5 6h5v6h-5z') + p('M19 15.5c-1 2-3.8 3.3-7 3.3-4.4 0-8-2.2-8-5 0-2 1.8-3.7 4.5-4.5M5.5 7.5l3.3 1.7-1.7 3.2'),
  sweep: ring(5.5, 17.5, 3) + dash('M8.5 17.5c8 0 3-11 9.5-11.5', '2.5 2') + ring(19.5, 5.5, 2.4),
  loft: p('M8.5 4h7M3.5 20h17M8.5 4C8.5 11 3.5 12 3.5 20M15.5 4c0 7 5 8 5 16') + dash('M6.5 12.5h11', '2 1.8'),
  wizardExtrude: p('M3 18l7 3 7-3-7-3z') + dash('M3 18v-6.5M17 18v-6.5', '2 1.8') + p('M10 14.5V5M7 8l3-3 3 3') + p('M19 2l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z'),
  wizardRevolve: dash('M8.5 2.5v19') + p('M8.5 7h4v4h2.5v6H8.5M3 9.5c-1.2 1-1.2 2.7 0 3.7M3 13.2l.3-2.4M3 13.2l-2.2-.4') + p('M19 2l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z'),
  wizardLoft: p('M7.5 5h5M3 20h14M7.5 5C7.5 11.5 3 12.5 3 20M12.5 5c0 6.5 4.5 7.5 4.5 15') + dash('M5.5 12.500h9', '2 1.8') + p('M19 2l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z'),
  wizardAll: p('M3 9l6-3 6 3-6 3z') + p('M3 9v7l6 3v-7M15 9v7l-6 3') + p('M19 2l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z') + p('M19 13v6M16 16h6'),
  wizardPrimitive: '<ellipse cx="10" cy="8.5" rx="5.5" ry="2.3"/>' + p('M4.5 8.500v9.500c0 1.3 2.5 2.3 5.5 2.300s5.5-1 5.5-2.300V8.5') + p('M19 2l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z'),
  hole: p('M3 8v8l9 4.5 9-4.5V8') + p('M12 3.5L21 8l-9 4.5L3 8zM12 12.5v8') + '<ellipse cx="12" cy="8" rx="3.2" ry="1.6"/>',
  sheet: p('M3 18l5-3.5h8a2.5 2.5 0 0 0 2.5-2.5V4M3 20.5l5-3.5h8a5 5 0 0 0 5-5V4h-2.5M3 18v2.5'),
  pattern: p('M3.5 3.5h6v6h-6z') + dash('M14.5 3.5h6v6h-6zM3.5 14.5h6v6h-6zM14.5 14.5h6v6h-6z', '2 1.5'),
  repeatFeature: p('M12 4.5a7.5 7.5 0 1 1-7.5 7.5') + [0, 90, 180].map((a) => ring(+(12 + 7.5 * Math.cos((a * Math.PI) / 180)).toFixed(1), +(12 + 7.5 * Math.sin((a * Math.PI) / 180)).toFixed(1), 2)).join('') + dot(12, 4.5, 2),
  copyFeature: p('M3.5 7.5h9v9h-9z') + dash('M11.5 3.5h9v9h-9z', '2 1.5') + p('M15 16l3 3-3 3M18 19h-7'),
  mirror: AXIS + p('M9 6v12H2.5z') + dash('M15 6v12h6.5z', '2 1.8'),
  importStep: p('M20 9.5V21H4V3h9.5zM13.5 3v6.5H20M12 11v7M9 15l3 3 3-3'),

  // ---- Studio: modify
  fillet: p('M4 20V12a8 8 0 0 1 8-8h8') + dash('M4 9V4h5', '2 1.8'),
  chamfer: p('M4 20v-9l7-7h9') + dash('M4 8V4h4', '2 1.8'),
  shell: p('M4 4v16h16V4h-4v12H8V4z'),
  thicken: p('M3 17c5-6 13-6 18 0') + dash('M3 10.5c5-6 13-6 18 0', '2.5 2') + p('M12 12.3V8M10 9.8L12 7.8l2 2'),
  offsetBody: p('M8 8h8v8H8z') + dash('M3.5 3.5h17v17h-17z', '2.5 2') + p('M16 12h2.5'),
  moveFace: p('M12 5H4v14h8') + `<path d="M12 4h2.5v16H12z" fill="currentColor" fill-opacity="0.35"/>` + p('M17 12h5M19.5 9.5L22 12l-2.5 2.5'),
  deleteFace: p('M12 21l-8-4.5v-9L12 3l8 4.5v3M4 7.5l8 4.5v9M12 12l4-2.2M15.5 14.5l6 6M21.5 14.5l-6 6'),
  replaceFace: p('M4 11v9h16v-9') + dash('M4 11h16', '2.5 2') + `<path d="M4 11c4-9.5 12-9.5 16 0z" fill="currentColor" fill-opacity="0.35"/>`,
  splitFace: p('M3 16.5L8 5h13l-5 11.5zM9.5 16.5L14.5 5') + `<path d="M14.5 5H21l-5 11.5H9.5z" fill="currentColor" fill-opacity="0.35"/>` + p('M8 20.5L9.5 16.5'),
  curve: ring(4, 17, 1.8) + p('M5.6 16C10 6 12 18 18.4 7.8') + ring(19.8, 6.6, 1.8),
  rib: p('M4 3v17h16') + `<path d="M7 8v9h10z" fill="currentColor" fill-opacity="0.35"/>` + p('M7 8v9h10z'),
  refitBody: p('M5 8.5L12 5l7 3.5v7L12 19l-7-3.5zM5 8.5l7 3.5 7-3.5M12 12v7') + dash('M2.5 6.8L12 2l9.5 4.8v10.4L12 22l-9.5-4.8z', '2 2'),
  untrim: `<path d="M8.5 9.5h7v5.5h-7z" fill="currentColor" fill-opacity="0.35"/>` + p('M8.5 9.5h7v5.5h-7z') + dash('M3 5h18v14H3z', '2.5 2'),
  moveBody: p('M12 2.5v19M2.5 12h19M9.7 4.8L12 2.5l2.3 2.3M9.7 19.2l2.3 2.3 2.3-2.3M4.8 9.7L2.5 12l2.3 2.3M19.2 9.7l2.3 2.3-2.3 2.3'),
  boolean: `${ring(9, 12, 6)}${ring(15, 12, 6)}<path d="M12 6.8a6 6 0 0 1 0 10.4 6 6 0 0 1 0-10.4z" fill="currentColor" fill-opacity="0.35" stroke="none"/>`,
  split: p('M10 4H4v16h6M14 4h6v16h-6') + dash('M12 2v20', '3 2'),
  cutPlane: p('M7 10V4h10v6M7 14v6h10v-6') + p('M2 14l3.5-4H22l-3.5 4z'),
  trim: ring(6, 6.5, 2.7) + ring(6, 17.5, 2.7) + p('M8.3 8L20.5 17M8.3 16L20.5 7'),

  // ---- Studio: surface
  freeform: p('M3 16c2-8 6-11 9-6s7 2 9-4M3 16c4 5 7 4 9 2s6-1 8 1l1-13'),
  network: p('M3 7c6-3 12 3 18 0M3 12.5c6-3 12 3 18 0M3 18c6-3 12 3 18 0M6 4c-2 6 2 10 0 16M12 4c-2 6 2 10 0 16M18 4c-2 6 2 10 0 16'),
  surface: p('M3 8c5-6 9 3 18-3v11c-9 6-13-3-18 3z'),
  cutSew: p('M3 5l9 7L3 19M21 5l-9 7 9 7') + dash('M12 3v18', '2 2.2'),
  fillOpening: p('M3 6c6-3 12-3 18 0v12c-6 3-12 3-18 0z') + `<path d="M8 9h8v6H8z" fill="currentColor" fill-opacity="0.35" stroke-dasharray="2.5 2"/>`,
  cutSide: p('M4 5h8v14H4z') + dash('M12 5h8v14h-8', '2.5 2') + p('M12 2v20'),
  extend: p('M2.5 10.5c3-3 6-2 9 0v7c-3-2-6-3-9 0z') + dash('M11.5 10.5c3 2 5.5 2 8.5-1v7c-3 3-5.5 3-8.5 1', '2.5 2') + p('M13 4.5h7M17.5 2L20 4.5 17.5 7'),
  extract: p('M12 2.5L19 6l-7 3.5L5 6zM5 11.5l7 3.5 7-3.5V18l-7 3.5L5 18zM12 15v6.5'),
  wrap: dash('M7 9l5-2.5L17 9v6l-5 2.5L7 15z', '2 1.5') + p('M12 2.5c6 0 9 4 9 9.5s-3.5 9.5-9 9.5S3 18 3 12s3-9.5 9-9.5z'),

  // ---- Studio: inspect
  fitScan: p('M3 19C6 9 12 6 21 6') + [[3.5, 13.5], [8, 14], [8.5, 6.5], [13, 10.5], [15, 4], [19, 9.5]].map(([x, y]) => dot(x, y, 1.5)).join(''),
  volume: CUBE + `<path d="M4 12l8 4.5 8-4.5v4.5L12 21l-8-4.5z" fill="currentColor" fill-opacity="0.35" stroke="none"/>`,
  review: p('M8 4H5v17h14V4h-3M8 2.5h8v3.5H8zM8.5 11l1.2 1.2 2.3-2.5M8.5 16.5l1.2 1.2 2.3-2.5M14.5 11.5h2M14.5 17h2'),
  readRounds: p('M4 20v-7a9 9 0 0 1 9-9h7M13 13L6.7 6.7') + dot(13, 13, 1.5) + p('M10.5 6.5L6.7 6.7l-.2 3.8'),
  tryRound: p('M4 20v-8a8 8 0 0 1 8-8h8') + dash('M8 20v-5a7 7 0 0 1 7-7h5M12 20v-2a6 6 0 0 1 6-6h2', '2 1.8'),
  refit: p('M19.5 9A8 8 0 0 0 5 8M4.5 15A8 8 0 0 0 19 16M5 3.5V8h4.5M19 20.5V16h-4.5') + dot(12, 12, 1.8),
  bodyCheck: p('M20 11V7.5L12 3 4 7.5v9l8 4.5M4 7.5l8 4.5 8-4.5M12 12v4M14.5 18l2.5 2.5 5-5.5'),
  bodySection: p('M4 5h16v14H4zM9.5 9.5h5v5h-5zM4 9l4-4M4 14L9.5 8.5M4.5 18.5l5-5M9 19l4.5-4.5M14 19l6-6M14.5 9.5L19 5M18.5 19l1.5-1.5M14.5 13.5L20 8'),
  probe: p('M17 3l4 4-8.5 8.5-4-4zM8.5 11.5L7 17l5.5-1.5M7 17l-3 3') + dot(3.7, 20.3, 1.5),
  clearance: p('M2.5 4.5H7v15H2.5M21.5 4.5H17v15h4.5M9 12h6M10.8 10L8.8 12l2 2M13.2 10l2 2-2 2'),

  // ---- Studio: the tree
  suppress: dash(`${BOX}`, '2.5 2') + p('M4 20L20 4'),
  rollback: p('M16 3v18M13 3h6M13 21h6M11 12H3M6 8.5L2.7 12 6 15.5'),
  moveUp: p('M12 20V7M7 11.5l5-5 5 5M5 3h14'),
  moveDown: p('M12 4v13M7 12.5l5 5 5-5M5 21h14'),
  body: CUBE,
  scan: p('M3 7.5V3h4.5M16.5 3H21v4.5M21 16.5V21h-4.5M7.5 21H3v-4.5') + [[8, 8.5], [12, 7], [16, 8.5], [7.5, 12.5], [12, 11.5], [16.5, 12.5], [9, 16.5], [14.5, 16.5]].map(([x, y]) => dot(x, y, 1.1)).join(''),
}

export const hasIcon = (name) => typeof name === 'string' && Object.hasOwn(ICONS, name)

/** What goes into an attribute here: a class or a number of the page's own, kept from ending it. */
const attr = (v) => String(v).replace(/[^\w .-]/g, '')

/** An inline SVG as text, in the colour of the text round it; an unknown name gives the 'tool' icon. */
export function icon(name, { size = 20, cls = '' } = {}) {
  return `<svg class="ico${cls ? ` ${attr(cls)}` : ''}" viewBox="0 0 24 24" width="${attr(size)}" height="${attr(size)}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[hasIcon(name) ? name : 'tool']}</svg>`
}

/** The same as an element. */
export function iconEl(name, opts) {
  const made = document.createElement('template')
  made.innerHTML = icon(name, opts)
  return made.content.firstElementChild
}

/** Every element under root with data-icon="name" and no icon yet gets its icon as its first child. data-icon-size: its size, 20 px unless said. */
export function decorate(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.querySelector(':scope > .ico')) continue
    el.prepend(iconEl(el.dataset.icon, { size: Number(el.dataset.iconSize) || 20 }))
  }
}
