// SPDX-License-Identifier: AGPL-3.0-only
// The part's own shape drawn on it (PARITY.md X30): each look as meshes that
// lie on the part's faces in place of their colours (shell-stage.js setOver),
// so that what hides or cuts the faces hides and cuts them too. Stripes and
// the room are mirrored in the skin by the card; the rest are colours worked
// out beforehand (bodymaths.js, server bodyshape.js).

import * as THREE from 'three'
import { bendColour, strongest } from './bodymaths.js'

/** Between the faces, which the stage pushes back by one, and the edges on them. */
const BETWEEN = { polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 0.5 }
const skin = (more) => {
  const m = new THREE.MeshStandardMaterial({ metalness: 0.05, roughness: 0.75, side: THREE.DoubleSide, ...BETWEEN, ...more })
  // The colours are read: in the shade too they keep a third of their own light.
  m.onBeforeCompile = (sh) => (sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += 0.35 * diffuseColor.rgb;'))
  m.customProgramCacheKey = () => 'shape'
  return m
}

/** The part's faces' own triangles with colours of ours: from is the stage's faceParts().shape. */
function onFaces(from, colours) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', from.getAttribute('position'))
  g.setAttribute('normal', from.getAttribute('normal'))
  g.setIndex(from.index)
  g.userData.shares = true
  if (colours) g.setAttribute('color', new THREE.BufferAttribute(colours, 3, true))
  return g
}

/** Each face in a colour of its own, by its number; one without keeps a pale grey. parts: the stage's faceParts(). */
export function tintLook({ shape, read }, colours) {
  const all = new Float32Array(read.positions.length)
  const grey = new THREE.Color('#c3c9d2')
  read.faces.forEach(({ tris: [from, n] }, i) => {
    const c = colours.has(i) ? new THREE.Color(colours.get(i)) : grey
    for (let k = 3 * from; k < 3 * (from + n); k++) c.toArray(all, 3 * read.indices[k])
  })
  const g = onFaces(shape, null)
  g.setAttribute('color', new THREE.BufferAttribute(all, 3))
  return [new THREE.Mesh(g, skin({ vertexColors: true }))]
}

/** Pieces of the skin (body.worker.js), each in its colour. */
export function piecesLook({ positions, normals }, colours) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3, true))
  return [new THREE.Mesh(g, skin({ vertexColors: true }))]
}

/** Coloured by how it bends; bends: two numbers a corner; radius: where the colours are full, mm. */
export function bendLook(shape, bends, radius) {
  const colours = new Uint8Array((3 * bends.length) / 2)
  for (let c = 0; c < bends.length / 2; c++) colours.set(bendColour(strongest(bends[2 * c], bends[2 * c + 1]), radius).map((x) => Math.round(255 * x)), 3 * c)
  return [new THREE.Mesh(onFaces(shape, colours), skin({ vertexColors: true }))]
}

// ---- mirrored in the skin

const VERTEX = `
varying vec3 vSeen;
varying vec3 vNormalHere;
#include <clipping_planes_pars_vertex>
void main() {
  #include <begin_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vSeen = mvPosition.xyz;
  vNormalHere = normalMatrix * normal;
}`
/** Flat, every place is looked at the same way. */
const SEEN = `
uniform bool flatView;
uniform mat3 upright;
varying vec3 vSeen;
varying vec3 vNormalHere;
#include <clipping_planes_pars_fragment>
/** The way the eye's ray leaves the skin, in the view's own axes. */
vec3 leaves(out vec3 n, out vec3 eye) {
  eye = flatView ? vec3( 0.0, 0.0, -1.0 ) : normalize( vSeen );
  n = normalize( vNormalHere );
  if ( dot( n, eye ) > 0.0 ) n = -n;
  return reflect( eye, n );
}`
const STRIPES = `${SEEN}
uniform float count;
uniform bool across;
void main() {
  #include <clipping_planes_fragment>
  vec3 n;
  vec3 eye;
  vec3 r = leaves( n, eye );
  // Long lamps side by side behind the eye: how far the ray goes to a side.
  float at = asin( clamp( across ? r.y : r.x, -1.0, 1.0 ) ) / 3.14159265 * count;
  float edge = max( fwidth( at ), 1e-4 );
  float s = abs( fract( at ) - 0.5 );
  float lit = smoothstep( 0.25 - edge, 0.25 + edge, s );
  // Seen edge on, the stripes run together: their middle grey, no flicker.
  lit = mix( lit, 0.5, smoothstep( 0.35, 0.9, edge ) );
  gl_FragColor = vec4( vec3( mix( 0.04, 0.96, lit ) ) * ( 0.82 + 0.18 * abs( n.z ) ), 1.0 );
}`
const ROOM = `${SEEN}
float band( float x, float from, float to, float soft ) { return smoothstep( from - soft, from + soft, x ) * ( 1.0 - smoothstep( to - soft, to + soft, x ) ); }
void main() {
  #include <clipping_planes_fragment>
  vec3 n;
  vec3 eye;
  // The room stands still while the part is turned: in the part's own axes, Z up.
  vec3 r = normalize( upright * leaves( n, eye ) );
  vec3 c = r.z > 0.0 ? mix( vec3( 0.62, 0.66, 0.71 ), vec3( 0.80, 0.84, 0.88 ), r.z ) : mix( vec3( 0.50, 0.47, 0.44 ), vec3( 0.24, 0.22, 0.21 ), -r.z );
  // Where the walls meet the floor, and three windows round it.
  c *= 1.0 - 0.45 * band( r.z, -0.03, 0.0, 0.01 );
  float round = atan( r.y, r.x ) / 6.2831853 + 0.5;
  float pane = band( fract( round * 3.0 ), 0.30, 0.70, 0.004 ) * band( r.z, 0.12, 0.55, 0.008 );
  pane *= 1.0 - band( fract( round * 3.0 ), 0.49, 0.51, 0.003 ) - band( r.z, 0.33, 0.345, 0.004 );
  c = mix( c, vec3( 1.0 ), clamp( pane, 0.0, 1.0 ) );
  // Four long lamps on the ceiling.
  if ( r.z > 0.05 ) {
    vec2 on = r.xy / r.z;
    float lamp = band( abs( on.y ), 0.0, 1.1, 0.02 ) * band( fract( on.x * 1.25 ), 0.38, 0.62, 0.02 ) * band( abs( on.x ), 0.0, 1.6, 0.01 );
    c = mix( c, vec3( 1.0 ), lamp );
  }
  gl_FragColor = vec4( c * ( 0.78 + 0.22 * abs( n.z ) ), 1.0 );
}`

