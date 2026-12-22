$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$wpf = Join-Path $framework 'WPF'
$compiler = Join-Path $framework 'csc.exe'
Push-Location -LiteralPath $PSScriptRoot
try {
    # WebView2 SDK dosyaları (Microsoft imzalı) lib\ klasöründe durur, uygulamanın yanına kopyalanır.
    foreach ($file in 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.Wpf.dll', 'WebView2Loader.dll') {
        if (-not (Test-Path "lib\$file")) { throw "Eksik: lib\$file (NuGet Microsoft.Web.WebView2 paketinden)" }
        Copy-Item "lib\$file" . -Force
    }
    $references = @(
        ('/reference:' + (Join-Path $wpf 'WindowsBase.dll')),
        ('/reference:' + (Join-Path $wpf 'PresentationCore.dll')),
        ('/reference:' + (Join-Path $wpf 'PresentationFramework.dll')),
        '/reference:System.Xaml.dll', '/reference:System.Drawing.dll',
        '/reference:Microsoft.Web.WebView2.Core.dll', '/reference:Microsoft.Web.WebView2.Wpf.dll'
    )
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /out:AjanRouter.exe /win32icon:assets\ikon-v2.ico @references AjanRouter.cs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally { Pop-Location }
