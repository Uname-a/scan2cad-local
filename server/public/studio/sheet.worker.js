// SPDX-License-Identifier: AGPL-3.0-only
// Open surfaces made ready to draw (sheetmaths.js), off the page's thread.

import { colouredSheet, smoothNormals } from './sheetmaths.js'

const steps = {
  smooth: ({ soup }) => ({ positions: soup, normals: smoothNormals(soup) }),
  coloured: ({ soup, P }) => colouredSheet(soup, P),
}

onmessage = ({ data: { id, what, args } }) => {
  try {
    const got = steps[what](args)
    postMessage({ id, got }, [...new Set(Object.values(got).map((a) => a.buffer))])
  } catch (err) {
    postMessage({ id, error: String(err?.message ?? err) })
  }
}
