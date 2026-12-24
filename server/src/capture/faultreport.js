// SPDX-License-Identifier: AGPL-3.0-only
// A fault report to send (CAPTURE.md Y97): one text file made when asked for,
// when connecting, tracking or a scan fails. It says the versions, the scanner
// and how it is connected, the frame rates and losses of the last stream, the
// graphics card and its driver, and what this app noted of the scanner since
// it was started, its errors first. It is plain text so that the person reads
// what they send; nothing is sent from here.
//
// It holds no scan. Keys, tokens and passwords are taken out as in the
// diagnostics bundle (diagnostics.js makeScrubber), and this user's folder is
// written ~. The names of scans and CAD parts stand as "scan 1" and "part 1",
// and the scanner's serial number is not there, unless ticked. The app's log
// from before this start goes in only with the names, as the names in it are
// not all known any more.

/** The lines kept in memory while the service runs, and those put in from the app's log file. */
export const KEEP_LINES = 400
const FAULT = /could not|cannot|failed|error|refused|lost\b|not answer|stopped \(|dropped/i

/** The last lines of a log, each with its time: { add(line), lines() }. now: for tests. */
export function lastLines(now = () => new Date()) {
  const kept = []
  return {
    add(line) {
      kept.push(`${now().toISOString().slice(0, 19).replace('T', ' ')} ${line}`)
      if (kept.length > KEEP_LINES) kept.shift()
    },
    lines: () => [...kept],
  }
}

/** A replacer of names: names ({ scans, parts }: every name known) → (text) → the text with "scan 1", "part 1" in their place. */
export function namesOut({ scans = [], parts = [] }) {
  const all = [['scan', scans], ['part', parts]].flatMap(([word, list]) => [...new Set(list.filter((n) => typeof n === 'string' && n.trim().length > 0))].map((n, i) => [n, `${word} ${i + 1}`]))
  all.sort((a, b) => b[0].length - a[0].length)
  if (!all.length) return (text) => String(text)
  const to = new Map(all.map(([n, w]) => [n.toLowerCase(), w]))
  // Whole names only: a project called "a" must not take the letter out of every word.
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.map(([n]) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
  return (text) => String(text).replace(re, (m) => to.get(m.toLowerCase()))
}

const deg = (v) => (Number.isFinite(v) ? `${Math.round(v * 10) / 10} °C` : null)
const known = (v) => v ?? 'not known'

function deviceLines(d) {
  if (!d) return ['Connection: not looked at (no reading of this scanner in this app)']
  const out = [d.denied && !d.connected ? 'Connection: a cable, but this user may not open the scanner' : d.connected ? 'Connection: a cable (USB), and the scanner answers' : 'Connection: no scanner found on a cable']
  if (deg(d.temperature)) out.push(`Temperature: ${deg(d.temperature)}${deg(d.calibrated) ? `, calibrated at ${deg(d.calibrated)}` : ''}`)
  return out
}

function liveLines(l) {
  if (!l) return ['Live view: not used since the app was started']
  const out = [`Live view: ${l.name ?? l.mode}, ${known(l.frames)} frames${Number.isFinite(l.fps) ? ` at ${Math.round(l.fps * 10) / 10} a second` : ''}, ${known(l.dropped)} missed${l.unsaid ? `, ${l.unsaid} let go by this app` : ''}`]
  if (l.ended) out.push(`  ended: ${l.ended}`)
  if (l.error) out.push(`  error: ${l.error}`)
  return out
}

/**
 * The report's text. said: { what, scanner } the person's own words; versions: [[name, version]]; computer: [line];
 * brands: [{ name, software, version (its program's, by its newest project), serial, device, live, scans (how many) }];
 * compute: { compute, card, why }; lines: the log's; names: what namesOut takes, or null to leave them; scrub(text).
 */
export function faultText({ said = {}, versions = [], computer = [], brands = [], compute = null, lines = [], names = null, scrub = (s) => s, now = new Date() }) {
  const hide = names ? namesOut(names) : (s) => s
  const log = lines.map(hide)
  const faults = log.filter((l) => FAULT.test(l))
  const L = ['Scan2CAD Local: a fault report', `Made ${now.toISOString().slice(0, 16).replace('T', ' ')} (UTC). Read it before you send it: it goes nowhere by itself.`]
  const part = (title, list) => L.push('', title, '-'.repeat(title.length), ...(list.length ? list : ['nothing']))
  part('What went wrong', [said.what || 'not said', `Scanner and firmware, as typed: ${said.scanner || 'not said'}`])
  part('Versions', versions.map(([k, v]) => `${k}: ${known(v)}`))
  part('This computer', computer)
  part('Graphics card for fusion', compute ? [`Set to: ${compute.compute}`, `Card: ${compute.card ?? 'none'}${compute.why ? ` (${compute.why})` : ''}`] : [])
  for (const b of brands) part(b.name, [`${b.software}: ${b.version ? `${b.version}, by its newest project` : 'no project read'}`, `Projects read: ${b.scans}`, ...(b.serial ? [`Serial number: ${b.serial}`] : []), ...deviceLines(b.device), ...liveLines(b.live)])
  part('The last errors', faults.slice(-40))
  part('What was noted of the scanner', log)
  return scrub(`${L.join('\n')}\n`)
}
