@echo off
chcp 65001 >nul
echo Sincronizando tu pagina web con Github...
git add .
echo.
echo Estos archivos quedaran PUBLICOS en internet:
git diff --cached --name-status
echo.
choice /C SN /M "Deseas publicarlos"
if errorlevel 2 (
    git reset -q
    echo Publicacion cancelada. No se subio nada.
    pause
    exit /b
)
git commit -m "Actualizacion rapida de la pagina web"
git push origin main
if errorlevel 1 (
    echo ERROR: no se pudo subir. Revisa el mensaje anterior.
) else (
    echo Todo se ha subido a internet con exito.
)
pause
