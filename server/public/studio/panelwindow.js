// SPDX-License-Identifier: AGPL-3.0-only
// The window Studio's panels stand in (studio-panels.html): it tells the Studio
// window that opened it that it is there, and closes when that one is gone.
// What is seen in it is put there, and run, by that window (arrange.js).

/** How long it waits for a Studio window that was loaded afresh to take it up again. */
const WAIT_MS = 20000

/** That window, for as long as it shows Studio; gone on to another page, there is nothing more to stand here. */
function studio() {
  try {
    return window.opener && !window.opener.closed && window.opener.location.pathname === '/studio.html' ? window.opener : null
  } catch {
    return null
  }
}
let left = 0

/** Said by the Studio window as it goes: closed, or loaded afresh. */
window.scan2cadLeft = () => (left = Date.now())

if (!studio()) {
  // Opened by its address, or kept from another day: there is nothing to show.
  window.close()
  location.replace('/')
} else {
  studio().scan2cadPanels?.(window)
  setInterval(() => {
    if (!studio() || (left && Date.now() - left > WAIT_MS)) window.close()
  }, 500)
}
