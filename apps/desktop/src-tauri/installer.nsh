; Versions before 0.1.0 had a second program.
!macro NSIS_HOOK_POSTINSTALL
  Delete "$INSTDIR\statusline-bridge.exe"
!macroend

; The app cleans what is outside its own folder: the old change to the settings of Claude Code and, when the user also deletes the
; data, the credentials and sessions of each account. An update keeps everything.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    ${If} $DeleteAppDataCheckboxState = 1
      ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --uninstall --delete-data'
    ${Else}
      ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --uninstall'
    ${EndIf}
  ${EndIf}
!macroend
