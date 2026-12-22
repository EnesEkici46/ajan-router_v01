using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

[assembly: AssemblyTitle("Ajan Router")]
[assembly: AssemblyProduct("Ajan Router")]
[assembly: AssemblyVersion("0.4.0.0")]

// Panel arayüzü (panel/) yerel bir Node sunucusunda çalışır; bu uygulama onu başlatır ve kendi penceresinde gösterir.
internal static class AjanRouter
{
    private static Process server;

    [STAThread]
    private static int Main(string[] args)
    {
        bool selfTest = args.Length == 1 && args[0] == "--self-test";
        // Ölçekli ekranlarda (ör. %125) pencere ve WebView2 aynı piksel ölçüsünü kullansın.
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        try
        {
            var url = StartServer();
            if (selfTest) return SelfTest(url);
            var app = new Application();
            // Boyut ekranın kullanılabilir alanına (görev çubuğu hariç, ölçekli) sığdırılır; başlık çubuğu hiç taşmaz.
            var area = SystemParameters.WorkArea;
            double width = Math.Min(1400, area.Width * 0.92), height = Math.Min(860, area.Height * 0.92);
            var window = new Window
            {
                Title = "Ajan Router", Width = width, Height = height,
                MinWidth = Math.Min(900, area.Width), MinHeight = Math.Min(560, area.Height),
                Background = new SolidColorBrush(Color.FromRgb(0x18, 0x16, 0x1D)),
                WindowStartupLocation = WindowStartupLocation.Manual,
                Left = area.Left + (area.Width - width) / 2, Top = area.Top + (area.Height - height) / 2
            };
            window.SourceInitialized += delegate { DarkCaption(window); };
            window.Loaded += async delegate { await ShowPanel(window, url); };
            window.Closed += delegate { StopServer(); };
            return app.Run(window);
        }
        catch (Exception error)
        {
            StopServer();
            if (selfTest) { Console.Error.WriteLine(error.Message); return 1; }
            MessageBox.Show("Ajan Router başlatılamadı.\n\n" + error.Message, "Ajan Router");
            return 1;
        }
    }

    private static string StartServer()
    {
        var home = AppDomain.CurrentDomain.BaseDirectory;
        var script = Path.Combine(home, "panel", "start.mjs");
        if (!File.Exists(script)) throw new FileNotFoundException("Panel dosyaları bulunamadı: " + script);
        var options = new ProcessStartInfo(FindNode(), "\"" + script + "\" --app")
        {
            WorkingDirectory = home, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        server = Process.Start(options);
        var errors = server.StandardError.ReadToEndAsync();
        var line = server.StandardOutput.ReadLineAsync();
        if (!line.Wait(20000)) throw new TimeoutException("Panel sunucusu 20 saniyede açılmadı.");
        if (line.Result == null || !line.Result.StartsWith("Panel: http://127.0.0.1:"))
        {
            server.WaitForExit(3000);
            throw new InvalidOperationException("Panel sunucusu açılamadı.\n" + (errors.IsCompleted ? errors.Result.Trim() : ""));
        }
        server.StandardOutput.ReadToEndAsync(); // boru dolmasın
        return line.Result.Substring("Panel: ".Length).Trim();
    }

    private static async Task ShowPanel(Window window, string url)
    {
        var view = new WebView2 { DefaultBackgroundColor = System.Drawing.Color.FromArgb(0x18, 0x16, 0x1D) };
        window.Content = view;
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AjanRouter", "WebView2");
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, data);
            await view.EnsureCoreWebView2Async(environment);
        }
        catch (Exception error)
        {
            MessageBox.Show(window, "Pencere içeriği açılamadı (WebView2).\n\n" + error.Message, "Ajan Router");
            window.Close();
            return;
        }
        var origin = url.Substring(0, url.IndexOf('/', "http://".Length) + 1);
        var core = view.CoreWebView2;
        // Yalnız kendi panelimiz açılır; başka adrese gitme ve yeni pencere engellenir.
        core.NavigationStarting += (sender, args) => { if (!args.Uri.StartsWith(origin)) args.Cancel = true; };
        core.NewWindowRequested += (sender, args) => { args.Handled = true; };
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.DocumentTitleChanged += delegate { window.Title = core.DocumentTitle; };
        core.Navigate(url);
    }

    private static int SelfTest(string url)
    {
        try
        {
            var request = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url.Split('#')[0]);
            request.Proxy = null;
            using (var response = (System.Net.HttpWebResponse)request.GetResponse())
            {
                var ok = response.StatusCode == System.Net.HttpStatusCode.OK && typeof(CoreWebView2Environment).Assembly != null
                    && File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "WebView2Loader.dll"));
                Console.WriteLine(ok ? "SELF-TEST TAMAM" : "SELF-TEST HATA");
                return ok ? 0 : 1;
            }
        }
        finally { StopServer(); }
    }

    private static void StopServer()
    {
        if (server == null) return;
        try
        {
            // Önce sunucuya kapanmasını söyle (terminallerini kendisi kapatır), sonra gerekirse ağacı kapat.
            server.StandardInput.Close();
            if (!server.WaitForExit(3000))
            {
                var stop = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "taskkill.exe"),
                    "/PID " + server.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true };
                using (var killer = Process.Start(stop)) killer.WaitForExit(5000);
            }
        }
        catch (InvalidOperationException) { }
        catch (Win32Exception) { }
        server = null;
    }

    private static string FindNode()
    {
        var standard = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        if (File.Exists(standard)) return standard;
        foreach (var part in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            var directory = part.Trim().Trim('"');
            if (!Path.IsPathRooted(directory)) continue;
            var path = Path.Combine(directory, "node.exe");
            if (File.Exists(path)) return path;
        }
        throw new FileNotFoundException("Node.js bulunamadı. Node.js kurulu olmalı.");
    }

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private static void DarkCaption(Window window)
    {
        if (SystemParameters.HighContrast) return;
        var handle = new WindowInteropHelper(window).Handle;
        int dark = 1, caption = 0x001D1618, text = 0x00EFF1ED;
        DwmSetWindowAttribute(handle, 20, ref dark, sizeof(int));
        DwmSetWindowAttribute(handle, 35, ref caption, sizeof(int));
        DwmSetWindowAttribute(handle, 36, ref text, sizeof(int));
    }
}
