// SPDX-License-Identifier: AGPL-3.0-only
// The pieces a cut would make, shown before any is kept (PARITY.md X24): the
// engine cuts, adds nothing, and answers each with its triangles, its rim and a
// place on it. They are drawn in the part's place, those that stay in the app's
// colour and the others pale; a click on one, there or in the box, changes that.

import * as THREE from 'three'
import { t } from '../i18n.js'
import { areaNum, unitWord, volumeNum } from '../lengths.js'
import { pickMesh } from '../mesh/meshpick.js'
import { buildTree, firstMet } from '../mesh/meshtree.js'
import { make } from './shell-ui.js'
import { holdSheets, pick, viewer } from './view.js'

/** So many are named in the box; all of them are drawn. */
const NAMED = 24

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Draws sets of pieces, [{ list, on }], and says which is under the pointer. */
function drawing() {
  let group = null
  let drawn = []
  let over = null
  function clear() {
    group?.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()))
    group?.removeFromParent()
    group = null
    drawn = []
    over = null
  }
  function dress() {
    for (const x of drawn) {
      const on = x.set.on.has(x.i)
      Object.assign(x.skin.material, { opacity: on ? 1 : x === over ? 0.5 : 0.22, transparent: !on, depthWrite: on })
      x.skin.material.color.set(on ? css('--accent') : '#8a93a3')
      x.skin.material.emissive.set(x === over && on ? '#303030' : '#000000')
      x.skin.material.needsUpdate = true
      x.rim.material.opacity = on ? 1 : 0.4
    }
    viewer()?.draw()
  }
  return {
    clear: () => (clear(), holdSheets(false), viewer()?.draw()),
    dress,
    show(sets) {
      clear()
      if (!viewer()) return
      group = new THREE.Group()
      for (const set of sets) for (const [i, p] of set.list.entries()) {
        const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p.positions, 3)).setIndex(new THREE.BufferAttribute(p.indices, 1))
        shape.computeVertexNormals()
        // A solid's corners are sharp, a surface's triangles one smooth sheet.
        const skin = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.8, side: THREE.DoubleSide, flatShading: p.solid }))
        const rim = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p.ends, 3)), new THREE.LineBasicMaterial({ color: css('--ink'), transparent: true }))
        group.add(skin, rim)
        const soup = new Float32Array(3 * p.indices.length)
        p.indices.forEach((v, k) => soup.set(p.positions.subarray(3 * v, 3 * v + 3), 3 * k))
        drawn.push({ set, i, skin, rim, soup, tree: null })
      }
      viewer().scene.add(group)
      holdSheets(true)
      dress()
    },
    /** The piece under the pointer, { set, i }: the nearest, a pale one too. */
    at(e) {
      const { from, dir } = viewer().rayAt(e)
      let best = null
      for (const x of drawn) {
        x.tree ??= buildTree(pickMesh(x.soup))
        const hit = firstMet(x.tree, x.soup, from, dir)
        if (!hit) continue
        const far = Math.hypot(...hit.point.map((v, k) => v - from[k]))
        if (!best || far < best.far) best = { x, far }
      }
      if (over !== (best?.x ?? null)) {
        over = best?.x ?? null
        dress()
      }
      return best && { set: best.x.set, i: best.x.i }
    },
  }
}

/**
 * Pieces to choose from, for a box: show(sets) draws them and takes clicks until Esc, row(set) their buttons, hide()
 * puts them away. changed(): called after each change. hint: said under the view meanwhile.
 */
export function choosing({ changed, hint, picked }) {
  const view = drawing()
  let turn = 0
  const rows = new Map()
  const toggle = (set, i) => {
    if (!set.on.delete(i)) set.on.add(i)
    fill(set)
    view.dress()
    changed()
  }
  function fill(set) {
    const at = rows.get(set)
    if (!at) return
    const held = at.contains(document.activeElement) ? document.activeElement.dataset.piece : null
    at.replaceChildren(...set.list.slice(0, NAMED).map((p, i) => make('button', {
      class: `small ${set.on.has(i) ? 'rp-in' : 'rp-out'}`, type: 'button', 'data-piece': i, 'aria-pressed': String(set.on.has(i)),
      title: set.on.has(i) ? t('It stays: press to drop it') : t('It goes: press to keep it'),
      text: p.solid ? `${volumeNum(p.size, 0)} ${unitWord('mm³')}` : `${areaNum(p.size, 0)} ${unitWord('mm²')}`, click: () => toggle(set, i),
    })))
    at.querySelector(`[data-piece="${held}"]`)?.focus()
  }
  function hide() {
    turn++
    view.clear()
  }
  return {
    hide,
    row(set, label) {
      const at = make('div', { class: 'rp-copies', role: 'group', 'aria-label': label })
      rows.set(set, at)
      fill(set)
      return at
    },
    async show(sets) {
      const mine = ++turn
      view.show(sets)
      while (mine === turn) {
        const got = await pick('point', { hint, own: (e) => { const x = view.at(e); return x && { type: 'point', value: x, hot: {} } } })
        if (mine !== turn) return
        picked()
        if (!got) return hide()
        toggle(got.set, got.i)
      }
    },
  }
}
