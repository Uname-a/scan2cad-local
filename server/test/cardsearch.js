// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// For card.test.js: a worker that searches a cloud with eachKnn, the card's
// route open or not, as a cleanup's worker does (work.js), and says what it
// was given for each point.
import { parentPort, workerData } from 'node:worker_threads'
import { cardWords, eachKnn, openCard } from '../src/cloud/card.js'
import { Grid } from '../src/cloud/grid.js'

const { positions, cell, k, reach, only, card } = workerData
const n = positions.length / 3
const grid = new Grid(positions, n, cell)
if (card) openCard((m) => parentPort.postMessage({ card: m }), { floor: 1 })
const idx = new Int32Array(n * k).fill(-1)
const d2 = new Float64Array(n * k)
const found = new Int32Array(n).fill(-1)
const order = []
let twice = 0
eachKnn(grid, k, reach, (i, f, a, b) => {
  if (found[i] !== -1) twice++
  found[i] = f
  order.push(i)
  for (let c = 0; c < f; c++) {
    idx[i * k + c] = a[c]
    d2[i * k + c] = b[c]
  }
}, { only })
parentPort.postMessage({ result: { idx, d2, found, order, twice, words: cardWords() } })
