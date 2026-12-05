# Shows one Windows notification for Ryder Control Center. Run by notify.js.
#   toast.ps1 <base64 of a JSON object: title, body, folder, tag, session>
# Text arrives base64-encoded so that nothing in it is ever parsed as a command.
param([string]$Data)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$j = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Data)) | ConvertFrom-Json

# No notification when you are already looking at this session: the window in front
# (the app, or a terminal tab) carries the session's title.
if ($j.session -and $j.session.Length -ge 4) {
  Add-Type -Namespace Rcc -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
'@
  $text = New-Object Text.StringBuilder 512
  [void][Rcc.Win]::GetWindowText([Rcc.Win]::GetForegroundWindow(), $text, 512)
  if ($text.ToString().Contains($j.session)) { exit 0 }
}

[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
function Esc($s) { [Security.SecurityElement]::Escape([string]$s) }
# Clicking the notification opens ryder-cc:, which brings the app window to the front.
$xml = "<toast activationType='protocol' launch='ryder-cc:open'><visual><binding template='ToastGeneric'>" +
  "<text>$(Esc $j.title)</text><text>$(Esc $j.body)</text><text placement='attribution'>$(Esc $j.folder)</text>" +
  "</binding></visual></toast>"
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml($xml)
$toast = New-Object Windows.UI.Notifications.ToastNotification $doc
$toast.Group = 'sessions'
if ($j.tag) { $toast.Tag = [string]$j.tag } # a newer notification for the same session replaces the older one
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('RyderControlCenter').Show($toast)
