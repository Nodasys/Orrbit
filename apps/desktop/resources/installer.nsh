!macro customInstall
  WriteRegStr SHCTX "Software\Classes\orrbit" "" "URL:Orrbit Protocol"
  WriteRegStr SHCTX "Software\Classes\orrbit" "URL Protocol" ""
  WriteRegStr SHCTX "Software\Classes\orrbit\DefaultIcon" "" "$INSTDIR\Orrbit.exe,0"
  WriteRegStr SHCTX "Software\Classes\orrbit\shell\open\command" "" '"$INSTDIR\Orrbit.exe" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\orrbit"
!macroend
