// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What the UI may ask of the desktop app: opening folders, and a finished part in a slicer.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('scan2cad', {
  desktop: true,
  openJobFolder: (id) => ipcRenderer.invoke('open-job-folder', String(id)),
  openInbox: () => ipcRenderer.invoke('open-inbox'),
  showEngine: () => ipcRenderer.invoke('show-engine'),
  slicers: () => ipcRenderer.invoke('slicers'),
  openInSlicer: (id, file, slicer) => ipcRenderer.invoke('open-in-slicer', String(id), String(file), String(slicer)),
})
