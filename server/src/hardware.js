// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What this computer can run: its GPUs and how much memory each has, the
// system RAM, and how much of either a local model may use. Read once and
// cached; every probe has a short timeout and a failure only leaves a field
// empty. The parsers are pure functions so tests can feed them real outputs.
//
//   NVIDIA (Windows, Linux)  nvidia-smi
//   Windows, any vendor      the display adapters' registry memory size
//                            (WMI's AdapterRAM stops at 4 GB)
//   AMD / Intel on Linux     /sys/class/drm/card*/device (vendor, VRAM)
//   Apple Silicon (macOS)    sysctl: unified memory, shared by CPU and GPU
//   RAM modules (Windows)    WMI Win32_PhysicalMemory: type and speed, for
//                            how fast a model can run on the CPU

import os from 'node:os'
import fs from 'node:fs'
import { execFile } from 'node:child_process'

const GB = 1024 ** 3

function run(cmd, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : String(stdout)))
  })
}

/** nvidia-smi --query-gpu=name,memory.total,memory.free,driver_version --format=csv,noheader,nounits */
export function parseNvidiaSmi(text) {
  if (!text) return []
  return text
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(',').map((s) => s.trim()))
    .filter((p) => p.length >= 3 && Number(p[1]) > 0)
    .map(([name, total, free, driver]) => ({
      vendor: 'nvidia',
      name,
      vramBytes: Number(total) * 1024 * 1024,
      freeBytes: Number(free) * 1024 * 1024,
      driver: driver || null,
      api: 'cuda',
    }))
}

/** PowerShell: the display adapters' DriverDesc, HardwareInformation.qwMemorySize and DriverVersion (Ver), as JSON. */
export function parseWindowsAdapters(json) {
  if (!json) return []
  let list
  try {
    list = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(list)) list = [list]
  return list
    .filter((a) => a && a.DriverDesc && Number(a.Mem) > 0)
    .map((a) => {
      const name = String(a.DriverDesc)
      const vendor = /nvidia/i.test(name) ? 'nvidia' : /amd|radeon/i.test(name) ? 'amd' : /intel/i.test(name) ? 'intel' : 'other'
      return { vendor, name, vramBytes: Number(a.Mem), freeBytes: null, driver: a.Ver ? String(a.Ver) : null, api: vendor === 'nvidia' ? 'cuda' : 'vulkan' }
    })
}

/** Linux /sys/class/drm/cardN/device: vendor id and mem_info_vram_total (AMD). */
export function parseLinuxDrm(cards) {
  const VENDORS = { '0x1002': 'amd', '0x8086': 'intel', '0x10de': 'nvidia' }
  return cards
    .filter((c) => c.vendor && VENDORS[c.vendor.trim()] && Number(c.vram) > 0)
    .map((c) => {
      const vendor = VENDORS[c.vendor.trim()]
      return { vendor, name: c.name || `${vendor.toUpperCase()} GPU`, vramBytes: Number(c.vram), freeBytes: c.used ? Number(c.vram) - Number(c.used) : null, driver: null, api: vendor === 'amd' ? 'rocm' : 'vulkan' }
    })
}

/** macOS: sysctl -n machdep.cpu.brand_string / hw.memsize. */
export function appleUnified({ brand, memsize }) {
  const ram = Number(memsize)
  if (!/apple/i.test(brand || '') || !(ram > 0)) return null
  // macOS lets the GPU wire about two thirds of RAM below 36 GB and three quarters above.
  const share = ram >= 36 * GB ? 0.75 : 0.66
  return { vendor: 'apple', name: brand.trim(), vramBytes: Math.floor(ram * share), freeBytes: null, driver: null, api: 'metal', unified: true }
}

/**
 * Apple silicon's unified memory bandwidth by chip, GB/s, as Apple states it
 * (the binned Max chips' lower figure where there are two). Read for both the
 * GPU and the CPU, which share it.
 */
