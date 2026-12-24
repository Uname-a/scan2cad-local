// SPDX-License-Identifier: AGPL-3.0-only
// The window's undo stacks, one a tool (undostack.js, STUDIO.md W50): each
// tool makes its own here, and Ctrl + Z finds it by its name (undo.js).

import { undoStack } from '../undostack.js'

const tools = new Map()

/** A tool with steps to take back in its own way: can(way), go(way), way being 'undo' or 'redo'. */
export const undoBy = (name, it) => tools.set(name, it)

/** A tool's stack. put(state): what it holds made as it stood then; free(): whether it can be changed now. */
export function undoFor(name, put, { free = () => true } = {}) {
  const stack = undoStack()
  let working = false
  undoBy(name, {
    can: (way) => free() && (way === 'undo' ? stack.canUndo : stack.canRedo),
    async go(way) {
      if (working || !free()) return
      const state = stack[way]()
      if (!state) return
      working = true
      try {
        await put(state)
      } catch (err) {
        // Refused: the step is still there to take.
        stack[way === 'undo' ? 'redo' : 'undo']()
        throw err
      } finally {
        working = false
      }
    },
  })
  return stack
}

export const canStep = (name, way) => Boolean(tools.get(name)?.can(way))
export const stepTool = (name, way) => tools.get(name).go(way)
