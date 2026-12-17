@echo off
rem Builds DeskLite.exe with the C# compiler that ships with Windows. No SDK, no admin.
setlocal
cd /d "%~dp0"
set ICO=
if exist DeskLite.ico set ICO=/win32icon:DeskLite.ico
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
if not exist "%CSC%" (
  echo csc.exe not found. .NET Framework 4.x is required.
  pause
  exit /b 1
)
if not exist index.html ( echo index.html is missing next to build.bat & pause & exit /b 1 )
if not exist style.css ( echo style.css is missing next to build.bat & pause & exit /b 1 )
if not exist app.js ( echo app.js is missing next to build.bat & pause & exit /b 1 )
if not exist DeskLite.cs ( echo DeskLite.cs is missing next to build.bat & pause & exit /b 1 )
if not exist Microsoft.Web.WebView2.Core.dll (
  echo Trying to download the WebView2 libraries from nuget.org ^(optional, for the standalone window^)...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $p=[Net.WebRequest]::DefaultWebProxy; if ($p) { $p.Credentials=[Net.CredentialCache]::DefaultNetworkCredentials }; $u='https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg'; $z=Join-Path $env:TEMP 'wv2pkg.zip'; (New-Object Net.WebClient).DownloadFile($u,$z); Add-Type -AssemblyName System.IO.Compression.FileSystem; $a=[IO.Compression.ZipFile]::OpenRead($z); foreach($e in $a.Entries){ if($e.FullName -eq 'lib/net462/Microsoft.Web.WebView2.Core.dll' -or $e.FullName -eq 'lib/net462/Microsoft.Web.WebView2.WinForms.dll' -or $e.FullName -eq 'runtimes/win-x64/native/WebView2Loader.dll'){ [IO.Compression.ZipFileExtensions]::ExtractToFile($e,(Join-Path (Get-Location).Path $e.Name),$true) } }; $a.Dispose(); Remove-Item $z } catch { Write-Host ('download failed: ' + $_.Exception.Message) }"
)
set WV=
set WVREF=
set WVOK=1
if not exist Microsoft.Web.WebView2.Core.dll set WVOK=
if not exist Microsoft.Web.WebView2.WinForms.dll set WVOK=
if not exist WebView2Loader.dll set WVOK=
if defined WVOK (
  set WV=/define:WV2
  set WVREF=/reference:Microsoft.Web.WebView2.Core.dll /reference:Microsoft.Web.WebView2.WinForms.dll /reference:System.Drawing.dll
  echo Building with the standalone window ^(WebView2^)
) else (
  echo WebView2 DLLs not found next to build.bat: building the Edge app-window version
)
"%CSC%" /nologo /target:winexe /platform:x64 /optimize+ %ICO% %WV% /out:DeskLite.exe /resource:index.html,index.html /resource:style.css,style.css /resource:app.js,app.js /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll %WVREF% DeskLite.cs
if errorlevel 1 (
  echo.
  echo BUILD FAILED
  pause
  exit /b 1
)
echo.
echo Built DeskLite.exe
pause
