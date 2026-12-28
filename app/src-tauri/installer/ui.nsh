; The look of the Windows setup and uninstaller: one borderless window, own pictures, real Windows controls.
; Buttons and switches are ordinary BUTTON / checkbox controls (keyboard and screen readers work), they only
; show a picture; their window text is their name. Pictures: art/make_art.py, scaled here with GDI+ to the
; screen's DPI. With Windows high contrast on, no picture and no own colour is used.
; Included by installer.nsi (the template). Test switches exist only with /DOBSY_TEST.
; Obsydyn Lite's setup includes this same file (its own pictures in its own installer\art).

!define OBSY_BG "0C0D14"
!define OBSY_FG "EEF0FF"
!define OBSY_MUTED "A8ADC9"
!define OBSY_ERR "FF93A8"

Var ObsyDpi
Var ObsyHc        ; 1 = Windows high contrast
Var ObsyShift     ; design pixels the content moves left when there is no picture column
Var ObsyDlg
Var ObsyFontTitle
Var ObsyFontText
Var ObsyFontSmall
Var ObsyFontButton
Var ObsyKind      ; 0 new, 1 update, 2 same version, 3 older version
Var ObsyDesk      ; "Desktop shortcut" switch
Var ObsyStart     ; "Start menu" switch
Var ObsyRun       ; start the app when the last page closes
Var ObsyPathLabel
Var ObsyPrimary
Var ObsyErrorLabel
Var ObsyDeskBox
Var ObsyStartBox
Var ObsyDataBox
Var ObsyDataNote
Var ObsyX
Var ObsyY
Var ObsyW
Var ObsyH
Var ObsyName      ; the program the pages speak about
Var ObsyWhat      ; full setup only: 0 Obsydyn, 1 Obsydyn Lite, 2 both
Var ObsyUnKey     ; uninstall entry of that program
Var ObsyLangBox

!macro ObsyPx out value
  IntOp ${out} ${value} * $ObsyDpi
  IntOp ${out} ${out} / 96
!macroend

!macro ObsyRect x y w h
  IntOp $ObsyX ${x} - $ObsyShift
  !insertmacro ObsyPx $ObsyX $ObsyX
  !insertmacro ObsyPx $ObsyY ${y}
  !insertmacro ObsyPx $ObsyW ${w}
  !insertmacro ObsyPx $ObsyH ${h}
!macroend

; A label. Result in $R0.
!macro ObsyLabel un x y w h text font color
  !insertmacro ObsyRect ${x} ${y} ${w} ${h}
  nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_VISIBLE}|0x80 0 $ObsyX $ObsyY $ObsyW $ObsyH "${text}"
  Pop $R0
  SendMessage $R0 ${WM_SETFONT} ${font} 1
  ${If} $ObsyHc <> 1
    SetCtlColors $R0 "${color}" "${OBSY_BG}"
  ${EndIf}
!macroend

; A button with a picture family (art/<art>_n|_h|_f.png). Result in $R0.
!macro ObsyButton un art x y w h text onclick
  !insertmacro ObsyRect ${x} ${y} ${w} ${h}
  ${NSD_CreateButton} $ObsyX $ObsyY $ObsyW $ObsyH "${text}"
  Pop $R0
  SendMessage $R0 ${WM_SETFONT} $ObsyFontButton 1
  Push "${art}"
  Call ${un}ObsyDress
  GetFunctionAddress $R1 ${onclick}
  nsDialogs::OnClick $R0 $R1
!macroend

; A switch with its label. state: 1 on, 0 off. The checkbox handle is left in $R0.
!macro ObsySwitch un y text state
  ${If} $ObsyHc = 1
    !insertmacro ObsyRect 336 ${y} 416 34
    ${NSD_CreateCheckbox} $ObsyX $ObsyY $ObsyW $ObsyH "${text}"
    Pop $R0
    SendMessage $R0 ${WM_SETFONT} $ObsyFontText 1
  ${Else}
    !insertmacro ObsyRect 328 ${y} 56 36
    ${NSD_CreateCheckbox} $ObsyX $ObsyY $ObsyW $ObsyH "${text}"
    Pop $R0
    Push tog
    Call ${un}ObsyDressSwitch
    StrCpy $R2 $R0
    !insertmacro ObsyRect 392 ${y} 360 36
    ; SS_NOTIFY | SS_CENTERIMAGE: a click on the words works the switch too
    nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_VISIBLE}|0x380 0 $ObsyX $ObsyY $ObsyW $ObsyH "${text}"
    Pop $R0
    SendMessage $R0 ${WM_SETFONT} $ObsyFontText 1
    SetCtlColors $R0 "${OBSY_FG}" "${OBSY_BG}"
    System::Call 'user32::SetPropW(p R0, w "for", p R2)'
    GetFunctionAddress $R1 ${un}ObsyLabelClick
    nsDialogs::OnClick $R0 $R1
    StrCpy $R0 $R2
  ${EndIf}
  ${If} ${state} = 1
    SendMessage $R0 ${BM_SETCHECK} ${BST_CHECKED} 0
  ${EndIf}
!macroend

!macro OBSY_FUNCTIONS un

