; The look of the installer: one window with a rail on the left (logo, steps,
; version) and the page on the right. Used by the uninstaller, too.
;
; All measures are pixels at 100 %; Place scales them. Buttons, check boxes and
; scroll bars are the ones of Windows in its dark theme. Windows ignores text
; colours for themed check boxes and radio buttons, so those are only as wide
; as the box, and a label beside them carries the text (see Choice).

!define C_BG "222831"
!define C_RAIL "1B2028"
!define C_CARD "2D3541"
!define C_TEXT "EEEEEE"
!define C_MUTED "B4BECC"
!define C_ACCENT "29E0FF"

!define WIN_W 760
!define WIN_H 540
!define RAIL_W 216
; The page
!define PAGE_X 244
!define PAGE_Y 98
!define PAGE_W 488
!define PAGE_H 372

!define /ifndef WM_THEMECHANGED 0x031A
!define /ifndef PBM_SETPOS 0x0402
!define /ifndef PBM_SETBARCOLOR 0x0409
!define /ifndef PBM_SETBKCOLOR 0x2001
!define SWP_STAY 0x14 ; SWP_NOZORDER | SWP_NOACTIVATE

Var Dpi
Var FontTitle
Var FontBold
Var DarkAllowWindow
Var Ring
Var StepMark
Var Step1
Var Step2
Var Step3
Var Step4
Var Step5
Var Step6
Var Dialog
Var FocusBar

!macro CallUi NAME
 !ifdef __UNINSTALL__
  Call un.${NAME}
 !else
  Call ${NAME}
 !endif
!macroend

; Moves a window inside its parent.
!macro Place HWND X Y W H
 Push ${HWND}
 Push ${X}
 Push ${Y}
 Push ${W}
 Push ${H}
 !insertmacro CallUi Place
!macroend
!define Place "!insertmacro Place"

; Dark theme of Windows for a button, check box or scroll bar.
!macro Dark HWND
 Push ${HWND}
 !insertmacro CallUi Dark
!macroend
!define Dark "!insertmacro Dark"

; No sunken 3D edge.
!macro Flat HWND
 Push ${HWND}
 !insertmacro CallUi Flat
!macroend
!define Flat "!insertmacro Flat"

; A plain area behind other controls.
!macro Box OUT PARENT X Y W H COLOR
 System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "", i 0x54000000, i 0, i 0, i 0, i 0, p ${PARENT}, p 0, p 0, p 0) p.s'
 Pop ${OUT}
 SetCtlColors ${OUT} "${COLOR}" "${COLOR}"
 ${Place} ${OUT} ${X} ${Y} ${W} ${H}
 System::Call 'user32::SetWindowPos(p ${OUT}, p 1, i 0, i 0, i 0, i 0, i 0x13)'
!macroend
!define Box "!insertmacro Box"

!macro Round HWND W H R
 Push ${HWND}
 Push ${W}
 Push ${H}
 Push ${R}
 !insertmacro CallUi Round
!macroend
!define Round "!insertmacro Round"

; Text on a page of nsDialogs.
!macro Text OUT X Y W H COLOR BG TEXT
 ${NSD_CreateLabel} 0 0 1 1 `${TEXT}`
 Pop ${OUT}
 SetCtlColors ${OUT} "${COLOR}" "${BG}"
 ${Place} ${OUT} ${X} ${Y} ${W} ${H}
!macroend
!define Text "!insertmacro Text"

!macro Font HWND FONT
 SendMessage ${HWND} ${WM_SETFONT} ${FONT} 1
!macroend
!define Font "!insertmacro Font"

; A check box (KIND 3) or radio button (KIND 9); GROUP is ${WS_GROUP} for the
; first of its group, otherwise 0. The text is the name screen readers say.
!macro Choice OUT KIND GROUP X Y BG TEXT
 nsDialogs::CreateControl "BUTTON" ${WS_CHILD}|${WS_VISIBLE}|${WS_CLIPSIBLINGS}|${WS_TABSTOP}|${GROUP}|${KIND} 0 0 0 1 1 `${TEXT}`
 Pop ${OUT}
 SetCtlColors ${OUT} "${C_TEXT}" "${BG}"
 ${Dark} ${OUT}
 ${Place} ${OUT} ${X} ${Y} 14 16
