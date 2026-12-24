// SPDX-License-Identifier: AGPL-3.0-only
// The menu of a right click on text (STUDIO.md W71), apart from Electron so it can be tested
// (server/test/textmenu.test.js). A browser brings its own cut, copy and paste; Electron shows none of its own.

/**
 * What a right click offers, as items of a menu template: what it met is Electron's 'context-menu' params. In a field
 * to write in: undo, cut, copy, paste, select all, each as the field allows it now; on picked text elsewhere: copy.
 * Empty where there is nothing to offer: then no menu opens. The event does not come where the page shows a menu of its own.
 */
function textMenu({ isEditable = false, selectionText = '', editFlags = {} } = {}, t = (text) => text) {
  const item = (label, role, enabled) => ({ label: t(label), role, enabled: Boolean(enabled) })
  if (!isEditable) return selectionText.trim() ? [item('Copy', 'copy', editFlags.canCopy)] : []
  const line = { type: 'separator' }
  return [item('Undo', 'undo', editFlags.canUndo), line, item('Cut', 'cut', editFlags.canCut), item('Copy', 'copy', editFlags.canCopy), item('Paste', 'paste', editFlags.canPaste), line, item('Select all', 'selectAll', editFlags.canSelectAll)]
}

module.exports = { textMenu }
