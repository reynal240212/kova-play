@echo off
:: Ejecutar como Administrador (clic derecho -> Ejecutar como administrador)
setlocal

set "SVC_NAME=XuperTVServer"
set "APP_DIR=c:\Users\INVESTIGACION 181\Desktop\xuper tv\mobile-app-redesign"
set "NODE_EXE=C:\Program Files\nodejs\node.exe"
set "NSSM_EXE=C:\Users\INVESTIGACION 181\AppData\Local\Microsoft\WinGet\Links\nssm.exe"
set "LOG_DIR=%APP_DIR%\.cache\logs"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo [ERROR] Ejecuta este archivo con clic derecho -^> "Ejecutar como administrador".
  pause
  exit /b 1
)

if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

:: Detener instancia previa en puerto 8090 si existe
"%NSSM_EXE%" stop %SVC_NAME% >nul 2>&1
"%NSSM_EXE%" remove %SVC_NAME% confirm >nul 2>&1

"%NSSM_EXE%" install %SVC_NAME% "%NODE_EXE%" "server.js"
"%NSSM_EXE%" set %SVC_NAME% AppDirectory "%APP_DIR%"
"%NSSM_EXE%" set %SVC_NAME% DisplayName "KOVA PLAY / Xuper TV Server (8090)"
"%NSSM_EXE%" set %SVC_NAME% Description "Servidor web y motor de streaming KOVA PLAY / Xuper TV en puerto 8090"
"%NSSM_EXE%" set %SVC_NAME% AppEnvironmentExtra PORT=8090 XUPER_DESKTOP_TRANSCODE=1
"%NSSM_EXE%" set %SVC_NAME% Start SERVICE_AUTO_START
"%NSSM_EXE%" set %SVC_NAME% AppStdout "%LOG_DIR%\service-out.log"
"%NSSM_EXE%" set %SVC_NAME% AppStderr "%LOG_DIR%\service-err.log"
"%NSSM_EXE%" set %SVC_NAME% AppRotateFiles 1
"%NSSM_EXE%" set %SVC_NAME% AppRotateBytes 5242880
"%NSSM_EXE%" set %SVC_NAME% AppExit Default Restart
"%NSSM_EXE%" set %SVC_NAME% AppRestartDelay 4000

"%NSSM_EXE%" start %SVC_NAME%
echo.
echo [OK] Servicio %SVC_NAME% instalado y arrancado en modo automatico.
pause
