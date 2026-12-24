// SPDX-License-Identifier: AGPL-3.0-only
// When the cover over the 3D view ("Loading the part…") is up: while a load of the part picked is still on its way,
// and only once that has taken a moment. A part is drawn again whenever its record changes, so one part may have
// several loads at once; the cover goes with the last of them. Those of a part passed over count no more.

/**
 * show: puts the cover up, given what start() was; hide: takes it away. Returns { pick, start }:
 * pick(id): this part is the one shown now; start(id, what): a load of it began — the call returned ends it, once.
 */
export function loadCover({ show, hide, wait = 150, later = setTimeout, stop = clearTimeout }) {
  let part = null
  let loads = new Set()
  let timer = null
  const down = () => {
    stop(timer)
    timer = null
    hide()
  }
  const pick = (id) => {
    if (id === part) return
    part = id
    loads = new Set()
    down()
  }
  const start = (id, what) => {
    pick(id)
    const mine = {}
    const its = loads
    its.add(mine)
    timer ??= later(() => show(what), wait)
    return () => {
      if (its.delete(mine) && its === loads && !its.size) down()
    }
  }
  return { pick, start }
}
