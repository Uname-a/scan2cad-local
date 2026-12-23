// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What the UI may ask of the desktop app: opening folders, a finished part in a slicer or a CAD program, a file dragged
// out, and the app's updates (AUDIT F1).
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('scan2cad', {
  desktop: true,
  openJobFolder: (id) => ipcRenderer.invoke('open-job-folder', String(id)),
  openStudio: (id) => ipcRenderer.invoke('open-studio', String(id)),
  openInbox: () => ipcRenderer.invoke('open-inbox'),
  showEngine: () => ipcRenderer.invoke('show-engine'),
  hideEngine: () => ipcRenderer.invoke('hide-engine'),
  addToClaude: () => ipcRenderer.invoke('add-to-claude'),
  slicers: () => ipcRenderer.invoke('slicers'),
  openInSlicer: (id, file, slicer) => ipcRenderer.invoke('open-in-slicer', String(id), String(file), String(slicer)),
  cadApps: () => ipcRenderer.invoke('cad-apps'),
  openInCad: (id, file, app) => ipcRenderer.invoke('open-in-cad', String(id), String(file), String(app)),
  saveSteps: (ids) => ipcRenderer.invoke('save-steps', Array.isArray(ids) ? ids.map(String) : []),
  startDrag: (id, file) => ipcRenderer.send('start-drag', String(id), String(file)),
  pickFolder: (start) => ipcRenderer.invoke('pick-folder', String(start ?? '')),
  // The scan waited for after "Scan with …" has landed (server capture/bridge.js, CAPTURE.md Y12): the window to the front.
  comeForward: () => ipcRenderer.invoke('come-forward'),
  updates: () => ipcRenderer.invoke('updates'),
  checkUpdates: () => ipcRenderer.invoke('updates-check'),
  restartToUpdate: () => ipcRenderer.invoke('updates-restart'),
  cancelUpdateRestart: () => ipcRenderer.invoke('updates-cancel-restart'),
  onUpdates: (fn) => ipcRenderer.on('updates-state', (_e, state) => fn(state)),
  // Picked, warned about and installed in the shell (main.cjs): the page only shows the state it answers.
  installEngine: () => ipcRenderer.invoke('install-engine'),
  showEngineSource: () => ipcRenderer.invoke('show-engine-source'),
})
