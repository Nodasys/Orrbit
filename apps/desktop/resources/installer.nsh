; Orrbit's native helper (media controls, local search, delta updates) stops when Orrbit
; closes, the local search saving first. Should one still run, its file could not be
; replaced: give it a moment, then stop it (its saves are atomic, nothing is lost).
!macro stopOrrbitHelpers
  Sleep 1000
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM orrbit-helper.exe'
  Pop $0
!macroend

!macro customInit
  !insertmacro stopOrrbitHelpers
!macroend

!macro customUnInit
  !insertmacro stopOrrbitHelpers
!macroend

!macro customInstall
  WriteRegStr SHCTX "Software\Classes\orrbit" "" "URL:Orrbit Protocol"
  WriteRegStr SHCTX "Software\Classes\orrbit" "URL Protocol" ""
  WriteRegStr SHCTX "Software\Classes\orrbit\DefaultIcon" "" "$INSTDIR\Orrbit.exe,0"
  WriteRegStr SHCTX "Software\Classes\orrbit\shell\open\command" "" '"$INSTDIR\Orrbit.exe" "%1"'
  ; The files were missing for a moment: make Explorer drop any blank icon it cached.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\orrbit"
!macroend
