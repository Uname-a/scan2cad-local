// SPDX-License-Identifier: AGPL-3.0-only
// For card.test.js: a worker that closes a cloud with closeCloud, the card's
// route open or not, as cloudwork.js does, and gives the skin whole.
import { parentPort, workerData } from 'node:worker_threads'
import { cardWords, openCard } from '../src/cloud/card.js'
import { closeCloud } from '../src/closecloud.js'

const { data, card, floor = 1 } = workerData
if (card) openCard((m) => parentPort.postMessage({ card: m }), { floor })
const { positions, triangles, scanned, inferredArea, openArea, kept } = closeCloud(data)
parentPort.postMessage({ result: { positions, triangles, scanned, inferredArea, openArea, kept, words: cardWords() } })
