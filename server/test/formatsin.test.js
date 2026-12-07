// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Every format in (CLEANUP.md K61): glTF and GLB, FBX (binary and text), OBJ
// with its MTL and picture, a textured PLY, text and CSV clouds with any
// separator and a header, and the marker files (Shining's P3, text lists).
// The meshes in test/fixtures/k61 were written by Blender 5.0's own
// exporters (a 20 mm cube, red where x > 0 and blue elsewhere as vertex
// colour, and tex.png on it: red on the left half, blue on the right, the
// top half's green up). The text FBX, the PLYs and the marker files are
// written here from their published descriptions; P3 and the marker lists
// have none, so theirs are the guesses the reader makes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPicture, sampleAt } from '../src/cloud/picturefile.js'
import { readMesh, readFbxTree, plyTextureColours, meshAsPly } from '../src/cloud/meshread.js'
import { readPointCloud, textLayout } from '../src/pointcloud.js'
import { importScans } from '../src/cloud/clean.js'
import { scanPoints, scanTriangles } from '../src/scanfile.js'
import { chooseUnits } from '../src/units.js'
import { classifyInputs } from '../src/meshprep.js'
import { markerFilesIn, readMarkerList, readMarkerText, writeMarkerFile, writeP3 } from '../src/cloud/markerfile.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const FIX = path.join(here, 'fixtures', 'k61')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-formats-in-'))

const RED = [220, 200, 30] // the picture's top left (v up: v > 0.5)
const BLUE = [30, 40, 220] // its bottom right
const near = (a, b, tol = 6) => a.every((x, i) => Math.abs(x - b[i]) <= tol)

/** The colour of the vertex nearest p. */
function colourAt(m, p) {
  let best = -1
  let d = Infinity
  for (let i = 0; i < m.count; i++) {
    const e = Math.hypot(m.positions[3 * i] - p[0], m.positions[3 * i + 1] - p[1], m.positions[3 * i + 2] - p[2])
    if (e < d) {
      d = e
      best = i
    }
  }
  return [...m.colors.subarray(3 * best, 3 * best + 3)]
}

function boxOf(m) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < m.count; i++)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], m.positions[3 * i + a])
      hi[a] = Math.max(hi[a], m.positions[3 * i + a])
    }
  return [lo, hi].map((v) => v.map((x) => +x.toFixed(4)))
}

test('pictures: PNG and baseline JPEG (4:2:0, 4:4:4, with restart marks) read to their colours; a progressive JPEG refused', () => {
  for (const f of ['tex.png', 'tex.jpg', 'tex444.jpg', 'tex_rst.jpg']) {
    const p = readPicture(fs.readFileSync(path.join(FIX, f)))
    assert.equal(p.width, 32, f)
    assert.equal(p.height, 32, f)
    const px = (x, y) => [...p.data.subarray(3 * (y * 32 + x), 3 * (y * 32 + x) + 3)]
    assert.ok(near(px(4, 4), RED), `${f} ${px(4, 4)}`)
    assert.ok(near(px(28, 28), BLUE), `${f} ${px(28, 28)}`)
    // v counts up from the bottom row: (0.25, 0.75) is the top left.
    assert.ok(near(sampleAt(p, 0.25, 0.75, [0, 0, 0]), RED), f)
  }
  assert.throws(() => readPicture(fs.readFileSync(path.join(FIX, 'tex_prog.jpg'))), /progressive JPEG is not read/)
  assert.throws(() => readPicture(Buffer.from('not a picture')), /Not a PNG or JPEG/)
})

