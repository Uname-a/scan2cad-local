// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part to print for calibrating a 3D scanner (calibration.js; the idea is
// scan2stl's printed calibration part, here in 3D): a frame with square posts
// of different heights, a ball on each, and one flat-topped tower.
//
// The balls are for the scanner. A ball's centre stays where it is when the
// scanned surface sits proud or sunk (spray, glare, a thick skin), which a
// distance between two faces does not. They stand at different heights, so X,
// Y and Z are all seen, and no two ways of laying the part give the same
// distances between them.
//
// The posts and the tower are for the calipers. Each length is the difference
// of two readings taken the same way: across two posts less across one is the
// distance between the posts' middles, and so between the balls on them,
// however fat the printer lays its walls; the tower less the base is a height
// free of how the first layer was squashed.

export const BALL_R = 8
/** From a post's top to the middle of the ball on it. */
const NECK = 10
const NECK_R = 4
export const BAR = 16
export const BASE = 8
export const TOWER = 78
export const PITCH = { x: 110, y: 90 }
const PX = PITCH.x / 2
const PY = PITCH.y / 2
const H = BAR / 2

/** Posts with a ball: their middle and the height of their top. */
const POSTS = [
  [-PX, -PY, 20], [PX, -PY, 36], [PX, PY, 56], [-PX, PY, 28],
  [0, -PY, 48], [0, PY, 16], [PX, 0, 24],
]
/** The balls' middles as drawn, mm: the part's middle at x = y = 0, Z up as printed. */
export const BALLS = POSTS.map(([x, y, z]) => [x, y, z + NECK])

/**
 * What the calipers read: the two readings of each direction (over, less) and
 * what each is as drawn. The drawn distance is over − less.
 */
export const READINGS = {
  x: { over: 'x', less: 'wx', drawn: [PITCH.x + BAR, BAR] },
  y: { over: 'y', less: 'wy', drawn: [PITCH.y + BAR, BAR] },
  z: { over: 'z', less: 't', drawn: [TOWER, BASE] },
}

/** The part's triangles, nine numbers each, mm, outward. */
export function partTriangles() {
  const out = []
  const tri = (a, b, c) => out.push([...a, ...b, ...c])
  // The frame, posts and tower: boxes on a grid of their own lines, so the skin is closed and no face overlaps another.
  const xs = [-PX - H, -PX + H, -H, H, PX - H, PX + H]
  const ys = [-PY - H, -PY + H, -H, H, PY - H, PY + H]
  const solids = [...POSTS, [-PX, 0, TOWER]]
  const zs = [...new Set([0, BASE, ...solids.map((p) => p[2])])].sort((a, b) => a - b)
  const onPost = (p, x, y) => Math.abs(p[0] - x) < H && Math.abs(p[1] - y) < H
  const top = (i, j) => {
    const x = (xs[i] + xs[i + 1]) / 2
    const y = (ys[j] + ys[j + 1]) / 2
    const post = solids.find((p) => onPost(p, x, y))
    if (post) return post[2]
    return Math.abs(x) > PX - H || Math.abs(y) > PY - H ? BASE : 0
  }
  const tops = xs.slice(1).map((_, i) => ys.slice(1).map((__, j) => top(i, j)))
  const at = (i, j) => tops[i]?.[j] ?? 0
  const quad = (a, b, c, d) => {
    tri(a, b, c)
    tri(a, c, d)
  }
  // A wall between two neighbouring columns, cut at every height a corner lies at, so edges meet edges.
  const wall = (p, q, lo, hi) => {
    const cuts = zs.filter((z) => z >= lo && z <= hi)
    for (let k = 0; k + 1 < cuts.length; k++) quad([...p, cuts[k]], [...q, cuts[k]], [...q, cuts[k + 1]], [...p, cuts[k + 1]])
  }
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < ys.length; j++) {
      const h = at(i, j)
      if (!(h > 0)) continue
      const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]]
      quad([x0, y0, 0], [x0, y1, 0], [x1, y1, 0], [x1, y0, 0])
      const post = POSTS.find((p) => onPost(p, (x0 + x1) / 2, (y0 + y1) / 2))
      if (post) ballOn(tri, post)
      else quad([x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h])
      if (h > at(i + 1, j)) wall([x1, y0], [x1, y1], at(i + 1, j), h)
      if (h > at(i - 1, j)) wall([x0, y1], [x0, y0], at(i - 1, j), h)
      if (h > at(i, j + 1)) wall([x1, y1], [x0, y1], at(i, j + 1), h)
      if (h > at(i, j - 1)) wall([x0, y0], [x1, y0], at(i, j - 1), h)
    }
  }
  return out
}