; --- the window --------------------------------------------------------------------------------------
Function ${un}ObsyGuiInit
  InitPluginsDir
  SetOutPath $PLUGINSDIR
  File "${TAURIDIR}\installer\art\*.png"
  SetOutPath $TEMP

  System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .s'
  Pop $ObsyDpi
  StrCpy $ObsyHc 0
  System::Call '*(i 12, i 0, p 0) p .r1'
  System::Call 'user32::SystemParametersInfoW(i 0x42, i 12, p r1, i 0)'
  System::Call '*$1(i, i .r2)'
  System::Free $1
  IntOp $2 $2 & 1
  ${If} $2 = 1
    StrCpy $ObsyHc 1
  ${EndIf}
  !ifdef OBSY_TEST
    ${GetParameters} $1
    ClearErrors
    ${GetOptions} $1 "/TESTDPI=" $2
    ${IfNot} ${Errors}
      StrCpy $ObsyDpi $2
    ${EndIf}
    ClearErrors
    ${GetOptions} $1 "/TESTHC" $2
    ${IfNot} ${Errors}
      StrCpy $ObsyHc 1
    ${EndIf}
    ClearErrors
  !endif
  ${If} $ObsyDpi < 96
    StrCpy $ObsyDpi 96
  ${EndIf}
  StrCpy $ObsyShift 0
  StrCpy $5 780
  ${If} $ObsyHc = 1
    StrCpy $ObsyShift 300
    StrCpy $5 480
  ${EndIf}

  ; GDI+ for the pictures
  System::Call '*(i 1, i 0, i 0, i 0) p .r1'
  System::Call 'gdiplus::GdiplusStartup(*p .r0, p r1, p 0)'
  System::Free $1

  !insertmacro ObsyPx $0 25
  IntOp $0 0 - $0
  System::Call 'gdi32::CreateFontW(i r0, i 0, i 0, i 0, i 600, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI") p .s'
  Pop $ObsyFontTitle
  !insertmacro ObsyPx $0 14
  IntOp $0 0 - $0
  System::Call 'gdi32::CreateFontW(i r0, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI") p .s'
  Pop $ObsyFontText
  !insertmacro ObsyPx $0 12
  IntOp $0 0 - $0
  System::Call 'gdi32::CreateFontW(i r0, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI") p .s'
  Pop $ObsyFontSmall
  !insertmacro ObsyPx $0 15
  IntOp $0 0 - $0
  System::Call 'gdi32::CreateFontW(i r0, i 0, i 0, i 0, i 600, i 0, i 0, i 0, i 1, i 0, i 0, i 4, i 0, w "Segoe UI") p .s'
  Pop $ObsyFontButton

  ; no title bar, no frame; the system menu stays (taskbar, Alt+F4)
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -16) i .r0'
  IntOp $0 $0 & 0xFF33FFFF
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -16, i r0)'
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -20) i .r0'
  IntOp $0 $0 & 0xFFFFFEFE
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -20, i r0)'

  !insertmacro ObsyPx $6 $5
  !insertmacro ObsyPx $7 500
  System::Call '*(i 0, i 0, i 0, i 0) p .r1'
  System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, p r1, i 0)'
  System::Call '*$1(i .r2, i .r3, i .r4, i .r8)'
  System::Free $1
  IntOp $4 $4 - $2
  IntOp $4 $4 - $6
  IntOp $4 $4 / 2
  IntOp $2 $2 + $4
  IntOp $8 $8 - $3
  IntOp $8 $8 - $7
  IntOp $8 $8 / 2
  IntOp $3 $3 + $8
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r2, i r3, i r6, i r7, i 0x24)'
  ; rounded corners on Windows 11 (ignored elsewhere)
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
  ; the page areas cover the whole window
  GetDlgItem $0 $HWNDPARENT 1018
  System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r6, i r7, i 0x14)'
  GetDlgItem $0 $HWNDPARENT 1044
  System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r6, i r7, i 0x14)'
  ${If} $ObsyHc <> 1
    SetCtlColors $HWNDPARENT "" "${OBSY_BG}"
  ${EndIf}
  Call ${un}ObsyHideStandard
FunctionEnd

; The standard header, lines and buttons are never shown. Enter and Escape still reach them.
Function ${un}ObsyHideStandard
  Push $0
  Push $1
  ; Back and Next also go far outside the window: NSIS shows them again on its own when the work stops.
  ${ForEach} $1 1 3 + 2
    GetDlgItem $0 $HWNDPARENT $1
    System::Call 'user32::SetWindowPos(p r0, p 0, i -3000, i -3000, i 0, i 0, i 0x15)'
  ${Next}
  ${ForEach} $1 1 3 + 1
    GetDlgItem $0 $HWNDPARENT $1
    ShowWindow $0 0
  ${Next}
  ${ForEach} $1 1028 1046 + 1
    ${If} $1 <> 1044
      GetDlgItem $0 $HWNDPARENT $1
      ShowWindow $0 0
    ${EndIf}
  ${Next}
  GetDlgItem $0 $HWNDPARENT 1256
  ShowWindow $0 0
  ; page areas stay
  GetDlgItem $0 $HWNDPARENT 1044
  ShowWindow $0 0
  Pop $1
  Pop $0
FunctionEnd

