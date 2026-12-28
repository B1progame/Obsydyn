; "Obsydyn, Obsydyn Lite or both": the first page of the full setup. Lite's own small setup is carried inside
; (about 2.5 MB) and run silently, so it installs exactly as it does alone: own folder, own uninstall entry.
; A silent, passive or updater run never shows the page and never touches Lite ($ObsyWhat stays 0).
; Included by ui.nsh, only for the full setup (installer.nsi defines OBSY_CHOICE).

!define /ifndef OBSY_LITE_NAME "Obsydyn Lite"
!define /ifndef OBSY_LITE_BINARY "obsydyn-lite.exe"
; Lite is built first (same version, same target folder), see .github/workflows/release.yml
!define /ifndef OBSY_LITE_SETUP "${TAURIDIR}\..\..\target\release\bundle\nsis\${OBSY_LITE_NAME}_${VERSION}_x64-setup.exe"
!if /FileExists "${OBSY_LITE_SETUP}"
  !define OBSY_LITE_EMBEDDED
!else
  !warning "Obsydyn Lite's setup was not found: this setup offers Obsydyn only. Build Lite first."
!endif

!ifdef OBSY_LITE_EMBEDDED
Var ObsyRadioFull
Var ObsyRadioLite
Var ObsyRadioBoth

Function ObsyLiteDir
  ReadRegStr $R0 HKCU "Software\${MANUFACTURER}\${OBSY_LITE_NAME}" ""
  ${If} $R0 == ""
    StrCpy $R0 "$LOCALAPPDATA\${OBSY_LITE_NAME}"
  ${EndIf}
FunctionEnd

; A round choice with a name and one sentence. The radio button's handle is left in $R0.
!macro ObsyChoiceRow y suby name sub selected
  ${If} $ObsyHc = 1
    !insertmacro ObsyRect 336 ${y} 416 24
    ${NSD_CreateRadioButton} $ObsyX $ObsyY $ObsyW $ObsyH "${name}"
    Pop $R0
    SendMessage $R0 ${WM_SETFONT} $ObsyFontButton 1
    StrCpy $R2 $R0
  ${Else}
    !insertmacro ObsyRect 328 ${y} 36 36
    ${NSD_CreateRadioButton} $ObsyX $ObsyY $ObsyW $ObsyH "${name}"
    Pop $R0
    Push rad
    Call ObsyDressSwitch
    StrCpy $R2 $R0
    !insertmacro ObsyRect 372 ${y} 388 24
    nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_VISIBLE}|0x380 0 $ObsyX $ObsyY $ObsyW $ObsyH "${name}"
    Pop $R0
    SendMessage $R0 ${WM_SETFONT} $ObsyFontButton 1
    SetCtlColors $R0 "${OBSY_FG}" "${OBSY_BG}"
    System::Call 'user32::SetPropW(p R0, w "for", p R2)'
    GetFunctionAddress $R1 ObsyLabelClick
    nsDialogs::OnClick $R0 $R1
  ${EndIf}
  !insertmacro ObsyLabel "" 372 ${suby} 388 40 "${sub}" $ObsyFontText ${OBSY_MUTED}
  StrCpy $R0 $R2
  ${If} ${selected} = $ObsyWhat
    SendMessage $R0 ${BM_SETCHECK} ${BST_CHECKED} 0
    StrCpy $ObsyPrimary $R0
  ${EndIf}
!macroend
!endif

Function ObsyChoice
!ifndef OBSY_LITE_EMBEDDED
  Abort
!else
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    Abort
  ${EndIf}
  ; chosen before the setup started anew in another language
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} $1 "/OBSYWHAT=" $0
  ${IfNot} ${Errors}
    StrCpy $ObsyWhat $0 1
  ${EndIf}
  ClearErrors
  Call ObsyPage

  !insertmacro ObsyLabel "" 336 58 416 68 "$(obsyChoiceTitle)" $ObsyFontTitle ${OBSY_FG}
  !insertmacro ObsyChoiceRow 138 164 "${PRODUCTNAME}" "$(obsyChoiceFullSub)" 0
  StrCpy $ObsyRadioFull $R0
  ${NSD_AddStyle} $R0 ${WS_GROUP}|${WS_TABSTOP}
  !insertmacro ObsyChoiceRow 218 244 "${OBSY_LITE_NAME}" "$(obsyChoiceLiteSub)" 1
  StrCpy $ObsyRadioLite $R0
  !insertmacro ObsyChoiceRow 298 324 "$(obsyChoiceBoth)" "$(obsyChoiceBothSub)" 2
  StrCpy $ObsyRadioBoth $R0

  !insertmacro ObsyButton "" secondary 420 428 140 56 "$(obsyCancel)" ObsyCancel
  ; the next control ends the group the arrow keys move in
  ${NSD_AddStyle} $R0 ${WS_GROUP}
  !insertmacro ObsyButton "" primary 564 428 196 56 "$(obsyContinue)" ObsyNext
  ${NSD_AddStyle} $R0 0x1 ; BS_DEFPUSHBUTTON
  StrCpy $ObsyPrimary $R0
  Call ObsyLangList
  Call ObsyCloseButton
  Call ObsyShow