/** look: 'zebra' or 'room'; camera: the view's, whose turn the room stands still against. */
export function mirrorLook(shape, look, { count = 12, across = false, camera }) {
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    clipping: true,
    ...BETWEEN,
    uniforms: { count: { value: count }, across: { value: across }, flatView: { value: false }, upright: { value: new THREE.Matrix3() } },
    vertexShader: VERTEX,
    fragmentShader: look === 'zebra' ? STRIPES : ROOM,
  })
  const o = new THREE.Mesh(onFaces(shape), material)
  o.onBeforeRender = (renderer, scene, seenBy) => {
    material.uniforms.flatView.value = Boolean(seenBy.isOrthographicCamera || camera?.flat)
    material.uniforms.upright.value.setFromMatrix4(seenBy.matrixWorld)
    material.uniformsNeedUpdate = true
  }
  return [o]
}

// ---- the edges by how their faces meet

export const MEET_COLOURS = { contact: '#d1382c', tangent: '#e39b00', curvature: '#1f9d55' }
/** How wide an edge is drawn, px. */
const WIDE = 4
const RIBBON = `
attribute vec3 other;
attribute float side;
attribute vec3 color;
uniform vec2 size;
uniform float wide;
varying vec3 vColour;
#include <clipping_planes_pars_vertex>
void main() {
  vColour = color;
  #include <begin_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vec4 there = projectionMatrix * modelViewMatrix * vec4( other, 1.0 );
  vec2 along = ( there.xy / there.w - gl_Position.xy / gl_Position.w ) * size;
  vec2 off = length( along ) > 1e-6 ? normalize( vec2( -along.y, along.x ) ) : vec2( 0.0, 1.0 );
  gl_Position.xy += off * side * wide / size * gl_Position.w;
  gl_Position.z -= 0.0001 * gl_Position.w;
}`
/** edges: bodyshape.js's, those drawn; each a band of its colour over a part in one quiet grey. */
export function edgesLook(shape, edges) {
  const [at, other, side, colours, index] = [[], [], [], [], []]
  for (const e of edges) {
    const rgb = new THREE.Color(MEET_COLOURS[e.kind]).convertLinearToSRGB().toArray()
    for (let i = 0; i < e.ends.length; i += 6) {
      const [a, b] = [e.ends.slice(i, i + 3), e.ends.slice(i + 3, i + 6)]
      const n = side.length
      // Each end looks along to the other: its own side of the line is the other's other side.
      for (const [p, q, s] of [[a, b, 1], [a, b, -1], [b, a, -1], [b, a, 1]]) {
        at.push(...p)
        other.push(...q)
        side.push(s)
        colours.push(...rgb)
      }
      index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setAttribute('other', new THREE.Float32BufferAttribute(other, 3))
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  g.setIndex(index)
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    clipping: true,
    uniforms: { size: { value: new THREE.Vector2(1, 1) }, wide: { value: WIDE } },
    vertexShader: RIBBON,
    fragmentShader: 'varying vec3 vColour;\n#include <clipping_planes_pars_fragment>\nvoid main() {\n  #include <clipping_planes_fragment>\n  gl_FragColor = vec4( vColour, 1.0 );\n}',
  })
  const bands = new THREE.Mesh(g, material)
  bands.renderOrder = 1
  bands.onBeforeRender = (renderer) => {
    renderer.getSize(material.uniforms.size.value)
    material.uniformsNeedUpdate = true
  }
  return [new THREE.Mesh(onFaces(shape), skin({ color: '#d9dde2' })), bands]
}

/** Let go of a look's meshes; what they share with the part's faces stays the stage's. */
export function dropLook(meshes) {
  for (const o of meshes) {
    o.removeFromParent()
    if (o.geometry.userData.shares) {
      for (const name of ['position', 'normal']) o.geometry.deleteAttribute(name)
      o.geometry.setIndex(null)
    }
    o.geometry.dispose()
    o.material.dispose()
  }
}
