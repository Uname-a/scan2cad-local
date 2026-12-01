// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Where a local model runs: the RAM's speed read, the plan on the CPU, the
// speeds estimated, auto's pick between a stronger model run slowly and a
// weaker one run fast, and the device the runner is started on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandwidths, cpuUsableBytes, parseMemoryModules, usableMemory } from '../src/hardware.js'
import { localOverview, planFit, planOn, planWays, prepareLocalModel, scoreOf, speedOf } from '../src/localModels.js'

const GB = 1024 ** 3
const none = { status: async () => ({ installed: false, running: false }), models: async () => [] }

/** A computer as detectHardware describes one. */
function machine({ vramGB = 0, ramGB, mtps = 3200, type = 'DDR4', cores = 8 }) {
  const hw = { gpus: vramGB ? [{ name: `${vramGB} GB card`, vendor: 'nvidia', vramBytes: vramGB * GB }] : [], ramBytes: ramGB * GB, memory: { type, mtps, modules: 2 }, physicalCores: cores }
  hw.usable = usableMemory(hw)
  hw.cpuUsable = cpuUsableBytes(hw)
  hw.bandwidth = bandwidths(hw)
  return hw
}

test('the RAM modules are read from WMI, and their bandwidth from type and speed', () => {
  // As this computer's WMI answered: two DDR4-3600 modules.
  const m = parseMemoryModules('[{"Capacity":34359738368,"Speed":3600,"ConfiguredClockSpeed":3600,"SMBIOSMemoryType":26},{"Capacity":34359738368,"Speed":3600,"ConfiguredClockSpeed":3600,"SMBIOSMemoryType":26}]')
  assert.deepEqual(m, { type: 'DDR4', mtps: 3600, modules: 2 })
  // One module, configured slower than rated: the configured speed counts, one channel.
  assert.deepEqual(parseMemoryModules('{"Capacity":17179869184,"Speed":6000,"ConfiguredClockSpeed":4800,"SMBIOSMemoryType":34}'), { type: 'DDR5', mtps: 4800, modules: 1 })
  assert.equal(parseMemoryModules('not json'), null)
  assert.equal(bandwidths({ memory: m }).ramGBs, 57.6)
  // Four modules still run on two channels.
  assert.equal(bandwidths({ memory: { mtps: 3200, modules: 4 } }).ramGBs, 51.2)
  assert.equal(bandwidths({}).ramFrom, 'assumed')
})

test('a model on the CPU is planned in the RAM left after the system and the app', async () => {
  const hw = machine({ ramGB: 32 })
  assert.equal(hw.cpuUsable, Math.floor(26 * GB * 0.85))
  const big = { sizeBytes: 18 * GB, kvKB: 96 }
  const cpu = await planFit(big, hw, null, { device: 'cpu' })
  assert.equal(cpu.fit, 'cpu')
  assert.ok(cpu.contextTokens >= 16384)
  assert.equal((await planFit({ sizeBytes: 30 * GB, kvKB: 96 }, hw, null, { device: 'cpu' })).fit, 'no')
})

test('speeds follow memory bandwidth: a mixture of experts is quick on the CPU, a dense model of its size is not', async () => {
  const hw = machine({ vramGB: 8, ramGB: 64, mtps: 6000, type: 'DDR5' })
  const moe = { sizeBytes: 18.5 * GB, kvKB: 96, activeShare: 3.3 / 30.5 }
  const dense = { sizeBytes: 18.5 * GB, kvKB: 256 }
  const moeCpu = speedOf(moe, { fit: 'cpu' }, hw)
  const denseCpu = speedOf(dense, { fit: 'cpu' }, hw)
  assert.ok(moeCpu.tokensPerSecond > 5 * denseCpu.tokensPerSecond, `${moeCpu.tokensPerSecond} vs ${denseCpu.tokensPerSecond}`)
  // The same model all on the GPU writes faster than in RAM.
  const small = { sizeBytes: 5 * GB, kvKB: 28 }
  assert.ok(speedOf(small, { fit: 'gpu' }, hw).tokensPerSecond > 2 * speedOf(small, { fit: 'cpu' }, hw).tokensPerSecond)
  // Both ways planned; auto takes the faster.
  const planned = await planWays(small, hw)
  assert.deepEqual(Object.keys(planned.ways), ['gpu', 'cpu'])
  assert.equal(planned.faster, 'gpu')
  assert.equal(planOn(planned, 'cpu').device, 'cpu')
  assert.equal(planOn(planned, 'auto').device, 'gpu')
})

