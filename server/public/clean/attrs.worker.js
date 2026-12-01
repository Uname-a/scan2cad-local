// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// attrs.js off the page's thread: { positions, count } in, { spacing, roughness } back, handed over.

import { pointAttrs } from './attrs.js'

self.onmessage = (e) => {
  const { positions, count, id } = e.data
  try {
    const { spacing, roughness } = pointAttrs(positions, count)
    self.postMessage({ id, spacing, roughness }, [spacing.buffer, roughness.buffer])
  } catch (err) {
    self.postMessage({ id, error: err.message })
  }
}
