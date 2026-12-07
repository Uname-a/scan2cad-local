// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A mesh's texture from a Revo Scan project's colour pictures (CLEANUP.md K63): the pictures placed by their markers'
// dots, each triangle coloured from the picture that sees it best, what no frame sees left grey.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { openFrames, readColourCamera, decodeColourPicture } from '../src/capture/brands/revopoint/frames.js'
import { dotOffset, placePictures, textureFromFrames, framesTextureOfJob, writeCaptureSource, framesStamp, MAX_DOT_OFFSET } from '../src/capture/frametexture.js'
import { writePng } from '../src/cloud/texture.js'
import { readPicture, sampleAt } from '../src/cloud/picturefile.js'
import { writeState } from '../src/cloud/clean.js'
import { poseOf, inverse, apply, depthBlob, makeProject, tempDir, removeMade, PLANE } from './revoproject.js'

after(removeMade)

// The colour camera: 1600 × 1200 at full size, looking the way the depth camera does from where it is.
const CC = { fx: 1500, fy: 1500, cx: 800, cy: 600, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }
const project = (cam, pose, p) => {
  const q = apply(inverse(pose), p)
  return [(cam.fx * q[0]) / q[2] + cam.cx, (cam.fy * q[1]) / q[2] + cam.cy]
}

/** A colour picture's blob as Revo keeps it: int32 1, int32 0, int32 the length, then the picture. */
const pictureBlob = (png) => {
  const head = Buffer.alloc(12)
  head.writeInt32LE(1, 0)
  head.writeUInt32LE(png.length, 8)
  return Buffer.concat([head, png])
}

/** A picture w × h whose colour tells where it was taken: red 0.6 × x, green 0.8 × y. */
function rampPicture(w, h) {
  const data = new Uint8Array(3 * w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = 3 * (y * w + x)
      data[o] = Math.round(0.6 * x)
      data[o + 1] = Math.round(0.8 * y)
      data[o + 2] = 50
    }
  return writePng({ width: w, height: h, data })
}

/** A picture w × h, black, with a white dot round each point (in the colour camera's pixels at full size). */
function dotPicture(w, h, points) {
  const k = w / 1600
  const data = new Uint8Array(3 * w * h)
  for (const [u, v] of points) {
    const [cu, cv] = [u * k, v * k]
    for (let y = Math.floor(cv - 4); y <= cv + 4; y++)
      for (let x = Math.floor(cu - 4); x <= cu + 4; x++) if (Math.hypot(x - cu, y - cv) <= 3) data.fill(255, 3 * (y * w + x), 3 * (y * w + x) + 3)
  }
  return writePng({ width: w, height: h, data })
}

/** Triangles as a binary STL. */
function stlOf(tris, file) {
  const buf = Buffer.alloc(84 + 50 * tris.length)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((p, c) => p.forEach((v, a) => buf.writeFloatLE(v, 84 + 50 * i + 12 + 12 * c + 4 * a))))
  fs.writeFileSync(file, buf)
  return file
}

// Six markers on z = 300, well apart in the picture.
const MARKERS = [-60, 0, 60].flatMap((x) => [-40, 40].map((y) => [x, y, 300]))

test('the colour camera and a picture blob are read, and what is not one refused', () => {
  const dir = makeProject({ frames: [], colour: CC })
  const cam = readColourCamera(dir)
  assert.ok(Math.abs(cam.fx - 1500) < 1e-3 && Math.abs(cam.cy - 600) < 1e-3)
  assert.deepEqual([cam.width, cam.height, cam.bgr], [1600, 1200, true])
  assert.deepEqual(cam.R, CC.R)
  assert.equal(readColourCamera(makeProject({ frames: [] })), null)
  const png = rampPicture(8, 6)
  assert.deepEqual(decodeColourPicture(new Uint8Array(pictureBlob(png))), png)
  assert.equal(decodeColourPicture(new Uint8Array(8)), null)
  const short = pictureBlob(png).subarray(0, 40)
  assert.equal(decodeColourPicture(new Uint8Array(short)), null)
})

