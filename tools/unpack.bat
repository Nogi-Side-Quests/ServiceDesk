@echo off
pushd "%~dp0"
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
if not exist DeskLite.exe.b64.txt ( echo DeskLite.exe.b64.txt is missing & pause & exit /b 1 )
"%CSC%" /nologo /out:unpack.exe unpack.cs
if errorlevel 1 ( echo BUILD FAILED & pause & exit /b 1 )
unpack.exe
del unpack.exe
pause
