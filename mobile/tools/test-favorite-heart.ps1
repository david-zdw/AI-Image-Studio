# Test the actual React Native image masks without an Android build/device.
param([string]$BeforePath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assetPath = Join-Path $PSScriptRoot '../src/library'

function Assert-Near([string]$label, [double]$actual, [double]$expected, [double]$tolerance) {
    if ([Math]::Abs($actual - $expected) -gt $tolerance) {
        throw "$label expected $expected +/- $tolerance, got $actual"
    }
}

function Get-MaskSample([string]$path, [int]$density) {
    $bitmap = [Drawing.Bitmap]::new($path)
    try {
        if ($bitmap.Width -ne 24 * $density -or $bitmap.Height -ne 24 * $density) {
            throw "Unexpected intrinsic size: $path"
        }
        # At (2, 8.5) the left lobe is vertical. Integrate alpha along its horizontal
        # normal so antialiased fractional pixels count proportionally to coverage.
        $y = [int][Math]::Floor(8.5 * $density)
        $coverage = 0.0
        for ($x = 0; $x -lt 5 * $density; $x++) {
            $coverage += $bitmap.GetPixel($x, $y).A / 255.0
        }
        return @{
            Width = $coverage / $density
            Center = $bitmap.GetPixel(12 * $density, 12 * $density).A
            Corner = $bitmap.GetPixel(0, 0).A
        }
    } finally { $bitmap.Dispose() }
}

foreach ($density in 1..4) {
    $suffix = if ($density -gt 1) { '@{0}x' -f $density } else { '' }
    $widths = @{}
    foreach ($variant in 'outline', 'edge', 'fill') {
        $name = "heart-$variant$suffix.png"
        $sample = Get-MaskSample (Join-Path $assetPath $name) $density
        $center = if ($variant -eq 'fill') { 255 } else { 0 }
        Assert-Near "$name center alpha" $sample.Center $center 0
        Assert-Near "$name corner alpha" $sample.Corner 0 0
        if ($variant -eq 'fill') { continue }
        $expected = if ($variant -eq 'edge') { 1 } else { 0.5 }
        Assert-Near "$name stroke width" $sample.Width $expected 0.10
        $widths[$variant] = $sample.Width
        if ($BeforePath) {
            $before = Get-MaskSample (Join-Path $BeforePath $name) $density
            Assert-Near "$name original stroke width" $before.Width (2 * $expected) 0.20
            Assert-Near "$name fraction of original stroke" ($sample.Width / $before.Width) 0.5 0.06
            Write-Output ('{0}: {1:F3} -> {2:F3} / 24' -f $name, $before.Width, $sample.Width)
        } else {
            Write-Output ('{0}: {1:F3} / 24' -f $name, $sample.Width)
        }
    }
    Assert-Near "${density}x contrast rim per side" (($widths.edge - $widths.outline) / 2) 0.25 0.07
}
