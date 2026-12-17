# Prepara este computador para crear el contenido diario de IMPRESSION. Se abre con Instalar.cmd
$ErrorActionPreference = 'Stop'
$datos = Join-Path $env:LOCALAPPDATA 'IMPRESSION-contenido'
$programa = Join-Path $datos 'programa'

function Update-Ruta {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Test-Node {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
    return [int]((node --version) -replace '^v(\d+).*', '$1') -ge 22
}
function Assert-Paso([string]$mensaje) { if ($LASTEXITCODE -ne 0) { throw $mensaje } }

try {
    New-Item -ItemType Directory -Force $datos | Out-Null

    Write-Host '1/5 Programas necesarios...'
    if (-not (Test-Node)) {
        winget install --id OpenJS.NodeJS.LTS --exact --silent --accept-package-agreements --accept-source-agreements
        Update-Ruta
        if (-not (Test-Node)) { throw 'No se pudo instalar Node.js. Instalalo desde nodejs.org y vuelve a abrir Instalar.cmd.' }
    }
    # ffmpeg (gratuito) prepara los videos del celular para los Reels
    $ffmpeg = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages') -Filter ffmpeg.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $ffmpeg -and -not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
        winget install --id Gyan.FFmpeg.Essentials --exact --silent --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -ne 0) { Write-Host 'Aviso: no se pudo instalar ffmpeg; por ahora solo se usaran fotos.' -ForegroundColor Yellow }
    }
    if (-not (Test-Path (Join-Path $env:APPDATA 'npm\node_modules\@openai\codex\bin\codex.js'))) {
        npm.cmd install --global '@openai/codex'
        Assert-Paso 'No se pudo instalar Codex.'
    }
    $origen = $PSScriptRoot
    $destino = Join-Path $programa 'contenido'
    if ($origen -ne $destino) {
        New-Item -ItemType Directory -Force $destino | Out-Null
        Get-ChildItem $origen -File | Copy-Item -Destination $destino -Force
        'logo.png', 'pieza-animada.js' | ForEach-Object { Copy-Item (Join-Path $origen "..\$_") $programa -Force }
    }
    Push-Location $destino
    try { npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund; Assert-Paso 'No se pudieron instalar los componentes.' } finally { Pop-Location }

    Write-Host '2/5 Cuenta de ChatGPT...'
    $codex = Join-Path $env:APPDATA 'npm\node_modules\@openai\codex\bin\codex.js'
    cmd /c "node ""$codex"" login status 2>&1" | Select-String 'using ChatGPT' -Quiet | Set-Variable conChatGPT
    if (-not $conChatGPT) {
        Write-Host 'Se abrira el navegador: entra con la cuenta de ChatGPT de IMPRESSION.'
        node $codex login
        Assert-Paso 'No se completo el inicio de sesion de ChatGPT.'
    }

    Write-Host '3/5 Carpeta de Box...'
    $box = Join-Path $env:USERPROFILE 'Box'
    if (-not (Test-Path $box)) { throw 'No encuentro la carpeta Box. Instala Box Drive (box.com/drive), inicia sesion y vuelve a abrir Instalar.cmd.' }
    $carpeta = Join-Path $box 'Contenido IMPRESSION'
    '1-Fotos nuevas', '2-Propuestas' | ForEach-Object { New-Item -ItemType Directory -Force (Join-Path $carpeta $_) | Out-Null }
    $texto = @{ carpeta = $carpeta } | ConvertTo-Json
    [IO.File]::WriteAllText((Join-Path $datos 'config.json'), $texto)

    Write-Host '4/5 Conexion con el panel...'
    $conexion = Join-Path $datos 'conexion-contenido.json'
    # Windows puede tener Descargas en otro sitio, por ejemplo dentro de OneDrive
    $descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    $bajado = Get-ChildItem $descargas, (Join-Path $env:USERPROFILE 'Downloads') -Filter 'conexion-contenido*.json' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    # Cada descarga anula la anterior: una vieja no debe reemplazar la que ya funciona
    if ($bajado -and (-not (Test-Path $conexion) -or $bajado.LastWriteTime -gt (Get-Item $conexion).LastWriteTime)) { Move-Item $bajado.FullName $conexion -Force }
    if (-not (Test-Path $conexion)) { throw 'Falta el archivo de conexion. En el panel abre Contenido por aprobar, baja hasta "Conectar el computador" y descargalo. Luego vuelve a abrir Instalar.cmd.' }

    Write-Host '5/5 Horario...'
    # Cada hora de 8 a 18: la primera prepara la propuesta del dia; las demas solo atienden cambios pedidos
    $orden = "node '" + (Join-Path $destino 'generar.mjs') + "' *> '" + (Join-Path $datos 'registro.txt') + "'"
    $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command ""$orden"""
    $horas = 8..18 | ForEach-Object { New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours($_)) }
    $ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 25) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName 'IMPRESSION contenido diario' -Action $accion -Trigger $horas -Settings $ajustes -Force | Out-Null

    Write-Host "`nListo. Sube las fotos desde el celular a Box > Contenido IMPRESSION > 1-Fotos nuevas." -ForegroundColor Green
} catch {
    Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