!macroend
!define Choice "!insertmacro Choice"

; A click on LABEL is a click on CHOICE.
!macro Belongs LABEL CHOICE
 nsDialogs::SetUserData ${LABEL} ${CHOICE}
 !ifdef __UNINSTALL__
  ${NSD_OnClick} ${LABEL} un.LabelClicked
 !else
  ${NSD_OnClick} ${LABEL} LabelClicked
 !endif
!macroend
!define Belongs "!insertmacro Belongs"

!macro Progress HWND
 System::Call 'uxtheme::SetWindowTheme(p ${HWND}, w " ", w " ")'
 ${NSD_AddStyle} ${HWND} 1 ; PBS_SMOOTH
 ${Flat} ${HWND}
 SendMessage ${HWND} ${PBM_SETBARCOLOR} 0 0x00FFE029 ; BGR
 SendMessage ${HWND} ${PBM_SETBKCOLOR} 0 0x00594A3F
!macroend
!define Progress "!insertmacro Progress"

; Starts a page of nsDialogs in $Dialog.
!macro PageBegin
 nsDialogs::Create 1018
 Pop $Dialog
 ${If} $Dialog == error
  Abort
 ${EndIf}
 SetCtlColors $Dialog "${C_TEXT}" "${C_BG}"
!macroend
!define PageBegin "!insertmacro PageBegin"

; Shows it. The bar follows the keyboard focus, because the frame Windows
; draws for it lies around the text that Choice hides.
!macro PageShow
 ${Box} $FocusBar $Dialog 0 0 3 24 "${C_ACCENT}"
 ShowWindow $FocusBar ${SW_HIDE}
 !ifdef __UNINSTALL__
  ${NSD_CreateTimer} un.FocusTick 80
 !else
  ${NSD_CreateTimer} FocusTick 80
 !endif
 nsDialogs::Show
!macroend
!define PageShow "!insertmacro PageShow"

!macro PageEnd
 !ifdef __UNINSTALL__
  ${NSD_KillTimer} un.FocusTick
 !else
  ${NSD_KillTimer} FocusTick
 !endif
!macroend
!define PageEnd "!insertmacro PageEnd"

!macro Title TITLE SUB
 GetDlgItem $R9 $HWNDPARENT 1037
 SendMessage $R9 ${WM_SETTEXT} 0 `STR:${TITLE}`
 GetDlgItem $R9 $HWNDPARENT 1038
 SendMessage $R9 ${WM_SETTEXT} 0 `STR:${SUB}`
!macroend
!define Title "!insertmacro Title"

; The buttons of the window. An empty text hides one.
!macro Nav BACK NEXT CANCEL
 Push `${CANCEL}`
 Push `${NEXT}`
 Push `${BACK}`
 !insertmacro CallUi Nav
!macroend
!define Nav "!insertmacro Nav"

; Where in the installation this page is, from 1.
!macro Step NUMBER
 Push ${NUMBER}
 Call Step
!macroend
!define Step "!insertmacro Step"

!macro StepLabel OUT NUMBER TEXT
 System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "", i 0x54000200, i 0, i 0, i 0, i 0, p $HWNDPARENT, p 0, p 0, p 0) p.s'
 Pop ${OUT}
 SendMessage ${OUT} ${WM_SETTEXT} 0 `STR:${TEXT}`
 SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $0
 ${Font} ${OUT} $0
 IntOp $0 ${NUMBER} * 30
 IntOp $0 $0 + 178
 ${Place} ${OUT} 60 $0 148 24
!macroend

!macro UiFunctions UN
Function ${UN}Place
 System::Store S
 Pop $5
 Pop $4
 Pop $3
 Pop $2
 Pop $1
 IntOp $2 $2 * $Dpi
 IntOp $2 $2 / 96
 IntOp $3 $3 * $Dpi
 IntOp $3 $3 / 96
 IntOp $4 $4 * $Dpi
 IntOp $4 $4 / 96
 IntOp $5 $5 * $Dpi
 IntOp $5 $5 / 96
 System::Call 'user32::SetWindowPos(p r1, p 0, i r2, i r3, i r4, i r5, i ${SWP_STAY})'
 System::Store L
FunctionEnd

