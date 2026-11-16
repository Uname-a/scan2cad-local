// SPDX-License-Identifier: AGPL-3.0-only
// What the UI may ask of the desktop app: nothing more than opening folders.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('scan2cad', {
  desktop: true,
  openJobFolder: (id) => ipcRenderer.invoke('open-job-folder', String(id)),
  openInbox: () => ipcRenderer.invoke('open-inbox'),
  showEngine: () => ipcRenderer.invoke('show-engine'),
})