test("Blender's OBJ, GLB, glTF and FBX: every one read whole, 20 mm, with its normals and its colour", () => {
  const want = [
    ['blender.obj', 'textured'],
    ['blender_vc.obj', 'vertex'],
    ['blender.glb', 'vertex'],
    ['blender_sep.gltf', 'textured'],
    ['blender.fbx', 'vertex'],
    ['blender_tex.fbx', 'textured'],
  ]
  for (const [f, kind] of want) {
    const m = readMesh(path.join(FIX, f))
    assert.equal(m.triangles.length / 3, 12, f)
    assert.deepEqual(m.notes, [], f)
    // glTF is in metres: Blender wrote the cube 20 units across, as it was.
    assert.deepEqual(boxOf(m), [[-10, -10, -10], [10, 10, 10]], f)
    assert.ok(m.normals, `${f} has normals`)
    for (let i = 0; i < m.count; i++) assert.ok(Math.abs(Math.hypot(...m.normals.subarray(3 * i, 3 * i + 3)) - 1) < 1e-5, f)
    assert.ok(m.colors, `${f} has colour`)
    if (kind === 'vertex') {
      // Red where x > 0, blue elsewhere: a vertex's own.
      assert.deepEqual(colourAt(m, [10, 10, 10]), [255, 0, 0], f)
      assert.deepEqual(colourAt(m, [-10, -10, -10]), [0, 0, 255], f)
    } else {
      // From the picture under its corners: no vertex grey, and some red and some blue among them.
      const cols = [...Array(m.count).keys()].map((i) => [...m.colors.subarray(3 * i, 3 * i + 3)])
      assert.ok(cols.some((c) => c[0] > 150 && c[2] < 100), `${f}: some red`)
      assert.ok(cols.some((c) => c[2] > 150 && c[0] < 100), `${f}: some blue`)
    }
  }
})

test('FBX: units by its UnitScaleFactor, into mm; scanPoints and scanTriangles read glTF and FBX in the same order', () => {
  // Blender wrote 0.1 (mm): the cube stays 20 mm.
  assert.deepEqual(chooseUnits(path.join(FIX, 'blender.fbx'), 'in'), { units: 'mm', from: 'the FBX file states its unit' })
  assert.equal(chooseUnits(path.join(FIX, 'blender.glb'), null).units, 'm')
  // One written in other units is opened as chosen.
  assert.equal(chooseUnits(path.join(FIX, 'blender.glb'), 'mm').units, 'mm')
  for (const f of ['blender.glb', 'blender.fbx', 'blender_sep.gltf']) {
    const m = readMesh(path.join(FIX, f))
    assert.deepEqual([...scanPoints(path.join(FIX, f), Infinity)], [...m.positions], f)
    const t = scanTriangles(path.join(FIX, f))
    assert.deepEqual([...t.triangles], [...m.triangles], f)
  }
})

/** A text FBX, as Autodesk's FBX 7.4 writes one: a triangle and a square, metres (UnitScaleFactor 100), moved 5 m. */
const TEXT_FBX = `; FBX 7.4.0 project file
; ----------------------------------------------------
FBXHeaderExtension:  {
	FBXHeaderVersion: 1003
	FBXVersion: 7400
	Creator: "test"
}
GlobalSettings:  {
	Version: 1000
	Properties70:  {
		P: "UpAxis", "int", "Integer", "",2
		P: "UnitScaleFactor", "double", "Number", "",100
	}
}
Objects:  {
	Geometry: 100, "Geometry::part", "Mesh" {
		Vertices: *15 {
			a: 0,0,0,1,0,0,0,1,0,
1,1,0,2,1,0
		}
		PolygonVertexIndex: *7 {
			a: 0,1,-3,1,4,3,-3
		}
		GeometryVersion: 124
		LayerElementNormal: 0 {
			Version: 101
			Name: ""
			MappingInformationType: "ByVertice"
			ReferenceInformationType: "Direct"
			Normals: *15 {
				a: 0,0,1,0,0,1,0,0,1,0,0,1,0,0,2
			}
		}
		LayerElementColor: 0 {
			Version: 101
			Name: "Col"
			MappingInformationType: "ByPolygonVertex"
			ReferenceInformationType: "IndexToDirect"
			Colors: *8 {
				a: 1,0,0,1,0,0.5,0,1
			}
			ColorIndex: *7 {
				a: 0,0,0,1,1,1,1
			}
		}
	}
	Model: 200, "Model::part", "Mesh" {
		Version: 232
		Properties70:  {
			P: "Lcl Translation", "Lcl Translation", "", "A",5,0,0
		}
		Shading: Y
		Culling: "CullingOff"
	}
}
Connections:  {
	;Model::part, Model::RootNode
	C: "OO",200,0
	;Geometry::part, Model::part
	C: "OO",100,200
}
`

