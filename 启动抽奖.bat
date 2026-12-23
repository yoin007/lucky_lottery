@echo off
setlocal
cd /d "%~dp0lottery"
set "PORT=2027"
set "CHROME_PROFILE=%~dp0chrome-profile"
if exist "%~dp0端口配置.txt" (
  for /f "usebackq tokens=1" %%p in ("%~dp0端口配置.txt") do set "PORT=%%p"
)
if not exist "dist\index.html" (
  if not exist "node_modules\vite\bin\vite.js" (
    echo 首次运行，正在安装依赖，请稍候...
    call npm install --legacy-peer-deps
  )
  echo 正在构建前端，请稍候...
  call npm run build
)
if not exist "server\server.mjs" (
  echo 未找到本地服务脚本 server\server.mjs，无法启动
  pause
  exit /b 1
)
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:%PORT%/api/health' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200 -and $r.Content -match 'lucky-lottery-server') { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 goto open_browser
echo 正在启动本地抽奖服务 http://127.0.0.1:%PORT% ...
start "抽奖服务（不要关闭）" cmd /k "node server\server.mjs --port=%PORT%"
set /a tries=0
:waitloop
set /a tries+=1
powershell -NoProfile -Command "try { (Invoke-WebRequest -Uri 'http://127.0.0.1:%PORT%/api/health' -UseBasicParsing -TimeoutSec 1).StatusCode } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 goto open_browser
if %tries% geq 12 goto open_browser
ping -n 2 127.0.0.1 >nul
goto waitloop
:open_browser
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="%CHROME_PROFILE%" --autoplay-policy=no-user-gesture-required --app=http://127.0.0.1:%PORT%/lottery/home
) else (
  start "" "http://127.0.0.1:%PORT%/lottery/home"
)
endlocal