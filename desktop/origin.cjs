// SPDX-License-Identifier: AGPL-3.0-only
// Whether a link is on one of the app's own pages: the same origin (scheme, host and port), parsed, never compared by
// the start of the text — "http://127.0.0.1:8470@evil.example/" starts like the service and is another site.
// Also the shell's decisions built on it, kept free of Electron so they can be tested (server/test/desktop.test.js):
// what a link in a window does, which frame may ask the app for something, and the IPC handlers' argument checks.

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

/**
 * What a link opened or followed in one of our windows does: 'allow' (stays in the app: the service's own page),
 * 'external' (a web page: the person's browser), or 'deny' (anything else — file:, javascript:, a custom scheme).
 */
function linkAction(url, origin) {
  if (sameOrigin(url, origin)) return 'allow'
  if (typeof url === 'string' && /^https?:/i.test(url)) {
    try {
      new URL(url)
      return 'external'
    } catch {
      return 'deny'
    }
  }
  return 'deny'
}

/**
 * Whether an IPC request comes from the service's own page (AUDIT S5): the sending frame's address has the service's
 * origin. No service yet, no frame address, or one that cannot be parsed: refused.
 */
function fromService(frameUrl, serviceUrl) {
  if (!serviceUrl || !frameUrl) return false
  return sameOrigin(frameUrl, serviceUrl)
}

/** A job id as the service makes them: letters, digits, `_` and `-`, nothing that walks a path. */
const isJobId = (id) => typeof id === 'string' && /^[\w-]+$/.test(id)

/** The page of a part's Studio window: the service's own, the job named after the #. */
const studioUrl = (serviceUrl, id) => new URL(`/studio.html#job=${encodeURIComponent(id)}`, serviceUrl).href

/** Whether a page opened by one of ours is the window Studio's panels stand in (public/studio/arrange.js, PARITY.md X43). */
const isPanelsUrl = (url, origin) => sameOrigin(url, origin) && new URL(url).pathname === '/studio-panels.html'

/**
 * Run in the main window's page: the part of this address (#job=<id>) shown. The address stays as it was while other
 * parts are picked, so the same one again changes nothing by itself: the page is told as if it had.
 */
const showScript = (hash) => `location.hash === ${JSON.stringify(hash)} ? dispatchEvent(new Event('hashchange')) : (location.hash = ${JSON.stringify(hash)})`

/** A part's printable file, by its bare name in the job's out folder: a .3mf or .stl, no folder, no drive. */
const isPrintFile = (name) => typeof name === 'string' && /^[^\\/:*?"<>|]+\.(3mf|stl)$/i.test(name)

/** A part's STEP, by its bare name in the job's out folder (AUDIT U14: opened in a CAD program). */
const isStepFile = (name) => typeof name === 'string' && /^[^\\/:*?"<>|]+\.(step|stp)$/i.test(name)

/** Any of a part's files, by its bare name in the job's out folder (dragged out of the window): no folder, no drive, no dot file. */
const isOutFile = (name) => typeof name === 'string' && name.length <= 255 && /^[^\\/:*?"<>|.][^\\/:*?"<>|]*$/.test(name) && !/[. ]$/.test(name)

module.exports = { sameOrigin, linkAction, fromService, isJobId, studioUrl, isPanelsUrl, showScript, isPrintFile, isStepFile, isOutFile }
