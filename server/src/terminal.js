// SPDX-License-Identifier: AGPL-3.0-only
// A program opened in a terminal window of its own, in the open, for the
// person to watch and type in (ownagents.js open, ROADMAP D10): Windows
// Terminal, or a Linux desktop's own. The program and its words are handed
// over as a list, never as a line for a shell. A computer with none of these
// gets no window, and the page gives the words to copy instead.

import { spawn } from 'node:child_process'
import path from 'node:path'

/** Linux's terminals, as asked to run a program and its words. */
const LINUX = [
  ['gnome-terminal', (dir) => [`--working-directory=${dir}`, '--']],
  ['ptyxis', (dir) => ['--new-window', '-d', dir, '--']],
  ['konsole', (dir) => ['--workdir', dir, '-e']],
  ['xfce4-terminal', (dir) => [`--working-directory=${dir}`, '-x']],
  ['kitty', (dir) => ['--directory', dir]],
  ['alacritty', (dir) => ['--working-directory', dir, '-e']],
  ['foot', (dir) => [`--working-directory=${dir}`]],
  ['x-terminal-emulator', () => ['-e']],
  ['xterm', () => ['-e']],
]

/** The terminal of this computer: { file, words(dir, program, args) }, or null. there(file): whether a program is there. */
export function terminalOf({ env, platform = process.platform, there }) {
  const get = (name) => env[name] ?? env[Object.keys(env).find((k) => k.toUpperCase() === name)]
  if (platform === 'win32') {
    const file = path.win32.join(get('LOCALAPPDATA') ?? '', 'Microsoft', 'WindowsApps', 'wt.exe')
    if (!get('LOCALAPPDATA') || !there(file)) return null
    return {
      file,
      words(dir, program, args) {
        // Windows Terminal takes ; as the start of another command, and drops quotes and empty words (measured): none may be there.
        if ([dir, program, ...args].some((w) => w === '' || /[";\r\n]/.test(w))) return null
        return ['-w', 'new', 'new-tab', '--title', 'Scan2CAD Local', '-d', dir, '--', program, ...args]
      },
    }
  }
  if (platform !== 'linux') return null
  const folders = String(get('PATH') ?? '').split(':').filter((d) => d.startsWith('/'))
  for (const [name, lead] of LINUX) {
    const file = folders.map((d) => path.posix.join(d, name)).find(there)
    if (file) return { file, words: (dir, program, args) => [...lead(dir), program, ...args] }
  }
  return null
}

/** The window opened; rejects where its program cannot be started. It outlives the app. */
export function openWindow(file, words, { env, cwd, start = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = start(file, words, { env, cwd, detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