; --- pictures ----------------------------------------------------------------------------------------
; In: $0 picture path, $1 width, $2 height, $3 text, $4 font. Out: $0 = HBITMAP
Function ${un}ObsyBitmap
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  System::Call 'gdiplus::GdipCreateBitmapFromFile(w r0, *p .r5)'
  System::Call 'gdiplus::GdipCreateBitmapFromScan0(i r1, i r2, i 0, i 0x26200A, p 0, *p .r6)'
  System::Call 'gdiplus::GdipGetImageGraphicsContext(p r6, *p .r7)'
  System::Call 'gdiplus::GdipSetInterpolationMode(p r7, i 7)'
  System::Call 'gdiplus::GdipSetPixelOffsetMode(p r7, i 2)'
  System::Call 'gdiplus::GdipDrawImageRectI(p r7, p r5, i 0, i 0, i r1, i r2)'
  System::Call 'gdiplus::GdipDeleteGraphics(p r7)'
  System::Call 'gdiplus::GdipCreateHBITMAPFromBitmap(p r6, *p .r0, i 0xFF000000)'
  System::Call 'gdiplus::GdipDisposeImage(p r5)'
  System::Call 'gdiplus::GdipDisposeImage(p r6)'
  ${If} $3 != ""
    System::Call 'gdi32::CreateCompatibleDC(p 0) p .r5'
    System::Call 'gdi32::SelectObject(p r5, p r0) p .r6'
    System::Call 'gdi32::SelectObject(p r5, p r4) p .r7'
    System::Call 'gdi32::SetBkMode(p r5, i 1)'
    System::Call 'gdi32::SetTextColor(p r5, i 0xFFFFFF)'
    System::Call '*(i 0, i 0, i r1, i r2) p .r8'
    System::Call 'user32::DrawTextW(p r5, w r3, i -1, p r8, i 0x825)'
    System::Free $8
    System::Call 'gdi32::SelectObject(p r5, p r7)'
    System::Call 'gdi32::SelectObject(p r5, p r6)'
    System::Call 'gdi32::DeleteDC(p r5)'
  ${EndIf}
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
FunctionEnd

; Cuts the classic button edge away: only the picture's inner part stays visible and clickable. $R0 = control
Function ${un}ObsyClip
  !insertmacro ObsyPx $5 5
  IntOp $6 $ObsyW - $5
  IntOp $6 $6 + 1
  IntOp $7 $ObsyH - $5
  IntOp $7 $7 + 1
  !insertmacro ObsyPx $8 26
  System::Call 'gdi32::CreateRoundRectRgn(i r5, i r5, i r6, i r7, i r8, i r8) p .r9'
  System::Call 'user32::SetWindowRgn(p R0, p r9, i 1)'
FunctionEnd

; $R0 = button, stack = picture family
Function ${un}ObsyDress
  Exch $R3
  ${If} $ObsyHc <> 1
    System::Call 'uxtheme::SetWindowTheme(p R0, w " ", w " ")'
    ${NSD_AddStyle} $R0 0x80 ; BS_BITMAP
    System::Call 'user32::GetWindowTextW(p R0, w .r3, i ${NSIS_MAX_STRLEN})'
    ${If} $R3 == "close"
      StrCpy $3 ""
    ${EndIf}
    StrCpy $4 $ObsyFontButton
    ${ForEach} $9 0 2 + 1
      ${If} $9 = 0
        StrCpy $0 "$PLUGINSDIR\$R3_n.png"
      ${ElseIf} $9 = 1
        StrCpy $0 "$PLUGINSDIR\$R3_h.png"
      ${Else}
        StrCpy $0 "$PLUGINSDIR\$R3_f.png"
      ${EndIf}
      StrCpy $1 $ObsyW
      StrCpy $2 $ObsyH
      Call ${un}ObsyBitmap
      System::Call 'user32::SetPropW(p R0, w "b$9", p r0)'
      ${If} $9 = 0
        SendMessage $R0 ${BM_SETIMAGE} 0 $0
        System::Call 'user32::SetPropW(p R0, w "cur", p r0)'
      ${EndIf}
    ${Next}
    Call ${un}ObsyClip
  ${EndIf}
  Pop $R3
FunctionEnd

; $R0 = checkbox or radio button, stack = picture family ("tog" switch, "rad" choice): drawn, but still the real
; control for keyboard and screen readers
Function ${un}ObsyDressSwitch
  Exch $R3
  System::Call 'uxtheme::SetWindowTheme(p R0, w " ", w " ")'
  ${NSD_AddStyle} $R0 0x1080 ; BS_PUSHLIKE | BS_BITMAP
  ${ForEach} $9 0 3 + 1
    ${If} $9 = 0
      StrCpy $0 "$PLUGINSDIR\$R3_off.png"
    ${ElseIf} $9 = 1
      StrCpy $0 "$PLUGINSDIR\$R3_offf.png"
    ${ElseIf} $9 = 2
      StrCpy $0 "$PLUGINSDIR\$R3_on.png"
    ${Else}
      StrCpy $0 "$PLUGINSDIR\$R3_onf.png"
    ${EndIf}
    StrCpy $1 $ObsyW
    StrCpy $2 $ObsyH
    StrCpy $3 ""
    Call ${un}ObsyBitmap
    System::Call 'user32::SetPropW(p R0, w "b$9", p r0)'
    ${If} $9 = 0
      SendMessage $R0 ${BM_SETIMAGE} 0 $0
      System::Call 'user32::SetPropW(p R0, w "cur", p r0)'
    ${EndIf}
  ${Next}
  Call ${un}ObsyClip
  Pop $R3
FunctionEnd

