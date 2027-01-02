; The page to choose AI models and the page that downloads them.
;
; The app itself does the download (src-tauri/src/model_setup.rs), so that
; there is one list of addresses and checksums. Sizes, pages and file names
; here are only for show; a test in model_setup.rs compares them with the app.

!define MODELS "$APPDATA\${BUNDLEID}\models"

; Millions of bytes, as the settings of the app say them
!define ROFORMER_SIZE 166
!define DEMUCS_SIZE 169

Var Loading
Var LoadProcess
Var LoadIds
Var LoadTotal
Var ModelsSum

!macro ModelVars N
 Var Pick${N}  ; 1 when it is ticked
 Var Size${N}  ; 0 when it does not know the language
 Var Have${N}  ; 1 when it is on the disk
 Var Box${N}
 Var Bar${N}
 Var State${N}
 Var Result${N}
!macroend
!insertmacro ModelVars 1
!insertmacro ModelVars 2
!insertmacro ModelVars 3
!insertmacro ModelVars 4
!insertmacro ModelVars 5

; $R0 model, $R1 language -> $R2 size
!macro ModelSize ID LOCALE SIZE
 ${If} "$R0$R1" == "${ID}${LOCALE}"
  StrCpy $R2 ${SIZE}
 ${EndIf}
!macroend

Function ModelSize
 StrCpy $R1 $LangChoice
 StrCpy $R2 0
!insertmacro ModelSize "moonshine-small" "en" 142
!insertmacro ModelSize "moonshine-small" "de" 122
!insertmacro ModelSize "moonshine-small" "es" 122
!insertmacro ModelSize "moonshine-small" "fr" 0
!insertmacro ModelSize "moonshine-small" "ja" 122
!insertmacro ModelSize "moonshine-small" "zh-Hans" 0
!insertmacro ModelSize "moonshine-tiny" "en" 45
!insertmacro ModelSize "moonshine-tiny" "de" 32
!insertmacro ModelSize "moonshine-tiny" "es" 32
!insertmacro ModelSize "moonshine-tiny" "fr" 0
!insertmacro ModelSize "moonshine-tiny" "ja" 32
!insertmacro ModelSize "moonshine-tiny" "zh-Hans" 32
!insertmacro ModelSize "whisper-base" "en" 60
!insertmacro ModelSize "whisper-base" "de" 60
!insertmacro ModelSize "whisper-base" "es" 60
!insertmacro ModelSize "whisper-base" "fr" 60
!insertmacro ModelSize "whisper-base" "ja" 60
!insertmacro ModelSize "whisper-base" "zh-Hans" 60
FunctionEnd

; Sizes for the chosen language, and which models are there already. The file
; asked for is the last one of its download.
Function ModelsLook
 SetShellVarContext current
 StrCpy $R3 $LangChoice 2
 StrCpy $Size1 ${ROFORMER_SIZE}
 StrCpy $Size2 ${DEMUCS_SIZE}
 StrCpy $R0 "moonshine-small"
 Call ModelSize
 StrCpy $Size3 $R2
 StrCpy $R0 "moonshine-tiny"
 Call ModelSize
 StrCpy $Size4 $R2
 StrCpy $R0 "whisper-base"
 Call ModelSize
 StrCpy $Size5 $R2
 !macro ModelHave N FILE
  StrCpy $Have${N} 0
  ${If} ${FileExists} "${MODELS}\${FILE}"
   StrCpy $Have${N} 1
  ${EndIf}
  ${If} $Have${N} = 1
  ${OrIf} $Size${N} = 0
   StrCpy $Pick${N} 0
  ${EndIf}
 !macroend
 !insertmacro ModelHave 1 "bs_roformer\bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx"
 !insertmacro ModelHave 2 "demucs\htdemucs_ft_3.onnx"
 !insertmacro ModelHave 3 "moonshine\small\$R3\tokenizer.bin"
 !insertmacro ModelHave 4 "moonshine\tiny\$R3\tokenizer.bin"
 !insertmacro ModelHave 5 "whisper\ggml-base-q5_1.bin"
FunctionEnd

