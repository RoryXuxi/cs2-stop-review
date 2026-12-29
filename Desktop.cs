// Windows x64, .NET Framework 4.8, WebView2. Build with build.ps1.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("CS2 急停复盘")]
[assembly: AssemblyProduct("CS2 急停复盘")]
[assembly: AssemblyVersion("2.2.0.0")]

internal static class Desktop
{
    internal const string Title = "CS2 急停复盘";
    internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    internal static readonly string Lib = Path.Combine(Root, "组件");

    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e)
        {
            string name = new AssemblyName(e.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            using (var embedded = Assembly.GetExecutingAssembly().GetManifestResourceStream(name + ".dll")) {
                if (embedded == null) return null;
                using (var reader = new BinaryReader(embedded))
                    return Assembly.Load(reader.ReadBytes(checked((int)embedded.Length)));
            }
        };
        try { return Run(args); }
        catch (Exception ex) { StartupError(ex); return 1; }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static int Run(string[] args)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(Lib);
        Application.Run(new ReviewWindow(args));
        return 0;
    }

    internal static void StartupError(Exception ex)
    {
        MessageBox.Show("无法打开复盘窗口。请完整解压软件，保留「组件」文件夹，并确认已安装 Microsoft Edge WebView2 运行时。\n\n" + ex.Message,
            Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}

[DataContract]
internal sealed class ActionRequest
{
    [DataMember] public string type { get; set; }
    [DataMember] public string code { get; set; }
    [DataMember] public int? index { get; set; }
    [DataMember] public string counts { get; set; }
    [DataMember] public string csv { get; set; }
    [DataMember] public string png { get; set; }
    [DataMember] public string webm { get; set; }
}

[DataContract]
internal sealed class DownloadReply
{
    [DataMember] public string file { get; set; }
    [DataMember] public bool? retry { get; set; }
    [DataMember] public string message { get; set; }
    [DataMember] public string error { get; set; }
}

[DataContract]
internal sealed class Reply
{
    [DataMember] public string type { get; set; }
    [DataMember(EmitDefaultValue=false)] public string name;
    [DataMember(EmitDefaultValue=false)] public string message;
}

internal sealed class ReviewWindow : Form
{
    // WebView2 virtual host mapping is in-process. No HTTP server or listening port.
    private const string Origin = "https://review.localhost/";
    private const string Entry = Origin + "index.html";
    private readonly WebView2 web = new WebView2();
    private readonly string[] args;
    private bool ready, closing;
    private Process worker;
    private string current;
    private int generation;
    private readonly System.Collections.Generic.List<string> snapshots = new System.Collections.Generic.List<string>();

    internal ReviewWindow(string[] arguments)
    {
        args = arguments;
        Text = Desktop.Title;
        BackColor = Color.FromArgb(13, 18, 25);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.CenterScreen;
        Rectangle area = Screen.PrimaryScreen.WorkingArea;
        float dpi;
        using (var g = Graphics.FromHwnd(IntPtr.Zero)) dpi = Math.Max(1f, g.DpiX / 96f);
        int maxWidth = Math.Max(480, area.Width - (int)(40 * dpi));
        int maxHeight = Math.Max(360, area.Height - (int)(62 * dpi));
        ClientSize = new Size(Math.Min((int)(1330 * dpi), maxWidth), Math.Min((int)(860 * dpi), maxHeight));
        MinimumSize = new Size(Math.Min((int)(920 * dpi), Width), Math.Min((int)(640 * dpi), Height));
        web.DefaultBackgroundColor = BackColor;
        web.Dock = DockStyle.Fill;
        Controls.Add(web);
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try {
            string ui = Path.Combine(Desktop.Lib, "ui");
            if (!File.Exists(Path.Combine(ui, "index.html"))) throw new IOException("缺少本地界面组件。");
            string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                       "CS2StopReview", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            if (closing) return;
            await web.EnsureCoreWebView2Async(env);
            if (closing) return;
            var core = web.CoreWebView2;
            var settings = core.Settings;
            settings.AreHostObjectsAllowed = false;
            settings.IsWebMessageEnabled = true;
            settings.AreDevToolsEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsPasswordAutosaveEnabled = false;
            settings.IsGeneralAutofillEnabled = false;
            settings.IsZoomControlEnabled = false;
            core.SetVirtualHostNameToFolderMapping("review.localhost", ui, CoreWebView2HostResourceAccessKind.Deny);
            core.NewWindowRequested += (s, a) => a.Handled = true;
            core.PermissionRequested += (s, a) => a.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (s, a) => a.Cancel = true;
            core.FrameNavigationStarting += (s, a) => a.Cancel = true;
            core.NavigationStarting += (s, a) => a.Cancel = a.Uri != Entry;
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs a)
            {
                string u = a.Request.Uri;
                if (!u.StartsWith(Origin, StringComparison.Ordinal) && !u.StartsWith("blob:" + Origin, StringComparison.Ordinal)
                    && !u.StartsWith("data:", StringComparison.Ordinal))
                    a.Response = env.CreateWebResourceResponse(null, 403, "Forbidden", "");
            };
            core.WebMessageReceived += OnMessage;
            core.Navigate(Entry);
        }
        catch (Exception ex) {
            if (!closing) { Desktop.StartupError(ex); Close(); }
        }
    }

    private void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (closing || e.Source != Entry || web.CoreWebView2.Source != Entry) return;
        try {
            string json = e.WebMessageAsJson;
            if (json.Length > 16 * 1024 * 1024) throw new InvalidDataException();
            ActionRequest action;
            using (var stream = new MemoryStream(Encoding.UTF8.GetBytes(json)))
                action = (ActionRequest)new DataContractJsonSerializer(typeof(ActionRequest)).ReadObject(stream);
            if (action == null || action.type == null) return;
            // Display Windows file dialogs outside the WebView2 callback's stack.
            BeginInvoke(new Action(delegate { HandleAction(action); }));
        }
        catch (Exception) { Send("notice", "无法读取这项操作。"); }
    }

    private void HandleAction(ActionRequest action)
    {
        if (closing || web.CoreWebView2.Source != Entry) return;
        try {
            switch (action.type) {
                case "ready":
                    if (ready) break;
                    ready = true;
                    if (args.Length == 2 && args[0] == "--retry" && args[1].Length <= 512)
                        Send("retryPrefill", args[1]);
                    else if (args.Length == 1 && args[0].Length <= 512 &&
                        (args[0].StartsWith("CSGO-") || args[0].StartsWith("steam://rungame/730/") ||
                         args[0].StartsWith("http://replay") || args[0].StartsWith("https://replay")))
                        Send("sharePrefill", args[0]);
                    else if (args.Length == 1) Analyze(args[0]);
                    else if (args.Length > 1) Send("notice", "请一次选择一份 CS2 录像。");
                    break;
                case "download": FetchMatch(action.code, false); break;
                case "retryMatch": FetchMatch(action.code, true); break;
                case "competitiveHistory": OpenHistory(false); break;
                case "premierHistory": OpenHistory(true); break;
                case "cancelDownload": CancelDownload(); break;
                case "pick":
                    using (var dlg = new OpenFileDialog()) {
                        dlg.Filter = "CS2 录像 (*.dem)|*.dem";
                        dlg.Title = "选择一份完整的 CS2 录像";
                        dlg.RestoreDirectory = true;
                        dlg.CheckFileExists = true;
                        dlg.Multiselect = false;
                        if (current != null) dlg.InitialDirectory = Path.GetDirectoryName(current);
                        else {
                            foreach (var disk in DriveInfo.GetDrives()) {
                                if (disk.DriveType != DriveType.Fixed || !disk.IsReady) continue;
                                string cache = Path.Combine(disk.RootDirectory.FullName, "5EDemocache");
                                if (Directory.Exists(cache)) { dlg.InitialDirectory = cache; break; }
                            }
                        }
                        if (dlg.ShowDialog(this) == DialogResult.OK) Analyze(dlg.FileName);
                    }
                    break;
                case "track":
                    if (current == null || !action.index.HasValue || action.index < 0 || action.index > 1023)
                        Send("trackError", "请重新选择一位玩家。");
                    else Parse(current, action.index);
                    break;
                case "cancel": Cancel(); break;
                case "save": SaveCsv(action.csv); break;
                case "png": SaveMedia(action.png, false); break;
                case "webm": SaveMedia(action.webm, true); break;
                case "pin": Pin(action.counts); break;
            }
        }
        catch (Exception) {
            if (action.type == "save") Send("notice", "无法导出 CSV。请检查文件位置与写入权限。");
            else if (action.type == "png") Send("notice", "无法导出图片，请检查 PNG 文件大小（最多 6 MB）、保存位置与写入权限。");
            else if (action.type == "webm") Send("notice", "无法导出片段，请检查 WebM 文件大小（最多 9 MB）、保存位置与写入权限。");
            else if (action.type == "track") Send("trackError", "读取操作失败，请重新选择玩家。");
            else Send("error", "无法打开录像，请重新选择一份已解压的本地 .dem 文件。");
        }
    }

    private void Post(string json)
    {
        if (!closing && web.CoreWebView2 != null && web.CoreWebView2.Source == Entry)
            web.CoreWebView2.PostWebMessageAsJson(json);
    }

    private void Send(string type, string message, string name = null)
    {
        if (closing) return;
        using (var stream = new MemoryStream()) {
            new DataContractJsonSerializer(typeof(Reply)).WriteObject(stream,
                new Reply { type = type, message = message, name = name });
            Post(Encoding.UTF8.GetString(stream.ToArray()));
        }
    }

    private void Analyze(string file)
    {
        string path = Path.GetFullPath(file);
        if (!String.Equals(Path.GetExtension(path), ".dem", StringComparison.OrdinalIgnoreCase)
            || path.StartsWith(@"\\", StringComparison.Ordinal) || !File.Exists(path))
            throw new InvalidDataException();
        Send("loading", null, Path.GetFileName(path));
        Parse(path, null);
    }

    private void Cancel()
    {
        generation++;
        var old = worker; worker = null;
        if (old != null) {
            try { if (!old.HasExited) old.Kill(); } catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
        }
    }

    private static string Quoted(string path)
    {
        if (path.Contains("\"") || path.EndsWith("\\", StringComparison.Ordinal))
            throw new ArgumentException();
        return "\"" + path + "\"";
    }

    private async void Parse(string file, int? index)
    {
        Cancel();
        int ticket = generation;
        bool track = index.HasValue;
        using (var p = new Process()) {
            try {
                var start = new ProcessStartInfo(Path.Combine(Desktop.Lib, "node.exe")) {
                    Arguments = Quoted(Path.Combine(Desktop.Lib, "engine.cjs")) +
                        (track ? " track " : " analyze ") + Quoted(file) +
                        (track ? " " + index.Value.ToString(CultureInfo.InvariantCulture) : ""),
                    WorkingDirectory = Desktop.Lib, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardError = true, RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };
                start.EnvironmentVariables.Remove("NODE_OPTIONS");
                start.EnvironmentVariables.Remove("NODE_PATH");
                p.StartInfo = start;
                p.Start();
                worker = p;
                var stdout = p.StandardOutput.ReadToEndAsync();
                var stderr = p.StandardError.ReadToEndAsync();
                await Task.WhenAll(stdout, stderr);
                await Task.Run(() => p.WaitForExit());
                if (ticket != generation || closing) return;
                string output = stdout.Result.Trim();
                if (output.Length < 2 || output[0] != '{' || output[output.Length - 1] != '}')
                    throw new InvalidDataException();
                // The engine may return a diagnostic JSON object even with a nonzero exit code.
                if (!track && p.ExitCode == 0) current = file;
                Post(output);
            }
            catch (Exception) {
                if (!closing && ticket == generation)
                    Send(track ? "trackError" : "error", track
                        ? "未能解析操作片段，请确认录像完整，或重新选择玩家。"
                        : "未能解析该录像，请检查文件是否已下载完整，并保留软件的「组件」文件夹。");
            }
            finally { if (ticket == generation) worker = null; }
        }
    }

    private Process download;
    private int downloadTicket;
    private static readonly string Cache = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CS2StopReview", "Replays");
    private void CancelDownload()
    {
        ++downloadTicket;
        var old = download;
        download = null;
        if (old != null) {
            try { if (!old.HasExited) old.Kill(); }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
        }
    }

    private void OpenHistory(bool premier)
    {
        // Only fixed Steam history pages can leave the app, never a pasted URI.
        try {
            string url = "https://steamcommunity.com/my/gcpd/730/?tab=" +
                (premier ? "matchhistorypremier" : "matchhistorycompetitivepermap");
            using (Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })) { }
        } catch {
            Send("historyError", "未能打开 Steam 比赛记录，请检查默认浏览器。");
        }
    }

    private async void FetchMatch(string input, bool wait)
    {
        if (download != null) return;
        if (String.IsNullOrWhiteSpace(input) || input.Length > 512) {
            Send("downloadError", "请粘贴有效的官匹分享链接或分享码。");
            return;
        }
        CancelDownload();
        int ticket = downloadTicket;
        string temporary = Path.Combine(Cache, "part-" + Guid.NewGuid().ToString("N"));
        using (var process = new Process()) {
            try {
                Directory.CreateDirectory(temporary);
                var start = new ProcessStartInfo(Path.Combine(Desktop.Lib, "node.exe")) {
                    Arguments = Quoted(Path.Combine(Desktop.Lib, "download.cjs")) + " " +
                        Quoted(Cache) + " " + Quoted(temporary) + (wait ? " wait" : " fetch"),
                    WorkingDirectory = Desktop.Lib, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
                };
                start.EnvironmentVariables.Remove("NODE_OPTIONS");
                start.EnvironmentVariables.Remove("NODE_PATH");
                process.StartInfo = start;
                process.Start();
                download = process;
                var stderr = process.StandardError.ReadToEndAsync();
                process.StandardInput.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(input)));
                process.StandardInput.Close();
                var serializer = new DataContractJsonSerializer(typeof(DownloadReply));
                DownloadReply final = null;
                string line;
                while ((line = await process.StandardOutput.ReadLineAsync()) != null) {
                    if (ticket != downloadTicket || closing) continue;
                    if (line.Length > 8192) throw new InvalidDataException();
                    using (var stream = new MemoryStream(Encoding.UTF8.GetBytes(line))) {
                        var result = (DownloadReply)serializer.ReadObject(stream);
                        if (result.file != null || result.retry.HasValue || result.error != null) final = result;
                        else Send("downloadProgress", result.message);
                    }
                }
                await stderr;
                await Task.Run(() => process.WaitForExit());
                if (ticket != downloadTicket || closing) return;
                if (final == null) throw new InvalidDataException();
                if (final.error != null) Send("downloadError", final.error);
                else if (final.retry.HasValue)
                    Send(final.retry.Value ? "canRetry" : "needHistory", final.message);
                else if (process.ExitCode == 0 && final.file != null) Analyze(final.file);
                else throw new InvalidDataException();
            }
            catch {
                if (ticket == downloadTicket && !closing)
                    Send("downloadError", "下载未完成。请检查目录权限、磁盘空间和组件文件。");
            }
            finally {
                if (ticket == downloadTicket) download = null;
                try { if (!process.HasExited) { process.Kill(); process.WaitForExit(1000); } } catch { }
                // Only the uniquely named staging folder for this attempt is ours.
                try {
                    if (Directory.Exists(temporary) &&
                        (File.GetAttributes(temporary) & FileAttributes.ReparsePoint) == 0) {
                        foreach (string file in Directory.GetFiles(temporary)) TryDelete(file);
                        Directory.Delete(temporary, false);
                    }
                } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
        }
    }

    private void SaveCsv(string text)
    {
        if (String.IsNullOrEmpty(text)) throw new InvalidDataException();
        using (var dlg = new SaveFileDialog()) {
            dlg.Title = "导出当前筛选的复盘记录";
            dlg.Filter = "CSV 文件 (*.csv)|*.csv";
            dlg.DefaultExt = "csv";
            dlg.FileName = "CS2-复盘记录-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".csv";
            dlg.RestoreDirectory = true;
            dlg.OverwritePrompt = true;
            if (dlg.ShowDialog(this) != DialogResult.OK) return;
            if (!String.Equals(Path.GetExtension(dlg.FileName), ".csv", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException();
            File.WriteAllText(dlg.FileName, text.TrimStart('\uFEFF'), new UTF8Encoding(true));
            Send("notice", "已保存 CSV 文件。");
        }
    }

    private void SaveMedia(string encoded, bool video)
    {
        int limit = (video ? 9 : 6) * 1024 * 1024;
        if (String.IsNullOrEmpty(encoded) || encoded.Length > (limit / 3) * 4)
            throw new InvalidDataException();
        byte[] bytes = Convert.FromBase64String(encoded);
        // WebM uses EBML. A canvas PNG starts with a signature and a 13-byte IHDR chunk.
        byte[] header = video
            ? new byte[] { 0x1A, 0x45, 0xDF, 0xA3 }
            : new byte[] { 137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82 };
        if (bytes.Length < 45 || bytes.Length > limit) throw new InvalidDataException();
        for (int i = 0; i < header.Length; i++)
            if (bytes[i] != header[i]) throw new InvalidDataException();
        string ext = video ? "webm" : "png";
        using (var dlg = new SaveFileDialog()) {
            dlg.Title = video ? "导出复盘片段" : "导出复盘图片";
            dlg.Filter = video ? "WebM 视频 (*.webm)|*.webm" : "PNG 图片 (*.png)|*.png";
            dlg.DefaultExt = ext;
            dlg.FileName = (video ? "CS2-片段-" : "CS2-复盘截图-") +
                DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + "." + ext;
            dlg.RestoreDirectory = true;
            dlg.OverwritePrompt = true;
            if (dlg.ShowDialog(this) != DialogResult.OK) return;
            if (!String.Equals(Path.GetExtension(dlg.FileName), "." + ext, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException();
            File.WriteAllBytes(dlg.FileName, bytes);
            Send("notice", video ? "已保存 WebM 片段。" : "已保存 PNG 图片。");
        }
    }

    private async void Pin(string counts)
    {
        string path = null;
        try {
            if (counts == null || !Regex.IsMatch(counts, @"\A[0-9]{1,8}(,[0-9]{1,8}){5}\z"))
                throw new InvalidDataException();
            var parts = counts.Split(',');
            int sum = 0;
            for (int i = 1; i < 6; i++) sum += int.Parse(parts[i], CultureInfo.InvariantCulture);
            if (sum != int.Parse(parts[0], CultureInfo.InvariantCulture)) throw new InvalidDataException();
            path = Path.Combine(Path.GetTempPath(), "CS2StopReview-" + Guid.NewGuid().ToString("N") + ".txt");
            using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                var bytes = Encoding.ASCII.GetBytes(counts);
                stream.Write(bytes, 0, bytes.Length);
            }
            snapshots.Add(path);
            using (var p = Process.Start(new ProcessStartInfo(Path.Combine(Desktop.Root, "置顶跑打统计.exe"), Quoted(path)) {
                WorkingDirectory = Desktop.Root, UseShellExecute = false
            })) {
                // The viewer reads this once. Clean up on exit, even if it stays open for a long time.
                await Task.Run(() => p.WaitForExit());
            }
        }
        catch (Exception) { Send("notice", "无法打开小窗。请检查统计内容和「置顶跑打统计.exe」。"); }
        finally { if (path != null && snapshots.Remove(path)) TryDelete(path); }
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (e.Cancel) return;
        closing = true;
        CancelDownload();
        Cancel();
        foreach (var file in snapshots) TryDelete(file);
        snapshots.Clear();
    }
}
