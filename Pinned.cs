// Windows .NET Framework 4.x | csc /target:winexe /optimize+ /codepage:65001
// References: System.Xaml.dll, WindowsBase.dll, PresentationCore.dll, PresentationFramework.dll.
using System;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal static class Pinned
{
    private const string Title = "跑打统计 · 赛后录像";
    private static readonly string[] Labels = { "当前枪次", "疑似跑打", "临界", "低速或近静止", "空中", "待确认" };
    private static readonly string[] Notes = { "全部判断", "高于参考线", "建议回看", "参考线以内", "离地开枪", "未作判断" };
    private static readonly string[] Colors = { "#eff7ff", "#ff997f", "#f8ce76", "#b5ec82", "#b2abff", "#a6b4bf" };

    // Read once. Only the six validated numbers are used to build the display.
    private static int[] ReadSnapshot(string file)
    {
        if (!String.Equals(Path.GetExtension(file), ".txt", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("请传入首发统计的 .txt 文件。");
        string line;
        using (var stream = File.OpenRead(file))
        {
            if (stream.Length > 256) throw new InvalidDataException("统计文件格式不符。");
            using (var reader = new StreamReader(stream, new UTF8Encoding(false, true)))
                line = reader.ReadToEnd().Trim();
        }
        string[] fields = line.Split(',');
        int[] counts = new int[6];
        if (fields.Length != counts.Length) throw new InvalidDataException("请提供六个用英文逗号分隔的整数。");
        long sum = 0;
        for (int i = 0; i < counts.Length; i++)
        {
            if (!Int32.TryParse(fields[i].Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out counts[i]))
                throw new InvalidDataException("统计值须为非负整数。");
            if (i > 0) sum += counts[i];
        }
        if (sum != counts[0]) throw new InvalidDataException("分类枪次与总数不一致，请重新生成报告。");
        return counts;
    }

    private static Border CreatePanel(int[] counts)
    {
        var cells = new StringBuilder();
        for (int i = 0; i < counts.Length; i++)
        {
            string note = Notes[i];
            if (i > 0 && counts[0] > 0)
                note = Math.Floor(100.0 * counts[i] / counts[0] + 0.5).ToString(CultureInfo.InvariantCulture) + "% · " + note;
            cells.AppendFormat(CultureInfo.InvariantCulture, @"
              <Border BorderThickness='{0}' BorderBrush='#344254'>
                <Border BorderThickness='1' CornerRadius='8' BorderBrush='{1}' Background='{2}' Margin='3,0' Padding='11,0'>
                  <StackPanel VerticalAlignment='Center'>
                    <TextBlock FontSize='13' Foreground='#c6d2df' Text='{3}'/>
                    <Viewbox Height='39' Stretch='Uniform' StretchDirection='DownOnly' HorizontalAlignment='Left'>
                      <TextBlock FontSize='32' FontWeight='Bold' FontFamily='Consolas' Foreground='{4}' Text='{5}'/>
                    </Viewbox>
                    <TextBlock Name='Note{6}' FontSize='12' Foreground='#99aabd' Text='{7}'/>
                  </StackPanel>
                </Border>
              </Border>",
                i > 1 ? "1,0,0,0" : "0", i == 0 ? "#b8c9d9" : "Transparent",
                i == 0 ? "#232b36" : "Transparent", Labels[i], Colors[i], counts[i], i, note);
        }
        return (Border)XamlReader.Parse(@"
          <Border xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation'
                  Width='800' Height='104' Background='#161e29' CornerRadius='13'
                  BorderBrush='#374353' BorderThickness='1' TextElement.FontFamily='Microsoft YaHei UI'
                  ToolTip='来自离线录像，数据不会实时更新。左键拖动，右键退出，也可在此窗口按 Esc。'
                  ToolTipService.InitialShowDelay='800'>
            <Grid>
              <UniformGrid Rows='1' Columns='6' Margin='5,6'>" + cells + @"</UniformGrid>
              <Button Name='Dismiss' Visibility='Hidden' ToolTip='关闭小窗' Cursor='Hand'
                      VerticalAlignment='Top' HorizontalAlignment='Right' Margin='0,5,6,0' Width='25' Height='25'>
                <Button.Template>
                  <ControlTemplate TargetType='Button'>
                    <Border Background='#344254' CornerRadius='7'>
                      <Path Data='M 0 0 L 9 9 M 0 9 L 9 0' Stroke='#eff7ff' StrokeThickness='1.6'
                            HorizontalAlignment='Center' VerticalAlignment='Center'/>
                    </Border>
                  </ControlTemplate>
                </Button.Template>
              </Button>
            </Grid>
          </Border>");
    }

    private static Window CreateWindow(Border panel)
    {
        Rect area = SystemParameters.WorkArea;
        double right = Math.Min(100, area.Width * .15);
        double top = Math.Min(60, area.Height * .15);
        double scale = Math.Min(1, Math.Min((area.Width - right - 12) / panel.Width, (area.Height - top - 12) / panel.Height));
        var window = new Window {
            Title = Title, WindowStyle = WindowStyle.None, ResizeMode = ResizeMode.NoResize,
            AllowsTransparency = true, Background = Brushes.Transparent, Topmost = true, ShowActivated = false,
            Width = panel.Width * scale, Height = panel.Height * scale,
            Left = area.Right - right - panel.Width * scale, Top = area.Top + top,
            Content = new Viewbox { Child = panel }
        };
        var close = (Button)panel.FindName("Dismiss");
        var note = (TextBlock)panel.FindName("Note0");
        window.MouseEnter += delegate { close.Visibility = Visibility.Visible; note.Text = "拖动 · 右键退出"; };
        window.MouseLeave += delegate { close.Visibility = Visibility.Hidden; note.Text = Notes[0]; };
        close.Click += delegate { window.Close(); };
        window.MouseLeftButtonDown += delegate {
            try { window.DragMove(); } catch (InvalidOperationException) { /* Button already released. */ }
        };
        window.MouseRightButtonDown += delegate { window.Close(); };
        window.PreviewKeyDown += delegate(object sender, KeyEventArgs e) { if (e.Key == Key.Escape) window.Close(); };
        return window;
    }

    // Developer-only test. No window is shown and no input is collected.
    private static void RenderPreview(Border panel)
    {
        var size = new Size(panel.Width, panel.Height);
        panel.Measure(size);
        panel.Arrange(new Rect(size));
        panel.UpdateLayout();
        var bmp = new RenderTargetBitmap(800, 104, 96, 96, PixelFormats.Pbgra32);
        bmp.Render(panel);
        var png = new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(bmp));
        using (var stream = File.Open("native-csharp-check.png", FileMode.CreateNew, FileAccess.Write))
            png.Save(stream);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool preview = args.Length > 0 && args[0] == "--check-only";
        try
        {
            string file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "组件", "首发统计.txt");
            int offset = preview ? 1 : 0;
            if (args.Length > offset + 1) throw new InvalidDataException("一次只能打开一份统计文件。");
            if (args.Length > offset) file = Path.GetFullPath(args[offset]);
            var panel = CreatePanel(ReadSnapshot(file));
            if (preview)
            {
                RenderPreview(panel);
                var test = CreateWindow(panel);
                bool ok = test.Topmost && !test.ShowActivated && !test.IsVisible;
                test.Close();
                return ok ? 0 : 2;
            }
            return new Application().Run(CreateWindow(panel));
        }
        catch (Exception ex)
        {
            string reason = ex is FileNotFoundException || ex is DirectoryNotFoundException
                ? "未找到首发统计。请保留同目录的“组件”文件夹，或拖入一份统计文本文件。" : ex.Message;
            if (preview) Console.Error.WriteLine(reason);
            else MessageBox.Show(reason, Title, MessageBoxButton.OK, MessageBoxImage.Warning);
            return 1;
        }
    }
}
