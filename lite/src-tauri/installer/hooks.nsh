; Obsydyn Lite: the only thing to tidy away is its own "start with Windows" entry.
!macro NSIS_HOOK_PREINSTALL
!macroend
!macro NSIS_HOOK_POSTINSTALL
!macroend
!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Obsydyn Lite"
!macroend
!macro NSIS_HOOK_POSTUNINSTALL
!macroend
