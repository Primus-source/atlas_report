@echo off
echo Building ATLAS Agent executable...
pyinstaller --onefile --windowed --name "ATLAS-Agent" ^
    --manifest admin_manifest.xml ^
    --hidden-import psutil ^
    --hidden-import requests ^
    --add-data "config.json;." ^
    agent.py
echo Done. Executable in dist\ATLAS-Agent.exe
pause