/** A post's top with its neck and ball: 45° under the ball, so it prints without support. */
function ballOn(tri, [cx, cy, top]) {
  const N = 48
  const STEPS = 20
  const s = Math.SQRT1_2
  // Up the neck, out along the cone that touches the ball 45° below its middle, then round the ball.
  const profile = [[NECK_R, 0], [NECK_R, NECK - 2 * BALL_R * s + NECK_R], [BALL_R * s, NECK - BALL_R * s]]
  for (let k = 1; k < STEPS; k++) {
    const a = -Math.PI / 4 + ((Math.PI * 3) / 4) * (k / STEPS)
    profile.push([BALL_R * Math.cos(a), NECK + BALL_R * Math.sin(a)])
  }
  const p = ([r, z], k) => {
    const a = (2 * Math.PI * (k % N)) / N
    return [cx + r * Math.cos(a), cy + r * Math.sin(a), top + z]
  }
  for (let m = 0; m + 1 < profile.length; m++) {
    for (let k = 0; k < N; k++) {
      const [a, b, c, d] = [p(profile[m], k), p(profile[m], k + 1), p(profile[m + 1], k + 1), p(profile[m + 1], k)]
      tri(a, b, c)
      tri(a, c, d)
    }
  }
  const pole = [cx, cy, top + NECK + BALL_R]
  for (let k = 0; k < N; k++) tri(p(profile.at(-1), k), p(profile.at(-1), k + 1), pole)
  // The post's square top, from the neck out to its four corners.
  const corners = [[H, H], [-H, H], [-H, -H], [H, -H]].map(([x, y]) => [cx + x, cy + y, top])
  const q = N / 4
  for (let c = 0; c < 4; c++) {
    for (let k = c * q; k < (c + 1) * q; k++) tri(p(profile[0], k), corners[c], p(profile[0], k + 1))
    tri(p(profile[0], (c + 1) * q), corners[c], corners[(c + 1) % 4])
  }
}

/** The part as a binary STL. */
export function partStl() {
  const tris = partTriangles()
  const b = Buffer.alloc(84 + tris.length * 50)
  b.write('Scan2CAD Local scanner calibration part, units: mm', 0, 'latin1')
  b.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => {
    const o = 84 + i * 50
    const u = [t[3] - t[0], t[4] - t[1], t[5] - t[2]]
    const v = [t[6] - t[0], t[7] - t[1], t[8] - t[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    n.forEach((x, k) => b.writeFloatLE(x / l, o + 4 * k))
    t.forEach((x, k) => b.writeFloatLE(x, o + 12 + 4 * k))
  })
  return b
}

/** The part as a 3MF's files ({ name, data }), millimetres said in it (zip.js zipFiles makes the file). */
export function part3mfEntries() {
  const ids = new Map()
  const verts = []
  const faces = partTriangles().map((t) =>
    [0, 3, 6].map((o) => {
      const key = [0, 1, 2].map((k) => String(Number(t[o + k].toFixed(5)) + 0)).join(' ')
      if (!ids.has(key)) {
        ids.set(key, verts.length)
        verts.push(key.split(' '))
      }
      return ids.get(key)
    }),
  )
  const mesh = `<mesh><vertices>${verts.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${faces.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh>`
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
  return [
    {
      name: '[Content_Types].xml',
      data: Buffer.from(`${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`),
    },
    {
      name: '_rels/.rels',
      data: Buffer.from(`${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`),
    },
    {
      name: '3D/3dmodel.model',
      data: Buffer.from(`${xml}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">Scan2CAD Local scanner calibration part</metadata><resources><object id="1" type="model">${mesh}</object></resources><build><item objectid="1"/></build></model>`),
    },
  ]
}
