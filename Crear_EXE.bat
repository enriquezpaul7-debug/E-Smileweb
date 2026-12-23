@echo off
cd /d "%~dp0"
py -m pip install pyinstaller
py -m PyInstaller --onefile --name E-Smile --add-data "esmile.html;." --add-data "h2c.js;." --add-data "jspdf.js;." esmile.py
pause
