; SPDX-License-Identifier: AGPL-3.0-only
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
;
; "Open with" for scans: the app is added to the list Windows offers for
; STL, PLY, OBJ, 3MF and point-cloud files (OpenWithProgids), for this user —
; never made their default: what opens them on a double-click stays as it was.
;
; Uninstalling (PLAN BUG-3) takes "Start with Windows" away with the app, and
; asks once whether to remove the AI models it downloaded and its settings
; (API keys among them). Never during an update (the old version's
; uninstaller runs then, --updated), never in a silent uninstall, and never
; the parts in Documents\Scan2CAD.

!include "FileFunc.nsh"

!macro scan2cadOpenWith EXT
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Scan2CADLocal.Scan" ""
!macroend

!macro scan2cadNoOpenWith EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Scan2CADLocal.Scan"
!macroend

!macro customInstall
  WriteRegStr HKCU "Software\Classes\Scan2CADLocal.Scan" "" "Scan for Scan2CAD Local"
  WriteRegStr HKCU "Software\Classes\Scan2CADLocal.Scan" "FriendlyTypeName" "3D scan"
  WriteRegStr HKCU "Software\Classes\Scan2CADLocal.Scan\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\Scan2CADLocal.Scan\shell\open" "FriendlyAppName" "Scan2CAD Local"
  WriteRegStr HKCU "Software\Classes\Scan2CADLocal.Scan\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  !insertmacro scan2cadOpenWith stl
  !insertmacro scan2cadOpenWith ply
  !insertmacro scan2cadOpenWith obj
  !insertmacro scan2cadOpenWith 3mf
  !insertmacro scan2cadOpenWith asc
  !insertmacro scan2cadOpenWith xyz
  !insertmacro scan2cadOpenWith pts
  !insertmacro scan2cadOpenWith pcd
  !insertmacro scan2cadOpenWith ptx
  !insertmacro scan2cadOpenWith las
  !insertmacro scan2cadOpenWith laz
  !insertmacro scan2cadOpenWith e57
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${IfNot} ${Silent}
    DetailPrint "Setting up the AI model (in the window that opens)..."
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --setup' $0
    DetailPrint "AI model setup closed."
  ${EndIf}
!macroend

!macro customUnInstall
  !insertmacro scan2cadNoOpenWith stl
  !insertmacro scan2cadNoOpenWith ply
  !insertmacro scan2cadNoOpenWith obj
  !insertmacro scan2cadNoOpenWith 3mf
  !insertmacro scan2cadNoOpenWith asc
  !insertmacro scan2cadNoOpenWith xyz
  !insertmacro scan2cadNoOpenWith pts
  !insertmacro scan2cadNoOpenWith pcd
  !insertmacro scan2cadNoOpenWith ptx
  !insertmacro scan2cadNoOpenWith las
  !insertmacro scan2cadNoOpenWith laz
  !insertmacro scan2cadNoOpenWith e57
  DeleteRegKey HKCU "Software\Classes\Scan2CADLocal.Scan"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${IfNot} ${isUpdated}
    ; The login item the tray's "Start with Windows" writes (Electron names it by the app id).
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "local.scan2cad.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "local.scan2cad.app"
    ${IfNot} ${Silent}
      StrCpy $R0 "$LOCALAPPDATA\Scan2CAD Local\models"
      StrCpy $R1 "$APPDATA\Scan2CAD Local"
      StrCpy $R2 0
      ${If} ${FileExists} "$R0\*.*"
        ${GetSize} "$R0" "/S=0M" $R2 $R3 $R4
      ${EndIf}
      ${If} $R2 >= 1024
        IntOp $R5 $R2 / 1024
        StrCpy $R6 "about $R5 GB"
      ${Else}
        StrCpy $R6 "$R2 MB"
      ${EndIf}
      ${If} ${FileExists} "$R0\*.*"
      ${OrIf} ${FileExists} "$R1\*.*"
        ${If} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove what Scan2CAD Local keeps on this computer?$\r$\n$\r$\n- the AI models it downloaded: $R6, in $R0$\r$\n- its settings, with the saved API keys: $R1$\r$\n$\r$\nYour parts and scans in Documents\Scan2CAD stay either way.$\r$\n$\r$\nAn AI app you connected (Settings, AI model) keeps its entry for this one whichever you choose, and it does nothing without it. To take it out, in a terminal:$\r$\nclaude mcp remove --scope user scan2cad$\r$\ncodex mcp remove scan2cad$\r$\nIn Claude Desktop: Settings, Extensions.$\r$\n$\r$\nChoose No to keep the models and settings for a later install." IDYES`
          RMDir /r "$R0"
          RMDir "$LOCALAPPDATA\Scan2CAD Local"
          RMDir /r "$R1"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
