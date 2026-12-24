// SPDX-License-Identifier: AGPL-3.0-only
// A broken part: the AI model finds the break and rebuilds the part whole
// across it — or, as a replacement piece, also makes the missing piece alone,
// cut at the break and set back from it by a fit clearance, to print and fit
// against the broken part. In piece mode the run leaves two bodies, named
// below: the whole part is reviewed against the scan, and the piece is
// exported as the part with the whole beside it (pipeline.js finishPart).

import { brokenPhotoWords } from './photos.js'

export const WHOLE_BODY = 'Whole part'
export const PIECE_BODY = 'Replacement piece'

/** The broken-part choice, checked: { mode: 'whole' | 'piece', clearanceMm } or null. */
export function brokenOf(b) {
  if (!b || !['whole', 'piece'].includes(b.mode)) return null
  const c = Number(b.clearanceMm)
  return { mode: b.mode, clearanceMm: b.mode === 'piece' ? (Number.isFinite(c) && c >= 0 && c <= 1 ? c : 0.2) : null }
}

/** What the model is told of a broken part; empty when it is not broken. photos: those given with it that the model sees (photos.js). */
export function brokenBrief(broken, photos = []) {
  if (!broken) return ''
  const whole = [
    'The person says this part is BROKEN: a piece of it is missing, cracked or snapped off. Model it whole, as it was before it broke:',
    '- find the break: a fracture surface (rough, unlike any designed face, often with ragged or open rims) or a part that stops where its form says it carries on. Alignment may have turned the part so the break lies on any side, the bottom included: read the part, not the axes;',
    '- test symmetry FIRST, before extending anything: most parts are mirror-symmetric, and the missing piece is then the mirror of a surviving side, detail and all. Look for the plane on what survives — align_symmetry, element_construct plane-symmetry, or a centred bore, slot or rib (the plane through its axis); check that the surviving features on both sides of it match. Where one does, rebuild the missing side as a mirror of the surviving one (a mirror feature, joined), so its grooves, rounds and ribs come back — never a plain block or a straight extension in place of a mirrored side;',
    ...[brokenPhotoWords(photos)].filter(Boolean),
    '- only where there is no symmetry: carry walls, rounds and profiles on across the gap, complete repeats (holes, ribs, teeth) from scan_pattern, and use standard sizes for what the rest shows;',
    '- never model the fracture surface itself; mark the missing region in the plan with inferred: true and list it in finish.inferred with its evidence and at.',
  ]
  if (broken.mode !== 'piece') return whole.join('\n')
  const c = broken.clearanceMm ?? 0.2
  return [
    ...whole,
    `Then make the REPLACEMENT PIECE, to print and fit against the broken part, with ${c} mm fit clearance:`,
    `1. Name the finished whole part's body "${WHOLE_BODY}" (reverse_body_set) and review it, not the piece, against the scan: reverse_body_review { bodies: ["${WHOLE_BODY}"] }. The plan's verdict is on it.`,
    `2. Copy it: moveBody { bodies: ["${WHOLE_BODY}"], copy: true } with no move. The copy becomes the piece.`,
    "3. Cut the copy at the break, keeping the side the scan does NOT cover (the missing piece): a cutPlane through the fracture where it is near flat, else a surface fitted to the fracture's scan region and a split of the copy by it (keep \"smallest\", or the piece away from the scan).",
    `4. Make room for the fit: move the piece's break face back by ${c} mm, into the piece (moveFace), so it clears the broken face by the clearance.`,
    `5. Check the piece: one closed, valid solid (reverse_body_check); reverse_body_probe a few points on the scan's fracture to read the gap, about ${c} mm.`,
    `6. Name it "${PIECE_BODY}" (reverse_body_set, colour orange). Leave both bodies; in finish give bodies: { whole: "${WHOLE_BODY}", piece: "${PIECE_BODY}" }. The app exports the piece as the part, and the whole part beside it.`,
  ].join('\n')
}