test('a picture placed by the pose it was taken from has its dots on its markers; a few mm off, not', () => {
  const taken = poseOf(0, [0, 0, 0])
  const pic = readPicture(dotPicture(800, 600, MARKERS.map((p) => project(CC, taken, p))))
  const cc = { ...CC, width: 1600, height: 1200 }
  assert.ok(dotOffset(pic, cc, taken, MARKERS) < 1)
  const off = dotOffset(pic, cc, poseOf(0, [2, 0, 0]), MARKERS)
  assert.ok(Math.abs(off - 10) < 1.5, `2 mm at 300 mm is 10 px at 1500: ${off}`)
  // Too few markers in view to say.
  assert.equal(dotOffset(pic, cc, taken, MARKERS.slice(0, 4)), null)
})

test('each picture is placed by the frame whose pose puts its dots on its markers, and one none places is left out', () => {
  const cc = { ...CC, width: 1600, height: 1200 }
  // Frames 0–3 share a picture taken from frame 2's place; frames 4–7 one taken 3 mm from all of theirs.
  const poses = [poseOf(0, [12, 0, 0]), poseOf(0, [6, 0, 0]), poseOf(0, [0, 0, 0]), poseOf(0, [-6, 0, 0]), ...Array(4).fill(poseOf(0, [30, 0, 0]))]
  const first = dotPicture(800, 600, MARKERS.map((p) => project(CC, poses[2], p)))
  const second = dotPicture(800, 600, MARKERS.map((p) => project(CC, poseOf(0, [33, 0, 0]), p)))
  const reader = {
    info: { colourCamera: cc },
    picture: (id) => (id < 4 ? first : second),
    markers: (id) => MARKERS.map((w) => ({ position: apply(inverse(poses[id]), w) })),
  }
  const lines = []
  const placed = placePictures(reader, [0, 1, 2, 3, 4, 5, 6, 7], (id) => poses[id], { log: (l) => lines.push(l) })
  assert.equal(placed.length, 1)
  assert.equal(placed[0].picture, 0)
  assert.equal(placed[0].at, 2)
  assert.ok(placed[0].off < 1)
  assert.match(lines[0], new RegExp(`1 placed.*1 left out, no frame placing them within ${MAX_DOT_OFFSET} px`))
  // No markers: the next frame's pose.
  const bare = placePictures({ ...reader, markers: () => [] }, [0, 1, 2, 3], (id) => poses[id])
  assert.deepEqual(bare, [{ picture: 0, at: 1, off: null }])
})

/** A project of three frames seeing PLANE, scanned in colour: one picture, taken from frame 1's place, kept with all three. */
function colourProject() {
  const poses = [poseOf(0, [20, 0, 0]), poseOf(0, [0, 0, 0]), poseOf(0, [-20, 0, 0])]
  const png = rampPicture(400, 300)
  const frames = poses.map((pose) => ({ pose, blob: depthBlob(pose, 160, 120, 1), picture: pictureBlob(png) }))
  return { dir: makeProject({ frames, markers: false, colour: CC }), poses }
}

/** The PLANE cut in triangles over x −40…40, y −30…30, and one triangle behind it no frame can see. */
function planeTriangles() {
  const tris = []
  const at = (x, y) => [x, y, PLANE(x, y)]
  for (let x = -40; x < 40; x += 10)
    for (let y = -30; y < 30; y += 10) {
      tris.push([at(x, y), at(x + 10, y), at(x + 10, y + 10)], [at(x, y), at(x + 10, y + 10), at(x, y + 10)])
    }
  tris.push([
    [0, 0, 400],
    [5, 0, 400],
    [0, 5, 400],
  ])
  return tris
}