; Shows hover, keyboard focus and on/off: every picture control of the page is checked.
Function ${un}ObsyTick
  System::Call 'user32::GetFocus() p .r1'
  System::Call '*(i 0, i 0) p .r2'
  System::Call 'user32::GetCursorPos(p r2)'
  System::Call '*$2(i .r3, i .r4)'
  System::Free $2
  System::Call 'user32::WindowFromPoint(i r3, i r4) p .r2'
  System::Call 'user32::GetWindow(p $ObsyDlg, i 5) p .r5'
  ${DoWhile} $5 P<> 0
    System::Call 'user32::GetPropW(p r5, w "b0") p .r6'
    ${If} $6 P<> 0
      StrCpy $7 0
      System::Call 'user32::GetPropW(p r5, w "b3") p .r8'
      ${If} $8 P<> 0
        SendMessage $5 ${BM_GETCHECK} 0 0 $7
        IntOp $7 $7 * 2
        ${If} $5 P= $1
          IntOp $7 $7 + 1
        ${EndIf}
      ${ElseIf} $5 P= $1
        StrCpy $7 2
      ${ElseIf} $5 P= $2
        StrCpy $7 1
      ${EndIf}
      System::Call 'user32::GetPropW(p r5, w "b$7") p .r6'
      System::Call 'user32::GetPropW(p r5, w "cur") p .r8'
      ${If} $6 P<> $8
        SendMessage $5 ${BM_SETIMAGE} 0 $6
        System::Call 'user32::SetPropW(p r5, w "cur", p r6)'
      ${EndIf}
    ${EndIf}
    System::Call 'user32::GetWindow(p r5, i 2) p .r5'
  ${Loop}
FunctionEnd

; --- page parts ----------------------------------------------------------------------------------------
Function ${un}ObsyPage
  Call ${un}ObsyHideStandard
  nsDialogs::Create 1018
  Pop $ObsyDlg
  ${If} $ObsyDlg == error
    Abort
  ${EndIf}
  ${If} $ObsyHc <> 1
    SetCtlColors $ObsyDlg "${OBSY_FG}" "${OBSY_BG}"
  ${EndIf}
FunctionEnd

; The picture column. Pressing on it moves the window. Parent dialog in $R4.
Function ${un}ObsyHero
  ${If} $ObsyHc = 1
    Return
  ${EndIf}
  !insertmacro ObsyPx $1 300
  !insertmacro ObsyPx $2 500
  StrCpy $0 "$PLUGINSDIR\hero.png"
  StrCpy $3 ""
  Call ${un}ObsyBitmap
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5000010E, i 0, i 0, i r1, i r2, p R4, p 0, p 0, p 0) p .R5'
  SendMessage $R5 0x172 0 $0 ; STM_SETIMAGE
FunctionEnd

Function ${un}ObsyDrag
  Pop $0
  System::Call 'user32::ReleaseCapture()'
  SendMessage $HWNDPARENT 0xA1 2 0 ; WM_NCLBUTTONDOWN, HTCAPTION
FunctionEnd

; Last on every own page: picture, close button, then the dialog is shown.
Function ${un}ObsyCloseButton
  !insertmacro ObsyButton "${un}" close 732 8 40 40 "$(obsyClose)" ${un}ObsyCancel
  ${If} $ObsyHc = 1
    ; in high contrast Alt+F4, Escape and Cancel do this; a picture-less "x" is not needed
    ShowWindow $R0 0
  ${EndIf}
  StrCpy $R4 $ObsyDlg
  Call ${un}ObsyHero
  ${If} $ObsyHc <> 1
    GetFunctionAddress $R1 ${un}ObsyDrag
    nsDialogs::OnClick $R5 $R1
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
FunctionEnd

Function ${un}ObsyShow
  ${NSD_CreateTimer} ${un}ObsyTick 60
  ${NSD_SetFocus} $ObsyPrimary
  Call ${un}ObsyTick
  nsDialogs::Show
  ${NSD_KillTimer} ${un}ObsyTick
FunctionEnd

Function ${un}ObsyNext
  Pop $0
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
FunctionEnd

Function ${un}ObsyCancel
  Pop $0
  SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
FunctionEnd

Function ${un}ObsyLabelClick
  Pop $0
  System::Call 'user32::GetPropW(p r0, w "for") p .r1'
  SendMessage $1 0xF5 0 0 ; BM_CLICK
FunctionEnd

