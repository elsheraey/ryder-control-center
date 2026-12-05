# Brings the Ryder Control Center window to the front, or starts the app if it is not open.
# Registered as the handler for ryder-cc: links, which notifications open when clicked.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public class RccFocus {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static bool Raise(string ending) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var s = new StringBuilder(512); GetWindowText(h, s, 512);
      if (s.ToString().EndsWith(ending)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9); // restore a minimised window
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); // a tap of Alt lets Windows hand over the foreground
    SetForegroundWindow(found);
    return true;
  }
}
'@
if (-not [RccFocus]::Raise('Ryder Control Center')) {
  $link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Ryder Control Center.lnk'
  if (Test-Path -LiteralPath $link) { Start-Process -FilePath $link }
}
