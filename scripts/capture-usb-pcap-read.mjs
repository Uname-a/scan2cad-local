// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// CAPTURE.md Y7: a USBPcap capture of the scanner (scripts/capture-usb-pcap.ps1) read as a timeline: each control
// request named with its bytes, each HID message with its bytes (to the last one that is not zero), the picture
// streams as transfers a second.
//   node scripts/capture-usb-pcap-read.mjs <file.pcap> [--out <file.txt>] [--from <s>] [--to <s>]
//   ... --hid [--show <path,path>]   the HID messages only, decoded (docs/capture-usb.md, "What the HID messages say"):
//                                    shell commands and file names as text, property codes as numbers. A file the
//                                    scanner sends back is shown only when its path is calibTemperature.json,
//                                    brightnessGainMap.json or one named in --show; any other only by its size.
// Not shipped.
import fs from 'node:fs'

const args = process.argv.slice(2)
const file = args.find((a, i) => !a.startsWith('--') && !['--out', '--from', '--to', '--show'].includes(args[i - 1]))
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
if (!file) {
  console.error('usage: node scripts/capture-usb-pcap-read.mjs <file.pcap> [--out <file.txt>] [--from <s>] [--to <s>]')
  process.exit(2)
}
const from = opt('--from') == null ? -Infinity : Number(opt('--from'))
const to = opt('--to') == null ? Infinity : Number(opt('--to'))

// The scanner's interfaces and units (docs/capture-usb.md).
const INTERFACES = { 0: 'depth control', 1: 'depth stream', 2: 'colour control', 3: 'colour stream', 4: 'HID' }
const UNITS = { 1: 'camera terminal', 2: 'processing unit', 4: 'extension unit' }
const STANDARD = { 0: 'GET_STATUS', 1: 'CLEAR_FEATURE', 3: 'SET_FEATURE', 5: 'SET_ADDRESS', 6: 'GET_DESCRIPTOR', 9: 'SET_CONFIGURATION', 10: 'GET_INTERFACE', 11: 'SET_INTERFACE', 0x30: 'SET_SEL', 0x31: 'SET_ISOCH_DELAY' }
const UVC = { 1: 'SET_CUR', 0x81: 'GET_CUR', 0x82: 'GET_MIN', 0x83: 'GET_MAX', 0x84: 'GET_RES', 0x85: 'GET_LEN', 0x86: 'GET_INFO', 0x87: 'GET_DEF' }
const HID = { 1: 'GET_REPORT', 2: 'GET_IDLE', 3: 'GET_PROTOCOL', 9: 'SET_REPORT', 10: 'SET_IDLE', 11: 'SET_PROTOCOL' }
const VS = { 1: 'probe', 2: 'commit', 3: 'still probe', 4: 'still commit' }
const hex = (n, w = 2) => '0x' + n.toString(16).toUpperCase().padStart(w, '0')

