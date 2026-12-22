@echo off
setlocal
chcp 65001 >nul
title Shopvideo Manage
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Hay tai va cai dat tai https://nodejs.org roi chay lai file nay.
  pause
  exit /b 1
)

rem Neu chuong trinh dang chay thi chi mo trinh duyet; neu cong bi phan mem khac dung thi thu cong ke tiep.
set PORT=3000
:check
curl.exe -s -m 3 http://localhost:%PORT%/ 2>nul | findstr /c:"shopvideo-manage" >nul
if not errorlevel 1 (
  start "" http://localhost:%PORT%
  exit /b 0
)
netstat -ano -p tcp | findstr /r /c:":%PORT% .*LISTENING" >nul
if errorlevel 1 goto run
set /a PORT+=1
if %PORT% leq 3010 goto check
echo Cac cong 3000-3010 deu dang ban.
pause
exit /b 1

:run
echo ============================================================
echo   SHOPVIDEO MANAGE dang chay tai http://localhost:%PORT%
echo   Giu cua so nay mo. Dong cua so de tat chuong trinh.
if not exist "data\users.json" (
  echo.
  echo   LAN DAU: dang nhap bang tai khoan  admin
  echo   Mat khau tam duoc in ngay ben duoi. Hay luu lai va
  echo   doi mat khau trong muc Cai dat.
)
echo ============================================================
echo.
start "" /b cmd /c "curl.exe -s -o nul --retry 15 --retry-delay 1 --retry-connrefused http://localhost:%PORT%/ && start http://localhost:%PORT%"
node server.js
echo.
echo Chuong trinh da dung.
pause