export const APPLE_BANDWIDTH = [
  [/M1 Ultra/i, 800], [/M1 Max/i, 400], [/M1 Pro/i, 200], [/M1\b/i, 68],
  [/M2 Ultra/i, 800], [/M2 Max/i, 400], [/M2 Pro/i, 200], [/M2\b/i, 100],
  [/M3 Ultra/i, 819], [/M3 Max/i, 300], [/M3 Pro/i, 150], [/M3\b/i, 100],
  [/M4 Max/i, 410], [/M4 Pro/i, 273], [/M4\b/i, 120],
  [/M5\b/i, 153],
]

/** An Apple chip's memory bandwidth, GB/s; null when the chip is not known. */
export function appleBandwidth(brand) {
  return APPLE_BANDWIDTH.find(([re]) => re.test(brand ?? ''))?.[1] ?? null
}

/** macOS system_profiler SPMemoryDataType -json (an Intel Mac): { type, mtps, modules } or null. */
export function parseMacMemory(json) {
  let items
  try {
    items = JSON.parse(json)?.SPMemoryDataType?.[0]?._items
  } catch {
    return null
  }
  const mods = (items ?? []).filter((m) => /\d/.test(m.dimm_size ?? '') && !/empty/i.test(m.dimm_size ?? ''))
  if (!mods.length) return null
  const mtps = Math.min(...mods.map((m) => Number(String(m.dimm_speed ?? '').match(/\d+/)?.[0]) || Infinity))
  return { type: (mods[0].dimm_type ?? '').match(/(LP)?DDR\d/i)?.[0]?.toUpperCase() ?? null, mtps: Number.isFinite(mtps) ? mtps : null, modules: mods.length }
}

/** Linux dmidecode -t 17 (it needs root): { type, mtps, modules } or null. */
export function parseDmidecode(text) {
  const blocks = String(text ?? '').split(/\n(?=Handle )/).filter((b) => /Memory Device/.test(b))
  const mods = blocks
    .map((b) => {
      const field = (name) => b.match(new RegExp(`^\\s*${name}:\\s*(.+)$`, 'mi'))?.[1]?.trim() ?? null
      return { size: field('Size'), type: field('Type'), speed: field('Configured Memory Speed') ?? field('Configured Clock Speed') ?? field('Speed') }
    })
    .filter((m) => m.size && /\d/.test(m.size) && !/no module/i.test(m.size))
  if (!mods.length) return null
  const mtps = Math.min(...mods.map((m) => Number(m.speed?.match(/\d+/)?.[0]) || Infinity))
  return { type: mods[0].type?.match(/(LP)?DDR\d/i)?.[0]?.toUpperCase() ?? null, mtps: Number.isFinite(mtps) ? mtps : null, modules: mods.length }
}

/** Measured RAM reads against the modules' rated bandwidth: 36.6 GB/s (the median of five, 34.5–37.6) against 57.6 on dual-channel DDR4-3600. */
export const MEASURED_SHARE = 0.635

const BENCH = `
const { parentPort, workerData } = require('node:worker_threads')
const a = Buffer.alloc(workerData.mb * 1048576, 7)
const b = Buffer.alloc(workerData.mb * 1048576, 7)
let s = a.equals(b) ? 1 : 0
parentPort.postMessage('ready')
parentPort.once('message', () => {
  const t0 = performance.now()
  let bytes = 0
  while (performance.now() - t0 < workerData.ms) {
    s += a.equals(b) ? 1 : 0
    bytes += a.length * 2
  }
  parentPort.postMessage({ bytes, ms: performance.now() - t0, s })
})`

/**
 * RAM read bandwidth measured, GB/s, where the modules cannot be read: a few
 * workers comparing buffers far larger than the caches (native memcmp, held by
 * the memory, not the CPU), the best of two rounds. About a second.
 */
export async function measureRamGBs({ workers = Math.min(4, Math.max(1, Math.round(os.cpus().length / 2))), mb = 96, ms = 400 } = {}) {
  const { Worker } = await import('node:worker_threads')
  let best = 0
  for (let round = 0; round < 2; round++) {
    const ws = Array.from({ length: workers }, () => new Worker(BENCH, { eval: true, workerData: { mb, ms } }))
    try {
      await Promise.all(ws.map((w) => new Promise((ok, bad) => (w.once('message', ok), w.once('error', bad)))))
      const got = await Promise.all(ws.map((w) => new Promise((ok, bad) => (w.once('message', ok), w.once('error', bad), w.postMessage('go')))))
      best = Math.max(best, got.reduce((n, x) => n + x.bytes / (x.ms / 1000), 0) / 1e9)
    } finally {
      for (const w of ws) w.terminate()
    }
  }
  return Math.round(best * 10) / 10
}

