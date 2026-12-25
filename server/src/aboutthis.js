// SPDX-License-Identifier: AGPL-3.0-only
// What a fault report says of the app and the computer (capture/faultreport.js, CAPTURE.md Y97), from what the
// diagnostics bundle reads too (diagnostics.js): loaded only when a report is asked for.

import path from 'node:path'
import { CONFIG_DIR, ROOT } from './config.js'

/** { versions: [[name, value]], computer: [line], log (the app's log file's end, or null), scrub(text) }. */
export async function aboutThis({ settings, secrets = [], configDir = CONFIG_DIR }) {
  const { knownSecrets, makeScrubber, readTail, versions } = await import('./diagnostics.js')
  const { detectHardware } = await import('./hardware.js')
  const v = versions({ root: ROOT })
  const hw = await detectHardware().catch(() => null)
  const scrubber = makeScrubber({ secrets: knownSecrets({ settings, extra: secrets }) })
  const gb = (n) => `${Math.round(n / 1024 ** 3)} GB`
  return {
    versions: [['Scan2CAD Local', v.app], ['Engine', v.engine.pin?.slice(0, 7) ?? null], ['Electron', v.electron ?? 'none (the service alone)'], ['Node', v.node]],
    computer: [`${v.os.version ?? v.os.type} ${v.os.release} (${v.os.arch})`, ...(hw ? [`${hw.cpu}, ${hw.cores} threads, ${gb(hw.ramBytes)} of memory`, ...hw.gpus.map((g) => `${g.name}, ${gb(g.vramBytes)}, driver ${g.driver ?? 'not known'}`)] : [])],
    log: readTail(path.join(configDir, 'scan2cad.log'), 2 * 1024 ** 2)?.text ?? null,
    scrub: (s) => scrubber.scrub(s).text,
  }
}