!endif
FunctionEnd

Function ObsyReadChoice
!ifdef OBSY_LITE_EMBEDDED
  StrCpy $ObsyWhat 0
  ${NSD_GetState} $ObsyRadioLite $0
  ${If} $0 = 1
    StrCpy $ObsyWhat 1
  ${EndIf}
  ${NSD_GetState} $ObsyRadioBoth $0
  ${If} $0 = 1
    StrCpy $ObsyWhat 2
  ${EndIf}
!endif
FunctionEnd

Function ObsyChoiceLeave
!ifdef OBSY_LITE_EMBEDDED
  Call ObsyReadChoice
  ${If} $ObsyWhat = 1
    ; Lite alone: the next pages speak about Lite and what is installed of it
    StrCpy $ObsyName "${OBSY_LITE_NAME}"
    StrCpy $ObsyUnKey "${WINDOWSUNINSTKEY}\${OBSY_LITE_NAME}"
    StrCpy $ObsyKind 0
    StrCpy $ObsyDesk 1
    ReadRegStr $ExistingVersion HKCU "$ObsyUnKey" "DisplayVersion"
    ${If} $ExistingVersion != ""
      nsis_tauri_utils::SemverCompare "${VERSION}" $ExistingVersion
      Pop $0
      ${If} $0 = 1
        StrCpy $ObsyKind 1
      ${ElseIf} $0 = 0
        StrCpy $ObsyKind 2
      ${Else}
        StrCpy $ObsyKind 3
      ${EndIf}
      ${IfNot} ${FileExists} "$DESKTOP\${OBSY_LITE_NAME}.lnk"
        StrCpy $ObsyDesk 0
      ${EndIf}
    ${EndIf}
  ${EndIf}
!endif
FunctionEnd

; Lite running: ask before anything is written (its own silent setup would close it without asking).
Function ObsyBeforeInstall
!ifdef OBSY_LITE_EMBEDDED
  ${If} $ObsyWhat <> 0
    Call ObsyLiteDir
    StrCpy $R6 $R0
    !insertmacro CheckIfAppIsRunning "$R6\${OBSY_LITE_BINARY}" "${OBSY_LITE_NAME}"
  ${EndIf}
!endif
FunctionEnd

Function ObsyInstallLite
!ifdef OBSY_LITE_EMBEDDED
  ; the page shows the name only, no temporary paths
  DetailPrint "${OBSY_LITE_NAME}"
  SetDetailsPrint none
  InitPluginsDir
  File "/oname=$PLUGINSDIR\lite-setup.exe" "${OBSY_LITE_SETUP}"
  ; its silent setup makes both shortcuts: the switches of this setup decide about the new ones
  StrCpy $R6 0
  ${If} ${FileExists} "$DESKTOP\${OBSY_LITE_NAME}.lnk"
    StrCpy $R6 1
  ${EndIf}
  StrCpy $R7 0
  ${If} ${FileExists} "$SMPROGRAMS\${OBSY_LITE_NAME}.lnk"
    StrCpy $R7 1
  ${EndIf}
  ClearErrors
  ExecWait '"$PLUGINSDIR\lite-setup.exe" /S /OBSYLANG=$LANGUAGE' $R8
  SetDetailsPrint both
  ${If} ${Errors}
  ${OrIf} $R8 <> 0
    SetErrorLevel 2
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(obsyLiteFailed)"
    ${If} $ObsyWhat = 1
      Abort "$(obsyLiteFailed)"
    ${EndIf}
    ; Obsydyn itself is installed: the last page must not promise Lite
    StrCpy $ObsyWhat 0
    Return
  ${EndIf}
  ${If} $ObsyDesk == "0"
  ${AndIf} $R6 = 0
    Delete "$DESKTOP\${OBSY_LITE_NAME}.lnk"
  ${EndIf}
  ${If} $ObsyStart == "0"
  ${AndIf} $R7 = 0
    Delete "$SMPROGRAMS\${OBSY_LITE_NAME}.lnk"
  ${EndIf}
!endif
FunctionEnd

Function ObsyRunLite
!ifdef OBSY_LITE_EMBEDDED
  Call ObsyLiteDir
  nsis_tauri_utils::RunAsUser "$R0\${OBSY_LITE_BINARY}" ""
!endif
FunctionEnd