/** WMI's SMBIOS memory types the speed estimate knows. */
const MEMORY_TYPES = { 24: 'DDR3', 26: 'DDR4', 27: 'LPDDR4', 29: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5' }

/**
 * PowerShell: Win32_PhysicalMemory's Capacity, Speed, ConfiguredClockSpeed and
 * SMBIOSMemoryType as JSON. Returns { type, mtps, modules } or null.
 */
export function parseMemoryModules(json) {
  if (!json) return null
  let list
  try {
    list = JSON.parse(json)
  } catch {
    return null
  }
  if (!Array.isArray(list)) list = [list]
  const mods = list.filter((m) => m && Number(m.Capacity) > 0)
  if (!mods.length) return null
  const mtps = Math.min(...mods.map((m) => Number(m.ConfiguredClockSpeed) || Number(m.Speed) || Infinity))
  return { type: MEMORY_TYPES[Number(mods[0].SMBIOSMemoryType)] ?? null, mtps: Number.isFinite(mtps) ? mtps : null, modules: mods.length }
}

/**
 * Memory bandwidth in GB/s, the limit on how fast a model writes: every token
 * reads the model's active weights once. RAM: Apple's unified memory by its
 * chip; else the modules' speed × 8 bytes × channels (two on a desktop or
 * laptop — four modules still run on two); else measured (measureRamGBs,
 * scaled to what the modules would be rated); else dual-channel DDR4-2666,
 * assumed. GPU: by its memory size, a cautious figure for the cards of that
 * size; Apple's unified memory by its chip.
 */
export function bandwidths(hw) {
  const m = hw.memory
  const ram = m?.chipGBs ?? (m?.mtps ? (m.mtps * 8 * Math.min(2, Math.max(1, m.modules))) / 1000 : m?.measuredGBs ? m.measuredGBs / MEASURED_SHARE : 42.7)
  const ramFrom = m?.chipGBs ? 'chip' : m?.mtps ? 'modules' : m?.measuredGBs ? 'measured' : 'assumed'
  const g = hw.usable?.gpu
  const where = hw.usable?.where
  let gpu = null
  if (g?.unified || where === 'unified') gpu = appleBandwidth(g?.name) ?? (/max/i.test(g?.name ?? '') ? 400 : /pro/i.test(g?.name ?? '') ? 200 : /ultra/i.test(g?.name ?? '') ? 800 : 100)
  else if (g || where === 'gpu') {
    const v = (g?.vramBytes ?? (hw.usable?.bytes ?? 0) / 0.9) / GB
    gpu = v <= 6 ? 190 : v <= 8 ? 270 : v <= 12 ? 450 : v <= 16 ? 550 : 900
  }
  return { ramGBs: Math.round(ram * 10) / 10, gpuGBs: gpu, ramFrom }
}

/**
 * RAM a model may take when it runs on the CPU: what is left after 6 GB for
 * the system, this app and Banana Scan holding the scan, less 15 %.
 */
export function cpuUsableBytes(hw) {
  return Math.max(0, Math.floor(((hw.ramBytes ?? 0) - 6 * GB) * 0.85))
}

/**
 * How much memory a model may take, in bytes: the largest discrete GPU's VRAM
 * (less 10 % for the desktop and drivers), or Apple's unified share; with no
 * GPU, half the RAM (CPU only: slow).
 */
export function usableMemory(hw) {
  const gpus = [...(hw.gpus ?? [])].sort((a, b) => b.vramBytes - a.vramBytes)
  const best = gpus.find((g) => g.vendor !== 'intel') ?? null
  if (best?.unified) return { bytes: best.vramBytes, where: 'unified', gpu: best }
  if (best && best.vramBytes >= 4 * GB) return { bytes: Math.floor(best.vramBytes * 0.9), where: 'gpu', gpu: best }
  return { bytes: Math.floor((hw.ramBytes ?? 0) * 0.5), where: 'cpu', gpu: null }
}

let cached = null

export async function detectHardware({ refresh = false } = {}) {
  if (cached && !refresh) return cached
  const platform = process.platform
  const hw = {
    platform,
    arch: process.arch,
    cpu: os.cpus()[0]?.model?.trim() ?? 'unknown',
    cores: os.cpus().length,
    ramBytes: os.totalmem(),
    gpus: [],
    notes: [],
  }
  if (platform === 'darwin') {
    const [brand, memsize] = await Promise.all([run('sysctl', ['-n', 'machdep.cpu.brand_string']), run('sysctl', ['-n', 'hw.memsize'])])
    const apple = appleUnified({ brand, memsize })
    if (apple) {
      hw.gpus.push(apple)
      const chipGBs = appleBandwidth(brand)
      if (chipGBs) hw.memory = { type: null, mtps: null, modules: null, chipGBs }
    } else {
      hw.notes.push('An Intel Mac: local models run on the CPU only.')
      hw.memory = parseMacMemory(await run('system_profiler', ['SPMemoryDataType', '-json']))
    }
  } else {
    const smi = await run('nvidia-smi', ['--query-gpu=name,memory.total,memory.free,driver_version', '--format=csv,noheader,nounits'])
    hw.gpus.push(...parseNvidiaSmi(smi))
    if (platform === 'win32') {
      const ps = await run('powershell', [
        '-NoProfile',
        '-Command',
        "Get-ItemProperty 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Where-Object { $_.'HardwareInformation.qwMemorySize' } | ForEach-Object { [pscustomobject]@{ DriverDesc = $_.DriverDesc; Mem = [uint64]$_.'HardwareInformation.qwMemorySize'; Ver = $_.DriverVersion } } | ConvertTo-Json -Compress",
      ])
      for (const g of parseWindowsAdapters(ps)) if (!hw.gpus.some((x) => x.name === g.name)) hw.gpus.push(g)
      hw.memory = parseMemoryModules(
        await run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity,Speed,ConfiguredClockSpeed,SMBIOSMemoryType | ConvertTo-Json -Compress']),
      )
    } else if (platform === 'linux') {
      const cards = []
      try {
        for (const c of fs.readdirSync('/sys/class/drm').filter((n) => /^card\d+$/.test(n))) {
          const d = `/sys/class/drm/${c}/device`
          const read = (f) => {
            try {
              return fs.readFileSync(`${d}/${f}`, 'utf8').trim()
            } catch {
              return null
            }
          }
          cards.push({ vendor: read('vendor'), vram: read('mem_info_vram_total'), used: read('mem_info_vram_used'), name: read('product_name') })
        }
      } catch {
        /* no drm */
      }
      for (const g of parseLinuxDrm(cards)) if (!hw.gpus.some((x) => x.vendor === g.vendor && x.vramBytes === g.vramBytes)) hw.gpus.push(g)
      // The modules, where dmidecode may read them (as root); else measured below.
      hw.memory = parseDmidecode(await run('dmidecode', ['-t', '17']))
    }
  }
  // Modules that cannot be read (Linux without root, a virtual machine): the RAM measured instead of assumed.
  if (!hw.memory?.mtps && !hw.memory?.chipGBs) {
    try {
      hw.memory = { ...(hw.memory ?? { type: null, mtps: null, modules: null }), measuredGBs: await measureRamGBs() }
    } catch {
      /* left assumed */
    }
  }
  hw.usable = usableMemory(hw)
  hw.cpuUsable = cpuUsableBytes(hw)
  hw.physicalCores = Math.max(1, Math.round(hw.cores / (hw.cores >= 4 ? 2 : 1)))
  hw.bandwidth = bandwidths(hw)
  if (hw.usable.where === 'cpu') hw.notes.push('No GPU with 4 GB or more found: local models will run on the CPU, many times slower.')
  cached = hw
  return hw
}