; One card: box, name, size, what it does, page, license. PAGE_LINK is the
; width of the link; the license gets what is left beside it.
!macro ModelCard N Y NAME WHAT LICENSE PAGE PAGE_LINK
 !define /redef /math Y5 ${Y} + 5
 !define /redef /math Y19 ${Y} + 19
 !define /redef /math Y22 ${Y} + 22
 !define /redef /math Y40 ${Y} + 40
 !define /redef /math LICENSE_X 40 + ${PAGE_LINK}
 !define /redef /math LICENSE_W 476 - ${LICENSE_X}
 ${Choice} $Box${N} 3 0 14 ${Y19} "${C_CARD}" "${NAME}. ${WHAT} ${LICENSE}"
 StrCpy $R1 "${WHAT}"
 StrCpy $1 $Size${N}
 StrCpy $R2 "$(modelsSize)"
 ${If} $Size${N} = 0
  StrCpy $R1 "$(modelsNotYourLanguage)"
  StrCpy $R2 ""
  EnableWindow $Box${N} 0
 ${ElseIf} $Have${N} = 1
  StrCpy $R2 "$(modelsInstalled)"
  EnableWindow $Box${N} 0
 ${EndIf}
 ${Text} $0 40 ${Y5} 330 18 "${C_TEXT}" "${C_CARD}" "${NAME}"
 ${If} $Size${N} = 0
  SetCtlColors $0 "${C_MUTED}" "${C_CARD}"
 ${EndIf}
 ${Font} $0 $FontBold
 ${Belongs} $0 $Box${N}
 ${Text} $0 374 ${Y5} 102 18 "${C_TEXT}" "${C_CARD}" "$R2"
 ${NSD_AddStyle} $0 ${SS_RIGHT}
 ${Belongs} $0 $Box${N}
 ${Text} $0 40 ${Y22} 436 18 "${C_MUTED}" "${C_CARD}" "$R1"
 ${Belongs} $0 $Box${N}
 ${NSD_CreateLink} 0 0 1 1 "${PAGE}"
 Pop $0
 SetCtlColors $0 "${C_ACCENT}" "${C_CARD}"
 ${Place} $0 40 ${Y40} ${PAGE_LINK} 18
 nsDialogs::SetUserData $0 "https://${PAGE}"
 ${NSD_OnClick} $0 ModelPageOpen
 ${Text} $0 ${LICENSE_X} ${Y40} ${LICENSE_W} 18 "${C_MUTED}" "${C_CARD}" "${LICENSE}"
 ${NSD_AddStyle} $0 ${SS_RIGHT}
 ${NSD_OnClick} $Box${N} ModelsCount
 ${If} $Pick${N} = 1
 ${OrIf} $Have${N} = 1
  ${NSD_Check} $Box${N}
 ${EndIf}
 ${Box} $0 $Dialog 0 ${Y} ${PAGE_W} 62 "${C_CARD}"
 ${Round} $0 ${PAGE_W} 62 12
!macroend

Function ModelPageOpen
 Pop $0
 nsDialogs::GetUserData $0
 Pop $0
 ExecShell "open" "$0"
FunctionEnd

Function ModelsRead
 !macro ModelRead N
  ${NSD_GetState} $Box${N} $Pick${N}
  ${If} $Have${N} = 1 ; ticked, but there is nothing to do
   StrCpy $Pick${N} 0
  ${EndIf}
 !macroend
 !insertmacro ModelRead 1
 !insertmacro ModelRead 2
 !insertmacro ModelRead 3
 !insertmacro ModelRead 4
 !insertmacro ModelRead 5
FunctionEnd

; Also the click on a box, which leaves its window on the stack.
Function ModelsCount
 Pop $0
 Call ModelsShowSum
FunctionEnd

Function ModelsShowSum
 Call ModelsRead
 StrCpy $0 0
 !macro ModelAdd N
  ${If} $Pick${N} = 1
   IntOp $0 $0 + $Size${N}
  ${EndIf}
 !macroend
 !insertmacro ModelAdd 1
 !insertmacro ModelAdd 2
 !insertmacro ModelAdd 3
 !insertmacro ModelAdd 4
 !insertmacro ModelAdd 5
 ${If} $0 = 0
  ${NSD_SetText} $ModelsSum "$(modelsNone)"
 ${Else}
  ${NSD_SetText} $ModelsSum "$(modelsSum)"
 ${EndIf}
FunctionEnd

