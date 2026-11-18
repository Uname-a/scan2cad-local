// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A passphrase asked for in the terminal, not shown as it is typed (make-update-key.mjs, update-manifest.mjs).
import readline from 'node:readline'

export function askSecret(question) {
  if (!process.stdin.isTTY) return Promise.reject(new Error('No terminal to ask the passphrase in: set UPDATE_KEY_PASSPHRASE'))
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl._writeToOutput = (s) => {
      if (s.startsWith(question)) rl.output.write(question)
    }
    rl.question(question, (answer) => {
      rl.close()
      process.stdout.write('\n')
      resolve(answer)
    })
  })
}
