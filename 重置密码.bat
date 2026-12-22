@echo off
setlocal
echo ============================================
echo  重置抽奖系统密码（忘记密码时使用）
echo  请先关闭正在运行的“抽奖服务”窗口！
echo ============================================
echo   1 - 重置后台管理密码
echo   2 - 重置领奖授权密码
echo   3 - 全部重置（后台管理 + 领奖授权）
set /p choice=请输入 1/2/3 后回车：
if "%choice%"=="1" (
  node "%~dp0lottery\server\server.mjs" --reset=admin
) else if "%choice%"=="2" (
  node "%~dp0lottery\server\server.mjs" --reset=claim
) else if "%choice%"=="3" (
  node "%~dp0lottery\server\server.mjs" --reset=all
) else (
  echo 未选择有效选项，未做任何修改
)
echo.
echo 重置完成后，请重新双击 启动抽奖.bat。
echo 后台管理密码将在首次访问 /lottery/login 时重新设置；领奖授权密码请登录后台在“密码与安全”中重新设置。
pause
endlocal