; The installer for Windows (Inno Setup 6): iscc /DVersion=1.4.0 /DFiles=C:\release /DOut=C:\out fulato-studio.iss
; Files: a folder with the files of a release and tools\uv\uv.exe. Everything goes into the person's own account, so it needs no administrator.
#ifndef Version
  #error Say the version: /DVersion=1.4.0
#endif
#define Name "Fulato Studio"
#define Site "https://github.com/mahbub9179/fulato-studio"

[Setup]
AppId={{7E0B6C52-3E0D-4F0E-9C57-0B1C3B8D5A41}
AppName={#Name}
AppVersion={#Version}
AppPublisher=Fulato
AppPublisherURL={#Site}
AppSupportURL={#Site}/issues
VersionInfoVersion={#Version}
DefaultDirName={localappdata}\Programs\Fulato Studio
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
LicenseFile={#Files}\LICENSE
SetupIconFile={#Icon}
UninstallDisplayIcon={app}\fulato-studio.ico
UninstallDisplayName={#Name}
OutputDir={#Out}
OutputBaseFilename=Fulato-Studio-{#Version}-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Messages]
FinishedLabel=[name] is ready. Start it from the Start Menu or from the desktop.

[Tasks]
Name: desktop; Description: "A shortcut on the desktop"

[Files]
Source: "{#Files}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "{#Icon}"; DestDir: "{app}"; DestName: "fulato-studio.ico"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\packaging\windows\start.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\fulato-studio.ico"; Flags: runminimized; Comment: "Video editor"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\packaging\windows\start.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\fulato-studio.ico"; Flags: runminimized; Tasks: desktop

[Run]
Filename: "{app}\packaging\windows\start.cmd"; WorkingDir: "{app}"; Description: "Start {#Name}"; Flags: postinstall nowait skipifsilent runminimized shellexec

[Code]
{ The programs in our own folder, and only those: the studio, its Python and the browser that draws films. }
procedure StopOurs;
var Code: Integer;
begin
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\packaging\windows\stop.ps1') + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\packaging\windows\stop.ps1')) then StopOurs;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var Code: Integer; More: String;
begin
  if CurStep <> ssPostInstall then exit;
  if ExpandConstant('{param:NOSETUP|0}') = '1' then exit;
  WizardForm.StatusLabel.Caption := 'Loading what the studio needs (about 600 MB). The black window shows how far it is.';
  More := '';
  if WizardSilent then More := ' --yes';
  if not Exec(ExpandConstant('{app}\packaging\windows\setup.cmd'), More, ExpandConstant('{app}'), SW_SHOW, ewWaitUntilTerminated, Code) or (Code <> 0) then begin
    if WizardSilent then RaiseException('The setup did not finish.');
    MsgBox('Something could not be loaded, so the studio is not ready yet. Start Fulato Studio from the Start Menu to go on from there.', mbInformation, MB_OK);
  end;
end;

function InitializeUninstall: Boolean;
begin
  StopOurs;
  Result := True;
end;

{ What the setup and updates brought is not in the list of the installer. Projects are deleted only when the person says so. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var F: TFindRec; Keep: Boolean; Top: String;
begin
  if CurUninstallStep <> usPostUninstall then exit;
  Top := ExpandConstant('{app}');
  if not FileExists(Top + '\.venv\pyvenv.cfg') and not DirExists(Top + '\data') then exit;  { never empty a folder that is not ours }
  Keep := UninstallSilent or not DirExists(Top + '\data') or
    (MsgBox('Keep your projects, imported media and settings?' + #13#10#13#10 + 'They are in ' + Top + '\data. With No they are deleted for good.', mbConfirmation, MB_YESNO or MB_DEFBUTTON1) = IDYES);
  if FindFirst(Top + '\*', F) then try
    repeat
      if (F.Name = '.') or (F.Name = '..') or (Keep and (CompareText(F.Name, 'data') = 0)) then continue;
      if F.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then DelTree(Top + '\' + F.Name, True, True, True)
      else DeleteFile(Top + '\' + F.Name);
    until not FindNext(F);
  finally
    FindClose(F);
  end;
  RemoveDir(Top);
end;
