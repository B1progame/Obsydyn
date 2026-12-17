; Hooks of the Windows installer (Tauri "installerHooks").
; The background recorder is the same program file started with --record, and Windows locks a running .exe:
; it is ended before files are replaced or removed, and started again after an install if it was on.
; recorder.pid is written by the recorder; recorder.pid existing means "it was on". A leftover one after a
; real uninstall is harmless: a recorder started from it finds the setting off, removes its own entry and ends.

!macro NSIS_HOOK_PREINSTALL
  IfFileExists "$APPDATA\dev.obsydyn.app\recorder.pid" 0 +2
    nsExec::Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --record-stop'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  IfFileExists "$APPDATA\dev.obsydyn.app\recorder.pid" 0 +3
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Obsydyn Recorder" '"$INSTDIR\${MAINBINARYNAME}.exe" --record'
    Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --record'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  IfFileExists "$APPDATA\dev.obsydyn.app\recorder.pid" 0 +2
    nsExec::Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --record-stop'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Obsydyn Recorder"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
!macroend