test('a mesh is coloured from the picture that sees it, placed by the frame after, and what none sees is left grey', async () => {
  const { dir, poses } = colourProject()
  const reader = await openFrames(dir, { workDir: tempDir('s2c-ft-work-') })
  try {
    assert.ok(reader.info.colourCamera)
    assert.ok(reader.picture(0)?.length > 100)
    // The cleanup moved the scan 10 mm along x: the mesh is there.
    const shift = [10, 0, 0]
    const tris = planeTriangles()
    const moved = tris.map((t) => t.map((p) => [p[0] + shift[0], p[1], p[2]]))
    const stl = stlOf(moved, path.join(tempDir('s2c-ft-'), 'mesh.stl'))
    const scanPose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...shift, 1]
    const lines = []
    const got = textureFromFrames(stl, reader, { scanPose, log: (l) => lines.push(l) })
    assert.equal(got.frames, 1)
    assert.equal(got.seen, tris.length - 1)
    assert.equal(got.unseen, 1)
    assert.match(lines.join('\n'), /Colour pictures: 1 placed/)
    const rgb = new Uint8Array(3)
    let worst = 0
    let byOwn = 0
    for (let t = 0; t < tris.length - 1; t++) {
      const uc = (got.uv[6 * t] + got.uv[6 * t + 2] + got.uv[6 * t + 4]) / 3
      const vc = (got.uv[6 * t + 1] + got.uv[6 * t + 3] + got.uv[6 * t + 5]) / 3
      sampleAt(got.picture, uc, vc, rgb)
      const mid = [0, 1, 2].map((a) => (tris[t][0][a] + tris[t][1][a] + tris[t][2][a]) / 3)
      const [u, v] = project(CC, poses[1], mid).map((c) => c / 4)
      // Revo's pictures decode blue first: the red of the ramp comes out as blue.
      worst = Math.max(worst, Math.abs(rgb[2] - 0.6 * u), Math.abs(rgb[1] - 0.8 * v), Math.abs(rgb[0] - 50))
      byOwn = Math.max(byOwn, Math.abs(rgb[2] - 0.6 * (project(CC, poses[0], mid)[0] / 4)))
    }
    assert.ok(worst < 3, `colours within 3 of the picture's at frame 1's place: ${worst}`)
    assert.ok(byOwn > 10, `and not where frame 0's own pose puts them: ${byOwn}`)
    // The one behind the plane: grey.
    const t = tris.length - 1
    sampleAt(got.picture, (got.uv[6 * t] + got.uv[6 * t + 2] + got.uv[6 * t + 4]) / 3, (got.uv[6 * t + 1] + got.uv[6 * t + 3] + got.uv[6 * t + 5]) / 3, rgb)
    assert.deepEqual([...rgb], [128, 128, 128])
  } finally {
    reader.close()
  }
})

test('a job whose take recorded its project gets the texture from it; a project changed since, none', async () => {
  const { dir } = colourProject()
  const job = tempDir('s2c-ft-job-')
  writeState(job, { scans: [{ name: 'take.ply', pose: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] })
  writeCaptureSource(job, { brand: 'revopoint', dir, project: 'made up', file: 'take.ply', stamp: framesStamp(dir), skip: [], poses: [] })
  const stl = stlOf(planeTriangles(), path.join(job, 'mesh.stl'))
  const got = await framesTextureOfJob(job, stl)
  assert.equal(got.from, 'frames')
  assert.equal(got.seen + got.unseen, planeTriangles().length)
  assert.equal(Buffer.from(got.png.subarray(1, 4)).toString(), 'PNG')
  assert.equal(fs.existsSync(path.join(job, 'texturing')), false)
  // The project changed since the take: no texture, and said.
  writeCaptureSource(job, { brand: 'revopoint', dir, project: 'made up', file: 'take.ply', stamp: 'other', skip: [], poses: [] })
  const lines = []
  assert.equal(await framesTextureOfJob(job, stl, { log: (l) => lines.push(l) }), null)
  assert.match(lines[0], /gone or has changed/)
  // No source recorded: none.
  assert.equal(await framesTextureOfJob(tempDir('s2c-ft-none-'), stl), null)
})
