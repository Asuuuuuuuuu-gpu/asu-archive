@echo off
chcp 65001 >nul
title 档案编辑器 - A_SU ARCHIVE
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 没找到 node。请先安装 Node.js，或者直接用 VS Code 改文件。
  pause
  exit /b 1
)

echo ============================================
echo   A_SU ARCHIVE - 档案编辑器
echo   启动前会先扫描一遍画廊文件夹
echo   保存后同步更新站点文案与画廊说明
echo   关闭这个窗口即停止
echo ============================================
echo.

node tools/scan-gallery.mjs
if errorlevel 1 (
  echo [错误] 画廊扫描失败，已停止启动编辑器。请检查上方提示。
  pause
  exit /b 1
)
echo.

node tools/cms.mjs
pause
