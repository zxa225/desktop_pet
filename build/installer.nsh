; Optional "start with Windows" page after the install directory page.
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "WinMessages.nsh"

!ifndef BUILD_UNINSTALLER
Var AutostartCheckbox
Var AutostartCheckboxState
!endif

!macro customPageAfterChangeDir
  !ifndef BUILD_UNINSTALLER
    Page custom AutoStartPageCreate AutoStartPageLeave
  !endif
!macroend

!ifndef BUILD_UNINSTALLER
Function AutoStartPageCreate
  nsDialogs::Create 1018
  Pop $0
  StrCmp $0 "error" 0 +2
    Abort

  ${NSD_CreateLabel} 0 0 100% 24u "启动选项"
  Pop $0

  ${NSD_CreateCheckbox} 0 40u 100% 12u "开机时自动启动「小傻子与肯肯」"
  Pop $AutostartCheckbox
  ${NSD_SetState} $AutostartCheckbox ${BST_CHECKED}

  nsDialogs::Show
FunctionEnd

Function AutoStartPageLeave
  ${NSD_GetState} $AutostartCheckbox $AutostartCheckboxState
FunctionEnd
!endif

!macro customInstall
  !ifndef BUILD_UNINSTALLER
    ${If} $AutostartCheckboxState == ${BST_CHECKED}
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "小傻子与肯肯" '"$INSTDIR\${PRODUCT_FILENAME}.exe"'
    ${EndIf}
  !endif
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "小傻子与肯肯"
!macroend
