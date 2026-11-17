// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's log, scan2cad.log, kept to a size (AUDIT R5): once it reaches
// maxBytes it becomes scan2cad.log.1, the one before that .2, and so on; the
// oldest past `keep` is deleted. Apart from Electron so it can be tested
// (server/test/logfile.test.js).

const nodeFs = require('node:fs')
const path = require('node:path')

/** 5 MB, three old files: at most about 20 MB of log. */
const LOG_MAX_BYTES = 5 * 1024 * 1024
const LOG_KEEP = 3

/** The size limit: SCANLOCAL_LOG_MAX_BYTES when set to a positive number (tests), else 5 MB. */
function logLimit(env = {}) {
  const n = Number(env.SCANLOCAL_LOG_MAX_BYTES)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : LOG_MAX_BYTES
}

/** Moves file to file.1, file.1 to file.2 … up to file.<keep>; the oldest is dropped. */
function rotate(file, keep = LOG_KEEP, fs = nodeFs) {
  if (keep < 1) {
    fs.rmSync(file, { force: true })
    return
  }
  fs.rmSync(`${file}.${keep}`, { force: true })
  for (let i = keep - 1; i >= 1; i--) {
    if (fs.existsSync(`${file}.${i}`)) fs.renameSync(`${file}.${i}`, `${file}.${i + 1}`)
  }
  if (fs.existsSync(file)) fs.renameSync(file, `${file}.1`)
}

/**
 * A log file appended to line by line, rotated before a line would take it
 * past maxBytes. Its size is read once and then counted, not asked of the
 * disk at every line. A line that cannot be written is dropped: no log is no
 * reason to stop.
 */
class RotatingLog {
  constructor(file, { maxBytes = LOG_MAX_BYTES, keep = LOG_KEEP, fs = nodeFs } = {}) {
    this.file = file
    this.maxBytes = maxBytes
    this.keep = keep
    this.fs = fs
    this.size = null
  }

  write(line) {
    const { fs, file } = this
    try {
      if (this.size === null) {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        let stat = null
        try {
          stat = fs.statSync(file)
        } catch {
          /* none yet */
        }
        // Something else where the log should be (a folder): left alone, never rotated away; the line is dropped.
        if (stat && !stat.isFile()) throw new Error(`${file} is not a file`)
        this.size = stat ? stat.size : 0
      }
      const bytes = Buffer.byteLength(line)
      if (this.size > 0 && this.size + bytes > this.maxBytes) {
        rotate(file, this.keep, fs)
        this.size = 0
      }
      fs.appendFileSync(file, line)
      this.size += bytes
      return true
    } catch {
      // Read the size again next time: the file may have been moved or deleted meanwhile.
      this.size = null
      return false
    }
  }
}

module.exports = { LOG_MAX_BYTES, LOG_KEEP, logLimit, rotate, RotatingLog }