Function ${UN}Round
 System::Store S
 Pop $4
 Pop $3
 Pop $2
 Pop $1
 IntOp $2 $2 * $Dpi
 IntOp $2 $2 / 96
 IntOp $3 $3 * $Dpi
 IntOp $3 $3 / 96
 IntOp $4 $4 * $Dpi
 IntOp $4 $4 / 96
 IntOp $2 $2 + 1
 IntOp $3 $3 + 1
 System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i r2, i r3, i r4, i r4) p.r5'
 System::Call 'user32::SetWindowRgn(p r1, p r5, i 1)'
 System::Store L
FunctionEnd

Function ${UN}Dark
 System::Store S
 Pop $1
 ${If} $DarkAllowWindow P<> 0
  System::Call '::$DarkAllowWindow(p r1, i 1)'
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  SendMessage $1 ${WM_THEMECHANGED} 0 0
 ${EndIf}
 System::Store L
FunctionEnd

Function ${UN}Flat
 System::Store S
 Pop $1
 System::Call 'user32::GetWindowLong(p r1, i -20) i.r2'
 IntOp $2 $2 & 0xFFFDFDFF ; not WS_EX_CLIENTEDGE, WS_EX_STATICEDGE
 System::Call 'user32::SetWindowLong(p r1, i -20, i r2)'
 System::Call 'user32::GetWindowLong(p r1, i -16) i.r2'
 IntOp $2 $2 & 0xFF7FFFFF ; not WS_BORDER
 System::Call 'user32::SetWindowLong(p r1, i -16, i r2)'
 System::Call 'user32::SetWindowPos(p r1, p 0, i 0, i 0, i 0, i 0, i 0x37)'
 System::Store L
FunctionEnd

; Windows 10 1809 and later: dark menus, tool tips, scroll bars and buttons.
; The functions have numbers instead of names: 133 AllowDarkModeForWindow,
; 135 SetPreferredAppMode, 136 FlushMenuThemes. Called before there is a window.
Function ${UN}DarkInit
 System::Store S
 StrCpy $DarkAllowWindow 0
 ${If} ${AtLeastBuild} 17763
  System::Call 'kernel32::LoadLibrary(t "uxtheme.dll") p.r0'
  System::Call 'kernel32::GetProcAddress(p r0, p 133) p.r1'
  System::Call 'kernel32::GetProcAddress(p r0, p 135) p.r2'
  System::Call 'kernel32::GetProcAddress(p r0, p 136) p.r3'
  ${If} $1 P<> 0
  ${AndIf} $2 P<> 0
   StrCpy $DarkAllowWindow $1
   System::Call '::$2(i 2)' ; always dark, as the installer is
   ${If} $3 P<> 0
    System::Call '::$3()'
   ${EndIf}
  ${EndIf}
 ${EndIf}
 System::Store L
FunctionEnd

Function ${UN}Nav
 System::Store S
 Pop $1 ; back
 Pop $2 ; next
 Pop $3 ; cancel
 GetDlgItem $4 $HWNDPARENT 3
 GetDlgItem $5 $HWNDPARENT 1
 GetDlgItem $6 $HWNDPARENT 2
 ShowWindow $4 ${SW_HIDE}
 ShowWindow $5 ${SW_HIDE}
 ShowWindow $6 ${SW_HIDE}
 ShowWindow $Ring ${SW_HIDE}
 ${If} $1 != ""
  SendMessage $4 ${WM_SETTEXT} 0 "STR:$1"
  ShowWindow $4 ${SW_SHOW}
 ${EndIf}
 ${If} $2 != ""
  SendMessage $5 ${WM_SETTEXT} 0 "STR:$2"
  ShowWindow $5 ${SW_SHOW}
  ShowWindow $Ring ${SW_SHOW}
 ${EndIf}
 ${If} $3 != ""
  SendMessage $6 ${WM_SETTEXT} 0 "STR:$3"
  ShowWindow $6 ${SW_SHOW}
  EnableWindow $6 1
 ${Else}
  EnableWindow $6 0
 ${EndIf}
 System::Store L
FunctionEnd

Function ${UN}LabelClicked
 Pop $R8
 nsDialogs::GetUserData $R8
 Pop $R8
 System::Call 'user32::IsWindowEnabled(p R8) i.R9'
 ${If} $R9 <> 0
  ${NSD_SetFocus} $R8
  SendMessage $R8 ${BM_CLICK} 0 0
 ${EndIf}
