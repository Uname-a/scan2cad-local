; SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
; Windows installer (electron-builder NSIS): once the files are in place, the
; app's own AI model setup runs and the installer waits for it. It asks where
; the AI runs (this computer, a cloud provider, or not now), checks the local
; runner and whether the GPU's driver lets it use the GPU (and links to the
; driver when not), lets the person choose GPU, CPU or auto, and downloads the
; model chosen, checks it, and puts it in use. All of it can be changed later
; in Settings -> AI model.
;
; Skipped in a silent install (/S); the app then opens the same setup on its
; first start. An update finds the setup done and returns at once.

!macro customInstall
  ${IfNot} ${Silent}
    DetailPrint "Setting up the AI model (in the window that opens)..."
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --setup' $0
    DetailPrint "AI model setup closed."
  ${EndIf}
!macroend
