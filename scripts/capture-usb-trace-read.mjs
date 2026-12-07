// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// CAPTURE.md Y7: the scanner's part of a USB trace taken with scripts/capture-usb-trace.ps1. Windows' tracing keeps
// each request's header (a control request's whole setup packet, a message's length and direction) but not its bytes.
//   node scripts/capture-usb-trace-read.mjs <trace.etl> [--out <file.txt>] [--delete]
// tracerpt (Windows' own) turns the trace into XML beside it; that XML is deleted after reading, and with --delete the
// trace too: it holds every USB device's traffic, the keyboard's included. Only the scanner's (vendor 0x2207) is kept.
// Not shipped.
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const etl = args.find((a) => !a.startsWith('--'))
const outAt = args.indexOf('--out')
const outFile = outAt >= 0 ? args[outAt + 1] : null
if (!etl) {
  console.error('usage: node scripts/capture-usb-trace-read.mjs <trace.etl> [--out <file.txt>] [--delete]')
  process.exit(2)
}
const xml = etl.replace(/\.etl$/i, '') + '.xml'
execFileSync('tracerpt', [etl, '-o', xml, '-of', 'XML', '-y'], { stdio: 'ignore' })

// The cameras' interfaces and units, from the scanner's descriptor (docs/capture-usb.md).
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
  const dir = s.bmRequestType & 0x80 ? 'in' : 'out'
  if (type === 0 && (s.bRequest === 1 || s.bRequest === 3)) {
    const what = toIface && s.wValue === 0 ? `FUNCTION_SUSPEND ${INTERFACES[iface] || 'interface ' + iface}, options ${hex(s.wIndex >> 8)}` : s.wValue === 0x30 ? 'U1_ENABLE' : s.wValue === 0x31 ? 'U2_ENABLE' : `feature ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
    return `${STANDARD[s.bRequest]} ${what}`
  }
  if (type === 0) return `${STANDARD[s.bRequest] || 'standard ' + hex(s.bRequest)} value ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
  if (type === 2) return `VENDOR request ${hex(s.bRequest)} ${dir} value ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
  if (type === 1 && toIface && iface === 4) return `HID ${HID[s.bRequest] || hex(s.bRequest)} value ${hex(s.wValue, 4)}`
  if (type === 1 && toIface) {
    const unit = s.wIndex >> 8
    const sel = s.wValue >> 8
    const where = iface === 1 || iface === 3 ? `${INTERFACES[iface]} ${VS[sel] || 'selector ' + sel}` : `${INTERFACES[iface] || 'interface ' + iface}, ${unit ? UNITS[unit] || 'unit ' + unit : 'interface'}, selector ${sel}`
    return `${UVC[s.bRequest] || 'class ' + hex(s.bRequest)} ${where}`
  }
  return `request type ${hex(s.bmRequestType)} ${hex(s.bRequest)} value ${hex(s.wValue, 4)} index ${hex(s.wIndex, 4)}`
}

const scanner = new Set()
const pipes = new Map()
const lines = []
const streams = new Map()
let t0 = null
const field = (e, n) => { const m = e.match(new RegExp(`Name="${n}">\\s*([^<]*)`)); return m ? m[1].trim() : null }
const num = (v) => (v == null ? null : Number(v))

function take (e) {
  const prov = (e.match(/Provider Name="([^"]+)"/) || [])[1] || ''
  const id = (e.match(/<EventID>(\d+)/) || [])[1]
  const when = Date.parse((e.match(/SystemTime="([^"]+)"/) || [])[1])
  const dev = field(e, 'fid_UsbDevice')
  if (field(e, 'fid_idVendor') === '0x2207' && dev) scanner.add(dev)
  if (/USB-UCX/.test(prov) && (id === '6' || id === '16') && field(e, 'fid_PipeHandle')) pipes.set(field(e, 'fid_PipeHandle'), { dev, ep: num(field(e, 'fid_bEndpointAddress')) })
  if (!/USB-UCX/.test(prov) || !dev || !scanner.has(dev)) return
  const fn = field(e, 'fid_URB_Hdr_Function')
  if (fn == null) return
  const done = /<Opcode>2<\/Opcode>/.test(e)
  if (t0 == null) t0 = when
  const at = ((when - t0) / 1000).toFixed(3).padStart(9)
  const ep = pipes.get(field(e, 'fid_URB_PipeHandle') || field(e, 'fid_PipeHandle'))?.ep
  const len = num(field(e, 'fid_URB_TransferBufferLength'))
  const status = num(field(e, 'fid_URB_Hdr_Status'))
  if (field(e, 'fid_URB_NumberOfPackets') != null) {
    if (!done) return
    const sec = Math.floor((when - t0) / 1000)
    const k = `${hex(ep ?? 0)}@${sec}`
    streams.set(k, (streams.get(k) || 0) + 1)
    return
  }
  const bm = field(e, 'fid_URB_Setup_bmRequestType')
  if (bm != null) {
    if (!done) return
    const s = { bmRequestType: num(bm), bRequest: num(field(e, 'fid_URB_Setup_bRequest')), wValue: num(field(e, 'fid_URB_Setup_wValue')), wIndex: num(field(e, 'fid_URB_Setup_wIndex')), wLength: num(field(e, 'fid_URB_Setup_wLength')) }
    lines.push(`${at} s  control  ${describe(s)}, ${s.wLength} B asked, ${len} B moved${status ? ', status ' + hex(status, 8) : ''}`)
    return
  }
  if (!done || status) return
  lines.push(`${at} s  ${ep != null && ep & 0x80 ? 'in ' : 'out'} ${hex(ep ?? 0)}  ${len} B${ep === 0x01 ? ' (HID message to the scanner)' : ep === 0x85 ? ' (HID message from the scanner)' : ''}`)
}

const rl = readline.createInterface({ input: fs.createReadStream(xml, { encoding: 'utf8' }), crlfDelay: Infinity })
let buf = null
for await (const line of rl) {
  if (line.includes('<Event ')) buf = []
  if (buf) buf.push(line)
  if (line.includes('</Event>') && buf) { take(buf.join('\n')); buf = null }
}
fs.unlinkSync(xml)
if (args.includes('--delete')) fs.unlinkSync(etl)

const out = [`scanner device handles: ${scanner.size}; endpoints seen: ${[...new Set([...pipes.values()].filter((p) => scanner.has(p.dev)).map((p) => hex(p.ep)))].sort().join(' ')}`]
const per = new Map()
for (const [k, n] of streams) { const [ep, sec] = k.split('@'); if (!per.has(ep)) per.set(ep, []); per.get(ep).push([+sec, n]) }
for (const [ep, list] of per) {
  list.sort((a, b) => a[0] - b[0])
  const runs = []
  for (const [sec, n] of list) { const r = runs.at(-1); if (r && sec === r.to + 1) { r.to = sec; r.n += n } else runs.push({ from: sec, to: sec, n }) }
  out.push(`picture stream ${ep}: ` + runs.map((r) => `${r.from}–${r.to + 1} s (${r.n} transfers)`).join(', '))
}
out.push(...lines)
const text = out.join('\n') + '\n'
if (outFile) fs.writeFileSync(outFile, text)
process.stdout.write(text.length > 20000 ? text.slice(0, 20000) + `\n… (${lines.length} lines, the rest in --out)\n` : text)
console.error(`read ${path.basename(etl)}${args.includes('--delete') ? ', trace deleted' : ''}`)
