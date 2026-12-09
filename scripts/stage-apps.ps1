$ErrorActionPreference = 'Stop'
$workspace = Split-Path (Split-Path $PSScriptRoot)
$site = Join-Path $workspace 'portfolio-demos/docs/try'

function Stage-App($source, $slug, $files) {
    $base = Join-Path $workspace $source
    $target = Join-Path $site $slug
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    foreach ($file in $files) {
        Copy-Item -Path (Join-Path $base $file) -Destination $target -Recurse -Force
    }
}

function Add-DemoNotice($slug, $notice) {
    $path = Join-Path $site "$slug/index.html"
    $html = Get-Content -Raw -LiteralPath $path
    $notice = '<aside role="note" style="position:fixed;right:12px;bottom:12px;z-index:9999;max-width:calc(100vw - 24px);background:#162a42;color:#fff;padding:8px 12px;border-radius:8px;font:14px system-ui;">' + $notice + ' · <a style="color:#a7edff" href="../../">Ver demos</a></aside>'
    $html = $html.Replace('</body>', "$notice</body>")
    Set-Content -LiteralPath $path -Value $html.TrimEnd() -Encoding utf8
}

Stage-App 'Proyecto_IoT/demo-app' 'hidrosync' @('index.html', 'styles.css', 'app.js')
Stage-App 'prototipo_cnc/gui' 'cnc' @('index.html', 'styles.css', 'qwebchannel.js', 'visualizer.js', 'app.js')
Stage-App 'pasteleria_pos/android/app/src/main/assets/web' 'pos' @('index.html', 'css', 'js')
Stage-App 'proyecto_estacionamiento/cliente-app' 'parking' @('*.js', 'index.html', 'styles.css')
$parkingIndex = Join-Path $site 'parking/index.html'
$parkingHtml = (Get-Content -Raw -LiteralPath $parkingIndex) -replace '<html\b', '<html data-demo="true"'
Set-Content -LiteralPath $parkingIndex -Value $parkingHtml.TrimEnd() -Encoding utf8

New-Item -ItemType Directory -Force -Path (Join-Path $site 'hidroponia') | Out-Null
Copy-Item -Path (Join-Path $workspace 'Proyecto_IoT/dashboard/dist/*') -Destination (Join-Path $site 'hidroponia') -Recurse -Force
Add-DemoNotice 'hidroponia' 'Demo local · <a href="../hidrosync/" style="color:#a7edff">Probar HydroBot</a>'
Add-DemoNotice 'cnc' 'Simulador virtual'
Add-DemoNotice 'pos' 'Demo local · PIN de cajero 0000'
Add-DemoNotice 'parking' 'Demo local · datos y pagos simulados'
