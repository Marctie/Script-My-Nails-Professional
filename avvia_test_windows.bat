@echo off
REM Avvia live_server.py in locale su Windows per testare il flusso
REM "foto cliente -> WooCommerce -> notifica Telegram" prima di portarlo su Termux.
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo Creo il venv e installo le dipendenze, un momento...
    python -m venv .venv
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\pip.exe" install -r requirements.txt
)

echo.
echo Avvio live_server.py - lascia questa finestra aperta durante il test.
echo Controlla il bot Telegram "My Nails Live": deve arrivare il messaggio di avvio.
echo Premi CTRL+C per fermarlo.
echo.
".venv\Scripts\python.exe" app\live_server.py
pause
