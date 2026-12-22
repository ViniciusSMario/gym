@echo off
chcp 65001 >nul
title Catraca - Supineiro
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Falta o Node.js neste computador. Vou abrir a pagina oficial.
  echo  Baixe a versao LTS, instale e abra este arquivo de novo.
  echo.
  start "" https://nodejs.org/pt/download
  pause
  exit /b 1
)
set "ATALHO=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Supineiro Catraca.cmd"
set "ANTIGO=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Shapeiro Catraca.cmd"
if not exist "%ATALHO%" (
  choice /c SN /m " Abrir a catraca sozinha quando o computador ligar"
  if not errorlevel 2 (
    >"%ATALHO%" echo @start "" /min "%~f0"
    if exist "%ANTIGO%" del "%ANTIGO%"
    echo  Pronto: ela vai abrir junto com o Windows.
  )
)
start "" http://localhost:4380
:rodar
node supineiro-catraca.mjs
echo  A ponte parou. Abrindo de novo em 5 segundos. Feche a janela para encerrar.
timeout /t 5 >nul
goto rodar
