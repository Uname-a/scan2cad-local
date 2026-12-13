// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// CAPTURE.md Y3: node scripts/capture-usb-parse.mjs <scanner-config.bin from capture-usb-probe.ps1> (docs/capture-usb.md). Not shipped.
// Y3: the scanner's configuration descriptor taken apart (USB 3.2, UVC 1.x, HID): interfaces, endpoints, the video
// control units (extension units with their GUIDs and control bitmaps), the streaming formats and frames.
import fs from 'node:fs'
const b = fs.readFileSync(process.argv[2])
const guid = (o) => {
  const h = (i, n) => [...b.subarray(o + i, o + i + n)].map((x) => x.toString(16).padStart(2, '0'))
  const le = (i, n) => h(i, n).reverse().join('')
  return `${le(0, 4)}-${le(4, 2)}-${le(6, 2)}-${h(8, 2).join('')}-${h(10, 6).join('')}`
}
const fourcc = (o) => String.fromCharCode(...b.subarray(o, o + 4)).replace(/[^\x20-\x7e]/g, '.')
const bits = (o, n) => [...b.subarray(o, o + n)].map((x) => x.toString(2).padStart(8, '0').split('').reverse().join('')).join('')
let iface = null
const out = []
const say = (s) => out.push(s)
say(`configuration: ${b.readUInt16LE(2)} bytes, ${b[4]} interfaces, attributes 0x${b[7].toString(16)}, max power ${b[8] * 8} mA (SuperSpeed units of 8 mA)`)
for (let o = 0; o < b.length && b[o] > 0; o += b[o]) {
  const len = b[o]
  const type = b[o + 1]
  if (type === 0x0b) say(`interface association: first ${b[o + 2]}, count ${b[o + 3]}, class 0x${b[o + 4].toString(16)}/0x${b[o + 5].toString(16)}`)
  else if (type === 0x04) {
    iface = { n: b[o + 2], alt: b[o + 3], cls: b[o + 5], sub: b[o + 6] }
    say(`interface ${iface.n} alt ${iface.alt}: class 0x${iface.cls.toString(16)} subclass 0x${iface.sub.toString(16)} protocol ${b[o + 7]}, ${b[o + 4]} endpoints`)
  } else if (type === 0x05) {
    const addr = b[o + 2]
    const kind = ['control', 'isochronous', 'bulk', 'interrupt'][b[o + 3] & 3]
    say(`  endpoint 0x${addr.toString(16)} ${addr & 0x80 ? 'IN' : 'OUT'} ${kind}, max packet ${b.readUInt16LE(o + 4)}, interval ${b[o + 6]}`)
  } else if (type === 0x30) say(`    SuperSpeed companion: max burst ${b[o + 2] + 1}, attributes 0x${b[o + 3].toString(16)}, bytes per interval ${b.readUInt16LE(o + 4)}`)
  else if (type === 0x21) say(`  HID descriptor: HID ${b[o + 3].toString(16)}.${b[o + 2].toString(16).padStart(2, '0')}, report descriptor ${b.readUInt16LE(o + 7)} bytes`)
  else if (type === 0x24 && iface?.cls === 0x0e && iface.sub === 1) {
    const st = b[o + 2]
    if (st === 1) say(`  VC header: UVC ${b[o + 4].toString(16)}.${b[o + 3].toString(16).padStart(2, '0')}, clock ${b.readUInt32LE(o + 7) / 1e6} MHz, streaming interfaces ${[...b.subarray(o + 12, o + len)].join(', ')}`)
    else if (st === 2) {
      const ctl = b[o + 14]
      say(`  input terminal ${b[o + 3]}: type 0x${b.readUInt16LE(o + 4).toString(16)}${ctl && len >= 15 + ctl ? `, controls ${bits(o + 15, ctl).replace(/0+$/, '') || 'none'}` : ''}`)
    } else if (st === 3) say(`  output terminal ${b[o + 3]}: type 0x${b.readUInt16LE(o + 4).toString(16)}, from ${b[o + 7]}`)
    else if (st === 5) {
      const n = b[o + 7]
      say(`  processing unit ${b[o + 3]}: from ${b[o + 4]}, controls ${bits(o + 8, n).replace(/0+$/, '') || 'none'}`)
    } else if (st === 6) {
      const p = b[o + 21]
      const nc = b[o + 22 + p]
      say(`  extension unit ${b[o + 3]}: GUID {${guid(o + 4)}}, ${b[o + 20]} controls, from ${[...b.subarray(o + 22, o + 22 + p)].join(', ')}, control bitmap ${bits(o + 23 + p, nc)}`)
    } else say(`  VC subtype ${st} (${len} bytes)`)
  } else if (type === 0x24 && iface?.cls === 0x0e && iface.sub === 2) {
    const st = b[o + 2]
    if (st === 1) say(`  VS input header: ${b[o + 3]} formats, endpoint 0x${b[o + 6].toString(16)}, terminal ${b[o + 8]}`)
    else if (st === 4) say(`  format ${b[o + 3]} uncompressed: {${guid(o + 5)}} "${fourcc(o + 5)}", ${b[o + 21]} bits a pixel, ${b[o + 4]} frames`)
    else if (st === 6) say(`  format ${b[o + 3]} MJPEG, ${b[o + 4]} frames`)
    else if (st === 0x10) say(`  format ${b[o + 3]} frame-based: {${guid(o + 5)}} "${fourcc(o + 5)}", ${b[o + 21]} bits a pixel`)
    else if (st === 5 || st === 7 || st === 0x11) {
      const w = b.readUInt16LE(o + 5)
      const h = b.readUInt16LE(o + 7)
      const n = b[o + (st === 0x11 ? 21 : 25)]
      const first = st === 0x11 ? 26 : 26
      const iv = []
      for (let i = 0; i < Math.max(n, n === 0 ? 3 : n); i++) iv.push(b.readUInt32LE(o + first + 4 * i))
      say(`    frame ${b[o + 3]}: ${w}×${h}, ${n ? iv.map((x) => `${(1e7 / x).toFixed(1)} fps`).join(', ') : `${(1e7 / iv[0]).toFixed(1)}–${(1e7 / iv[1]).toFixed(1)} fps`}, max frame ${st === 0x11 ? '—' : b.readUInt32LE(o + 17)} bytes`)
    } else if (st === 0x0d) say(`  colour matching: primaries ${b[o + 3]}, transfer ${b[o + 4]}, matrix ${b[o + 5]}`)
    else say(`  VS subtype 0x${st.toString(16)} (${len} bytes)`)
  } else say(`  descriptor type 0x${type.toString(16)} (${len} bytes)`)
}
console.log(out.join('\n'))
