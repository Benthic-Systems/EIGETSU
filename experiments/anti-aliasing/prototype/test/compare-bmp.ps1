#requires -Version 7.0
<#
.SYNOPSIS
Compares the offline AA harness output against the supersampled reference.

.DESCRIPTION
Loads 24-bit uncompressed BMP files and reports PSNR, mean absolute error,
block SSIM, edge-mask metrics, and a Laplacian sharpness proxy. Edge metrics
come from a Sobel mask built on the reference image, so edge smoothing is
measured separately from flat-area softening.

.PARAMETER Baseline
Native 1080p render, no AA.

.PARAMETER After
The same scene after the prototype AA filter.

.PARAMETER Reference
The 4x supersampled and box-downsampled ground truth.

.PARAMETER OutCsv
Optional path for a machine-readable summary.

.PARAMETER Srgb
Decode the baseline and output images from sRGB to linear before computing
PSNR, MAE and SSIM, matching the prototype harness's sRGB path. The reference
is already linear and is not decoded.
#>
param(
    [string]$Baseline = (Join-Path $PSScriptRoot 'baseline.bmp'),
    [string]$After = (Join-Path $PSScriptRoot 'capture_0000_after.bmp'),
    [string]$Reference = (Join-Path $PSScriptRoot 'reference.bmp'),
    [string]$OutCsv,
    [switch]$Srgb
)

$ErrorActionPreference = 'Stop'

foreach ($path in @($Baseline, $After, $Reference)) {
    if (-not (Test-Path -LiteralPath $path)) {
        Write-Error "Missing image: $path"
        exit 1
    }
}

$source = @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

public sealed class BmpImage
{
    public int Width;
    public int Height;
    public byte[] Rgb; // top-down, 3 bytes per pixel

    public static BmpImage Load(string path)
    {
        byte[] data = File.ReadAllBytes(path);
        if (data.Length < 54 || data[0] != (byte)'B' || data[1] != (byte)'M')
            throw new InvalidDataException("Not a BMP: " + path);

        int offset = BitConverter.ToInt32(data, 10);
        int width = BitConverter.ToInt32(data, 18);
        int height = BitConverter.ToInt32(data, 22);
        int bits = BitConverter.ToInt16(data, 28);
        if (bits != 24)
            throw new InvalidDataException("Only 24-bit BMP is supported: " + path);
        if (height < 0)
            throw new InvalidDataException("Only bottom-up BMP is supported: " + path);

        int stride = ((width * 3) + 3) & ~3;
        var image = new BmpImage { Width = width, Height = height, Rgb = new byte[width * height * 3] };
        for (int y = 0; y < height; y++)
        {
            int sourceRow = offset + (height - 1 - y) * stride;
            int destRow = y * width * 3;
            Buffer.BlockCopy(data, sourceRow, image.Rgb, destRow, width * 3);
        }
        return image;
    }

    public double[] Luma(bool srgb)
    {
        var luma = new double[Width * Height];
        for (int i = 0; i < luma.Length; i++)
        {
            double r = Channel(Rgb[i * 3 + 0], srgb);
            double g = Channel(Rgb[i * 3 + 1], srgb);
            double b = Channel(Rgb[i * 3 + 2], srgb);
            double value = 0.299 * r + 0.587 * g + 0.114 * b;
            // Raw mode keeps the original 8-bit rounding so results stay comparable.
            luma[i] = srgb ? value : Math.Clamp((int)Math.Round(value), 0, 255);
        }
        return luma;
    }

    // Returns the channel on the 0-255 scale, optionally decoded from sRGB.
    public static double Channel(byte value, bool srgb)
    {
        if (!srgb) return value;
        double c = value / 255.0;
        double linear = c <= 0.04045 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        return linear * 255.0;
    }
}

public sealed class MetricRow
{
    public string Name;
    public double Baseline;
    public double After;
    public double Reference;
}

public static class BmpCompare
{
    static double Psnr(double mse)
    {
        if (mse <= 1e-12) return 99.0;
        return 10.0 * Math.Log10((255.0 * 255.0) / mse);
    }

