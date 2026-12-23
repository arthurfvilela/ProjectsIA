param(
  [string]$SourcePath = 'C:\Users\artvi\.gemini\antigravity\brain\27dd0f7a-9d2f-49a2-8272-ae43489666be\balancereader_app_icon_1798026974980.jpg',
  [string]$ProjectRoot = 'C:\Users\artvi\Documents\ProjectIA\02-balance-reader'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $SourcePath)) {
  throw "Source icon not found: $SourcePath"
}

$bgColor = [System.Drawing.Color]::FromArgb(255, 14, 21, 30) # #0E151E
$srcImg = [System.Drawing.Image]::FromFile($SourcePath)

function Save-ResizedPng {
  param(
    [System.Drawing.Image]$Image,
    [string]$OutPath,
    [int]$Width,
    [int]$Height,
    [double]$Scale = 1.0,
    [switch]$Round,
    [switch]$TransparentBg
  )

  $dir = Split-Path -Parent $OutPath
  if (-not (Test-Path $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }

  $bmp = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    if ($TransparentBg) {
      $g.Clear([System.Drawing.Color]::Transparent)
    } else {
      $g.Clear($bgColor)
    }

    if ($Round) {
      $path = New-Object System.Drawing.Drawing2D.GraphicsPath
      $path.AddEllipse(0, 0, $Width, $Height)
      $g.SetClip($path)
    }

    $minDim = [Math]::Min($Width, $Height)
    $drawSize = [int][Math]::Round($minDim * $Scale)
    $offsetX = [int][Math]::Round(($Width - $drawSize) / 2.0)
    $offsetY = [int][Math]::Round(($Height - $drawSize) / 2.0)

    $destRect = New-Object System.Drawing.Rectangle($offsetX, $offsetY, $drawSize, $drawSize)
    $g.DrawImage($Image, $destRect)

    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $g.Dispose()
    $bmp.Dispose()
  }
}

try {
  # Master & Web PWA icons
  Save-ResizedPng -Image $srcImg -OutPath "$ProjectRoot\assets\icon-master.png" -Width 1024 -Height 1024
  Save-ResizedPng -Image $srcImg -OutPath "$ProjectRoot\public\icon-512.png" -Width 512 -Height 512
  Save-ResizedPng -Image $srcImg -OutPath "$ProjectRoot\public\icon-192.png" -Width 192 -Height 192
  Save-ResizedPng -Image $srcImg -OutPath "$ProjectRoot\public\apple-touch-icon.png" -Width 180 -Height 180
  Save-ResizedPng -Image $srcImg -OutPath "$ProjectRoot\public\favicon.png" -Width 64 -Height 64

  # Browser Extension exact-size PNG icons (Manifest V3)
  foreach ($sz in @(16, 32, 48, 128)) {
    Save-ResizedPng -Image $srcImg -OutPath "$ProjectRoot\public\ext-icons\icon-$sz.png" -Width $sz -Height $sz
  }

  # Android Launcher icons
  $resRoot = "$ProjectRoot\android\app\src\main\res"
  $densities = @(
    @{ Name = 'mipmap-mdpi';    Launcher = 48;  Foreground = 108 },
    @{ Name = 'mipmap-hdpi';    Launcher = 72;  Foreground = 162 },
    @{ Name = 'mipmap-xhdpi';   Launcher = 96;  Foreground = 216 },
    @{ Name = 'mipmap-xxhdpi';  Launcher = 144; Foreground = 324 },
    @{ Name = 'mipmap-xxxhdpi'; Launcher = 192; Foreground = 432 }
  )

  foreach ($d in $densities) {
    $dir = "$resRoot\$($d.Name)"
    Save-ResizedPng -Image $srcImg -OutPath "$dir\ic_launcher.png" -Width $d.Launcher -Height $d.Launcher
    Save-ResizedPng -Image $srcImg -OutPath "$dir\ic_launcher_round.png" -Width $d.Launcher -Height $d.Launcher -Round
    Save-ResizedPng -Image $srcImg -OutPath "$dir\ic_launcher_foreground.png" -Width $d.Foreground -Height $d.Foreground -Scale 0.72 -TransparentBg
  }

  # Android Splash screens (preserve exact dimensions)
  $splashFiles = Get-ChildItem -Path $resRoot -Recurse -Filter 'splash.png' -File
  foreach ($sf in $splashFiles) {
    $existing = [System.Drawing.Image]::FromFile($sf.FullName)
    $w = $existing.Width
    $h = $existing.Height
    $existing.Dispose()
    Save-ResizedPng -Image $srcImg -OutPath $sf.FullName -Width $w -Height $h -Scale 0.34
    Write-Output "Updated splash: $($sf.FullName) (${w}x${h})"
  }

  Write-Output 'Icons and splash screens generated successfully.'
} finally {
  $srcImg.Dispose()
}
