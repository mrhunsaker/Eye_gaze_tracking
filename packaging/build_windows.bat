@echo off
rem Build the single-file Windows executable: dist\EyeGazeStudy.exe
rem Requires uv on PATH (https://docs.astral.sh/uv/getting-started/installation/).
setlocal
cd /d "%~dp0.."

where uv >nul 2>nul
if errorlevel 1 (
    echo uv was not found. Install it first:
    echo     powershell -c "irm https://astral.sh/uv/install.ps1 | iex"
    pause
    exit /b 1
)

echo Installing build tools into an isolated environment...
uv sync --group build || goto :fail

echo Building EyeGazeStudy.exe (this can take a few minutes)...
uv run pyinstaller packaging\eye_gaze_study.spec --noconfirm --distpath dist --workpath build || goto :fail

echo.
echo Done. Your app is at dist\EyeGazeStudy.exe
echo Double-click it: the Eye Gaze Study opens in your browser.
echo To enable AI features, copy .env.template next to the exe, rename it .env,
echo and add your API key.
pause
exit /b 0

:fail
echo.
echo Build failed. See the messages above.
pause
exit /b 1
