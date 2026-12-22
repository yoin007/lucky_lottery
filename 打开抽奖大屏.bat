@echo off
setlocal
set "PORT=2027"
set "CHROME_PROFILE=%~dp0chrome-profile"
if exist "%~dp0端口配置.txt" (
  for /f "usebackq tokens=1" %%p in ("%~dp0端口配置.txt") do set "PORT=%%p"
)
echo 打开抽奖纯净大屏（请先运行 启动抽奖.bat；窗口可拖到外接屏后按 F11 全屏）
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="%CHROME_PROFILE%" --autoplay-policy=no-user-gesture-required --app=http://127.0.0.1:%PORT%/lottery/home?pure=1
) else (
  start "" "http://127.0.0.1:%PORT%/lottery/home?pure=1"
)
endlocal