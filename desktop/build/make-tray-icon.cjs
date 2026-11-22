// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tray's icon for Windows (build/tray.ico) from the app's own icon.png,
// at every size the notification area asks for at each display scale (16 px
// at 100 %, 20 at 125 %, 24 at 150 %, 32 at 200 % …), so Windows picks the one
// it needs rather than stretching a 16 or 32 px picture, and the tray looks
// as the app does on the taskbar. Each size is scaled from the 512 px PNG as
// the installer scales it for the .exe's icon. Run with Electron:
//   npx electron build/make-tray-icon.cjs

const { app, nativeImage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const SIZES = [16, 20, 24, 32, 40, 48, 64]

/** An .ico holding PNG pictures (Windows Vista and later read them). */
function ico(pngs) {
  const head = Buffer.alloc(6)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  const dir = Buffer.alloc(16 * pngs.length)
  let offset = 6 + dir.length
  pngs.forEach(({ size, data }, i) => {
    const at = 16 * i
    dir.writeUInt8(size >= 256 ? 0 : size, at)
    dir.writeUInt8(size >= 256 ? 0 : size, at + 1)
    dir.writeUInt8(0, at + 2)
    dir.writeUInt8(0, at + 3)
    dir.writeUInt16LE(1, at + 4)
    dir.writeUInt16LE(32, at + 6)
    dir.writeUInt32LE(data.length, at + 8)
    dir.writeUInt32LE(offset, at + 12)
    offset += data.length
  })
  return Buffer.concat([head, dir, ...pngs.map((p) => p.data)])
}

app.whenReady().then(() => {
  const src = nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
  if (src.isEmpty()) throw new Error('build/icon.png could not be read')
  const pngs = SIZES.map((size) => ({ size, data: src.resize({ width: size, height: size, quality: 'best' }).toPNG() }))
  const out = path.join(__dirname, 'tray.ico')
  fs.writeFileSync(out, ico(pngs))
  console.log(`Wrote ${out}: ${SIZES.join(', ')} px`)
  app.quit()
})