test('a text FBX (the layout Autodesk publishes): its polygons fanned, its model moved, metres into mm, colour by corner', () => {
  const tree = readFbxTree(Buffer.from(TEXT_FBX))
  assert.deepEqual(tree.map((n) => n.name), ['FBXHeaderExtension', 'GlobalSettings', 'Objects', 'Connections'])
  const f = path.join(tmp, 'text.fbx')
  fs.writeFileSync(f, TEXT_FBX)
  const m = readMesh(f)
  assert.equal(m.count, 5)
  // The square (1, 4, 3, 2) fanned into two.
  assert.deepEqual([...m.triangles], [0, 1, 2, 1, 4, 3, 1, 3, 2])
  // 1 unit = 100 cm = 1000 mm; moved 5 units along x.
  assert.deepEqual([...m.positions.subarray(0, 6)], [5000, 0, 0, 6000, 0, 0])
  assert.deepEqual([...m.normals.subarray(12, 15)], [0, 0, 1])
  assert.deepEqual([...m.colors.subarray(0, 3)], [255, 0, 0])
  // Vertex 1 is in both polygons: red once, green once.
  assert.deepEqual([...m.colors.subarray(3, 6)], [128, 64, 0])
  assert.deepEqual([...m.colors.subarray(12, 15)], [0, 128, 0])
})

test('a glTF needing compression it does not read is refused in words; its points-only primitive read as a cloud', () => {
  const draco = path.join(tmp, 'draco.gltf')
  fs.writeFileSync(draco, JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }))
  assert.throws(() => readMesh(draco), /KHR_draco_mesh_compression.*export it without compression/)
  // Three points, mode 0, in a data URI; moved by its node's matrix.
  const pos = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]).buffer)
  const pts = path.join(tmp, 'points.gltf')
  fs.writeFileSync(pts, JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 1, 1, 1] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] }],
    buffers: [{ byteLength: 36, uri: `data:application/octet-stream;base64,${pos.toString('base64')}` }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
  }))
  const m = readMesh(pts)
  assert.equal(m.triangles.length, 0)
  // glTF's Y up made Z up: (x, y, z) to (x, −z, y).
  assert.deepEqual([...m.positions], [1, -1, 1, 3, -1, 1, 1, -1, 5])
})

/**
 * A binary PLY of a 10 mm square, k × k vertices, two triangles a cell, naming tex.png: by per-vertex s t, or by faces'
 * texcoord lists. Its first vertex at the picture's (0.1, 0.1), its last at (0.9, 0.9).
 */
function texturedPly(dir, how, k = 2) {
  fs.copyFileSync(path.join(FIX, 'tex.png'), path.join(dir, 'tex.png'))
  const verts = []
  const uv = []
  for (let j = 0; j < k; j++)
    for (let i = 0; i < k; i++) {
      verts.push([(10 * i) / (k - 1), (10 * j) / (k - 1), 0])
      uv.push([0.1 + (0.8 * i) / (k - 1), 0.1 + (0.8 * j) / (k - 1)])
    }
  const faces = []
  for (let j = 0; j + 1 < k; j++)
    for (let i = 0; i + 1 < k; i++) {
      const a = j * k + i
      faces.push([a, a + 1, a + k + 1], [a, a + k + 1, a + k])
    }
  const st = how === 'vertex'
  const head = `ply\nformat binary_little_endian 1.0\ncomment TextureFile tex.png\nelement vertex ${verts.length}\nproperty float x\nproperty float y\nproperty float z\n${st ? 'property float s\nproperty float t\n' : ''}element face ${faces.length}\nproperty list uchar int vertex_indices\n${st ? '' : 'property list uchar float texcoord\n'}end_header\n`
  const parts = [Buffer.from(head, 'latin1')]
  for (const [i, v] of verts.entries()) parts.push(Buffer.from(new Float32Array(st ? [...v, ...uv[i]] : v).buffer))
  for (const f of faces) {
    parts.push(Buffer.from([3]), Buffer.from(new Int32Array(f).buffer))
    if (!st) parts.push(Buffer.from([6]), Buffer.from(new Float32Array(f.flatMap((k) => uv[k])).buffer))
  }
  const file = path.join(dir, `square-${how}.ply`)
  fs.writeFileSync(file, Buffer.concat(parts))
  return file
}

