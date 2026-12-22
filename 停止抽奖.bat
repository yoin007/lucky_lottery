@echo off
setlocal
set "PORT=2027"
if exist "%~dp0端口配置.txt" (
  for /f "usebackq tokens=1" %%p in ("%~dp0端口配置.txt") do set "PORT=%%p"
)
echo ============================================
echo  正在停止抽奖服务...
echo ============================================
set FOUND=0
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R /C:":%PORT% .*LISTENING"') do (
  set FOUND=1
  echo 正在停止监听%PORT%端口的进程 PID=%%a ...
  taskkill /PID %%a /F >nul 2>&1
)
if "%FOUND%"=="1" (
  ping -n 2 127.0.0.1 >nul
  echo 抽奖服务已停止
) else (
  echo 未发现运行中的抽奖服务
)
echo.
pause
endlocal