; The progress page: NSIS's own page, moved into the look. Title in $R6, second line in $R7.
Function ${un}ObsyProgress
  Call ${un}ObsyHideStandard
  FindWindow $R4 "#32770" "" $HWNDPARENT
  !insertmacro ObsyPx $6 780
  ${If} $ObsyHc = 1
    !insertmacro ObsyPx $6 480
  ${EndIf}
  !insertmacro ObsyPx $7 500
  System::Call 'user32::SetWindowPos(p R4, p 0, i 0, i 0, i r6, i r7, i 0x14)'
  GetDlgItem $0 $R4 1016
  ShowWindow $0 0
  GetDlgItem $0 $R4 1027
  ShowWindow $0 0
  ${If} $ObsyHc <> 1
    SetCtlColors $R4 "${OBSY_FG}" "${OBSY_BG}"
  ${EndIf}
  !insertmacro ObsyRect 336 150 416 40
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w R6, i 0x50000080, i $ObsyX, i $ObsyY, i $ObsyW, i $ObsyH, p R4, p 0, p 0, p 0) p .r0'
  SendMessage $0 ${WM_SETFONT} $ObsyFontTitle 1
  ${If} $ObsyHc <> 1
    SetCtlColors $0 "${OBSY_FG}" "${OBSY_BG}"
  ${EndIf}
  !insertmacro ObsyRect 336 196 416 24
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w R7, i 0x50000080, i $ObsyX, i $ObsyY, i $ObsyW, i $ObsyH, p R4, p 0, p 0, p 0) p .r0'
  SendMessage $0 ${WM_SETFONT} $ObsyFontText 1
  ${If} $ObsyHc <> 1
    SetCtlColors $0 "${OBSY_MUTED}" "${OBSY_BG}"
  ${EndIf}
  GetDlgItem $0 $R4 1004
  !insertmacro ObsyRect 336 248 416 8
  ${If} $ObsyHc <> 1
    System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
    System::Call 'user32::SetWindowLongW(p r0, i -20, i 0)'
    ${NSD_RemoveStyle} $0 ${WS_BORDER}
    SendMessage $0 0x409 0 0x00FF9084  ; PBM_SETBARCOLOR (blue-green-red)
    SendMessage $0 0x2001 0 0x003A2523 ; PBM_SETBKCOLOR
  ${EndIf}
  System::Call 'user32::SetWindowPos(p r0, p 0, i $ObsyX, i $ObsyY, i $ObsyW, i $ObsyH, i 0x34)'
  GetDlgItem $0 $R4 1006
  !insertmacro ObsyRect 336 268 416 120
  System::Call 'user32::SetWindowPos(p r0, p 0, i $ObsyX, i $ObsyY, i $ObsyW, i $ObsyH, i 0x14)'
  SendMessage $0 ${WM_SETFONT} $ObsyFontSmall 1
  ; NSIS makes it a one-line label: let a long path or error break into lines instead
  ${NSD_RemoveStyle} $0 0x1F ; SS_LEFTNOWORDWRAP
  ${NSD_AddStyle} $0 0x2000 ; SS_EDITCONTROL
  ${If} $ObsyHc <> 1
    SetCtlColors $0 "${OBSY_MUTED}" "${OBSY_BG}"
  ${EndIf}
  Call ${un}ObsyHero

  ; NSIS's own Cancel button becomes the close button of this page: locked while files are written, open
  ; when something stopped the work (then it leads to .onInstFailed: "Try again").
  ${NSD_AddStyle} $R4 0x04000000 ; WS_CLIPSIBLINGS
  GetDlgItem $R0 $HWNDPARENT 2
  ${If} $ObsyHc = 1
    !insertmacro ObsyRect 660 440 104 36
  ${Else}
    !insertmacro ObsyRect 732 8 40 40
    Push close
    Call ${un}ObsyDress
  ${EndIf}
  System::Call 'user32::SetWindowPos(p R0, p 0, i $ObsyX, i $ObsyY, i $ObsyW, i $ObsyH, i 0x40)'
FunctionEnd
!macroend

!insertmacro OBSY_FUNCTIONS ""
!insertmacro OBSY_FUNCTIONS "un."

; --- first page: install / update ------------------------------------------------------------------------
Function ObsyInit
  StrCpy $ObsyDesk 1
  StrCpy $ObsyStart 1
  StrCpy $ObsyRun 1
  StrCpy $ObsyKind 0
  StrCpy $ObsyName "${PRODUCTNAME}"
  StrCpy $ObsyWhat 0
  StrCpy $ObsyUnKey "${UNINSTKEY}"
  ; the language chosen before, otherwise Windows' own
  ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" "Installer Language"
  ${If} $0 != ""
    StrCpy $LANGUAGE $0
  ${EndIf}
  ReadRegStr $ExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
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
    ; over an existing install the switches show what is there
    ${IfNot} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      StrCpy $ObsyDesk 0
    ${EndIf}
  ${EndIf}
  ${If} $NoShortcutMode = 1
    StrCpy $ObsyDesk 0
    StrCpy $ObsyStart 0
  ${EndIf}
  ; passed on when the page's language buttons start the setup anew
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} $1 "/OBSYLANG=" $0
  ${IfNot} ${Errors}
    StrCpy $LANGUAGE $0 4
  ${EndIf}
  ClearErrors
  ${GetOptions} $1 "/OBSYDESK=" $0
  ${IfNot} ${Errors}
    StrCpy $ObsyDesk $0 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $1 "/OBSYSTART=" $0
  ${IfNot} ${Errors}
    StrCpy $ObsyStart $0 1
  ${EndIf}
  ClearErrors
FunctionEnd

Function ObsyWelcome
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  Call ObsyPage

  ${If} $ObsyKind = 1
    StrCpy $R6 "$(obsyUpdateTitle)"
    StrCpy $R7 "$(obsyUpdateSub)"
    StrCpy $R8 "$(obsyUpdate)"
  ${ElseIf} $ObsyKind = 2
    StrCpy $R6 "$(obsySameTitle)"
    StrCpy $R7 "$(obsySameSub)"
    StrCpy $R8 "$(obsyReinstall)"
  ${ElseIf} $ObsyKind = 3
    StrCpy $R6 "$(obsyOlderTitle)"
    StrCpy $R7 "$(obsyOlderSub)"
    StrCpy $R8 "$(obsyInstall)"
  ${Else}
    StrCpy $R6 "$(obsyNewTitle)"
    StrCpy $R7 "$(obsyNewSub)"
    StrCpy $R8 "$(obsyInstall)"
  ${EndIf}
  !insertmacro ObsyLabel "" 336 72 416 40 "$R6" $ObsyFontTitle ${OBSY_FG}
  !insertmacro ObsyLabel "" 336 118 416 44 "$R7" $ObsyFontText ${OBSY_MUTED}

  !insertmacro ObsySwitch "" 184 "$(obsyDesktop)" $ObsyDesk
  StrCpy $ObsyDeskBox $R0
  !insertmacro ObsySwitch "" 222 "$(obsyStartMenu)" $ObsyStart
  StrCpy $ObsyStartBox $R0

  ; Lite alone goes to its own folder: nothing to choose
  ${If} $ObsyWhat <> 1
    !insertmacro ObsyLabel "" 336 290 300 18 "$(obsyFolder)" $ObsyFontSmall ${OBSY_MUTED}
    !insertmacro ObsyLabel "" 336 310 308 22 "$INSTDIR" $ObsyFontText ${OBSY_FG}
    ${NSD_AddStyle} $R0 0x8000 ; SS_PATHELLIPSIS
    StrCpy $ObsyPathLabel $R0
    !insertmacro ObsyButton "" small 652 288 108 48 "$(obsyChange)" ObsyFolder
  ${EndIf}

  !insertmacro ObsyLabel "" 336 360 416 56 "" $ObsyFontText ${OBSY_ERR}
  StrCpy $ObsyErrorLabel $R0

  ${If} $ObsyKind = 2
    !insertmacro ObsyButton "" secondary 420 428 140 56 "$(obsyRemove)" ObsyRemove
  ${Else}
    !insertmacro ObsyButton "" secondary 420 428 140 56 "$(obsyCancel)" ObsyCancel
  ${EndIf}
  !insertmacro ObsyButton "" primary 564 428 196 56 "$R8" ObsyNext
  StrCpy $ObsyPrimary $R0
  ${NSD_AddStyle} $ObsyPrimary 0x1 ; BS_DEFPUSHBUTTON

  Call ObsyLangList
  Call ObsyCloseButton
  Call ObsyShow
