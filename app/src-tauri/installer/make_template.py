# installer.nsi here is Tauri's own NSIS template (taken from the installed Tauri CLI) with a few edits that
# hang in the own look (ui.nsh). After a Tauri CLI update run this again: python make_template.py
# It stops if Tauri changed a place we edit. --rendered SRC DST applies the same edits to a rendered
# installer.nsi (used for test builds).
import sys, os, glob
HERE = os.path.dirname(os.path.abspath(__file__))

def cut(s, start, end, new):
    """replace from `start` up to (not including) `end`"""
    a = s.index(start); b = s.index(end, a)
    assert s.count(start) == 1, start
    return s[:a] + new + s[b:]

def rep(s, old, new, n=1):
    assert s.count(old) == n, (old, s.count(old))
    return s.replace(old, new)

def patch(s):
    s = s.replace('\r\n', '\n')
    # pages: own ones instead of the wizard's
    s = cut(s, '; Installer pages, must be ordered as they appear\n', 'Function RunMainBinary\n', '''; Obsydyn's own pages (ui.nsh). Order: first page, progress, last page.
!define MUI_CUSTOMFUNCTION_GUIINIT ObsyGuiInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.ObsyGuiInit
; kept for the variables and helpers they declare (their pages are not used)
!include "pages\\reinstall.nsh"
!define OBSY_CHOICE
Page custom ObsyChoice ObsyChoiceLeave
Page custom ObsyWelcome ObsyWelcomeLeave
!define MUI_PAGE_CUSTOMFUNCTION_SHOW ObsyInstShow
!insertmacro MUI_PAGE_INSTFILES
!ifmacrodef NSIS_HOOK_PREFINISHPAGE
  !insertmacro NSIS_HOOK_PREFINISHPAGE
!endif
Page custom ObsyDone ObsyDoneLeave

''')
    s = cut(s, '!include "pages\\uninstall-confirm.nsh"\n', '!insertmacro MUI_UNPAGE_INSTFILES', '!include "pages\\uninstall-confirm.nsh"\nUninstPage custom un.ObsyConfirm un.ObsyConfirmLeave\n')
    a = s.index('!insertmacro MUI_UNPAGE_INSTFILES')
    s = s[:a] + '!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ObsyInstShow\n!insertmacro MUI_UNPAGE_INSTFILES\nUninstPage custom un.ObsyDone\n' + s[a + len('!insertmacro MUI_UNPAGE_INSTFILES') + 1:]
    # words and functions after the languages exist
    s = rep(s, 'Function .onInit\n', '!include "${TAURIDIR}\\installer\\ui.nsh"\n\nFunction .onInit\n')
    # no separate language window: the first page has the two buttons
    s = cut(s, '  !if "${DISPLAYLANGUAGESELECTOR}" == "true"\n    !insertmacro MUI_LANGDLL_DISPLAY\n', '  !insertmacro SetContext\n', '')
    s = rep(s, '    Call RestorePreviousInstallLocation\n  ${EndIf}\n\n\n', '    Call RestorePreviousInstallLocation\n  ${EndIf}\n\n  Call ObsyInit\n\n')
    s = rep(s, '  !insertmacro MUI_UNGETLANGUAGE\n', '  Call un.ObsyInit\n')
    # a held file: wait and ask instead of NSIS's Abort/Retry/Ignore
    s = rep(s, '  ; Copy main executable\n  File "${MAINBINARYSRCPATH}"', '  Call ObsyWaitForFile\n\n  ; Copy main executable\n  File "${MAINBINARYSRCPATH}"')
    # shortcuts as chosen on the first page
    s = cut(s, '  ; Create start menu shortcut\n', '  ; Create desktop shortcut for silent', '''  ; Create start menu shortcut (switched off: only old ones are moved to the new file name)
  StrCpy $AppStartMenuFolder "${STARTMENUFOLDER}"
  StrCpy $R9 $NoShortcutMode
  ${If} $ObsyStart == "0"
    StrCpy $NoShortcutMode 1
  ${EndIf}
  Call CreateOrUpdateStartMenuShortcut
  StrCpy $NoShortcutMode $R9

''')
    s = rep(s, '  ${OrIf} ${Silent}\n    Call CreateOrUpdateDesktopShortcut', '  ${OrIf} ${Silent}\n  ${OrIf} $ObsyDesk == "1"\n    Call CreateOrUpdateDesktopShortcut')
    # the last page follows by itself
    s = rep(s, '  ; Auto close this page for passive mode\n  ${If} $PassiveMode = 1\n    SetAutoClose true\n  ${EndIf}\n', '  SetAutoClose true\n')
    s = rep(s, '!insertmacro MUI_STARTMENU_GETFOLDER Application $AppStartMenuFolder', 'StrCpy $AppStartMenuFolder "${STARTMENUFOLDER}"')
    s = rep(s, '  ${If} $PassiveMode = 1\n  ${OrIf} $UpdateMode = 1\n    SetAutoClose true\n  ${EndIf}\n', '  SetAutoClose true\n')
    # Obsydyn, Obsydyn Lite or both (choice.nsh); Lite alone leaves Obsydyn's part out entirely
    s = rep(s, 'Section Install\n  SetOutPath $INSTDIR\n', 'Section Install\n  Call ObsyBeforeInstall\n  ${If} $ObsyWhat = 1\n    Call ObsyInstallLite\n    SetAutoClose true\n    Return\n  ${EndIf}\n\n  SetOutPath $INSTDIR\n')
    s = rep(s, '  SetAutoClose true\nSectionEnd\n\n; Arguments', '  ${If} $ObsyWhat = 2\n    Call ObsyInstallLite\n  ${EndIf}\n\n  SetAutoClose true\nSectionEnd\n\n; Arguments')
    return s

def raw_template():
    node = glob.glob(os.path.join(HERE, '..', '..', 'node_modules', '@tauri-apps', 'cli-win32-x64-msvc', '*.node'))[0]
    b = open(node, 'rb').read()
    a = b.index(b'Target {{installer_target}}')
    e = b.index(b'Function un.SkipIfPassive', a)
    e = b.index(b'FunctionEnd', e) + len(b'FunctionEnd')
    return b[a:e].decode('utf-8') + '\n'

if __name__ == '__main__':
    if sys.argv[1:2] == ['--rendered']:
        src, dst = sys.argv[2], sys.argv[3]
        text = open(src, encoding='utf-8-sig').read()
    else:
        dst = os.path.join(HERE, 'installer.nsi')
        text = raw_template()
    open(dst, 'w', encoding='utf-8-sig', newline='\r\n').write(patch(text))
    print('written', dst)