FunctionEnd

Function ${UN}FocusTick
 System::Store S
 System::Call 'user32::GetFocus() p.r1'
 StrCpy $2 0
 ${If} $1 P<> 0
  System::Call 'user32::GetParent(p r1) p.r3'
  ${If} $3 P= $Dialog
   System::Call 'user32::GetWindowLong(p r1, i -16) i.r4'
   IntOp $4 $4 & 0xF
   ${If} $4 = 3
   ${OrIf} $4 = 9
    StrCpy $2 1
   ${EndIf}
  ${EndIf}
 ${EndIf}
 ${If} $2 = 0
  ShowWindow $FocusBar ${SW_HIDE}
 ${Else}
  System::Call 'user32::GetWindowRect(p r1, @ r5)'
  System::Call 'user32::MapWindowPoints(p 0, p $Dialog, p r5, i 2)'
  System::Call '*$5(i.r6, i.r7, i, i.r8)'
  IntOp $6 $6 * 96
  IntOp $6 $6 / $Dpi
  IntOp $6 $6 - 9
  IntOp $7 $7 * 96
  IntOp $7 $7 / $Dpi
  IntOp $7 $7 - 2
  ${Place} $FocusBar $6 $7 3 20
  System::Call 'user32::SetWindowPos(p $FocusBar, p 0, i 0, i 0, i 0, i 0, i 0x53)'
 ${EndIf}
 System::Store L
FunctionEnd

; A picture on the rail, drawn for 100, 150 or 200 %.
Function ${UN}RailPicture
 System::Store S
 Pop $5 ; file
 Pop $4 ; height
 Pop $3 ; y
 IntOp $6 ${RAIL_W} * $Dpi
 IntOp $6 $6 / 96
 IntOp $7 $4 * $Dpi
 IntOp $7 $7 / 96
 System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "", i 0x5400000E, i 0, i 0, i 0, i 0, p $HWNDPARENT, p 0, p 0, p 0) p.r1'
 System::Call 'user32::LoadImage(p 0, t r5, i 0, i r6, i r7, i 0x10) p.r2'
 SendMessage $1 0x0172 0 $2 ; STM_SETIMAGE
 ${Place} $1 0 $3 ${RAIL_W} $4
 System::Store L
FunctionEnd