FunctionEnd

Function ObsyReadSwitches
  ${NSD_GetState} $ObsyDeskBox $ObsyDesk
  ${NSD_GetState} $ObsyStartBox $ObsyStart
FunctionEnd

; The language is Windows' own; the list at the top changes it.
Function ObsyLangList
  !insertmacro ObsyRect 548 12 176 320
  ${NSD_CreateDropList} $ObsyX $ObsyY $ObsyW $ObsyH "$(obsyLanguage)"
  Pop $ObsyLangBox
  SendMessage $ObsyLangBox ${WM_SETFONT} $ObsyFontText 1
  ${NSD_CB_AddString} $ObsyLangBox "Deutsch"
  ${NSD_CB_AddString} $ObsyLangBox "English"
  ${NSD_CB_AddString} $ObsyLangBox "Español"
  ${NSD_CB_AddString} $ObsyLangBox "Français"
  ${NSD_CB_AddString} $ObsyLangBox "Italiano"
  ${NSD_CB_AddString} $ObsyLangBox "Nederlands"
  ${NSD_CB_AddString} $ObsyLangBox "Polski"
  ${NSD_CB_AddString} $ObsyLangBox "Português"
  ${NSD_CB_AddString} $ObsyLangBox "Português (Brasil)"
  ${NSD_CB_AddString} $ObsyLangBox "Türkçe"
  ${If} $LANGUAGE = 1031
    ${NSD_CB_SelectString} $ObsyLangBox "Deutsch"
  ${EndIf}
  ${If} $LANGUAGE = 1033
    ${NSD_CB_SelectString} $ObsyLangBox "English"
  ${EndIf}
  ${If} $LANGUAGE = 1034
    ${NSD_CB_SelectString} $ObsyLangBox "Español"
  ${EndIf}
  ${If} $LANGUAGE = 1036
    ${NSD_CB_SelectString} $ObsyLangBox "Français"
  ${EndIf}
  ${If} $LANGUAGE = 1040
    ${NSD_CB_SelectString} $ObsyLangBox "Italiano"
  ${EndIf}
  ${If} $LANGUAGE = 1043
    ${NSD_CB_SelectString} $ObsyLangBox "Nederlands"
  ${EndIf}
  ${If} $LANGUAGE = 1045
    ${NSD_CB_SelectString} $ObsyLangBox "Polski"
  ${EndIf}
  ${If} $LANGUAGE = 2070
    ${NSD_CB_SelectString} $ObsyLangBox "Português"
  ${EndIf}
  ${If} $LANGUAGE = 1046
    ${NSD_CB_SelectString} $ObsyLangBox "Português (Brasil)"
  ${EndIf}
  ${If} $LANGUAGE = 1055
    ${NSD_CB_SelectString} $ObsyLangBox "Türkçe"
  ${EndIf}
  ${If} $ObsyHc <> 1
    System::Call 'uxtheme::SetWindowTheme(p $ObsyLangBox, w "DarkMode_CFD", p 0)'
  ${EndIf}
  ${NSD_OnChange} $ObsyLangBox ObsyLangPicked
FunctionEnd

Function ObsyLangPicked
  Pop $0
  ${NSD_GetText} $ObsyLangBox $0
  StrCpy $R9 $LANGUAGE
  ${If} $0 == "Deutsch"
    StrCpy $R9 1031
  ${EndIf}
  ${If} $0 == "English"
    StrCpy $R9 1033
  ${EndIf}
  ${If} $0 == "Español"
    StrCpy $R9 1034
  ${EndIf}
  ${If} $0 == "Français"
    StrCpy $R9 1036
  ${EndIf}
  ${If} $0 == "Italiano"
    StrCpy $R9 1040
  ${EndIf}
  ${If} $0 == "Nederlands"
    StrCpy $R9 1043
  ${EndIf}
  ${If} $0 == "Polski"
    StrCpy $R9 1045
  ${EndIf}
  ${If} $0 == "Português"
    StrCpy $R9 2070
  ${EndIf}
  ${If} $0 == "Português (Brasil)"
    StrCpy $R9 1046
  ${EndIf}
  ${If} $0 == "Türkçe"
    StrCpy $R9 1055
  ${EndIf}
  Call ObsySwitchLanguage
FunctionEnd

