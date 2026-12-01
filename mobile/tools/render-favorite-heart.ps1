# Regenerate only the checked-in favorite masks on Windows PowerShell.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore,WindowsBase,System.Drawing
$root = Join-Path $PSScriptRoot '../src/library'
[xml]$svg = Get-Content -Raw -LiteralPath (Join-Path $root 'heart.svg')
$icon = $svg.DocumentElement
$geometry = [Windows.Media.Geometry]::Parse($icon.GetElementsByTagName('path').Item(0).GetAttribute('d'))
$flat = $geometry.GetFlattenedPathGeometry(.005,[Windows.Media.ToleranceType]::Absolute)
$size = [int]$icon.GetAttribute('width')
$width = [single]$icon.GetAttribute('stroke-width')
$brush = [Drawing.Brushes]::White
$path = [Drawing.Drawing2D.GraphicsPath]::new()
try {
    foreach ($figure in $flat.Figures) {
        $points = [Collections.Generic.List[Drawing.PointF]]::new()
        $points.Add([Drawing.PointF]::new($figure.StartPoint.X,$figure.StartPoint.Y))
        foreach ($segment in $figure.Segments) {
            foreach ($point in @($segment.Point; $segment.Points)) {
                if ($null -ne $point) { $points.Add([Drawing.PointF]::new($point.X,$point.Y)) }
            }
        }
        $path.AddPolygon($points.ToArray())
    }
    foreach ($variant in 'outline','fill','edge') {
        $stroke = if ($variant -eq 'edge') { 2 * $width } else { $width }
        $pen = [Drawing.Pen]::new([Drawing.Color]::White,$stroke)
        $pen.LineJoin = 'Round'
        try {
            foreach ($density in 1..4) {
                $pixels = $size * $density
                $bitmap = [Drawing.Bitmap]::new($pixels,$pixels,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
                $graphics = [Drawing.Graphics]::FromImage($bitmap)
                try {
                    $graphics.SmoothingMode = 'AntiAlias'
                    $graphics.PixelOffsetMode = 'Half'
                    $graphics.ScaleTransform($density,$density)
                    if ($variant -eq 'fill') { $graphics.FillPath($brush,$path) }
                    $graphics.DrawPath($pen,$path)
                    $suffix = if ($density -gt 1) { '@{0}x' -f $density } else { '' }
                    $bitmap.Save((Join-Path $root "heart-$variant$suffix.png"),[Drawing.Imaging.ImageFormat]::Png)
                } finally { $graphics.Dispose(); $bitmap.Dispose() }
            }
        } finally { $pen.Dispose() }
    }
} finally { $path.Dispose() }