; Lays out the window. MUI calls it once the window is there.
Function ${UN}UiInit
 System::Store S
 InitPluginsDir
 StrCpy $Dpi 0
 System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i.r0'
 ${If} $0 != error
 ${AndIf} $0 > 0
  StrCpy $Dpi $0
 ${Else}
  System::Call 'user32::GetDC(p 0) p.r0'
  System::Call 'gdi32::GetDeviceCaps(p r0, i 88) i.r1'
  System::Call 'user32::ReleaseDC(p 0, p r0)'
  StrCpy $Dpi $1
 ${EndIf}

 ; Title bar: dark (20, on early builds 19), on Windows 11 in the colour of the rail
 System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 19, *i 1, i 4)'
 System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
 System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x0028201B, i 4)'
 SetCtlColors $HWNDPARENT "${C_TEXT}" "${C_BG}"

 ; Size of the window with its frame, in the middle of the screen
 System::Call 'user32::GetWindowRect(p $HWNDPARENT, @ r1)'
 System::Call '*$1(i.r2, i.r3, i.r4, i.r5)'
 System::Call 'user32::GetClientRect(p $HWNDPARENT, @ r1)'
 System::Call '*$1(i, i, i.r6, i.r7)'
 IntOp $4 $4 - $2
 IntOp $4 $4 - $6
 IntOp $5 $5 - $3
 IntOp $5 $5 - $7
 IntOp $6 ${WIN_W} * $Dpi
 IntOp $6 $6 / 96
 IntOp $4 $4 + $6
 IntOp $7 ${WIN_H} * $Dpi
 IntOp $7 $7 / 96
 IntOp $5 $5 + $7
 System::Call 'user32::SystemParametersInfo(i 0x30, i 0, @ r1, i 0)'
 System::Call '*$1(i.r2, i.r3, i.r6, i.r7)'
 IntOp $2 $2 + $6
 IntOp $2 $2 - $4
 IntOp $2 $2 / 2
 IntOp $3 $3 + $7
 IntOp $3 $3 - $5
 IntOp $3 $3 / 2
 ${If} $3 < 0
  StrCpy $3 0
 ${EndIf}
 System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r2, i r3, i r4, i r5, i ${SWP_STAY})'

 ; What the window of NSIS has and this one does not: lines, embossed name
 ${ForEach} $0 1034 1046 + 1
  ${If} $0 <> 1037
  ${AndIf} $0 <> 1038
   GetDlgItem $1 $HWNDPARENT $0
   ShowWindow $1 ${SW_HIDE}
  ${EndIf}
 ${Next}
 GetDlgItem $1 $HWNDPARENT 1028
 ShowWindow $1 ${SW_HIDE}
 GetDlgItem $1 $HWNDPARENT 1256
 ShowWindow $1 ${SW_HIDE}

 ; Heading, in the font of the app
 ; Backslashes: makensis on Windows finds no file behind a mix of both.
 File "/oname=$PLUGINSDIR\heading.ttf" "${INSTALLERDIR}..\..\src\assets\FONTS\Nunito-Black.ttf"
 System::Call 'gdi32::AddFontResourceEx(t "$PLUGINSDIR\heading.ttf", i 0x10, p 0) i.r0'
 ${If} $LANGUAGE = 1041
 ${OrIf} $LANGUAGE = 2052
 ${OrIf} $0 = 0
  CreateFont $FontTitle "$(^Font)" 17 700
 ${Else}
  CreateFont $FontTitle "Nunito Black" 18 900
 ${EndIf}
 CreateFont $FontBold "$(^Font)" "$(^FontSize)" 700
 GetDlgItem $1 $HWNDPARENT 1037
 SetCtlColors $1 "${C_TEXT}" "${C_BG}"
 ${Font} $1 $FontTitle
 ${Place} $1 ${PAGE_X} 22 ${PAGE_W} 34
 GetDlgItem $1 $HWNDPARENT 1038
 SetCtlColors $1 "${C_MUTED}" "${C_BG}"
 ${Place} $1 ${PAGE_X} 56 ${PAGE_W} 36
 GetDlgItem $1 $HWNDPARENT 1018
 ${Place} $1 ${PAGE_X} ${PAGE_Y} ${PAGE_W} ${PAGE_H}

 ; Buttons
 GetDlgItem $1 $HWNDPARENT 2
 ${Dark} $1
 SetCtlColors $1 "${C_TEXT}" "${C_BG}"
 ${Place} $1 ${PAGE_X} 486 104 32
 GetDlgItem $1 $HWNDPARENT 3
 ${Dark} $1
 SetCtlColors $1 "${C_TEXT}" "${C_BG}"
 ${Place} $1 484 486 104 32
 GetDlgItem $1 $HWNDPARENT 1
 ${Dark} $1
 SetCtlColors $1 "${C_TEXT}" "${C_ACCENT}"
 ${Place} $1 600 486 132 32
 ${Box} $Ring $HWNDPARENT 598 484 136 36 "${C_ACCENT}"
 ${Round} $Ring 136 36 8

 ; Rail. The pictures for the size that is needed or the next larger one.
 ${If} $Dpi <= 96
  File "/oname=$PLUGINSDIR\top.bmp" "${INSTALLERDIR}rail-top-100.bmp"
  File "/oname=$PLUGINSDIR\foot.bmp" "${INSTALLERDIR}rail-foot-100.bmp"
 ${ElseIf} $Dpi <= 144
  File "/oname=$PLUGINSDIR\top.bmp" "${INSTALLERDIR}rail-top-150.bmp"
  File "/oname=$PLUGINSDIR\foot.bmp" "${INSTALLERDIR}rail-foot-150.bmp"
 ${Else}
  File "/oname=$PLUGINSDIR\top.bmp" "${INSTALLERDIR}rail-top-200.bmp"
  File "/oname=$PLUGINSDIR\foot.bmp" "${INSTALLERDIR}rail-foot-200.bmp"
 ${EndIf}
 Push 0
 Push 176
 Push "$PLUGINSDIR\top.bmp"
 Call ${UN}RailPicture
 Push 500
 Push 40
 Push "$PLUGINSDIR\foot.bmp"
 Call ${UN}RailPicture

 !if "${UN}" == ""
  !insertmacro StepLabel $Step1 1 "$(stepWelcome)"
  !insertmacro StepLabel $Step2 2 "$(stepLicense)"
  !insertmacro StepLabel $Step3 3 "$(stepFolder)"
  !insertmacro StepLabel $Step4 4 "$(stepModels)"
  !insertmacro StepLabel $Step5 5 "$(stepInstall)"
  !insertmacro StepLabel $Step6 6 "$(stepDone)"
  ${Box} $StepMark $HWNDPARENT 44 212 4 16 "${C_ACCENT}"
 !endif

 System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "", i 0x54000001, i 0, i 0, i 0, i 0, p $HWNDPARENT, p 0, p 0, p 0) p.r1'
 SendMessage $1 ${WM_SETTEXT} 0 "STR:$(uiVersion)"
 SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $0
 ${Font} $1 $0
 SetCtlColors $1 "${C_MUTED}" "${C_RAIL}"
 ${Place} $1 0 468 ${RAIL_W} 20
 ; Last, so that it lies behind all the others
 ${Box} $1 $HWNDPARENT 0 0 ${RAIL_W} ${WIN_H} "${C_RAIL}"
 System::Store L