; NSIS fixes its words when it starts: another language means starting the setup anew with the same choices.
Function ObsySwitchLanguage
  ${If} $R9 = $LANGUAGE
    Return
  ${EndIf}
  ; on the first page the switches do not exist yet, the choice does
  !ifdef OBSY_CHOICE
    ${If} $ObsyDeskBox == ""
      Call ObsyReadChoice
    ${EndIf}
  !endif
  ${If} $ObsyDeskBox != ""
    Call ObsyReadSwitches
  ${EndIf}
  ${GetParameters} $0
  ; /D= has to be last and unquoted; the newest switches come first, NSIS reads the first one it finds
  Exec '"$EXEPATH" /OBSYLANG=$R9 /OBSYDESK=$ObsyDesk /OBSYSTART=$ObsyStart /OBSYWHAT=$ObsyWhat $0 /D=$INSTDIR'
  ; (Quit is not enough inside a page callback)
  SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
FunctionEnd

Function ObsyFolder
  Pop $0
  nsDialogs::SelectFolderDialog "$(obsyFolder)" "$INSTDIR"
  Pop $0
  ${If} $0 != error
    ${GetFileName} $0 $1
    ${If} $1 != "${PRODUCTNAME}"
      StrCpy $1 $0 1 -1
      ${If} $1 == "\"
        StrCpy $0 "$0${PRODUCTNAME}"
      ${Else}
        StrCpy $0 "$0\${PRODUCTNAME}"
      ${EndIf}
    ${EndIf}
    StrCpy $INSTDIR $0
    SendMessage $ObsyPathLabel ${WM_SETTEXT} 0 "STR:$INSTDIR"
  ${EndIf}
FunctionEnd

Function ObsyRemove
  Pop $0
  ReadRegStr $0 SHCTX "$ObsyUnKey" "UninstallString"
  ${If} $0 != ""
    Exec '$0'
    SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
  ${EndIf}
FunctionEnd

; Enough room and allowed to write? If not: says so on the page, the button reads "Try again".
Function ObsyWelcomeLeave
  Call ObsyReadSwitches
  ${If} $ObsyWhat = 1
    Return ; Obsydyn's folder is not used (and must not be made)
  ${EndIf}
  StrCpy $R9 ""
  IntOp $R8 ${ESTIMATEDSIZE} / 1024
  IntOp $R8 $R8 + 100
  ${GetRoot} "$INSTDIR" $0
  ClearErrors
  ${DriveSpace} "$0\" "/D=F /S=M" $1
  ${IfNot} ${Errors}
    ${If} $1 < $R8
      StrCpy $R9 "$(obsyNoSpace)"
    ${EndIf}
  ${EndIf}
  !ifdef OBSY_TEST
    ${GetParameters} $1
    ClearErrors
    ${GetOptions} $1 "/TESTFULL" $2
    ${IfNot} ${Errors}
      StrCpy $R9 "$(obsyNoSpace)"
    ${EndIf}
  !endif
  ${If} $R9 == ""
    ClearErrors
    CreateDirectory "$INSTDIR"
    FileOpen $0 "$INSTDIR\obsydyn-write.tmp" w
    ${If} ${Errors}
      StrCpy $R9 "$(obsyNoWrite)"
    ${Else}
      FileClose $0
      Delete "$INSTDIR\obsydyn-write.tmp"
    ${EndIf}
  ${EndIf}
  ${If} $R9 != ""
    SendMessage $ObsyErrorLabel ${WM_SETTEXT} 0 "STR:$R9"
    SendMessage $ObsyPrimary ${WM_SETTEXT} 0 "STR:$(obsyRetry)"
    StrCpy $R0 $ObsyPrimary
    !insertmacro ObsyRect 564 428 196 56
    Push primary
    Call ObsyDress
    Abort
  ${EndIf}
FunctionEnd

; --- progress --------------------------------------------------------------------------------------------
Function ObsyInstShow
  ${If} $ObsyKind = 1
  ${OrIf} $UpdateMode = 1
    StrCpy $R6 "$(obsyUpdating)"
  ${Else}
    StrCpy $R6 "$(obsyInstalling)"
  ${EndIf}
  StrCpy $R7 "$(obsyWait)"
  Call ObsyProgress
FunctionEnd