test("a textured PLY: its picture's colour on its vertices, by per-vertex UVs or by the faces' texcoords", () => {
  for (const how of ['vertex', 'face']) {
    const dir = fs.mkdtempSync(path.join(tmp, `ply-${how}-`))
    const file = texturedPly(dir, how)
    const t = plyTextureColours(file, 4)
    assert.deepEqual(t.notes, [])
    const c = (i) => [...t.colors.subarray(3 * i, 3 * i + 3)]
    // (0.1, 0.1): bottom left, red with little green; (0.9, 0.9): top right, blue with green.
    assert.ok(near(c(0), [220, 40, 30]), `${how} ${c(0)}`)
    assert.ok(near(c(3), [30, 200, 220]), `${how} ${c(3)}`)
    // Its picture missing: said, no colour.
    fs.rmSync(path.join(dir, 'tex.png'))
    assert.deepEqual(plyTextureColours(file, 4), { colors: null, notes: ['its picture tex.png is not beside it'] })
  }
})

test('text and CSV clouds: any separator, decimal commas, a header naming the columns in any order', () => {
  const n = 150
  const rows = (fn) => Array.from({ length: n }, (_, i) => fn(i, i % 10, Math.floor(i / 10)))
  const files = {
    'comma.csv': ['x,y,z,red,green,blue', ...rows((i, a, b) => `${a}.5,${b},${i % 3},${i % 256},0,255`)],
    'semicolon.csv': ['"X";"Y";"Z";"Intensity"', ...rows((i, a, b) => `${a},5;${b};${i % 3};0,${i % 10}`)],
    'tab.txt': ['Nx\tX [mm]\tY [mm]\tZ [mm]\tNy\tNz', ...rows((i, a, b) => `0\t${a}.5\t${b}\t${i % 3}\t0\t1`)],
    'spaces-commas.txt': rows((i, a, b) => `${a},5 ${b} ${i % 3}`),
    'bar.txt': ['x|y|z', ...rows((i, a, b) => `${a}.5|${b}|${i % 3}`)],
  }
  for (const [name, lines] of Object.entries(files)) {
    const f = path.join(tmp, name)
    fs.writeFileSync(f, lines.join('\r\n'))
    const c = readPointCloud(f)
    assert.equal(c.count, n, name)
    assert.deepEqual([...c.positions.subarray(3 * 23, 3 * 23 + 3)], [3.5, 2, 2], name)
    if (name === 'comma.csv') assert.deepEqual([...c.colors.subarray(3 * 23, 3 * 23 + 3)], [23, 0, 255])
    if (name === 'semicolon.csv') assert.ok(Math.abs(c.intensity[23] - 0.3) < 1e-6)
    if (name === 'tab.txt') assert.deepEqual([...c.normals.subarray(0, 3)], [0, 0, 1])
  }
  assert.equal(textLayout(['x,y,z', '1,2,3', '4,5,6', '7,8,9']).header.x, 0)
})

test('marker files: a P3 as text, numbered or labelled, with a plane by point and normal or by a b c d; a text list by its name', () => {
  const p3 = readMarkerList('scan.p3', Buffer.from('# markers\n1 10 20 30 0 0 1\n2 11 21 31 0 0 1\n3 12 22 32 0 0 1\nCutPlane 0 0 5 0 0 2\n'))
  assert.deepEqual(p3.markers.map((m) => m.centre), [[10, 20, 30], [11, 21, 31], [12, 22, 32]])
  assert.deepEqual(p3.markers[0].normal, [0, 0, 1])
  assert.deepEqual(p3.plane, { point: [0, 0, 5], normal: [0, 0, 1] })
  // Labelled, no number, the plane as ax + by + cz = d.
  const t = readMarkerText('Name,X,Y,Z\nM1,10,20,30\nM2,11,21,31\nplane: 0, 0, 2, 8\n')
  assert.deepEqual(t.markers.map((m) => m.centre), [[10, 20, 30], [11, 21, 31]])
  assert.deepEqual(t.plane, { point: [0, 0, 4], normal: [0, 0, 1] })
  // A binary P3 of the .mkf's layout read so; of another, refused in words.
  assert.deepEqual(readMarkerList('a.p3', writeMarkerFile([[1, 2, 3]])).markers.map((m) => m.centre), [[1, 2, 3]])
  assert.throws(() => readMarkerList('a.p3', Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0])), /not yet read/)
  // writeP3 is read back by the same reader.
  const back = readMarkerList('x.p3', writeP3([{ centre: [1, 2, 3], normal: [0, 1, 0] }, [4, 5, 6]], { point: [0, 0, 1], normal: [0, 0, 1] }))
  assert.deepEqual(back.markers, [{ centre: [1, 2, 3], normal: [0, 1, 0] }, { centre: [4, 5, 6], normal: [0, 0, 1] }])
  assert.deepEqual(back.plane, { point: [0, 0, 1], normal: [0, 0, 1] })
})

