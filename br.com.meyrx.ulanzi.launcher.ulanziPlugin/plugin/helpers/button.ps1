# Monta a imagem do botão (PNG 196x196) e escreve um JSON na saída:
#   { "mime": "image/png"|"image/jpeg", "normal": "<base64>", "running": "<base64>" }
# -Mode icon  : pega o ícone do Windows de -Source (exe, atalho, pasta, arquivo ou
#               shell:AppsFolder\<AppID> de app da Microsoft Store) e centraliza.
# -Mode cover : -Source é uma imagem (capa de jogo da Steam), preenche o botão todo.
# "running" é a mesma imagem com uma borda verde (programa aberto).
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [ValidateSet('icon', 'cover')][string]$Mode = 'icon',
  [string]$Title = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

if (-not ('LauncherButton' -as [type])) {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;

public static class LauncherButton {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { void GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx; public int cy; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

  const int S = 196;

  // Ícone em alta resolução, com transparência (o mesmo que o Explorer mostra)
  public static Bitmap ShellIcon(string target, int size) {
    IShellItemImageFactory f;
    SHCreateItemFromParsingName(target, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
    IntPtr hbm;
    f.GetImage(new SIZE { cx = size, cy = size }, 0x4 /* SIIGBF_ICONONLY */, out hbm);
    try {
      using (var src = Image.FromHbitmap(hbm)) {
        var tmp = (Bitmap)src;
        var data = tmp.LockBits(new Rectangle(0, 0, tmp.Width, tmp.Height), ImageLockMode.ReadOnly, tmp.PixelFormat);
        try {
          using (var wrap = new Bitmap(data.Width, data.Height, data.Stride, PixelFormat.Format32bppArgb, data.Scan0))
            return new Bitmap(wrap);
        } finally { tmp.UnlockBits(data); }
      }
    } finally { DeleteObject(hbm); }
  }

  static Graphics G(Bitmap b) {
    var g = Graphics.FromImage(b);
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
    g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
    return g;
  }

  static void DrawTitle(Graphics g, string title, bool overlay) {
    if (string.IsNullOrEmpty(title)) return;
    float size = 26;
    Font font = new Font("Arial", size, FontStyle.Bold, GraphicsUnit.Pixel);
    while (size > 13 && g.MeasureString(title, font).Width > S - 14) {
      font.Dispose(); size -= 1;
      font = new Font("Arial", size, FontStyle.Bold, GraphicsUnit.Pixel);
    }
    string t = title;
    while (t.Length > 1 && g.MeasureString(t + "…", font).Width > S - 14 && g.MeasureString(t, font).Width > S - 14) t = t.Substring(0, t.Length - 1);
    if (t != title) t = t.TrimEnd() + "…";
    if (overlay) {
      using (var br = new LinearGradientBrush(new Rectangle(0, 120, S, 76), Color.FromArgb(0, 0, 0, 0), Color.FromArgb(230, 0, 0, 0), 90f))
        g.FillRectangle(br, 0, 120, S, 76);
    }
    var fmt = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
    using (var white = new SolidBrush(Color.White))
      g.DrawString(t, font, white, new RectangleF(0, 150, S, 40), fmt);
    font.Dispose();
  }

  static Bitmap Base(string source, string mode, string title) {
    var b = new Bitmap(S, S, PixelFormat.Format32bppArgb);
    using (var g = G(b)) {
      g.Clear(Color.FromArgb(255, 21, 23, 29));
      if (mode == "cover") {
        using (var img = Image.FromFile(source)) {
          // preenche o quadrado cortando as sobras (capa em pé: guarda a parte de cima)
          float s = Math.Max((float)S / img.Width, (float)S / img.Height);
          float w = img.Width * s, h = img.Height * s;
          float y = h > S ? -(h - S) * 0.08f : (S - h) / 2;
          g.DrawImage(img, (S - w) / 2, y, w, h);
        }
        DrawTitle(g, title, true);
      } else {
        using (var ic = ShellIcon(source, 256)) {
          int box = string.IsNullOrEmpty(title) ? 150 : 124;
          int top = string.IsNullOrEmpty(title) ? (S - box) / 2 : 16;
          g.DrawImage(ic, (S - box) / 2, top, box, box);
        }
        DrawTitle(g, title, false);
      }
    }
    return b;
  }

  // ícone: PNG (pequeno e nítido); capa de jogo: JPEG (foto em PNG fica com 100+ KB)
  static string Enc(Bitmap b, bool jpeg) {
    using (var ms = new MemoryStream()) {
      if (!jpeg) b.Save(ms, ImageFormat.Png);
      else {
        var codec = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg");
        var ps = new EncoderParameters(1);
        ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 88L);
        b.Save(ms, codec, ps);
      }
      return Convert.ToBase64String(ms.ToArray());
    }
  }

  public static string Json(string source, string mode, string title) {
    bool jpeg = mode == "cover";
    string mime = jpeg ? "image/jpeg" : "image/png";
    using (var normal = Base(source, mode, title)) {
      string n = Enc(normal, jpeg);
      using (var run = new Bitmap(normal))
      using (var g = G(run))
      using (var pen = new Pen(Color.FromArgb(255, 61, 220, 132), 10)) {
        g.DrawRectangle(pen, 5, 5, S - 10, S - 10);
        using (var dot = new SolidBrush(Color.FromArgb(255, 61, 220, 132))) g.FillEllipse(dot, S - 38, 12, 24, 24);
        using (var rim = new Pen(Color.FromArgb(255, 21, 23, 29), 3)) g.DrawEllipse(rim, S - 38, 12, 24, 24);
        return "{\"mime\":\"" + mime + "\",\"normal\":\"" + n + "\",\"running\":\"" + Enc(run, jpeg) + "\"}";
      }
    }
  }
}
'@
}

[Console]::Out.Write([LauncherButton]::Json($Source, $Mode, $Title))