; The program file must be free. Someone else holding it: wait a little, then ask (silent: give up).
Function ObsyWaitForFile
  !ifdef OBSY_TEST
    ${GetParameters} $1
    ClearErrors
    ${GetOptions} $1 "/TESTSLOW" $2
    ${IfNot} ${Errors}
      Sleep 3000
    ${EndIf}
  !endif
  ${IfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Return
  ${EndIf}
  StrCpy $1 0
  ${Do}
    ClearErrors
    FileOpen $0 "$INSTDIR\${MAINBINARYNAME}.exe" a
    ${IfNot} ${Errors}
      FileClose $0
      Return
    ${EndIf}
    IntOp $1 $1 + 1
    ${If} $1 < 10
      Sleep 500
    ${Else}
      ${If} ${Silent}
      ${OrIf} $PassiveMode = 1
        SetErrorLevel 2
        Abort "$(obsyLocked)"
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(obsyLocked)" IDRETRY again
      ; chosen on purpose: leave (a stopped NSIS page would have no button of ours)
      SetErrorLevel 2
      Quit
      again:
      StrCpy $1 0
    ${EndIf}
  ${Loop}
FunctionEnd

Function .onInstFailed
  ${If} ${Silent}
    Return
  ${EndIf}
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(obsyFailed)" IDCANCEL done
  ${GetParameters} $0
  ; NSIS takes /D= out of the parameters: give the chosen folder again (last and unquoted)
  Exec '"$EXEPATH" $0 /D=$INSTDIR'
  done:
  SetErrorLevel 2
  Quit
FunctionEnd

; --- last page -------------------------------------------------------------------------------------------
Function ObsyDone
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  Call ObsyPage
  ${If} $ObsyWhat = 2
    !insertmacro ObsyLabel "" 336 140 416 68 "$(obsyReadyBoth)" $ObsyFontTitle ${OBSY_FG}
  ${Else}
    !insertmacro ObsyLabel "" 336 140 416 68 "$(obsyReady)" $ObsyFontTitle ${OBSY_FG}
  ${EndIf}
  !insertmacro ObsyLabel "" 336 214 416 60 "$(obsyReadySub)" $ObsyFontText ${OBSY_MUTED}
  !insertmacro ObsyButton "" secondary 420 428 140 56 "$(obsyClose)" ObsyDoneClose
  !insertmacro ObsyButton "" primary 564 428 196 56 "$(obsyLaunch)" ObsyNext
  StrCpy $ObsyPrimary $R0
  ${NSD_AddStyle} $ObsyPrimary 0x1
  Call ObsyCloseButton
  Call ObsyShow
FunctionEnd

Function ObsyDoneClose
  StrCpy $ObsyRun 0
  Call ObsyNext
FunctionEnd

Function ObsyDoneLeave
  ${If} $ObsyRun = 1
    !ifdef OBSY_CHOICE
      ${If} $ObsyWhat = 1
        Call ObsyRunLite
        Return
      ${EndIf}
    !endif
    Call RunMainBinary
  ${EndIf}
FunctionEnd

; --- uninstaller -----------------------------------------------------------------------------------------
Function un.ObsyInit
  StrCpy $ObsyName "${PRODUCTNAME}"
  ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" "Installer Language"
  ${If} $0 != ""
    StrCpy $LANGUAGE $0
  ${EndIf}
FunctionEnd

Function un.ObsyConfirm
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  Call un.ObsyPage
  !insertmacro ObsyLabel "un." 336 90 416 40 "$(obsyUnTitle)" $ObsyFontTitle ${OBSY_FG}
  !insertmacro ObsyLabel "un." 336 136 416 48 "$(obsyUnSub)" $ObsyFontText ${OBSY_MUTED}
  !insertmacro ObsySwitch "un." 222 "$(deleteAppData)" $DeleteAppDataCheckboxState
  StrCpy $ObsyDataBox $R0
  GetFunctionAddress $R1 un.ObsyDataChanged
  nsDialogs::OnClick $ObsyDataBox $R1
  !insertmacro ObsyLabel "un." 336 270 416 48 "" $ObsyFontText ${OBSY_MUTED}
  StrCpy $ObsyDataNote $R0
  Call un.ObsyDataText
  !insertmacro ObsyButton "un." secondary 420 428 140 56 "$(obsyCancel)" un.ObsyCancel
  !insertmacro ObsyButton "un." danger 564 428 196 56 "$(obsyRemove)" un.ObsyNext
  StrCpy $ObsyPrimary $R0
  ${NSD_AddStyle} $ObsyPrimary 0x1
  Call un.ObsyCloseButton
  Call un.ObsyShow
FunctionEnd

Function un.ObsyDataText
  ${NSD_GetState} $ObsyDataBox $0
  ${If} $0 = 1
    SendMessage $ObsyDataNote ${WM_SETTEXT} 0 "STR:$(obsyDataGone)"
    ${If} $ObsyHc <> 1
      SetCtlColors $ObsyDataNote "${OBSY_ERR}" "${OBSY_BG}"
    ${EndIf}
  ${Else}
    SendMessage $ObsyDataNote ${WM_SETTEXT} 0 "STR:$(obsyDataKept)"
    ${If} $ObsyHc <> 1
      SetCtlColors $ObsyDataNote "${OBSY_MUTED}" "${OBSY_BG}"
    ${EndIf}
  ${EndIf}
  System::Call 'user32::InvalidateRect(p $ObsyDataNote, p 0, i 1)'
FunctionEnd

Function un.ObsyDataChanged
  Pop $0
  Call un.ObsyDataText
FunctionEnd

Function un.ObsyConfirmLeave
  ${NSD_GetState} $ObsyDataBox $DeleteAppDataCheckboxState
FunctionEnd

Function un.ObsyInstShow
  StrCpy $R6 "$(obsyRemoving)"
  StrCpy $R7 "$(obsyWait)"
  Call un.ObsyProgress
FunctionEnd

Function un.ObsyDone
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    Abort
  ${EndIf}
  Call un.ObsyPage
  !insertmacro ObsyLabel "un." 336 150 416 40 "$(obsyUnDone)" $ObsyFontTitle ${OBSY_FG}
  ${If} $DeleteAppDataCheckboxState = 1
    !insertmacro ObsyLabel "un." 336 196 416 60 "$(obsyUnDoneGone)" $ObsyFontText ${OBSY_MUTED}
  ${Else}
    !insertmacro ObsyLabel "un." 336 196 416 60 "$(obsyUnDoneKept)" $ObsyFontText ${OBSY_MUTED}
  ${EndIf}
  !insertmacro ObsyButton "un." primary 564 428 196 56 "$(obsyClose)" un.ObsyNext
  StrCpy $ObsyPrimary $R0
  ${NSD_AddStyle} $ObsyPrimary 0x1
  Call un.ObsyCloseButton
  Call un.ObsyShow
FunctionEnd

; --- words -----------------------------------------------------------------------------------------------
!include "${__FILEDIR__}\words.nsh"
!ifdef OBSY_CHOICE
  !include "${__FILEDIR__}\choice.nsh"
!endif