test("a cleanup's marker files: a P3 and Shining's *_markers_project.asc go with their scans, used as an .mkf is; the plane kept in the data", () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'markers-'))
  fs.mkdirSync(path.join(dir, 'input'))
  fs.writeFileSync(path.join(dir, 'input', 'Top.p3'), '1 0 0 0\n2 10 0 0\n3 0 10 0\nplane 0 0 -1 0 0 1\n')
  fs.writeFileSync(path.join(dir, 'input', 'Under_markers_project.asc'), '0 0 0\n10 0 0\n0 20 0\n')
  fs.writeFileSync(path.join(dir, 'input', 'mat_markers.txt'), '0 0 0\n10 0 0\n0 20 0\n0 0 30\n')
  const got = markerFilesIn(dir, [{ k: 0, name: 'top.ply' }, { k: 1, name: 'Under.asc' }])
  assert.deepEqual(got.byScan.get(0), [[0, 0, 0], [10, 0, 0], [0, 10, 0]])
  assert.deepEqual(got.byScan.get(1), [[0, 0, 0], [10, 0, 0], [0, 20, 0]])
  assert.deepEqual(got.planes.get(0), { point: [0, 0, -1], normal: [0, 0, 1] })
  assert.equal(got.frame.name, 'mat_markers.txt')
  assert.deepEqual(got.bad, [])
  // The marker lists are not scans.
  const files = fs.readdirSync(path.join(dir, 'input')).map((f) => path.join(dir, 'input', f))
  assert.deepEqual(classifyInputs(files).clouds, [])
})

test('a cleanup reads every one: its points, colour and normals kept, glTF in metres made mm', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'clean-'))
  const input = path.join(dir, 'input')
  fs.mkdirSync(input)
  for (const f of fs.readdirSync(FIX)) fs.copyFileSync(path.join(FIX, f), path.join(input, f))
  const ply = texturedPly(input, 'face', 12)
  const csv = path.join(input, 'points.csv')
  fs.writeFileSync(csv, ['x;y;z;r;g;b', ...Array.from({ length: 200 }, (_, i) => `${i % 20},5;${Math.floor(i / 20)};0;10;20;30`)].join('\n'))
  const files = [...['blender.obj', 'blender_vc.obj', 'blender.glb', 'blender_sep.gltf', 'blender.fbx', 'blender_tex.fbx'].map((f) => path.join(input, f)), ply, csv]
  const lines = []
  const scans = importScans(dir, files, { log: (l) => lines.push(l) })
  for (const s of scans) {
    assert.ok(s.colors, `${s.name} has colour`)
    if (s.name !== 'points.csv' && !s.name.endsWith('.ply')) assert.ok(s.normals, `${s.name} has normals`)
  }
  const glb = scans.find((s) => s.name === 'blender.glb')
  assert.equal(glb.units, 'm')
  assert.equal(Math.round(glb.bounds.max[0] - glb.bounds.min[0]), 20000)
  assert.equal(Math.round(scans.find((s) => s.name === 'blender.fbx').bounds.max[0]), 10)
  assert.ok(lines.some((l) => /blender_tex\.fbx: 8 points \(fbx mesh, colour, its vertices.*with colour.*with normals/.test(l)), lines.join('\n'))
})

test('a glTF or FBX for the engine: written as a PLY with its faces, colour and normals, its units in its header', () => {
  const out = meshAsPly(path.join(FIX, 'blender.glb'), path.join(tmp, 'converted', 'blender.ply'), 'm')
  const head = fs.readFileSync(out, 'latin1').split('end_header')[0]
  assert.match(head, /units m\n/)
  assert.match(head, /element vertex 24\n/)
  assert.match(head, /element face 12\n/)
  assert.equal(chooseUnits(out, null).units, 'm')
  assert.match(head, /property uchar red\n/)
  assert.match(head, /property float nx\n/)
})