Function ModelsPage
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
  Abort
 ${EndIf}
 Call ModelsLook
 ${Title} "$(modelsTitle)" "$(modelsSub)"
 ${Step} 4
 ${PageBegin}
 !insertmacro ModelCard 1 0 "$(stemsName) – BS-RoFormer" "$(stemsRoformer)" "$(modelsLicense) MIT" "huggingface.co/xycld/BS-RoFormer-ONNX" 260
 !insertmacro ModelCard 2 66 "$(stemsName) – Demucs v4" "$(stemsDemucs)" "$(modelsLicense) CC BY-NC" "huggingface.co/HRSadeghi/demucs-onnx" 260
 !insertmacro ModelCard 3 132 "$(speechName) – Moonshine Small" "$(speechSmall)" "$(modelsLicense) MIT" "huggingface.co/moonshine-ai/moonshine-voice-assets" 316
 !insertmacro ModelCard 4 198 "$(speechName) – Moonshine Tiny" "$(speechTiny)" "$(modelsLicense) MIT" "huggingface.co/moonshine-ai/moonshine-voice-assets" 316
 !insertmacro ModelCard 5 264 "$(speechName) – Whisper Base" "$(speechWhisper)" "$(modelsLicense) MIT" "huggingface.co/ggerganov/whisper.cpp" 260
 ${Text} $ModelsSum 0 335 ${PAGE_W} 36 "${C_MUTED}" "${C_BG}" ""
 Call ModelsShowSum
 ${Nav} "$(uiBack)" "$(uiInstall)" "$(uiCancel)"
 ; Not on a link, which is what comes first when a box is disabled: Enter would
 ; open the browser. With no box to tick, on the button.
 GetDlgItem $1 $HWNDPARENT 1
 !macro ModelFocus N
  ${If} $Have${N} = 0
  ${AndIf} $Size${N} <> 0
   StrCpy $1 $Box${N}
  ${EndIf}
 !macroend
 !insertmacro ModelFocus 5
 !insertmacro ModelFocus 4
 !insertmacro ModelFocus 3
 !insertmacro ModelFocus 2
 !insertmacro ModelFocus 1
 ${NSD_SetFocus} $1
 ${PageShow}
FunctionEnd

Function ModelsLeave
 Call ModelsRead
 ${PageEnd}
FunctionEnd

; Leaves note for the app: it offers the models for stems on its first start
; when one was wanted here and is not there.
Function StemsNote
 StrCpy $0 0
 !macro StemsWanted N
  ${If} $Pick${N} = 1
  ${AndIf} $Result${N} != "done"
   StrCpy $0 1
  ${EndIf}
 !macroend
 !insertmacro StemsWanted 1
 !insertmacro StemsWanted 2
 WriteRegDWORD HKCU "Software\com.soundninja.dev" "WantStemsModel" $0
FunctionEnd

!macro LoadRow N ID NAME
 ${If} $Pick${N} = 1
  ${If} $LoadIds != ""
   StrCpy $LoadIds "$LoadIds,"
  ${EndIf}
  StrCpy $LoadIds "$LoadIds${ID}"
  IntOp $R5 $LoadTotal * 52
  IntOp $R5 $R5 + 12
  ${Text} $0 0 $R5 330 18 "${C_TEXT}" "${C_BG}" "${NAME}"
  ${Font} $0 $FontBold
  ${Text} $State${N} 334 $R5 154 18 "${C_MUTED}" "${C_BG}" "$(loadWaiting)"
  ${NSD_AddStyle} $State${N} ${SS_RIGHT}
  ${NSD_CreateProgressBar} 0 0 1 1 "${NAME}"
  Pop $Bar${N}
  ${Progress} $Bar${N}
  IntOp $R5 $R5 + 24
  ${Place} $Bar${N} 0 $R5 ${PAGE_W} 8
  IntOp $LoadTotal $LoadTotal + 1
 ${EndIf}
!macroend

Var LoadNote

Function LoadPage
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
  Abort
 ${EndIf}
 IntOp $0 $Pick1 + $Pick2
 IntOp $0 $0 + $Pick3
 IntOp $0 $0 + $Pick4
 IntOp $0 $0 + $Pick5
 ${If} $0 = 0
  Abort
 ${EndIf}
 SetShellVarContext current
 ${Title} "$(loadTitle)" "$(loadSub)"
 ${Step} 5
 ${PageBegin}
 StrCpy $LoadIds ""
 StrCpy $LoadTotal 0
 !insertmacro LoadRow 1 "bs-roformer" "$(stemsName) – BS-RoFormer"
 !insertmacro LoadRow 2 "demucs" "$(stemsName) – Demucs v4"
 !insertmacro LoadRow 3 "moonshine-small" "$(speechName) – Moonshine Small"
 !insertmacro LoadRow 4 "moonshine-tiny" "$(speechName) – Moonshine Tiny"
 !insertmacro LoadRow 5 "whisper-base" "$(speechName) – Whisper Base"
 IntOp $R5 $LoadTotal * 52
 IntOp $R5 $R5 + 16
 ${Text} $LoadNote 0 $R5 ${PAGE_W} 54 "${C_TEXT}" "${C_BG}" ""

 Delete "$PLUGINSDIR\models.txt"
 Delete "$PLUGINSDIR\models.txt.cancel"
 StrCpy $LoadProcess 0
 StrCpy $Loading 1
 ; STARTUPINFO and PROCESS_INFORMATION
 System::Alloc 68
 Pop $1
 System::Call '*$1(i 68)'
 System::Alloc 16
 Pop $2
 StrCpy $3 `"$INSTDIR\${MAINBINARYNAME}.exe" --install-models "${MODELS}" $LangChoice "$PLUGINSDIR\models.txt" $LoadIds`
 System::Call 'kernel32::CreateProcess(p 0, t r3, p 0, p 0, i 0, i 0x08000000, p 0, p 0, p r1, p r2) i.r0'
 ${If} $0 <> 0
  System::Call '*$2(p.s, p.r4)'
  Pop $LoadProcess
  System::Call 'kernel32::CloseHandle(p r4)'
 ${EndIf}
 System::Free $1
 System::Free $2

 ${Nav} "" "$(uiSkip)" ""
 ${NSD_CreateTimer} LoadTick 200
 ${PageShow}