function describe (s) {
  const type = (s.bmRequestType >> 5) & 3
  const toIface = (s.bmRequestType & 0x1f) === 1
  const iface = s.wIndex & 0xff
  if (type === 0 && (s.bRequest === 1 || s.bRequest === 3)) {
    const what = toIface && s.wValue === 0 ? `FUNCTION_SUSPEND ${INTERFACES[iface] || 'interface ' + iface}, options ${hex(s.wIndex >> 8)}` : s.wValue === 0x30 ? 'U1_ENABLE' : s.wValue === 0x31 ? 'U2_ENABLE' : `feature ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
    return `${STANDARD[s.bRequest]} ${what}`
  }
  if (type === 0) return `${STANDARD[s.bRequest] || 'standard ' + hex(s.bRequest)} value ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
  if (type === 2) return `VENDOR request ${hex(s.bRequest)} ${s.bmRequestType & 0x80 ? 'in' : 'out'} value ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
  if (type === 1 && toIface && iface === 4) return `HID ${HID[s.bRequest] || hex(s.bRequest)} value ${hex(s.wValue, 4)}`
  if (type === 1 && toIface) {
    const unit = s.wIndex >> 8
    const sel = s.wValue >> 8
    if (iface === 1 || iface === 3) return `${UVC[s.bRequest] || 'class ' + hex(s.bRequest)} ${INTERFACES[iface]} ${VS[sel] || 'selector ' + sel}`
    return `${UVC[s.bRequest] || 'class ' + hex(s.bRequest)} ${INTERFACES[iface] || 'interface ' + iface}, ${unit ? UNITS[unit] || 'unit ' + unit : 'interface'}, selector ${sel}`
  }
  return `request type ${hex(s.bmRequestType)} ${hex(s.bRequest)} value ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
}

// String descriptors are never printed (one is the serial), and any of them met again inside a message is masked.
// They are gathered in a first pass over the whole file, since Revo Scan reads files that hold the serial (the
// activation file among them) before it reads the descriptors. The activation file's own values are masked too.
const secrets = []
const KEYS = ['sn=', 'sign=', 'deviceID: '].map((k) => Buffer.from(k, 'latin1'))
function mask (b) {
  const c = Buffer.from(b)
  for (const s of secrets) {
    for (const form of [Buffer.from(s, 'latin1'), Buffer.from(s, 'utf16le')]) {
      for (let i = c.indexOf(form); i >= 0; i = c.indexOf(form, i + 1)) c.fill(0x2a, i, i + form.length)
    }
  }
  for (const k of KEYS) {
    for (let i = c.indexOf(k); i >= 0; i = c.indexOf(k, i + 1)) {
      let e = i + k.length
      while (e < c.length && c[e] !== 0x0a && c[e] !== 0x00) e++
      c.fill(0x2a, i + k.length, e)
    }
  }
  return c
}

/** The bytes up to the last one that is not zero, as hex in groups of 16 (string descriptors masked as 2a). */
function bytes (raw) {
  const b = mask(raw)
  let n = b.length
  while (n > 0 && b[n - 1] === 0) n--
  if (n === 0) return `(${b.length} B, all zero)`
  const parts = []
  for (let i = 0; i < n; i += 16) parts.push([...b.subarray(i, Math.min(n, i + 16))].map((x) => x.toString(16).padStart(2, '0')).join(' '))
  return `(${b.length} B${n < b.length ? `, zero after byte ${n}` : ''})\n              ` + parts.join('\n              ')
}

// --hid: each HID message as what it does. Kinds by bytes 4-5; the length at byte 40, the payload at 44. A file
// the scanner sends back runs on in further reports that do not start with the magic.
const SHOWN = ['calibTemperature.json', 'brightnessGainMap.json', ...(opt('--show') || '').split(',').filter(Boolean)]
const KINDS = { '0005': 'read file', '0001': 'write file', '0101': 'shell', '0401': 'motion sensor', '0505': 'set property', '0605': 'get property' }
const hidState = { reading: null, file: null, want: 0, got: [] }
const printable = (b) => mask(b).toString('latin1').replace(/\0+$/, '').replace(/[^\x20-\x7e\n]/g, '.')
const u32s = (b, from, n) => Array.from({ length: n }, (_, i) => (from + 4 * i + 4 <= b.length ? b.readUInt32LE(from + 4 * i) : null)).filter((v) => v != null)
function hidLine (d, toScanner) {
  const magic = d.length >= 44 && d.readUInt32LE(0) === 0x5a5a5a5a
  if (!magic) {
    if (!toScanner && hidState.file) { hidState.got.push(d); return fileDone() }
    return `${toScanner ? '→' : '←'} (no frame) ${bytes(d.subarray(0, 64))}`
  }
  const k = d.subarray(4, 6).toString('hex')
  const kind = KINDS[k] || `kind ${k}`
  const len = d.readUInt32LE(40)
  const pay = d.subarray(44, 44 + Math.min(len, d.length - 44))
  if (toScanner) {
    if (k === '0005') { hidState.reading = printable(pay).split('\n')[0]; return `→ read file ${hidState.reading}` }
    if (k === '0001') return `→ write file (${len} B) ${printable(pay).slice(0, 200)}`
    if (k === '0101' || k === '0401') return `→ ${kind}: ${printable(pay)}`
    if (k === '0505' || k === '0605') { const f = u32s(d, 40, 5); return `→ ${kind}: fields ${f.join(' ')} (code ${f[1]}${f[1] >= 0x20 && f[1] < 0x7f ? ` '${String.fromCharCode(f[1])}'` : ''})` }
    return `→ ${kind}, length ${len}: ${bytes(pay.subarray(0, 64))}`
  }
  const status = d[6]
  if (k === '0005') {
    hidState.file = hidState.reading || '?'
    hidState.want = len
    hidState.got = [pay]
    return fileDone(status)
  }
  if (k === '0505' || k === '0605') return `← ${kind}, status ${status}: fields ${u32s(d, 40, 12).join(' ')}`
  if (k === '0401') return `← ${kind}, status ${status}: ${printable(pay)}`
  return `← ${kind}, status ${status}, length ${len}: ${bytes(pay.subarray(0, 64))}`
}
function fileDone (status) {
  const all = Buffer.concat(hidState.got)
  if (all.length < hidState.want) return null
  const body = all.subarray(0, hidState.want)
  const name = hidState.file
  hidState.file = null
  const shown = SHOWN.some((s) => name.endsWith(s))
  return `← file ${name}${status != null && status !== 1 ? `, status ${status}` : ''}: ${body.length} B${shown ? '\n              ' + printable(body) : ', not shown'}`
}

const buf = fs.readFileSync(file)
if (buf.readUInt32LE(0) !== 0xa1b2c3d4) throw new Error('not a little-endian pcap file')
if (buf.readUInt32LE(20) !== 249) throw new Error('not a USBPcap capture (link type 249)')
// First pass: the string descriptors' text, so that it is masked wherever it comes, before them as well.
{
  const pending = new Map()
  for (let o = 24; o + 16 <= buf.length;) {
    const incl = buf.readUInt32LE(o + 8)
    const p = buf.subarray(o + 16, o + 16 + incl)
    o += 16 + incl
    if (p.length < 28 || p[22] !== 2) continue
    const irp = p.readBigUInt64LE(2)
    const data = p.subarray(p.readUInt16LE(0))
    if (p[27] === 0 && data.length >= 8) { pending.set(irp, data[0] === 0x80 && data[1] === 6 && data[3] === 3 && data[2] !== 0); continue }
    if ((p[16] & 1) === 1 && pending.get(irp) && data.length > 2) {
      const text = data.subarray(2, data[0]).toString('utf16le')
      if (text.length >= 4 && !secrets.includes(text)) secrets.push(text)
    }
    if ((p[16] & 1) === 1) pending.delete(irp)
  }
}
const lines = []
const streams = new Map()
const setups = new Map()
let t0 = null
for (let o = 24; o + 16 <= buf.length;) {
  const sec = buf.readUInt32LE(o)
  const usec = buf.readUInt32LE(o + 4)
  const incl = buf.readUInt32LE(o + 8)
  const p = buf.subarray(o + 16, o + 16 + incl)
  o += 16 + incl
  if (p.length < 27) continue
  const t = sec + usec / 1e6
  if (t0 == null) t0 = t
  const at = t - t0
  const hlen = p.readUInt16LE(0)
  const irp = p.readBigUInt64LE(2)
  const status = p.readUInt32LE(10)
  const done = (p[16] & 1) === 1
  const ep = p[21]
  const transfer = p[22]
  const data = p.subarray(hlen)
  if (transfer === 0) {
    if (done) { const k = `${hex(ep)}@${Math.floor(at)}`; streams.set(k, (streams.get(k) || 0) + 1) }
    continue
  }
  if (at < from || at > to) continue
  const when = at.toFixed(3).padStart(9) + ' s  '
  if (transfer === 2) {
    const stage = p[27]
    if (stage === 0 && data.length >= 8) {
      const s = { bmRequestType: data[0], bRequest: data[1], wValue: data.readUInt16LE(2), wIndex: data.readUInt16LE(4), wLength: data.readUInt16LE(6) }
      setups.set(irp, s)
      if (!(s.bmRequestType & 0x80) && data.length > 8) lines.push(when + `control  ${describe(s)}, out ${bytes(data.subarray(8))}`)
      else if (!(s.bmRequestType & 0x80) && s.wLength === 0) lines.push(when + `control  ${describe(s)}`)
      continue
    }
    const s = setups.get(irp)
    if (!s) continue
    if (stage === 1 && !(s.bmRequestType & 0x80) && data.length) lines.push(when + `control  ${describe(s)}, out ${bytes(data)}`)
    const isString = s.bmRequestType === 0x80 && s.bRequest === 6 && (s.wValue >> 8) === 3 && (s.wValue & 0xff) !== 0
    if (isString && done && data.length > 2) {
      const text = data.subarray(2, data[0]).toString('utf16le')
      if (text.length >= 4 && !secrets.includes(text)) secrets.push(text)
      lines.push(when + `control  ${describe(s)}, in (${data.length} B, a string, not shown)`)
    } else if ((s.bmRequestType & 0x80) && done && data.length) lines.push(when + `control  ${describe(s)}, in ${bytes(data)}`)
    if (done && status) lines.push(when + `control  ${describe(s)} failed, status ${hex(status, 8)}`)
    if (done) setups.delete(irp)
    continue
  }
  // Interrupt and bulk: a message out carries its bytes when sent, one in when it completes.
  const out = !(ep & 0x80)
  if (args.includes('--hid')) {
    if (ep !== 0x01 && ep !== 0x85) continue
    const line = (out && !done && data.length) || (!out && done && data.length && !status) ? hidLine(data, out) : null
    if (line) lines.push(when + line)
    continue
  }
  if (out && !done && data.length) lines.push(when + `to ${hex(ep)}  ${ep === 0x01 ? 'HID message to the scanner ' : ''}${bytes(data)}`)
  else if (!out && done && data.length && !status) lines.push(when + `from ${hex(ep)}  ${ep === 0x85 ? 'HID message from the scanner ' : ''}${bytes(data)}`)
}
const out = []
const per = new Map()
for (const [k, n] of streams) { const [ep, s] = k.split('@'); if (!per.has(ep)) per.set(ep, []); per.get(ep).push([+s, n]) }
for (const [ep, list] of per) {
  list.sort((a, b) => a[0] - b[0])
  const runs = []
  for (const [s, n] of list) { const r = runs.at(-1); if (r && s === r.to + 1) { r.to = s; r.n += n } else runs.push({ from: s, to: s, n }) }
  out.push(`picture stream ${ep}: ` + runs.map((r) => `${r.from}–${r.to + 1} s (${r.n} transfers)`).join(', '))
}
out.push(...lines)
const text = out.join('\n') + '\n'
if (opt('--out')) fs.writeFileSync(opt('--out'), text)
process.stdout.write(text.length > 30000 ? text.slice(0, 30000) + `\n… (${lines.length} entries; all of them in --out)\n` : text)