    static double Mae(BmpImage a, BmpImage b, bool[] mask, bool inside, bool srgbA, bool srgbB)
    {
        double sum = 0;
        long count = 0;
        for (int p = 0; p < a.Width * a.Height; p++)
        {
            if (mask != null && (mask[p] != inside)) continue;
            for (int c = 0; c < 3; c++)
            {
                sum += Math.Abs(BmpImage.Channel(a.Rgb[p * 3 + c], srgbA) - BmpImage.Channel(b.Rgb[p * 3 + c], srgbB));
                count++;
            }
        }
        return count == 0 ? 0.0 : sum / count;
    }

    static double Mse(BmpImage a, BmpImage b, bool[] mask, bool inside, bool srgbA, bool srgbB)
    {
        double sum = 0;
        long count = 0;
        for (int p = 0; p < a.Width * a.Height; p++)
        {
            if (mask != null && (mask[p] != inside)) continue;
            for (int c = 0; c < 3; c++)
            {
                double d = BmpImage.Channel(a.Rgb[p * 3 + c], srgbA) - BmpImage.Channel(b.Rgb[p * 3 + c], srgbB);
                sum += d * d;
                count++;
            }
        }
        return count == 0 ? 0.0 : sum / count;
    }

    static double Ssim(BmpImage a, BmpImage b, int block, bool srgbA, bool srgbB)
    {
        double[] la = a.Luma(srgbA);
        double[] lb = b.Luma(srgbB);
        const double c1 = 6.5025;   // (0.01 * 255)^2
        const double c2 = 58.5225;  // (0.03 * 255)^2
        double total = 0.0;
        int blocks = 0;

        for (int by = 0; by + block <= a.Height; by += block)
        {
            for (int bx = 0; bx + block <= a.Width; bx += block)
            {
                double ma = 0, mb = 0;
                for (int y = 0; y < block; y++)
                    for (int x = 0; x < block; x++)
                    {
                        int p = (by + y) * a.Width + bx + x;
                        ma += la[p];
                        mb += lb[p];
                    }
                int n = block * block;
                ma /= n; mb /= n;

                double va = 0, vb = 0, cov = 0;
                for (int y = 0; y < block; y++)
                    for (int x = 0; x < block; x++)
                    {
                        int p = (by + y) * a.Width + bx + x;
                        double da = la[p] - ma;
                        double db = lb[p] - mb;
                        va += da * da;
                        vb += db * db;
                        cov += da * db;
                    }
                va /= n; vb /= n; cov /= n;
                total += ((2 * ma * mb + c1) * (2 * cov + c2)) /
                         ((ma * ma + mb * mb + c1) * (va + vb + c2));
                blocks++;
            }
        }
        return blocks == 0 ? 0.0 : total / blocks;
    }

