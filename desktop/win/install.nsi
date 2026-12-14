; MUSICFY for Windows: a per-user NSIS installer around the staged Electron tree.
;
;   makensis /DVERSION=0.8.84 /DSRC=C:\path\to\stage desktop/win/install.nsi
;
; The tree in SRC is what desktop/build-win.mjs stages: MUSICFY.exe (the Electron binary),
; resources/app (this repository) and resources/bin (ffmpeg.exe, ffprobe.exe, yt-dlp.exe).
; No admin rights, no service: it installs under %LOCALAPPDATA%\Programs\MUSICFY, writes a
; Start Menu entry and an uninstaller, and runs the app at the end.

Unicode true
!include "MUI2.nsh"
Name "MUSICFY"
!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef SRC
  !define SRC "."
!endif
OutFile "MUSICFY-${VERSION}-windows-x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\MUSICFY"
InstallDirRegKey HKCU "Software\MUSICFY" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
CRCCheck on
XPStyle on

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\MUSICFY.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open MUSICFY"
!define MUI_FINISHPAGE_LINK "Project page"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/theh4v0c/musicfy"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "MUSICFY" SecMain
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"

  CreateShortCut "$DESKTOP\MUSICFY.lnk" "$INSTDIR\MUSICFY.exe"
  CreateDirectory "$SMPROGRAMS\MUSICFY"
  CreateShortCut "$SMPROGRAMS\MUSICFY\MUSICFY.lnk" "$INSTDIR\MUSICFY.exe"
  CreateShortCut "$SMPROGRAMS\MUSICFY\Uninstall.lnk" "$INSTDIR\Uninstall.exe"

  WriteRegStr HKCU "Software\MUSICFY" "InstallDir" "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY" "DisplayName" "MUSICFY"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY" "Publisher" "MUSICFY"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\MUSICFY.lnk"
  Delete "$SMPROGRAMS\MUSICFY\MUSICFY.lnk"
  Delete "$SMPROGRAMS\MUSICFY\Uninstall.lnk"
  RMDir "$SMPROGRAMS\MUSICFY"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MUSICFY"
  DeleteRegKey HKCU "Software\MUSICFY"
  RMDir /r "$INSTDIR"
SectionEnd
