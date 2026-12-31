Unicode true
ManifestDPIAware true
; Add in `dpiAwareness` `PerMonitorV2` to manifest for Windows 10 1607+ (note this should not affect lower versions since they should be able to ignore this and pick up `dpiAware` `true` set by `ManifestDPIAware true`)
; Currently undocumented on NSIS's website but is in the Docs folder of source tree, see
; https://github.com/kichik/nsis/blob/5fc0b87b819a9eec006df4967d08e522ddd651c9/Docs/src/attributes.but#L286-L300
; https://github.com/tauri-apps/tauri/pull/10106
ManifestDPIAwareness PerMonitorV2

!if "{{compression}}" == "none"
 SetCompress off
!else
 ; Set the compression algorithm. We default to LZMA.
 SetCompressor /SOLID "{{compression}}"
!endif

; Keep above !include to stay ahead of any plugin command
; see https://github.com/tauri-apps/tauri/pull/15422#discussion_r3289239624
{{#if signed_plugins_path}}
!addplugindir "{{signed_plugins_path}}"
{{/if}}

; Always dark, like the app. Must be set before MUI2.nsh, or MUI bakes in the
; default white background. The rest of the look is in ui.nsh.
!define MUI_BGCOLOR "222831"
!define MUI_TEXTCOLOR "EEEEEE"
!define MUI_LICENSEPAGE_BGCOLOR "1B2028"
!define MUI_INSTFILESPAGE_COLORS "EEEEEE 1B2028"
!define MUI_CUSTOMFUNCTION_GUIINIT UiInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.UiInit
!include MUI2.nsh
!include FileFunc.nsh
!include x64.nsh
!include WordFunc.nsh
!include TextFunc.nsh
!include nsDialogs.nsh
!include LogicLib.nsh
!include WinVer.nsh
!include "utils.nsh"
!include "FileAssociation.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
; CheckIfAppIsRunning in Tauri's utils.nsh uses it (since CLI 2.13.1)
!include "Win\RestartManager.nsh"
!include "StrFunc.nsh"
!include WinMessages.nsh
${StrCase}
${StrLoc}

{{#if installer_hooks}}
!include "{{installer_hooks}}"
{{/if}}

!define WEBVIEW2APPGUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

!define MANUFACTURER "{{manufacturer}}"
!define PRODUCTNAME "{{product_name}}"
!define VERSION "{{version}}"
!define VERSIONWITHBUILD "{{version_with_build}}"
!define HOMEPAGE "{{homepage}}"
!define INSTALLMODE "{{install_mode}}"
!define LICENSE "{{license}}"
!define INSTALLERICON "{{installer_icon}}"
; The only way to learn where this template lies: Tauri copies it elsewhere
; before it runs makensis, but passes on where the picture is.
!define SIDEBARIMAGE "{{sidebar_image}}"
!searchparse "${SIDEBARIMAGE}" "" INSTALLERDIR "rail-top-100.bmp"
!define UNINSTALLERICON "{{uninstaller_icon}}"
!define MAINBINARYNAME "{{main_binary_name}}"
!define MAINBINARYSRCPATH "{{main_binary_path}}"
!define BUNDLEID "{{bundle_id}}"
!define COPYRIGHT "{{copyright}}"
!define OUTFILE "{{out_file}}"
!define ARCH "{{arch}}"
!define ADDITIONALPLUGINSPATH "{{additional_plugins_path}}"
!define ALLOWDOWNGRADES "{{allow_downgrades}}"
!define DISPLAYLANGUAGESELECTOR "{{display_language_selector}}"
!define INSTALLWEBVIEW2MODE "{{install_webview2_mode}}"
!define WEBVIEW2INSTALLERARGS "{{webview2_installer_args}}"
!define WEBVIEW2BOOTSTRAPPERPATH "{{webview2_bootstrapper_path}}"
!define WEBVIEW2INSTALLERPATH "{{webview2_installer_path}}"
!define MINIMUMWEBVIEW2VERSION "{{minimum_webview2_version}}"
; Stable ARP key so upgrades from productName "soundninja" do not create a second Installed Apps row.
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\soundninja"
!define MANUKEY "Software\${MANUFACTURER}"
!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"
; Pre-rename productName was "soundninja"; old installs wrote this key.
!define LEGACYMANUPRODUCTKEY "${MANUKEY}\soundninja"
!define UNINSTALLERSIGNCOMMAND "{{uninstaller_sign_cmd}}"
!define ESTIMATEDSIZE "{{estimated_size}}"
!define STARTMENUFOLDER "{{start_menu_folder}}"

Var PassiveMode
Var UpdateMode
Var NoShortcutMode
Var WixMode
Var OldMainBinaryName
Var LangChoice
; Tauri's language files name these in their texts
Var ExistingVersionKind
Var Webview2DownloadResult
Var Webview2InstallExitCode

Name "${PRODUCTNAME}"
BrandingText "${PRODUCTNAME} ${VERSION}"
OutFile "${OUTFILE}"

; We don't actually use this value as default install path,
; it's just for nsis to append the product name folder in the directory selector
; https://nsis.sourceforge.io/Reference/InstallDir
!define PLACEHOLDER_INSTALL_DIR "placeholder\${PRODUCTNAME}"
InstallDir "${PLACEHOLDER_INSTALL_DIR}"

VIProductVersion "${VERSIONWITHBUILD}"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" "${COPYRIGHT}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

# additional plugins
!addplugindir "${ADDITIONALPLUGINSPATH}"

; Uninstaller signing command
!if "${UNINSTALLERSIGNCOMMAND}" != ""
 !uninstfinalize '${UNINSTALLERSIGNCOMMAND}'
!endif

; Handle install mode, `perUser`, `perMachine` or `both`
!if "${INSTALLMODE}" == "perMachine"
 RequestExecutionLevel admin
!endif

!if "${INSTALLMODE}" == "currentUser"
 RequestExecutionLevel user
!endif

!if "${INSTALLMODE}" == "both"
 !define MULTIUSER_MUI
 !define MULTIUSER_INSTALLMODE_INSTDIR "${PRODUCTNAME}"
 !define MULTIUSER_INSTALLMODE_COMMANDLINE
 !if "${ARCH}" == "x64"
 !define MULTIUSER_USE_PROGRAMFILES64
 !else if "${ARCH}" == "arm64"
 !define MULTIUSER_USE_PROGRAMFILES64
 !endif
 !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_KEY "${UNINSTKEY}"
 !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_VALUENAME "CurrentUser"
 !define MULTIUSER_INSTALLMODEPAGE_SHOWUSERNAME
 !define MULTIUSER_INSTALLMODE_FUNCTION RestorePreviousInstallLocation
 !define MULTIUSER_EXECUTIONLEVEL Highest
 !include MultiUser.nsh
!endif

; Installer icon
!if "${INSTALLERICON}" != ""
 !define MUI_ICON "${INSTALLERICON}"
!endif

; Uninstaller icon
!if "${UNINSTALLERICON}" != ""
 !define MUI_UNICON "${UNINSTALLERICON}"
!endif

; Define registry key to store installer language
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "${MANUPRODUCTKEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "Installer Language"

AutoCloseWindow true

!include /CHARSET=UTF8 "${INSTALLERDIR}ui.nsh"
!include /CHARSET=UTF8 "${INSTALLERDIR}models.nsh"

!macro StripOuterQuotes VAR
 Push $7
 Push $8
 Push $9
 StrCpy $9 ${VAR}
 StrCpy $8 $9 1
 ; ASCII 34 = "  (avoid $\" — makensis rejects it in some StrCpy forms)
 IntFmt $7 "%c" 34
 ${If} $8 == $7
  StrLen $8 $9
  IntOp $8 $8 - 2
  ${If} $8 > 0
   StrCpy $9 $9 $8 1
  ${Else}
   StrCpy $9 ""
  ${EndIf}
  StrCpy ${VAR} $9
 ${EndIf}
 Pop $9
 Pop $8
 Pop $7
!macroend

!macro TryReadInstallDir ROOT KEY NAME
 ${If} $4 == ""
  ClearErrors
  ReadRegStr $4 ${ROOT} "${KEY}" "${NAME}"
  ${If} ${Errors}
   StrCpy $4 ""
  ${Else}
   !insertmacro StripOuterQuotes $4
  ${EndIf}
 ${EndIf}
!macroend

; $4 = previous install directory. Survives productName rename (soundninja -> Sound Ninja).
Function ResolveOldInstallDir
 StrCpy $4 ""
 !insertmacro TryReadInstallDir SHCTX "${MANUPRODUCTKEY}" ""
 !insertmacro TryReadInstallDir SHCTX "${LEGACYMANUPRODUCTKEY}" ""
 !insertmacro TryReadInstallDir HKLM "${MANUPRODUCTKEY}" ""
 !insertmacro TryReadInstallDir HKLM "${LEGACYMANUPRODUCTKEY}" ""
 !insertmacro TryReadInstallDir SHCTX "${UNINSTKEY}" "InstallLocation"
 !insertmacro TryReadInstallDir HKLM "${UNINSTKEY}" "InstallLocation"
 ${If} $4 == ""
  ReadRegStr $5 SHCTX "${UNINSTKEY}" "UninstallString"
  ${If} $5 == ""
   ReadRegStr $5 HKLM "${UNINSTKEY}" "UninstallString"
  ${EndIf}
  !insertmacro StripOuterQuotes $5
  ${If} $5 != ""
   ${GetParent} "$5" $4
  ${EndIf}
 ${EndIf}
 ${If} $4 == ""
  StrCpy $4 "$INSTDIR"
 ${EndIf}
FunctionEnd

; Installer pages, must be ordered as they appear
; 1. Welcome, with the language of the app
Page custom WelcomePage WelcomeLeave

Var Lang1
Var Lang2
Var Lang3
Var Lang4
Var Lang5
Var Lang6

!macro LangChoice OUT GROUP X Y CODE NAME
 !define /redef /math LABEL_X ${X} + 24
 ${Choice} ${OUT} 9 ${GROUP} ${X} ${Y} "${C_BG}" "${NAME}"
 ${Text} $0 ${LABEL_X} ${Y} 180 24 "${C_TEXT}" "${C_BG}" "${NAME}"
 ${Belongs} $0 ${OUT}
 ${If} $LangChoice == "${CODE}"
  ${NSD_Check} ${OUT}
 ${EndIf}
!macroend

Function WelcomePage
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
  Abort
 ${EndIf}
 ${Title} "$(welcomeTitle)" "$(welcomeSub)"
 ${Step} 1
 ${PageBegin}
 ${Text} $0 0 4 ${PAGE_W} 40 "${C_TEXT}" "${C_BG}" "$(welcomeText)"
 ${Text} $0 0 64 ${PAGE_W} 20 "${C_TEXT}" "${C_BG}" "$(welcomeLanguage)"
 ${Font} $0 $FontBold
 ${Text} $0 0 84 ${PAGE_W} 20 "${C_MUTED}" "${C_BG}" "$(welcomeLanguageHint)"
 !insertmacro LangChoice $Lang1 ${WS_GROUP} 10 118 "en" "English"
 !insertmacro LangChoice $Lang2 0 10 150 "de" "Deutsch"
 !insertmacro LangChoice $Lang3 0 10 182 "es" "Español"
 !insertmacro LangChoice $Lang4 0 244 118 "fr" "Français"
 !insertmacro LangChoice $Lang5 0 244 150 "ja" "日本語"
 !insertmacro LangChoice $Lang6 0 244 182 "zh-Hans" "简体中文"
 ${Nav} "" "$(uiNext)" "$(uiCancel)"
 ${PageShow}
FunctionEnd

Function WelcomeLeave
 !macro LangRead BOX CODE
  ${NSD_GetState} ${BOX} $0
  ${If} $0 = ${BST_CHECKED}
   StrCpy $LangChoice "${CODE}"
  ${EndIf}
 !macroend
 !insertmacro LangRead $Lang1 "en"
 !insertmacro LangRead $Lang2 "de"
 !insertmacro LangRead $Lang3 "es"
 !insertmacro LangRead $Lang4 "fr"
 !insertmacro LangRead $Lang5 "ja"
 !insertmacro LangRead $Lang6 "zh-Hans"
 ${PageEnd}
FunctionEnd

; 2. License Page (if defined)
!if "${LICENSE}" != ""
 !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
 !define MUI_PAGE_CUSTOMFUNCTION_SHOW LicenseShow
 !define MUI_LICENSEPAGE_TEXT_BOTTOM "$(licenseEnd)"
 !insertmacro MUI_PAGE_LICENSE "${LICENSE}"

Function LicenseShow
 Call PageOfNsis
 GetDlgItem $0 $HWNDPARENT 1037
 System::Call 'user32::GetWindowText(p r0, t.r1, i 200)'
 ${Title} "$1" "$(licenseSub)"
 ${Step} 2
 GetDlgItem $0 $Dialog 1040 ; Press Page Down
 ShowWindow $0 ${SW_HIDE}
 GetDlgItem $0 $Dialog 1006
 ${Place} $0 0 330 ${PAGE_W} 40
 GetDlgItem $0 $Dialog 1000
 ${Dark} $0
 ${Flat} $0
 ${Place} $0 0 0 ${PAGE_W} 320
 ; The text would be black and its links blue. CHARFORMAT2 for all of it:
 ; colour, 8 points, no links, and a font in which the columns line up.
 System::Call 'user32::SendMessage(p r0, i 0x45B, p 0, p 0)' ; EM_AUTOURLDETECT
 System::Alloc 116
 Pop $1
 System::Call '*$1(i 116, i 0xE0000024, i 0, i 160, i 0, i 0x00EEEEEE, &i1 1, &i1 0, &w32 "Consolas")'
 System::Call 'user32::SendMessage(p r0, i 0x444, p 4, p r1)' ; EM_SETCHARFORMAT, SCF_ALL
 System::Free $1
 SendMessage $0 0xD3 3 0x000A000A ; EM_SETMARGINS
 ${Nav} "$(uiBack)" "$(uiAgree)" "$(uiCancel)"
FunctionEnd
!endif

; 3. Install mode (if it is set to `both`)
!if "${INSTALLMODE}" == "both"
 !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
 !define MUI_PAGE_CUSTOMFUNCTION_SHOW PageOfNsis
 !insertmacro MULTIUSER_PAGE_INSTALLMODE
!endif

; 4. Custom page to ask user if he wants to reinstall/uninstall
; only if a previous installation was detected
Var ReinstallPageCheck
Page custom PageReinstall PageLeaveReinstall
Function PageReinstall
 ; Uninstall previous WiX installation if exists.
 ;
 ; A WiX installer stores the installation info in registry
 ; using a UUID and so we have to loop through all keys under
 ; `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`
 ; and check if `DisplayName` and `Publisher` keys match ${PRODUCTNAME} and ${MANUFACTURER}
 ;
 ; This has a potential issue that there maybe another installation that matches
 ; our ${PRODUCTNAME} and ${MANUFACTURER} but wasn't installed by our WiX installer,
 ; however, this should be fine since the user will have to confirm the uninstallation
 ; and they can chose to abort it if doesn't make sense.
 StrCpy $0 0
 wix_loop:
 EnumRegKey $1 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall" $0
 StrCmp $1 "" wix_loop_done ; Exit loop if there is no more keys to loop on
 IntOp $0 $0 + 1
 ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
 ReadRegStr $R1 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "Publisher"
 StrCmp "$R0$R1" "${PRODUCTNAME}${MANUFACTURER}" 0 wix_loop
 ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
 ${StrCase} $R1 $R0 "L"
 ${StrLoc} $R0 $R1 "msiexec" ">"
 StrCmp $R0 0 0 wix_loop_done
 StrCpy $WixMode 1
 StrCpy $R6 "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1"
 Goto compare_version
 wix_loop_done:

 ; Check if there is an existing installation, if not, abort the reinstall page
 ReadRegStr $R0 SHCTX "${UNINSTKEY}" ""
 ReadRegStr $R1 SHCTX "${UNINSTKEY}" "UninstallString"
 ${IfThen} "$R0$R1" == "" ${|} Abort ${|}

 ; Compare this installar version with the existing installation
 ; and modify the messages presented to the user accordingly
 compare_version:
 StrCpy $ExistingVersionKind "$(older)"
 ${If} $WixMode = 1
 ReadRegStr $R0 HKLM "$R6" "DisplayVersion"
 ${Else}
 ReadRegStr $R0 SHCTX "${UNINSTKEY}" "DisplayVersion"
 ${EndIf}
 ${IfThen} $R0 == "" ${|} StrCpy $ExistingVersionKind "$(unknown)" ${|}

 nsis_tauri_utils::SemverCompare "${VERSION}" $R0
 Pop $R0
 ; Reinstalling the same version
 ${If} $R0 = 0
 StrCpy $R1 "$(alreadyInstalledLong)"
 StrCpy $R2 "$(addOrReinstall)"
 StrCpy $R3 "$(uninstallApp)"
 ${Title} "$(alreadyInstalled)" "$(chooseMaintenanceOption)"
 ; Upgrading
 ${ElseIf} $R0 = 1
 StrCpy $R1 "$(olderOrUnknownVersionInstalled)"
 StrCpy $R2 "$(uninstallBeforeInstalling)"
 StrCpy $R3 "$(dontUninstall)"
 ${Title} "$(alreadyInstalled)" "$(chooseHowToInstall)"
 ; Downgrading
 ${ElseIf} $R0 = -1
 StrCpy $R1 "$(newerVersionInstalled)"
 StrCpy $R2 "$(uninstallBeforeInstalling)"
 !if "${ALLOWDOWNGRADES}" == "true"
 StrCpy $R3 "$(dontUninstall)"
 !else
 StrCpy $R3 "$(dontUninstallDowngrade)"
 !endif
 ${Title} "$(alreadyInstalled)" "$(chooseHowToInstall)"
 ${Else}
 Abort
 ${EndIf}

 ; Skip showing the page if passive
 ;
 ; Note that we don't call this earlier at the beginning
 ; of this function because we need to populate some variables
 ; related to current installed version if detected and whether
 ; we are downgrading or not.
 ${If} $PassiveMode = 1
 Call PageLeaveReinstall
 ${Else}
 ${Step} 3
 ${PageBegin}
 StrCpy $R4 $Dialog
 ${Text} $R5 0 4 ${PAGE_W} 60 "${C_TEXT}" "${C_BG}" "$R1"

 StrCpy $R1 $R2
 ${Choice} $R2 9 ${WS_GROUP} 10 80 "${C_BG}" "$R1"
 ${Text} $R5 34 80 440 36 "${C_TEXT}" "${C_BG}" "$R1"
 ${Belongs} $R5 $R2
 ${NSD_OnClick} $R2 PageReinstallUpdateSelection

 StrCpy $R1 $R3
 ${Choice} $R3 9 0 10 124 "${C_BG}" "$R1"
 ${Text} $R5 34 124 440 36 "${C_TEXT}" "${C_BG}" "$R1"
 ${Belongs} $R5 $R3
 ; Disable this radio button if downgrading and downgrades are disabled
 !if "${ALLOWDOWNGRADES}" == "false"
 ${IfThen} $R0 = -1 ${|} EnableWindow $R3 0 ${|}
 !endif
 ${NSD_OnClick} $R3 PageReinstallUpdateSelection

 ; Check the first radio button if this the first time
 ; we enter this page or if the second button wasn't
 ; selected the last time we were on this page
 ${If} $ReinstallPageCheck <> 2
 SendMessage $R2 ${BM_SETCHECK} ${BST_CHECKED} 0
 ${Else}
 SendMessage $R3 ${BM_SETCHECK} ${BST_CHECKED} 0
 ${EndIf}

 ${NSD_SetFocus} $R2
 ${Nav} "$(uiBack)" "$(uiNext)" "$(uiCancel)"
 ${PageShow}
 ${EndIf}
FunctionEnd
Function PageReinstallUpdateSelection
 ${NSD_GetState} $R2 $R1
 ${If} $R1 == ${BST_CHECKED}
 StrCpy $ReinstallPageCheck 1
 ${Else}
 StrCpy $ReinstallPageCheck 2
 ${EndIf}
FunctionEnd
Function PageLeaveReinstall
 ${NSD_GetState} $R2 $R1
 ${PageEnd}

 ; If migrating from Wix, always uninstall
 ${If} $WixMode = 1
 Goto reinst_uninstall
 ${EndIf}

 ; In update mode, always proceeds without uninstalling
 ${If} $UpdateMode = 1
 Goto reinst_done
 ${EndIf}

 ; $R0 holds whether same(0)/upgrading(1)/downgrading(-1) version
 ; $R1 holds the radio buttons state:
 ; 1 => first choice was selected
 ; 0 => second choice was selected
 ${If} $R0 = 0 ; Same version, proceed
 ${If} $R1 = 1 ; User chose to add/reinstall
 Goto reinst_done
 ${Else} ; User chose to uninstall
 Goto reinst_uninstall
 ${EndIf}
 ${ElseIf} $R0 = 1 ; Upgrading
 ${If} $R1 = 1 ; User chose to uninstall
 Goto reinst_uninstall
 ${Else}
 Goto reinst_done ; User chose NOT to uninstall
 ${EndIf}
 ${ElseIf} $R0 = -1 ; Downgrading
 ${If} $R1 = 1 ; User chose to uninstall
 Goto reinst_uninstall
 ${Else}
 Goto reinst_done ; User chose NOT to uninstall
 ${EndIf}
 ${EndIf}

 reinst_uninstall:
 ${If} $WixMode = 1
 HideWindow
 ClearErrors
 ReadRegStr $R1 HKLM "$R6" "UninstallString"
 ExecWait '$R1' $0
 BringToFront
 ${IfThen} ${Errors} ${|} StrCpy $0 2 ${|}
 ${If} $0 = 1602
 Abort
 ${EndIf}
 ${If} $0 = 1
 Abort
 ${EndIf}
 ${If} $0 <> 0
 ${OrIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
 MessageBox MB_ICONEXCLAMATION "$(unableToUninstall)"
 Abort
 ${EndIf}
 Goto reinst_done
 ${EndIf}

 Call ResolveOldInstallDir

 StrCpy $5 ""
 ${If} ${FileExists} "$4\uninstall.exe"
 StrCpy $5 "$4\uninstall.exe"
 ${Else}
 ReadRegStr $5 SHCTX "${UNINSTKEY}" "UninstallString"
 ${If} $5 == ""
 ReadRegStr $5 HKLM "${UNINSTKEY}" "UninstallString"
 ${EndIf}
 !insertmacro StripOuterQuotes $5
 ${EndIf}

 ; Missing uninstaller: in-place upgrade instead of blocking
 ${If} $5 == ""
  Goto reinst_done
 ${EndIf}
 ${If} ${FileExists} "$5"
 ${Else}
  Goto reinst_done
 ${EndIf}

 HideWindow
 ClearErrors
 InitPluginsDir
 CopyFiles /SILENT "$5" "$PLUGINSDIR\old-uninstall.exe"
 ${If} ${FileExists} "$PLUGINSDIR\old-uninstall.exe"
 ${Else}
  BringToFront
  Goto reinst_done
 ${EndIf}

 StrCpy $R1 ""
 ${If} $UpdateMode = 1
  StrCpy $R1 "/UPDATE"
 ${EndIf}
 ${If} $PassiveMode = 1
  StrCpy $R1 "$R1 /P"
 ${EndIf}
 ; Backticks: same pattern as WebView2 ExecWait below. Avoid $\" in StrCpy.
 ExecWait `"$PLUGINSDIR\old-uninstall.exe" $R1 _?=$4` $0
 BringToFront

 ${IfThen} ${Errors} ${|} StrCpy $0 2 ${|}

 ; User cancelled NSIS uninstaller? return to select un/reinstall page
 ${If} $0 = 1
 Abort
 ${EndIf}

 ${If} $0 <> 0
 ${OrIf} ${FileExists} "$4\${MAINBINARYNAME}.exe"
 MessageBox MB_ICONEXCLAMATION "$(unableToUninstall)"
 Abort
 ${EndIf}
 reinst_done:
FunctionEnd

; 5. Choose install directory page
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!define MUI_PAGE_CUSTOMFUNCTION_SHOW DirectoryShow
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(folderText)"
!insertmacro MUI_PAGE_DIRECTORY

Function DirectoryShow
 Call PageOfNsis
 ${Title} "$(folderTitle)" "$(folderSub)"
 ${Step} 3
 GetDlgItem $0 $Dialog 1006
 ${Place} $0 0 4 ${PAGE_W} 60
 GetDlgItem $0 $Dialog 1020 ; the frame around the folder
 ShowWindow $0 ${SW_HIDE}
 GetDlgItem $0 $Dialog 1019
 ${Flat} $0
 SetCtlColors $0 "${C_TEXT}" "${C_RAIL}"
 ${Place} $0 12 90 344 18
 ; A field with a thin border, in place of the sunken one
 ${Box} $1 $Dialog 1 81 366 34 "${C_RAIL}"
 ${Box} $1 $Dialog 0 80 368 36 "7A8699"
 GetDlgItem $0 $Dialog 1001
 ${Place} $0 380 80 108 36
 GetDlgItem $0 $Dialog 1023
 SetCtlColors $0 "${C_MUTED}" "${C_BG}"
 ${Place} $0 0 130 ${PAGE_W} 18
 GetDlgItem $0 $Dialog 1024
 SetCtlColors $0 "${C_MUTED}" "${C_BG}"
 ${Place} $0 0 150 ${PAGE_W} 18
 ${Nav} "$(uiBack)" "$(uiNext)" "$(uiCancel)"
FunctionEnd

; 5a. AI models to download with the installation
Page custom ModelsPage ModelsLeave

; 6. Start menu shortcut page
Var AppStartMenuFolder
!if "${STARTMENUFOLDER}" != ""
 !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
 !define MUI_STARTMENUPAGE_DEFAULTFOLDER "${STARTMENUFOLDER}"
!else
 !define MUI_PAGE_CUSTOMFUNCTION_PRE Skip
!endif
!define MUI_PAGE_CUSTOMFUNCTION_SHOW PageOfNsis
!insertmacro MUI_PAGE_STARTMENU Application $AppStartMenuFolder

; 7. Installation page. Goes on by itself when all went well.
!define MUI_PAGE_CUSTOMFUNCTION_SHOW InstallPageShow
!insertmacro MUI_PAGE_INSTFILES

Function InstallPageShow
 Call InstallShow
 ${Title} "$(stepInstall)" "$(installSub)"
 ${Step} 5
FunctionEnd

; 7a. Download of the models that were chosen
Page custom LoadPage LoadLeave

; 8. Finish page
Page custom DonePage DoneLeave

Var DoneRun
Var DoneShortcut

Function DonePage
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
  Abort
 ${EndIf}
 ${Title} "$(doneTitle)" "$(doneSub)"
 ${Step} 6
 ${PageBegin}
 ${Choice} $DoneRun 3 0 10 8 "${C_BG}" "$(doneRun)"
 ${Text} $0 34 8 440 24 "${C_TEXT}" "${C_BG}" "$(doneRun)"
 ${Belongs} $0 $DoneRun
 ${NSD_Check} $DoneRun
 ${Choice} $DoneShortcut 3 0 10 42 "${C_BG}" "$(doneShortcut)"
 ${Text} $0 34 42 440 24 "${C_TEXT}" "${C_BG}" "$(doneShortcut)"
 ${Belongs} $0 $DoneShortcut
 ${NSD_Check} $DoneShortcut
 ${Nav} "" "$(uiFinish)" ""
 ${PageShow}
FunctionEnd

Function DoneLeave
 ${PageEnd}
 ${NSD_GetState} $DoneShortcut $0
 ${If} $0 = ${BST_CHECKED}
  Call CreateOrUpdateDesktopShortcut
 ${EndIf}
 ${NSD_GetState} $DoneRun $0
 ${If} $0 = ${BST_CHECKED}
  Call RunMainBinary
 ${EndIf}
FunctionEnd

Function RunMainBinary
 nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
FunctionEnd

; Uninstaller Pages
; 1. Confirm uninstall page
Var DeleteAppDataCheckbox
Var DeleteAppDataCheckboxState
UninstPage custom un.ConfirmPage un.ConfirmLeave

Function un.ConfirmPage
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
  Abort
 ${EndIf}
 ${Title} "$(unTitle)" "$(unSub)"
 ${PageBegin}
 ${Text} $0 0 4 ${PAGE_W} 20 "${C_TEXT}" "${C_BG}" "$(unFolder)"
 ${Text} $0 0 26 ${PAGE_W} 36 "${C_MUTED}" "${C_BG}" "$INSTDIR"
 ${Choice} $DeleteAppDataCheckbox 3 0 10 80 "${C_BG}" "$(unData)"
 ${Text} $0 34 80 440 36 "${C_TEXT}" "${C_BG}" "$(unData)"
 ${Belongs} $0 $DeleteAppDataCheckbox
 ${Nav} "" "$(uiUninstall)" "$(uiCancel)"
 ${PageShow}
FunctionEnd

Function un.ConfirmLeave
 ${NSD_GetState} $DeleteAppDataCheckbox $DeleteAppDataCheckboxState
 ${PageEnd}
FunctionEnd

; 2. Uninstalling Page. Goes on by itself when all went well.
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.RemoveShow
!insertmacro MUI_UNPAGE_INSTFILES

Function un.RemoveShow
 Call un.InstallShow
 ${Title} "$(unTitle)" "$(installSub)"
FunctionEnd

; 3. Done
UninstPage custom un.DonePage un.DoneLeave

Function un.DonePage
 ${If} $PassiveMode = 1
 ${OrIf} $UpdateMode = 1
 ${OrIf} ${Silent}
  Abort
 ${EndIf}
 ${Title} "$(unDone)" "$(unDoneSub)"
 ${PageBegin}
 ${Nav} "" "$(uiFinish)" ""
 ${PageShow}
FunctionEnd

Function un.DoneLeave
 ${PageEnd}
FunctionEnd

;Languages
{{#each languages}}
!insertmacro MUI_LANGUAGE "{{this}}"
{{/each}}
!insertmacro MUI_RESERVEFILE_LANGDLL
{{#each language_files}}
 !include "{{this}}"
{{/each}}

!include /CHARSET=UTF8 "${INSTALLERDIR}strings.nsh"
; Segoe UI has no Japanese and Chinese letters of its own. One for each language:
; a SetFont for all of them would win over these.
SetFont /LANG=${LANG_ENGLISH} "Segoe UI" 9
SetFont /LANG=${LANG_GERMAN} "Segoe UI" 9
SetFont /LANG=${LANG_SPANISH} "Segoe UI" 9
SetFont /LANG=${LANG_FRENCH} "Segoe UI" 9
SetFont /LANG=${LANG_JAPANESE} "Yu Gothic UI" 9
SetFont /LANG=${LANG_SIMPCHINESE} "Microsoft YaHei UI" 9

Function .onInit
 Call DarkInit
 ; Nothing is downloaded that nobody ticked.
 StrCpy $Pick1 0
 StrCpy $Pick2 0
 StrCpy $Pick3 0
 StrCpy $Pick4 0
 StrCpy $LangChoice "en"
 ${If} $LANGUAGE = 1031
  StrCpy $LangChoice "de"
 ${ElseIf} $LANGUAGE = 1034
  StrCpy $LangChoice "es"
 ${ElseIf} $LANGUAGE = 3082
  StrCpy $LangChoice "es"
 ${ElseIf} $LANGUAGE = 1036
  StrCpy $LangChoice "fr"
 ${ElseIf} $LANGUAGE = 1041
  StrCpy $LangChoice "ja"
 ${ElseIf} $LANGUAGE = 2052
  StrCpy $LangChoice "zh-Hans"
 ${ElseIf} $LANGUAGE = 1028
  StrCpy $LangChoice "zh-Hans"
 ${EndIf}

 ${GetOptions} $CMDLINE "/P" $PassiveMode
 ${IfNot} ${Errors}
 StrCpy $PassiveMode 1
 ${EndIf}

 ${GetOptions} $CMDLINE "/NS" $NoShortcutMode
 ${IfNot} ${Errors}
 StrCpy $NoShortcutMode 1
 ${EndIf}

 ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
 ${IfNot} ${Errors}
 StrCpy $UpdateMode 1
 ${EndIf}

 !if "${DISPLAYLANGUAGESELECTOR}" == "true"
 !insertmacro MUI_LANGDLL_DISPLAY
 !endif

 !insertmacro SetContext

 ${If} $INSTDIR == "${PLACEHOLDER_INSTALL_DIR}"
 ; Set default install location
 !if "${INSTALLMODE}" == "perMachine"
 ${If} ${RunningX64}
 !if "${ARCH}" == "x64"
 StrCpy $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}"
 !else if "${ARCH}" == "arm64"
 StrCpy $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}"
 !else
 StrCpy $INSTDIR "$PROGRAMFILES\${PRODUCTNAME}"
 !endif
 ${Else}
 StrCpy $INSTDIR "$PROGRAMFILES\${PRODUCTNAME}"
 ${EndIf}
 !else if "${INSTALLMODE}" == "currentUser"
 StrCpy $INSTDIR "$LOCALAPPDATA\${PRODUCTNAME}"
 !endif

 Call RestorePreviousInstallLocation
 ${EndIf}

 !if "${INSTALLMODE}" == "both"
 !insertmacro MULTIUSER_INIT
 !endif
FunctionEnd

Section EarlyChecks
 Call HideBack
 ; Abort silent installer if downgrades is disabled
 !if "${ALLOWDOWNGRADES}" == "false"
 ${If} ${Silent}
 ; If downgrading
 ${If} $R0 = -1
 System::Call 'kernel32::AttachConsole(i -1)i.r0'
 ${If} $0 <> 0
 System::Call 'kernel32::GetStdHandle(i -11)i.r0'
 System::call 'kernel32::SetConsoleTextAttribute(i r0, i 0x0004)' ; set red color
 FileWrite $0 "$(silentDowngrades)"
 ${EndIf}
 Abort
 ${EndIf}
 ${EndIf}
 !endif

SectionEnd

Section WebView2
 ; Check if Webview2 is already installed and skip this section
 ${If} ${RunningX64}
 ReadRegStr $4 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
 ${Else}
 ReadRegStr $4 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
 ${EndIf}
 ${If} $4 == ""
 ReadRegStr $4 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
 ${EndIf}

 ${If} $4 == ""
 ; Webview2 installation
 ;
 ; Skip if updating
 ${If} $UpdateMode <> 1
 !if "${INSTALLWEBVIEW2MODE}" == "downloadBootstrapper"
 Delete "$TEMP\MicrosoftEdgeWebview2Setup.exe"
 DetailPrint "$(webview2Downloading)"
 ; Quiet: its own progress bar would be light, with black text on dark
 NSISdl::download_quiet "https://go.microsoft.com/fwlink/p/?LinkId=2124703" "$TEMP\MicrosoftEdgeWebview2Setup.exe"
 Pop $0
 StrCpy $Webview2DownloadResult $0
 ${If} $0 == "success"
 DetailPrint "$(webview2DownloadSuccess)"
 ${Else}
 DetailPrint "$(webview2DownloadError)"
 Abort "$(webview2AbortError)"
 ${EndIf}
 StrCpy $6 "$TEMP\MicrosoftEdgeWebview2Setup.exe"
 Goto install_webview2
 !endif

 !if "${INSTALLWEBVIEW2MODE}" == "embedBootstrapper"
 Delete "$TEMP\MicrosoftEdgeWebview2Setup.exe"
 File "/oname=$TEMP\MicrosoftEdgeWebview2Setup.exe" "${WEBVIEW2BOOTSTRAPPERPATH}"
 DetailPrint "$(installingWebview2)"
 StrCpy $6 "$TEMP\MicrosoftEdgeWebview2Setup.exe"
 Goto install_webview2
 !endif

 !if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
 Delete "$TEMP\MicrosoftEdgeWebView2RuntimeInstaller.exe"
 File "/oname=$TEMP\MicrosoftEdgeWebView2RuntimeInstaller.exe" "${WEBVIEW2INSTALLERPATH}"
 DetailPrint "$(installingWebview2)"
 StrCpy $6 "$TEMP\MicrosoftEdgeWebView2RuntimeInstaller.exe"
 Goto install_webview2
 !endif

 Goto webview2_done

 install_webview2:
 DetailPrint "$(installingWebview2)"
 ; $6 holds the path to the webview2 installer
 ExecWait "$6 ${WEBVIEW2INSTALLERARGS} /install" $1
 StrCpy $Webview2InstallExitCode $1
 ${If} $1 = 0
 DetailPrint "$(webview2InstallSuccess)"
 ${Else}
 DetailPrint "$(webview2InstallError)"
 Abort "$(webview2AbortError)"
 ${EndIf}
 webview2_done:
 ${EndIf}
 ${Else}
 !if "${MINIMUMWEBVIEW2VERSION}" != ""
 ${VersionCompare} "${MINIMUMWEBVIEW2VERSION}" "$4" $R0
 ${If} $R0 = 1
 update_webview:
 DetailPrint "$(installingWebview2)"
 ${If} ${RunningX64}
 ReadRegStr $R1 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate" "path"
 ${Else}
 ReadRegStr $R1 HKLM "SOFTWARE\Microsoft\EdgeUpdate" "path"
 ${EndIf}
 ${If} $R1 == ""
 ReadRegStr $R1 HKCU "SOFTWARE\Microsoft\EdgeUpdate" "path"
 ${EndIf}
 ${If} $R1 != ""
 ; Chromium updater docs: https://source.chromium.org/chromium/chromium/src/+/main:docs/updater/user_manual.md
 ; Modified from "HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Microsoft EdgeWebView\ModifyPath"
 ExecWait `"$R1" /install appguid=${WEBVIEW2APPGUID}&needsadmin=true` $1
 StrCpy $Webview2InstallExitCode $1
 ${If} $1 = 0
 DetailPrint "$(webview2InstallSuccess)"
 ${Else}
 MessageBox MB_ICONEXCLAMATION|MB_ABORTRETRYIGNORE "$(webview2InstallError)" IDIGNORE ignore IDRETRY update_webview
 Quit
 ignore:
 ${EndIf}
 ${EndIf}
 ${EndIf}
 !endif
 ${EndIf}
SectionEnd

Section Install
 SetOutPath $INSTDIR

 !ifmacrodef NSIS_HOOK_PREINSTALL
 !insertmacro NSIS_HOOK_PREINSTALL
 !endif

 !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

 ; Copy main executable
 File "${MAINBINARYSRCPATH}"

 ; Copy resources
 {{#each resources_dirs}}
 CreateDirectory "$INSTDIR\\{{this}}"
 {{/each}}
 {{#each resources}}
 File /a "/oname={{this.[1]}}" "{{no-escape @key}}"
 {{/each}}

 ; Copy external binaries
 {{#each binaries}}
 File /a "/oname={{this}}" "{{no-escape @key}}"
 {{/each}}

 ; Create file associations
 {{#each file_associations as |association| ~}}
 {{#each association.ext as |ext| ~}}
 !insertmacro APP_ASSOCIATE "{{ext}}" "{{or association.name ext}}" "{{association-description association.description ext}}" "$INSTDIR\${MAINBINARYNAME}.exe,0" "Open with ${PRODUCTNAME}" "$INSTDIR\${MAINBINARYNAME}.exe $\"%1$\""
 {{/each}}
 {{/each}}

 ; Register deep links
 {{#each deep_link_protocols as |protocol| ~}}
 WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "URL Protocol" ""
 WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "" "URL:${BUNDLEID} protocol"
 WriteRegStr SHCTX "Software\Classes\\{{protocol}}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
 WriteRegStr SHCTX "Software\Classes\\{{protocol}}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
 {{/each}}

 ; Create uninstaller
 WriteUninstaller "$INSTDIR\uninstall.exe"

 ; Save $INSTDIR in registry for future installations
 WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $INSTDIR

 ; Whether the app should offer the model for stems on its first start. The
 ; download page corrects it once the model is there. Not while updating: then
 ; nobody was asked.
 ${If} $PassiveMode <> 1
 ${AndIfNot} ${Silent}
  Call StemsNote
 ${EndIf}

 ${If} $LangChoice == ""
  StrCpy $LangChoice "en"
 ${EndIf}
 WriteRegStr HKCU "Software\com.soundninja.dev" "DefaultLanguage" $LangChoice

 !if "${INSTALLMODE}" == "both"
 ; Save install mode to be selected by default for the next installation such as updating
 ; or when uninstalling
 WriteRegStr SHCTX "${UNINSTKEY}" $MultiUser.InstallMode 1
 !endif

 ; Remove old main binary if it doesn't match new main binary name
 ReadRegStr $OldMainBinaryName SHCTX "${UNINSTKEY}" "MainBinaryName"
 ${If} $OldMainBinaryName != ""
 ${AndIf} $OldMainBinaryName != "${MAINBINARYNAME}.exe"
 Delete "$INSTDIR\$OldMainBinaryName"
 ${EndIf}

 ; Save current MAINBINARYNAME for future updates
 WriteRegStr SHCTX "${UNINSTKEY}" "MainBinaryName" "${MAINBINARYNAME}.exe"

 ; Registry information for add/remove programs
 WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"
 WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
 WriteRegStr SHCTX "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
 WriteRegStr SHCTX "${UNINSTKEY}" "Publisher" "${MANUFACTURER}"
 WriteRegStr SHCTX "${UNINSTKEY}" "InstallLocation" "$\"$INSTDIR$\""
 WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
 WriteRegDWORD SHCTX "${UNINSTKEY}" "NoModify" "1"
 WriteRegDWORD SHCTX "${UNINSTKEY}" "NoRepair" "1"

 ${GetSize} "$INSTDIR" "/M=uninstall.exe /S=0K /G=0" $0 $1 $2
 IntOp $0 $0 + ${ESTIMATEDSIZE}
 IntFmt $0 "0x%08X" $0
 WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$0"

 !if "${HOMEPAGE}" != ""
 WriteRegStr SHCTX "${UNINSTKEY}" "URLInfoAbout" "${HOMEPAGE}"
 WriteRegStr SHCTX "${UNINSTKEY}" "URLUpdateInfo" "${HOMEPAGE}"
 WriteRegStr SHCTX "${UNINSTKEY}" "HelpLink" "${HOMEPAGE}"
 !endif

 ; Create start menu shortcut
 !insertmacro MUI_STARTMENU_WRITE_BEGIN Application
 Call CreateOrUpdateStartMenuShortcut
 !insertmacro MUI_STARTMENU_WRITE_END

 ; Create desktop shortcut for silent and passive installers
 ; because finish page will be skipped
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
 Call CreateOrUpdateDesktopShortcut
 ${EndIf}

 !ifmacrodef NSIS_HOOK_POSTINSTALL
 !insertmacro NSIS_HOOK_POSTINSTALL
 !endif

 ; Auto close this page for passive mode
 ${If} $PassiveMode = 1
 SetAutoClose true
 ${EndIf}
SectionEnd

Function .onInstSuccess
 ; Check for `/R` flag only in silent and passive installers because
 ; GUI installer has a toggle for the user to (re)start the app
 ${If} $PassiveMode = 1
 ${OrIf} ${Silent}
 ${GetOptions} $CMDLINE "/R" $R0
 ${IfNot} ${Errors}
 ${GetOptions} $CMDLINE "/ARGS" $R0
 nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$R0"
 ${EndIf}
 ${EndIf}
FunctionEnd

Function un.onInit
 Call un.DarkInit
 !insertmacro SetContext

 !if "${INSTALLMODE}" == "both"
 !insertmacro MULTIUSER_UNINIT
 !endif

 !insertmacro MUI_UNGETLANGUAGE

 ${GetOptions} $CMDLINE "/P" $PassiveMode
 ${IfNot} ${Errors}
 StrCpy $PassiveMode 1
 ${EndIf}

 ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
 ${IfNot} ${Errors}
 StrCpy $UpdateMode 1
 ${EndIf}
FunctionEnd

Section Uninstall
 Call un.HideBack
 SetAutoClose true ; on to the last page

 !ifmacrodef NSIS_HOOK_PREUNINSTALL
 !insertmacro NSIS_HOOK_PREUNINSTALL
 !endif

 !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

 ; Delete the app directory and its content from disk
 ; Copy main executable
 Delete "$INSTDIR\${MAINBINARYNAME}.exe"

 ; Delete resources
 {{#each resources}}
 Delete "$INSTDIR\\{{this.[1]}}"
 {{/each}}

 ; Delete external binaries
 {{#each binaries}}
 Delete "$INSTDIR\\{{this}}"
 {{/each}}

 ; Delete app associations
 {{#each file_associations as |association| ~}}
 {{#each association.ext as |ext| ~}}
 !insertmacro APP_UNASSOCIATE "{{ext}}" "{{or association.name ext}}"
 {{/each}}
 {{/each}}

 ; Delete deep links
 {{#each deep_link_protocols as |protocol| ~}}
 ReadRegStr $R7 SHCTX "Software\Classes\\{{protocol}}\shell\open\command" ""
 ${If} $R7 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
 DeleteRegKey SHCTX "Software\Classes\\{{protocol}}"
 ${EndIf}
 {{/each}}

 ; Delete uninstaller
 Delete "$INSTDIR\uninstall.exe"

 {{#each resources_ancestors}}
 RMDir /REBOOTOK "$INSTDIR\\{{this}}"
 {{/each}}
 RMDir "$INSTDIR"

 ; Remove shortcuts if not updating
 ${If} $UpdateMode <> 1
 !insertmacro DeleteAppUserModelId

 ; Remove start menu shortcut
 !insertmacro MUI_STARTMENU_GETFOLDER Application $AppStartMenuFolder
 !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 Pop $0
 ${If} $0 = 1
 !insertmacro UnpinShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
 Delete "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
 RMDir "$SMPROGRAMS\$AppStartMenuFolder"
 ${EndIf}
 !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 Pop $0
 ${If} $0 = 1
 !insertmacro UnpinShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
 Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
 ${EndIf}

 ; Remove desktop shortcuts
 !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 Pop $0
 ${If} $0 = 1
 !insertmacro UnpinShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
 Delete "$DESKTOP\${PRODUCTNAME}.lnk"
 ${EndIf}
 Call un.DeleteLegacySoundninjaShortcuts
 ${EndIf}

 ; Remove registry information for add/remove programs
 !if "${INSTALLMODE}" == "both"
 DeleteRegKey SHCTX "${UNINSTKEY}"
 !else if "${INSTALLMODE}" == "perMachine"
 DeleteRegKey HKLM "${UNINSTKEY}"
 !else
 DeleteRegKey HKCU "${UNINSTKEY}"
 !endif

 ; Removes the Autostart entry for ${PRODUCTNAME} from the HKCU Run key if it exists.
 ; This ensures the program does not launch automatically after uninstallation if it exists.
 ; If it doesn't exist, it does nothing.
 ; We do this when not updating (to preserve the registry value on updates)
 ${If} $UpdateMode <> 1
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
 ${EndIf}

 ; Delete app data if the checkbox is selected
 ; and if not updating
 ${If} $DeleteAppDataCheckboxState = 1
 ${AndIf} $UpdateMode <> 1
 ; Clear the install location $INSTDIR from registry
 DeleteRegKey SHCTX "${MANUPRODUCTKEY}"
 DeleteRegKey /ifempty SHCTX "${MANUKEY}"

 ; Clear the install language from registry
 DeleteRegValue HKCU "${MANUPRODUCTKEY}" "Installer Language"
 DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
 DeleteRegKey /ifempty HKCU "${MANUKEY}"

 ; What the installer left for the first start
 DeleteRegKey HKCU "Software\com.soundninja.dev"

 SetShellVarContext current
 RmDir /r "$APPDATA\${BUNDLEID}"
 RmDir /r "$LOCALAPPDATA\${BUNDLEID}"
 ${EndIf}

 !ifmacrodef NSIS_HOOK_POSTUNINSTALL
 !insertmacro NSIS_HOOK_POSTUNINSTALL
 !endif

 ; Auto close if passive mode or updating
 ${If} $PassiveMode = 1
 ${OrIf} $UpdateMode = 1
 SetAutoClose true
 ${EndIf}
SectionEnd

Function RestorePreviousInstallLocation
 Call ResolveOldInstallDir
 ${If} $4 != ""
  StrCpy $INSTDIR $4
 ${EndIf}
FunctionEnd

!macro DeleteLegacySoundninjaShortcutsImpl
 ${If} ${FileExists} "$SMPROGRAMS\soundninja.lnk"
  !insertmacro UnpinShortcut "$SMPROGRAMS\soundninja.lnk"
  Delete "$SMPROGRAMS\soundninja.lnk"
 ${EndIf}
 ${If} ${FileExists} "$DESKTOP\soundninja.lnk"
  !insertmacro UnpinShortcut "$DESKTOP\soundninja.lnk"
  Delete "$DESKTOP\soundninja.lnk"
 ${EndIf}
 ${If} "$AppStartMenuFolder" != ""
  ${If} ${FileExists} "$SMPROGRAMS\$AppStartMenuFolder\soundninja.lnk"
   !insertmacro UnpinShortcut "$SMPROGRAMS\$AppStartMenuFolder\soundninja.lnk"
   Delete "$SMPROGRAMS\$AppStartMenuFolder\soundninja.lnk"
  ${EndIf}
 ${EndIf}
!macroend

Function DeleteLegacySoundninjaShortcuts
 !insertmacro DeleteLegacySoundninjaShortcutsImpl
FunctionEnd
Function un.DeleteLegacySoundninjaShortcuts
 !insertmacro DeleteLegacySoundninjaShortcutsImpl
FunctionEnd

Function Skip
 Abort
FunctionEnd

Function SkipIfPassive
 ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
FunctionEnd

Function CreateOrUpdateStartMenuShortcut
 ; We used to use product name as MAINBINARYNAME
 ; migrate old shortcuts to target the new MAINBINARYNAME
 StrCpy $R0 0

 !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
 Pop $0
 ${If} $0 = 1
 !insertmacro SetShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 StrCpy $R0 1
 ${EndIf}

 !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
 Pop $0
 ${If} $0 = 1
 !insertmacro SetShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 StrCpy $R0 1
 ${EndIf}

 ${If} $R0 = 1
 Call DeleteLegacySoundninjaShortcuts
 Return
 ${EndIf}

 ; Skip creating shortcut if in update mode or no shortcut mode
 ; but always create if migrating from wix
 ${If} $WixMode = 0
 ${If} $UpdateMode = 1
 ${OrIf} $NoShortcutMode = 1
 Return
 ${EndIf}
 ${EndIf}

 !if "${STARTMENUFOLDER}" != ""
 CreateDirectory "$SMPROGRAMS\$AppStartMenuFolder"
 CreateShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
 !else
 CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
 !endif
 Call DeleteLegacySoundninjaShortcuts
FunctionEnd

Function CreateOrUpdateDesktopShortcut
 ; We used to use product name as MAINBINARYNAME
 ; migrate old shortcuts to target the new MAINBINARYNAME
 !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
 Pop $0
 ${If} $0 = 1
 !insertmacro SetShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 Call DeleteLegacySoundninjaShortcuts
 Return
 ${EndIf}

 ; Skip creating shortcut if in update mode or no shortcut mode
 ; but always create if migrating from wix
 ${If} $WixMode = 0
 ${If} $UpdateMode = 1
 ${OrIf} $NoShortcutMode = 1
 Return
 ${EndIf}
 ${EndIf}

 CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
 !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
 Call DeleteLegacySoundninjaShortcuts
FunctionEnd
