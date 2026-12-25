// SPDX-License-Identifier: AGPL-3.0-only
// What some kinds of feature have beside their form in the box (toolbox.js):
// what is picked drawn in the view, and under a field what the scan has there.
// An aid is made with the form and goes with it: { below (form.js), keep(kind,
// picked): what of a face or an edge just picked is to be known later, answered
// as a function told the value it has in its field, changed(): the form holds
// something else, stood(): a preview was made of it, dispose() }.

import { lineAids } from './lineaids.js'
import { roundAids } from './roundaids.js'
import { shellAids } from './shellaids.js'
import { wallLine } from './wallread.js'

const KINDS = { shell: shellAids, fillet: roundAids, rib: lineAids, 'thin-wall': lineAids }

/**
 * The aids of the box's form. entry: the ribbon's own, or that of the kind being edited; host: { kind, editing, form(): the form, stands(): whether
 * the feature is on the part already, back(): a preview of it taken back, and whether the part is without it now, anew(): built again with what is done on the part before it (thinends.js) done anew, edge(e): where the handle of a round stands }.
 */
export function aidsFor(entry, host) {
  const made = (KINDS[entry?.id] ?? KINDS[host.kind])?.(host)
  if (made) return made
  if (!entry?.wall || host.editing) return null
  const { field, sheet } = entry.wall
  return { below: { [field]: wallLine({ sheet: sheet ? () => host.form().value().sheet : null, put: (v) => host.form().set(field, v) }) } }
}
