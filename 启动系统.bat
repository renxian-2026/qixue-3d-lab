@echo off
chcp 65001 >nul
title 启学三维 · 后端服务（Java + MySQL）
cd /d "%~dp0backend"

if not exist "target\qixue3d-backend-1.0.0.jar" (
  echo [首次运行] 未找到后端 jar，正在用 Maven 编译（需要已配置 Java 17 与 Maven）...
  call mvn -B package -DskipTests
  if errorlevel 1 (
    echo [错误] 编译失败，请检查 Java/Maven 环境后重试。
    pause
    exit /b 1
  )
)

rem —— 自动挑选空闲端口：优先 8080，被占用则依次尝试 8081-8090 ——
set PORT=8080
:findport
netstat -ano | findstr /C:":%PORT% " | findstr /C:"LISTENING" >nul
if errorlevel 1 goto gotport
echo [提示] 端口 %PORT% 已被其他程序占用，尝试下一个端口...
set /a PORT+=1
if %PORT% GTR 8090 goto noport
goto findport

:noport
echo [错误] 8080-8090 端口全部被占用，请关闭占用程序后重试。
pause
exit /b 1

:gotport
echo ============================================
echo   启学三维 · http://127.0.0.1:%PORT%/
echo   学生 202400000001 / 教师 13900000000
echo   初始密码均为 Qixue@2026（首次登录强制修改）
echo   关闭本窗口即停止服务
echo ============================================

rem 等服务起来再自动打开浏览器
start "" cmd /c "timeout /t 7 >nul & start "" http://127.0.0.1:%PORT%/"
java -jar "target\qixue3d-backend-1.0.0.jar" --server.port=%PORT%
pause
