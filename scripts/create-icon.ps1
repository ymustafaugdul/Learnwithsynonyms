Add-Type -AssemblyName System.Drawing

$source = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;

public static class LexicalIconBuilder
{
    private static GraphicsPath RoundedRectangle(float x, float y, float width, float height, float radius)
    {
        var path = new GraphicsPath();
        float diameter = radius * 2;
        path.AddArc(x, y, diameter, diameter, 180, 90);
        path.AddArc(x + width - diameter, y, diameter, diameter, 270, 90);
        path.AddArc(x + width - diameter, y + height - diameter, diameter, diameter, 0, 90);
        path.AddArc(x, y + height - diameter, diameter, diameter, 90, 90);
        path.CloseFigure();
        return path;
    }

    private static Bitmap Render(int size)
    {
        var bitmap = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(bitmap))
        {
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
            graphics.ScaleTransform(size / 256f, size / 256f);

            using (var tile = RoundedRectangle(12, 12, 232, 232, 53))
            using (var fill = new LinearGradientBrush(
                new PointF(30, 18),
                new PointF(225, 244),
                Color.FromArgb(255, 5, 78, 191),
                Color.FromArgb(255, 18, 170, 243)))
            using (var border = new Pen(Color.FromArgb(145, 255, 255, 255), 3))
            {
                graphics.FillPath(fill, tile);
                graphics.DrawPath(border, tile);
            }

            using (var gloss = RoundedRectangle(27, 25, 202, 94, 38))
            using (var highlight = new LinearGradientBrush(
                new PointF(0, 22),
                new PointF(0, 122),
                Color.FromArgb(75, 255, 255, 255),
                Color.FromArgb(0, 255, 255, 255)))
            {
                graphics.FillPath(highlight, gloss);
            }

            PointF[] route = {
                new PointF(62, 55),
                new PointF(62, 200),
                new PointF(196, 200),
                new PointF(196, 63),
                new PointF(98, 63),
                new PointF(98, 163),
                new PointF(157, 163),
                new PointF(157, 101),
                new PointF(127, 101),
                new PointF(127, 129)
            };

            using (var glow = new Pen(Color.FromArgb(38, 0, 25, 80), 23))
            using (var line = new Pen(Color.FromArgb(250, 255, 255, 255), 14))
            {
                glow.StartCap = glow.EndCap = LineCap.Round;
                glow.LineJoin = LineJoin.Round;
                line.StartCap = line.EndCap = LineCap.Round;
                line.LineJoin = LineJoin.Round;
                graphics.DrawLines(glow, route);
                graphics.DrawLines(line, route);
            }

            using (var entry = new SolidBrush(Color.FromArgb(255, 224, 247, 255)))
            {
                graphics.FillEllipse(entry, 56, 49, 12, 12);
            }

            using (var destinationGlow = new SolidBrush(Color.FromArgb(58, 0, 46, 37)))
            using (var destination = new SolidBrush(Color.FromArgb(255, 80, 238, 130)))
            using (var destinationBorder = new Pen(Color.White, 3))
            {
                graphics.FillEllipse(destinationGlow, 112, 114, 31, 31);
                graphics.FillEllipse(destination, 115, 117, 25, 25);
                graphics.DrawEllipse(destinationBorder, 115, 117, 25, 25);
            }
        }
        return bitmap;
    }

    public static void Create(string outputDirectory)
    {
        Directory.CreateDirectory(outputDirectory);
        int[] sizes = { 16, 20, 24, 32, 40, 48, 64, 128, 256 };
        var images = new List<byte[]>();

        foreach (int size in sizes)
        {
            using (var bitmap = Render(size))
            using (var buffer = new MemoryStream())
            {
                bitmap.Save(buffer, ImageFormat.Png);
                images.Add(buffer.ToArray());
                if (size == 256)
                {
                    bitmap.Save(Path.Combine(outputDirectory, "icon.png"), ImageFormat.Png);
                }
            }
        }

        using (var stream = File.Create(Path.Combine(outputDirectory, "icon.ico")))
        using (var writer = new BinaryWriter(stream))
        {
            writer.Write((ushort)0);
            writer.Write((ushort)1);
            writer.Write((ushort)sizes.Length);

            int offset = 6 + (16 * sizes.Length);
            for (int index = 0; index < sizes.Length; index++)
            {
                int size = sizes[index];
                writer.Write((byte)(size == 256 ? 0 : size));
                writer.Write((byte)(size == 256 ? 0 : size));
                writer.Write((byte)0);
                writer.Write((byte)0);
                writer.Write((ushort)1);
                writer.Write((ushort)32);
                writer.Write((uint)images[index].Length);
                writer.Write((uint)offset);
                offset += images[index].Length;
            }

            foreach (byte[] image in images)
            {
                writer.Write(image);
            }
        }
    }
}
'@

Add-Type -TypeDefinition $source -ReferencedAssemblies System.Drawing
$outputDirectory = Join-Path $PSScriptRoot '..\build'
[LexicalIconBuilder]::Create($outputDirectory)
Write-Output "Generated build/icon.png and build/icon.ico"
