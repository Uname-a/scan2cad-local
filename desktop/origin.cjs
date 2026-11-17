// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Whether a link is on one of the app's own pages: the same origin (scheme, host and port), parsed, never compared by
// the start of the text — "http://127.0.0.1:8470@evil.example/" starts like the service and is another site.

/** True when url and origin share scheme, host and port. A link that cannot be parsed is not ours. */
function sameOrigin(url, origin) {
  if (!origin) return false
  try {
    const u = new URL(url)
    const o = new URL(origin)
    return u.origin !== 'null' && u.origin === o.origin
  } catch {
    return false
  }
}

module.exports = { sameOrigin }
