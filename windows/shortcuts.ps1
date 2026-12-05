# Creates or removes the Start Menu and Desktop shortcuts for Ryder Control Center.
# Run by `app.sh install` and `app.sh uninstall`.
#
# The app window is a Chrome window in app mode, and Windows files such a window under an
# app id that Chrome derives from the address ("Chrome.localhost_/"). The shortcuts are
# given that same id. Without it Windows only sees "a Chrome window", so pinning it to the
# taskbar pins Chrome with Chrome's icon. With it, the window and the shortcut are one app:
# the pin shows this app's icon and starts it through app.sh.
param([string]$Action = 'install', [string]$Distro, [string]$AppSh, [string]$Icon, [string]$AppId = 'Chrome.localhost_/')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$name = 'Ryder Control Center'
$store = Join-Path $env:LOCALAPPDATA 'RyderControlCenter'
$links = 'Programs', 'Desktop' | ForEach-Object { Join-Path ([Environment]::GetFolderPath($_)) "$name.lnk" }

if ($Action -eq 'uninstall') {
  $links | ForEach-Object { Remove-Item -LiteralPath $_ -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath (Join-Path $store 'icon.ico') -ErrorAction SilentlyContinue
  exit 0
}

Add-Type @'
using System; using System.Runtime.InteropServices;
public class RccShortcut {
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(16)] public IntPtr p2; }
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
  [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPersistFile {
    void GetClassID(out Guid id); [PreserveSig] int IsDirty();
    void Load([MarshalAs(UnmanagedType.LPWStr)] string file, uint mode);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string file, bool remember);
    void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string file);
    void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string file);
  }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    void GetCount(out uint c); void GetAt(uint i, out PROPERTYKEY k);
    void GetValue(ref PROPERTYKEY k, out PROPVARIANT v); void SetValue(ref PROPERTYKEY k, ref PROPVARIANT v); void Commit();
  }
  static PROPERTYKEY AppIdKey = new PROPERTYKEY { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
  // Write the app id (System.AppUserModel.ID) into a shortcut file.
  public static void SetAppId(string file, string id) {
    var link = new ShellLink();
    ((IPersistFile)link).Load(file, 2);
    var value = new PROPVARIANT { vt = 31, p = Marshal.StringToCoTaskMemUni(id) };
    try { var props = (IPropertyStore)link; props.SetValue(ref AppIdKey, ref value); props.Commit(); }
    finally { Marshal.FreeCoTaskMem(value.p); }
    ((IPersistFile)link).Save(file, true);
  }
  public static string GetAppId(string file) {
    var link = new ShellLink();
    ((IPersistFile)link).Load(file, 0);
    PROPVARIANT value;
    ((IPropertyStore)link).GetValue(ref AppIdKey, out value);
    return value.vt == 31 ? Marshal.PtrToStringUni(value.p) : null;
  }
}
'@

New-Item -ItemType Directory -Force -Path $store | Out-Null
Copy-Item -LiteralPath $Icon -Destination (Join-Path $store 'icon.ico') -Force
$shell = New-Object -ComObject WScript.Shell
foreach ($file in $links) {
  $link = $shell.CreateShortcut($file)
  $link.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $link.Arguments = "--headless wsl.exe -d $Distro -e /bin/bash `"$AppSh`""
  $link.IconLocation = (Join-Path $store 'icon.ico') + ',0'
  $link.Description = 'Claude Code sessions, usage and files'
  $link.WindowStyle = 7
  $link.Save()
  [RccShortcut]::SetAppId($file, $AppId)
  Write-Output "$file  (app id: $([RccShortcut]::GetAppId($file)))"
}
