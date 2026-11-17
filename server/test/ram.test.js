// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The RAM's speed where Windows' WMI is not there: Linux's dmidecode (as root),
// an Intel Mac's system_profiler, Apple silicon by its chip, else measured.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDmidecode, parseMacMemory, appleBandwidth, bandwidths, measureRamGBs, MEASURED_SHARE } from '../src/hardware.js'

const DMIDECODE = `# dmidecode 3.5
Getting SMBIOS data from sysfs.
SMBIOS 3.4.0 present.

Handle 0x0040, DMI type 17, 92 bytes
Memory Device
\tArray Handle: 0x003F
\tTotal Width: 64 bits
\tSize: 16 GB
\tForm Factor: DIMM
\tLocator: DIMM_A1
\tType: DDR5
\tSpeed: 6000 MT/s
\tManufacturer: Kingston
\tConfigured Memory Speed: 5600 MT/s

Handle 0x0041, DMI type 17, 92 bytes
Memory Device
\tSize: No Module Installed
\tLocator: DIMM_A2
\tType: Unknown
\tSpeed: Unknown

Handle 0x0042, DMI type 17, 92 bytes
Memory Device
\tSize: 16 GB
\tLocator: DIMM_B1
\tType: DDR5
\tSpeed: 6000 MT/s
\tConfigured Memory Speed: 5600 MT/s
`

test('Linux: the modules from dmidecode, empty slots left out, the configured speed taken', () => {
  assert.deepEqual(parseDmidecode(DMIDECODE), { type: 'DDR5', mtps: 5600, modules: 2 })
  // Without root dmidecode reads nothing.
  assert.equal(parseDmidecode('/sys/firmware/dmi/tables/smbios_entry_point: Permission denied\n'), null)
  assert.equal(parseDmidecode(''), null)
})

test('an Intel Mac: the modules from system_profiler', () => {
  const json = JSON.stringify({ SPMemoryDataType: [{ _items: [
    { _name: 'BANK 0/ChannelA-DIMM0', dimm_size: '16 GB', dimm_speed: '2667 MHz', dimm_type: 'DDR4' },
    { _name: 'BANK 2/ChannelB-DIMM0', dimm_size: '16 GB', dimm_speed: '2667 MHz', dimm_type: 'DDR4' },
    { _name: 'BANK 1/ChannelA-DIMM1', dimm_size: 'empty', dimm_speed: 'empty', dimm_type: 'empty' },
  ] }] })
  assert.deepEqual(parseMacMemory(json), { type: 'DDR4', mtps: 2667, modules: 2 })
  assert.equal(parseMacMemory('not json'), null)
})

test('Apple silicon by its chip, the larger names first', () => {
  assert.equal(appleBandwidth('Apple M1'), 68)
  assert.equal(appleBandwidth('Apple M2 Max'), 400)
  assert.equal(appleBandwidth('Apple M3 Pro'), 150)
  assert.equal(appleBandwidth('Apple M4 Pro'), 273)
  assert.equal(appleBandwidth('Apple M2 Ultra'), 800)
  assert.equal(appleBandwidth('Intel(R) Core(TM) i7'), null)
  const hw = { memory: { chipGBs: 273 }, usable: { where: 'unified', gpu: { name: 'Apple M4 Pro', unified: true } } }
  assert.deepEqual(bandwidths(hw), { ramGBs: 273, gpuGBs: 273, ramFrom: 'chip' })
})

test('the RAM\'s bandwidth: modules, else measured (scaled to rated), else assumed', () => {
  assert.equal(bandwidths({ memory: { type: 'DDR5', mtps: 5600, modules: 2 } }).ramGBs, 89.6)
  const measured = bandwidths({ memory: { measuredGBs: 30 } })
  assert.equal(measured.ramFrom, 'measured')
  assert.ok(Math.abs(measured.ramGBs - 30 / MEASURED_SHARE) < 0.1)
  assert.deepEqual(bandwidths({}), { ramGBs: 42.7, gpuGBs: null, ramFrom: 'assumed' })
})

test('the measurement runs and gives a plausible figure', async () => {
  const gbs = await measureRamGBs({ workers: 2, mb: 32, ms: 80 })
  assert.ok(gbs > 1 && gbs < 2000, `${gbs}`)
})
