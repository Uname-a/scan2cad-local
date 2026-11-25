// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's icon for Windows (build/app.ico): its windows', the tray's and the
// .exe's (electron-builder.yml), so they are one picture. Every size the title
// bar, the taskbar and the notification area ask for at each display scale is
// in it, for Windows to pick rather than stretch another. From 64 px each is
// scaled from the 512 px icon.png. Below that the cube's lines would be thin
// or run into a blur, so those are drawn from the app's icon.svg with the cube
// larger in its tile. Run with Electron:
//   npx electron build/make-app-ico.cjs

const { app, BrowserWindow, nativeImage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const DRAWN_BELOW = 64
const CUBE_SCALE = 1.3

/** The app's icon.svg, what stands on its tile (the first rect) scaled about the middle. */
function smallSvg() {
  const svg = fs.readFileSync(path.join(__dirname, '../../server/public/icon.svg'), 'utf8').trim()
  const m = /^(<svg [^>]*viewBox="0 0 64 64"[^>]*>)(<rect [^>]*\/>)(.+)(<\/svg>)$/s.exec(svg)
  if (!m) throw new Error('server/public/icon.svg is not a 64-unit tile with the cube on it')
  return `${m[1]}${m[2]}<g transform="translate(32 32) scale(${CUBE_SCALE}) translate(-32 -32)">${m[3]}</g>${m[4]}`
}

/** An SVG drawn by Chromium at each size: { size: PNG }. */
async function drawn(svg, sizes) {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('data:text/html,<body></body>')
  const urls = await win.webContents.executeJavaScript(`Promise.all(${JSON.stringify(sizes)}.map(async (size) => {
    const img = new Image()
    img.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)}.replace('<svg ', '<svg width="' + size + '" height="' + size + '" '))
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = size
    c.getContext('2d').drawImage(img, 0, 0, size, size)
    return c.toDataURL()
  }))`)
  win.destroy()
  return Object.fromEntries(sizes.map((size, i) => [size, Buffer.from(urls[i].split(',')[1], 'base64')]))
}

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

app.on('window-all-closed', () => {}) // The drawing window closes before the file is written.
app
  .whenReady()
  .then(async () => {
    const src = nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
    if (src.isEmpty()) throw new Error('build/icon.png could not be read')
    const small = await drawn(smallSvg(), SIZES.filter((size) => size < DRAWN_BELOW))
    const pngs = SIZES.map((size) => ({ size, data: small[size] ?? src.resize({ width: size, height: size, quality: 'best' }).toPNG() }))
    const out = path.join(__dirname, 'app.ico')
    fs.writeFileSync(out, ico(pngs))
    console.log(`Wrote ${out}: ${SIZES.join(', ')} px`)
    app.quit()
  })
  .catch((err) => {
    console.error(err)
    app.exit(1)
  })