FunctionEnd

; The dialog of a page that NSIS brings along, in $Dialog, with its texts.
Function ${UN}PageOfNsis
 System::Store S
 FindWindow $Dialog "#32770" "" $HWNDPARENT
 SetCtlColors $Dialog "${C_TEXT}" "${C_BG}"
 ${Place} $Dialog ${PAGE_X} ${PAGE_Y} ${PAGE_W} ${PAGE_H}
 System::Call 'user32::GetWindow(p $Dialog, i 5) p.r1'
 ${While} $1 P<> 0
  System::Call 'user32::GetClassName(p r1, t.r2, i 64)'
  ${If} $2 == "Button"
   ${Dark} $1
  ${EndIf}
  SetCtlColors $1 "${C_TEXT}" "${C_BG}"
  System::Call 'user32::GetWindow(p r1, i 2) p.r1'
 ${EndWhile}
 System::Store L
FunctionEnd

; The page with the progress bar.
Function ${UN}InstallShow
 Call ${UN}PageOfNsis
 GetDlgItem $0 $Dialog 1006
 ${Place} $0 0 4 ${PAGE_W} 18
 GetDlgItem $0 $Dialog 1004
 ${Progress} $0
 ${Place} $0 0 28 ${PAGE_W} 8
 GetDlgItem $0 $Dialog 1027
 ${Place} $0 0 52 148 30
 GetDlgItem $0 $Dialog 1016
 ${Dark} $0
 ${Flat} $0
 ${Place} $0 0 52 ${PAGE_W} 316
 ; Both off for now. When something fails, NSIS turns Cancel on again.
 ${Nav} "" "$(uiNext)" "$(uiCancel)"
 ShowWindow $Ring ${SW_HIDE}
 GetDlgItem $0 $HWNDPARENT 1
 EnableWindow $0 0
 GetDlgItem $0 $HWNDPARENT 2
 EnableWindow $0 0
FunctionEnd

; NSIS shows its Back button again after InstallShow.
Function ${UN}HideBack
 Push $0
 GetDlgItem $0 $HWNDPARENT 3
 ShowWindow $0 ${SW_HIDE}
 Pop $0
FunctionEnd
!macroend

!insertmacro UiFunctions ""
!insertmacro UiFunctions "un."

Function Step
 System::Store S
 Pop $1
 !macro StepColour OUT NUMBER
  ${If} $1 = ${NUMBER}
   SetCtlColors ${OUT} "${C_TEXT}" "${C_RAIL}"
   ${Font} ${OUT} $FontBold
  ${Else}
   SetCtlColors ${OUT} "${C_MUTED}" "${C_RAIL}"
   SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $0
   ${Font} ${OUT} $0
  ${EndIf}
 !macroend
 !insertmacro StepColour $Step1 1
 !insertmacro StepColour $Step2 2
 !insertmacro StepColour $Step3 3
 !insertmacro StepColour $Step4 4
 !insertmacro StepColour $Step5 5
 !insertmacro StepColour $Step6 6
 IntOp $0 $1 * 30
 IntOp $0 $0 + 182
 ${Place} $StepMark 44 $0 4 16
 System::Store L
FunctionEnd
