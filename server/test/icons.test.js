// SPDX-License-Identifier: AGPL-3.0-only
// The app's icons (public/icons.js, STUDIO.md W1): every name the tools ask for is drawn, each drawing is plain and
// whole, and nothing in one can run or fetch anything.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ICONS, hasIcon, icon } from '../public/icons.js'

const NAMES = `tool search ask settings close ok cancel more warning info undo redo delete rename eye eyeOff save folder play stop up down
left right plus minus home fit studio window parameters
edge corner chain loop turn rectangle polygon lasso piece item clip plane brush invert keep through grow shrink smooth bridge points mesh sideBySide colour
measure deviation section faces feature sketch axes hints prepare regions cutaway
check inspect faults thickness flat curvature outline heights repeats draft gear thread tube
refPlane asMeant refCylinder refCone refSphere refSlot refCircle refLine refPoint patch construct dimension caliper
sketchNew sketchFromCut slices sketchEdit candidates
extrude revolve sweep loft hole sheet pattern mirror importStep
fillet chamfer shell thicken offsetBody moveFace deleteFace replaceFace splitFace curve rib refitBody untrim moveBody boolean split cutPlane trim
freeform network surface extend cutSew cutSide fillOpening extract wrap
fitScan volume review readRounds tryRound refit bodyCheck bodySection probe clearance
suppress rollback moveUp moveDown body scan`.split(/\s+/)

test('every icon the tools ask for is drawn', () => {
  assert.deepEqual(
    NAMES.filter((n) => !hasIcon(n)),
    [],
  )
  // Two tools told apart by their pictures have two pictures.
  const drawn = Object.values(ICONS)
  assert.equal(new Set(drawn).size, drawn.length, 'no drawing used twice')
})

test('each is whole: shapes only, every tag closed, nothing that runs or is fetched', () => {
  const ATTRS = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'fill', 'fill-opacity', 'stroke', 'stroke-dasharray'])
  for (const [name, markup] of Object.entries(ICONS)) {
    const rest = markup.replace(/<(path|circle|ellipse|line|rect|polyline|polygon)((?: [\w-]+="[^"<>]*")*)\/>/g, (_, tag, attrs) => {
      for (const [, a, v] of attrs.matchAll(/ ([\w-]+)="([^"]*)"/g)) {
        assert.ok(ATTRS.has(a), `${name}: ${a} on a ${tag}`)
        assert.doesNotMatch(v, /NaN|undefined|url\(|:/, `${name}: ${a}="${v}"`)
        if (a === 'd') assert.match(v, /^M[\d\s.,MmLlHhVvCcSsQqTtAaZz-]+$/, `${name}: a path`)
      }
      return ''
    })
    assert.equal(rest, '', `${name}: only shapes, each closed`)
  }
})

test('an icon as markup: hidden from screen readers, in the text’s colour, the wrench for a name not known', () => {
  assert.match(icon('measure'), /^<svg class="ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" [^>]*aria-hidden="true">.*<\/svg>$/)
  assert.match(icon('measure', { size: 18, cls: 'big' }), /class="ico big" .*width="18" height="18"/)
  assert.equal(icon('nope'), icon('tool'))
  assert.equal(icon('constructor'), icon('tool'))
  assert.equal(icon(undefined), icon('tool'))
  assert.doesNotMatch(icon('measure', { cls: '"><script>' }), /<script/)
})