FunctionEnd

; The line of model N, if it is one of them, to its row.
!macro LoadLine N
 ${If} $Pick${N} = 1
  ClearErrors
  FileRead $R0 $R1
  ${IfNot} ${Errors}
   ${TrimNewLines} "$R1" $R1
   ${If} $R1 != $Result${N}
   ${AndIf} $R1 != ""
    StrCpy $Result${N} $R1
    ${If} $R1 == "done"
     SendMessage $Bar${N} ${PBM_SETPOS} 100 0
     ${NSD_SetText} $State${N} "$(loadDone)"
    ${ElseIf} $R1 == "failed"
     SendMessage $Bar${N} ${PBM_SETPOS} 0 0
     ${NSD_SetText} $State${N} "$(loadFailed)"
    ${ElseIf} $R1 > 0
     SendMessage $Bar${N} ${PBM_SETPOS} $R1 0
     ${NSD_SetText} $State${N} "$R1 %"
    ${EndIf}
   ${EndIf}
  ${EndIf}
 ${EndIf}
!macroend

Function LoadLook
 ClearErrors
 FileOpen $R0 "$PLUGINSDIR\models.txt" r
 ${IfNot} ${Errors}
  !insertmacro LoadLine 1
  !insertmacro LoadLine 2
  !insertmacro LoadLine 3
  !insertmacro LoadLine 4
  !insertmacro LoadLine 5
  FileClose $R0
 ${EndIf}
FunctionEnd

!macro LoadCheck N
 ${If} $Pick${N} = 1
 ${AndIf} $Result${N} != "done"
  ${NSD_SetText} $State${N} "$(loadFailed)"
  StrCpy $R2 0
 ${EndIf}
!macroend

Function LoadTick
 ${If} $Loading = 0
  Return
 ${EndIf}
 ; First whether it has ended, then what it wrote: so nothing is missed.
 StrCpy $R3 0
 ${If} $LoadProcess P<> 0
  System::Call 'kernel32::WaitForSingleObject(p $LoadProcess, i 0) i.R3'
 ${EndIf}
 Call LoadLook
 ${If} $R3 = 0
  StrCpy $Loading 0
  ${NSD_KillTimer} LoadTick
  StrCpy $R2 1
  !insertmacro LoadCheck 1
  !insertmacro LoadCheck 2
  !insertmacro LoadCheck 3
  !insertmacro LoadCheck 4
  !insertmacro LoadCheck 5
  ${If} $R2 = 1
   ; On to the last page
   System::Call 'user32::PostMessage(p $HWNDPARENT, i ${WM_COMMAND}, p 1, p 0)'
  ${Else}
   ${NSD_SetText} $LoadNote "$(loadProblem)"
   ${Nav} "" "$(uiNext)" ""
  ${EndIf}
 ${EndIf}
FunctionEnd

Function LoadLeave
 ${If} $Loading = 1
  StrCpy $Loading 0
  ${NSD_KillTimer} LoadTick
  ; Lets it clean up; whatever does not listen is ended.
  FileOpen $0 "$PLUGINSDIR\models.txt.cancel" w
  FileClose $0
  System::Call 'kernel32::WaitForSingleObject(p $LoadProcess, i 2000) i.r0'
  ${If} $0 <> 0
   System::Call 'kernel32::TerminateProcess(p $LoadProcess, i 1)'
  ${EndIf}
  Call LoadLook
 ${EndIf}
 ${If} $LoadProcess P<> 0
  System::Call 'kernel32::CloseHandle(p $LoadProcess)'
  StrCpy $LoadProcess 0
 ${EndIf}
 ${PageEnd}
 Call StemsNote
FunctionEnd
