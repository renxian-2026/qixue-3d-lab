@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   启学三维 · 本地预览（离线单机模式）
echo   正在启动本地服务：http://localhost:5180/
echo.
echo   ⚠ 注意：离线模式下，账号 / 班级 / 学习记录
echo   只保存在本机浏览器中，跨电脑互相看不见！
echo   师生要共用班级数据，请改用「启动系统.bat」
echo   （在线模式，顶栏会显示绿色「在线模式」徽标）
echo   关闭本窗口即停止服务
echo ============================================
start "启学三维本地预览服务" cmd /k python -m http.server 5180
timeout /t 2 /nobreak >nul
start "" http://localhost:5180/