    static bool[] EdgeMask(BmpImage reference, int threshold)
    {
        double[] luma = reference.Luma(false);
        int w = reference.Width;
        int h = reference.Height;
        var raw = new bool[w * h];
        for (int y = 1; y < h - 1; y++)
        {
            for (int x = 1; x < w - 1; x++)
            {
                int p = y * w + x;
                double gx = -luma[p - w - 1] + luma[p - w + 1]
                         - 2 * luma[p - 1] + 2 * luma[p + 1]
                         - luma[p + w - 1] + luma[p + w + 1];
                double gy = -luma[p - w - 1] - 2 * luma[p - w] - luma[p - w + 1]
                         + luma[p + w - 1] + 2 * luma[p + w] + luma[p + w + 1];
                raw[p] = Math.Abs(gx) + Math.Abs(gy) > threshold;
            }
        }
        // Dilate by one pixel so that the mask covers both sides of an edge.
        var mask = new bool[w * h];
        for (int y = 1; y < h - 1; y++)
            for (int x = 1; x < w - 1; x++)
            {
                int p = y * w + x;
                if (!raw[p]) continue;
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++)
                        mask[p + dy * w + dx] = true;
            }
        return mask;
    }

    static double LaplacianSharpness(BmpImage image)
    {
        double[] luma = image.Luma(false);
        double sum = 0;
        long count = 0;
        for (int y = 1; y < image.Height - 1; y++)
        {
            for (int x = 1; x < image.Width - 1; x++)
            {
                int p = y * image.Width + x;
                double lap = 4 * luma[p] - luma[p - 1] - luma[p + 1] - luma[p - image.Width] - luma[p + image.Width];
                sum += Math.Abs(lap);
                count++;
            }
        }
        return count == 0 ? 0.0 : sum / count;
    }

    public static List<MetricRow> Compare(string baselinePath, string afterPath, string referencePath, bool srgb)
    {
        var baseline = BmpImage.Load(baselinePath);
        var after = BmpImage.Load(afterPath);
        var reference = BmpImage.Load(referencePath);
        if (baseline.Width != after.Width || baseline.Width != reference.Width ||
            baseline.Height != after.Height || baseline.Height != reference.Height)
            throw new InvalidDataException("Image dimensions differ");

        bool[] mask = EdgeMask(reference, 48);
        int insideCount = 0;
        foreach (bool b in mask) if (b) insideCount++;

        var rows = new List<MetricRow>();
        // The harness reference is already linear; only the baseline and the
        // filter output come from the sRGB swap chain.
        rows.Add(new MetricRow { Name = "PSNR_all", Baseline = Psnr(Mse(baseline, reference, null, true, srgb, false)), After = Psnr(Mse(after, reference, null, true, srgb, false)) });
        rows.Add(new MetricRow { Name = "MAE_all", Baseline = Mae(baseline, reference, null, true, srgb, false), After = Mae(after, reference, null, true, srgb, false) });
        rows.Add(new MetricRow { Name = "SSIM_all", Baseline = Ssim(baseline, reference, 8, srgb, false), After = Ssim(after, reference, 8, srgb, false) });
        rows.Add(new MetricRow { Name = "PSNR_edge", Baseline = Psnr(Mse(baseline, reference, mask, true, srgb, false)), After = Psnr(Mse(after, reference, mask, true, srgb, false)) });
        rows.Add(new MetricRow { Name = "MAE_edge", Baseline = Mae(baseline, reference, mask, true, srgb, false), After = Mae(after, reference, mask, true, srgb, false) });
        rows.Add(new MetricRow { Name = "PSNR_flat", Baseline = Psnr(Mse(baseline, reference, mask, false, srgb, false)), After = Psnr(Mse(after, reference, mask, false, srgb, false)) });
        rows.Add(new MetricRow { Name = "MAE_flat", Baseline = Mae(baseline, reference, mask, false, srgb, false), After = Mae(after, reference, mask, false, srgb, false) });
        rows.Add(new MetricRow { Name = "Sharpness", Baseline = LaplacianSharpness(baseline), After = LaplacianSharpness(after), Reference = LaplacianSharpness(reference) });
        rows.Add(new MetricRow { Name = "EdgeMaskPixels", Baseline = insideCount, After = insideCount, Reference = mask.Length });
        return rows;
    }
}
'@

Add-Type -TypeDefinition $source -Language CSharp

$rows = [BmpCompare]::Compare($Baseline, $After, $Reference, $Srgb.IsPresent)

Write-Host ("{0,-16} {1,12} {2,12} {3,12}   {4}" -f 'Metric', 'Baseline', 'After', 'Reference', 'Assessment')
Write-Host ('-' * 76)
foreach ($row in $rows) {
    $assessment = ''
    if ($row.Name -notlike 'EdgeMaskPixels') {
        # Lower is better for MAE; higher is better for PSNR and SSIM.
        $lowerBetter = $row.Name -like 'MAE*'
        $better = if ($lowerBetter) { $row.After -lt $row.Baseline } else { $row.After -gt $row.Baseline }
        $assessment = if ($better) { 'after is better' } else { 'after is not better' }
    }
    Write-Host ("{0,-16} {1,12:F3} {2,12:F3} {3,12:F3}   {4}" -f $row.Name, $row.Baseline, $row.After, $row.Reference, $assessment)
}

if ($OutCsv) {
    $rows | ForEach-Object {
        [pscustomobject]@{
            metric = $_.Name
            baseline = $_.Baseline
            after = $_.After
            reference = $_.Reference
            delta = $_.After - $_.Baseline
        }
    } | Export-Csv -LiteralPath $OutCsv -NoTypeInformation
    Write-Host "Wrote $OutCsv"
}
