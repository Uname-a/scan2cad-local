// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Render the SVG icon to build/icon.png (512 px, transparent) with headless Chrome or Edge.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const svg = path.resolve(here, '../../server/public/icon.svg')
const html = path.join(here, 'icon.html')
fs.writeFileSync(html, `<html><body style="margin:0;background:transparent"><img src="${pathToFileURL(svg).href}" width="512" height="512"></body></html>`)
const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => fs.existsSync(p))
const out = path.join(here, 'icon.png')
const r = spawnSync(exe, ['--headless=new', '--disable-gpu', `--screenshot=${out}`, '--window-size=512,512', '--default-background-color=00000000', '--hide-scrollbars', pathToFileURL(html).href], { stdio: 'inherit' })
fs.rmSync(html)
console.log(r.status === 0 && fs.existsSync(out) ? `Wrote ${out}` : 'Icon render failed')
