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
        # The contrast rim on photos tracks the unselected outline, while the
        # red solid mask keeps its 0.16 silhouette (fill plus 1-unit stroke).
        $stroke = switch ($variant) { 'edge' { 2 * $width } 'fill' { 1.0 } default { $width } }
        $pen = [Drawing.Pen]::new([Drawing.Color]::White,$stroke)
        $pen.LineJoin = 'Round'
        try {
            foreach ($density in 1..4) {
                $pixels = $size * $density
                # GDI+ floors a subpixel pen to a full 1px at mdpi. Rasterize
                # the outline/rim at 4x and integrate coverage into each pixel.
                # Leave the filled mask on the original exact raster path.
                $samples = if ($variant -eq 'fill') { 1 } else { 4 }
                $raster = [Drawing.Bitmap]::new(($pixels*$samples),($pixels*$samples),[Drawing.Imaging.PixelFormat]::Format32bppArgb)
                try {
                    $graphics = [Drawing.Graphics]::FromImage($raster)
                    try {
                        $graphics.SmoothingMode = 'AntiAlias'
                        $graphics.PixelOffsetMode = 'Half'
                        $graphics.ScaleTransform(($density*$samples),($density*$samples))
                        if ($variant -eq 'fill') { $graphics.FillPath($brush,$path) }
                        $graphics.DrawPath($pen,$path)
                    } finally { $graphics.Dispose() }
                    $suffix = if ($density -gt 1) { '@{0}x' -f $density } else { '' }
                    $out = Join-Path $root "heart-$variant$suffix.png"
                    if ($samples -eq 1) {
                        $raster.Save($out,[Drawing.Imaging.ImageFormat]::Png)
                    } else {
                        $bitmap = [Drawing.Bitmap]::new($pixels,$pixels,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
                        try {
                            for ($y=0; $y -lt $pixels; $y++) { for ($x=0; $x -lt $pixels; $x++) {
                                $sum = 0
                                for ($dy=0; $dy -lt $samples; $dy++) { for ($dx=0; $dx -lt $samples; $dx++) {
                                    $sum += $raster.GetPixel(($x*$samples+$dx),($y*$samples+$dy)).A
                                } }
                                if ($sum -gt 0) {
                                    $alpha = [int][Math]::Round($sum / ($samples*$samples))
                                    $bitmap.SetPixel($x,$y,[Drawing.Color]::FromArgb($alpha,255,255,255))
                                }
                            } }
                            $bitmap.Save($out,[Drawing.Imaging.ImageFormat]::Png)
                        } finally { $bitmap.Dispose() }
                    }
                } finally { $raster.Dispose() }
            }
        } finally { $pen.Dispose() }
    }
} finally { $path.Dispose() }