test('auto runs a much stronger model on the CPU when RAM allows, and keeps the GPU when it is close', async () => {
  // No GPU, 128 GB of fast RAM: the 117B mixture of experts, at a workable pace (its thinking counted: thinksOf).
  const big = await localOverview(machine({ ramGB: 128, mtps: 8800, type: 'DDR5', cores: 24 }), { runtimes: { builtin: none } })
  assert.equal(big.recommended, 'gpt-oss-120b')
  const pick = big.suggestions.find((s) => s.id === big.recommended)
  assert.equal(pick.plan.device, 'cpu')
  assert.ok(pick.plan.minutesPerPart <= big.budgetMinutes)
  assert.deepEqual(big.devices, ['cpu'])
  // A 24 GB GPU and 128 GB of DDR5: the 117B mixture of experts runs on the GPU with its
  // experts in RAM (--n-cpu-moe) within the budget; the explanation names what the CPU alone would run.
  // (A 16 GB GPU and DDR4 no longer runs it within the budget once its thinking is counted: about an hour a part.)
  const mid = await localOverview(machine({ vramGB: 24, ramGB: 128, mtps: 8000, type: 'DDR5' }), { runtimes: { builtin: none } })
  const midPick = mid.suggestions.find((s) => s.id === mid.recommended)
  assert.equal(midPick.id, 'gpt-oss-120b')
  assert.equal(midPick.plan.device, 'gpu')
  assert.equal(midPick.plan.fit, 'experts')
  assert.ok(midPick.plan.minutesPerPart <= mid.budgetMinutes)
  assert.match(mid.recommendation.text, /On the CPU alone, the best would be/)
  // Forced onto the CPU, the explanation names the better pick the GPU would run.
  const forced = await localOverview(machine({ vramGB: 24, ramGB: 128, mtps: 8000, type: 'DDR5' }), { runtimes: { builtin: none }, device: 'cpu' })
  assert.match(forced.recommendation.text, /A better pick for this work, gpt-oss 120B, would run on the GPU, some experts in RAM/)
  // Forced onto the CPU, the pick is the best the CPU runs within the budget.
  const cpuOnly = await localOverview(machine({ vramGB: 24, ramGB: 128, mtps: 8000, type: 'DDR5' }), { runtimes: { builtin: none }, device: 'cpu' })
  const cpuPick = cpuOnly.suggestions.find((s) => s.id === cpuOnly.recommended)
  assert.equal(cpuPick.plan.device, 'cpu')
  assert.ok(scoreOf(cpuPick) <= scoreOf(midPick))
})

test('the runner is started on the device chosen, CPU alone when asked', async () => {
  const loads = []
  const model = { id: 'qwen3-30b-a3b', name: 'Qwen3 30B A3B', sizeBytes: 18.5 * GB, kvKB: 96, activeShare: 0.108, vision: false }
  const rt = {
    label: 'Built in',
    models: async () => [model],
    estimate: (m, ctx) => m.sizeBytes + ctx * m.kvKB * 1024 + 0.8 * GB,
    ensureLoaded: async (id, ctx, opts) => {
      loads.push(opts)
      return { baseUrl: 'http://127.0.0.1:1/v1', model: id }
    },
  }
  const settings = (device) => ({ get: () => ({ llm: { provider: 'local', model: model.id, device, contextTokens: null } }) })
  const hw = machine({ vramGB: 8, ramGB: 64, mtps: 6000, type: 'DDR5' })
  const logs = []
  const cpu = await prepareLocalModel(settings('cpu'), hw, (m) => logs.push(m), { runtimes: { builtin: rt }, freeNow: null, freeRam: () => 64 * GB })
  assert.equal(cpu.device, 'cpu')
  assert.deepEqual(loads.at(-1), { gpuShare: 0, device: 'cpu', cpuMoe: null })
  assert.match(logs.at(-1), /on the CPU/)
  const gpu = await prepareLocalModel(settings('gpu'), hw, () => {}, { runtimes: { builtin: rt }, freeNow: null })
  assert.equal(gpu.device, 'gpu')
  assert.ok(loads.at(-1).gpuShare > 0 && loads.at(-1).gpuShare < 1, 'too big for 8 GB: spills into RAM')
  // Too little free RAM right now is said in the log, not refused.
  const warn = []
  await prepareLocalModel(settings('cpu'), hw, (m) => warn.push(m), { runtimes: { builtin: rt }, freeNow: null, freeRam: () => 4 * GB })
  assert.ok(warn.some((m) => /RAM is free now/.test(m)))
})

test('the runner’s last model is unloaded before free GPU memory is read', async () => {
  // As on 30 Nov: Qwen3 30B still loaded held 15 GB of the 16 GB card, Gemma 4 12B was planned into the rest.
  const model = { id: 'gemma-4-12b', name: 'Gemma 4 12B', sizeBytes: 7.3 * GB, kvKB: 64, layers: 48, vision: false }
  const loads = []
  const rt = {
    label: 'Built in',
    current: { id: 'qwen3-30b-a3b' },
    models: async () => [model],
    estimate: (m, ctx) => m.sizeBytes + ctx * m.kvKB * 1024 + 0.8 * GB,
    stop: async () => {
      rt.current = null
    },
    ensureLoaded: async (id, ctx, opts) => {
      loads.push({ ctx, ...opts })
      return { baseUrl: 'http://127.0.0.1:1/v1', model: id }
    },
  }
  const settings = { get: () => ({ llm: { provider: 'local', model: model.id, device: 'gpu', contextTokens: null } }) }
  const hw = machine({ vramGB: 16, ramGB: 64, mtps: 6000, type: 'DDR5' })
  const freeNow = async () => (rt.current ? 1 * GB : 15 * GB)
  const logs = []
  await prepareLocalModel(settings, hw, (m) => logs.push(m), { runtimes: { builtin: rt }, freeNow })
  assert.equal(rt.current, null, 'the old model was unloaded first')
  assert.equal(loads.at(-1).gpuShare, 1, 'all on the GPU')
  assert.ok(!logs.some((m) => /Other programs/.test(m)), logs.join('\n'))
})

test('the runner’s devices are read, and a GPU it cannot use is the GPU part missing', async () => {
  const { parseListDevices, runnerReport, devicesOf } = await import('../src/localModels.js')
  // As this computer's runner answered.
  const listed = 'load_backend: loaded Vulkan backend\nAvailable devices:\n  Vulkan0: NVIDIA GeForce RTX 5070 Ti (15995 MiB, 15227 MiB free)\n'
  assert.deepEqual(parseListDevices(listed), [{ backend: 'Vulkan', index: 0, name: 'NVIDIA GeForce RTX 5070 Ti', totalBytes: 15995 * 1024 * 1024, freeBytes: 15227 * 1024 * 1024 }])
  const hw = machine({ vramGB: 8, ramGB: 32 })
  const ready = runnerReport(hw, { present: true, build: 'b12024', listed })
  assert.equal(ready.gpuReady, true)
  assert.equal(ready.missing, null)
  // The same GPU with a driver that offers no Vulkan: the runner lists nothing.
  const missing = runnerReport(hw, { present: true, build: 'b12024', listed: 'Available devices:\n' })
  assert.equal(missing.gpuReady, false)
  assert.match(missing.missing.why, /driver offers no Vulkan/)
  assert.equal(missing.missing.driverUrl, 'https://www.nvidia.com/en-us/drivers/')
  // Until it is fixed, models are planned on the CPU only.
  assert.deepEqual(devicesOf({ ...hw, gpuReady: false }), ['cpu'])
  const o = await localOverview({ ...hw, gpuReady: false }, { runtimes: { builtin: none } })
  assert.deepEqual(o.devices, ['cpu'])
  assert.ok(o.suggestions.every((s) => s.plan.fit === 'cpu' || s.plan.fit === 'no'))
  // No runner at all, and a computer with no GPU, say so plainly.
  assert.equal(runnerReport(hw, { present: false, build: null, listed: '' }).missing, null)
  assert.equal(runnerReport(machine({ ramGB: 32 }), { present: true, build: 'b12024', listed: 'Available devices:\n' }).missing, null)
})
