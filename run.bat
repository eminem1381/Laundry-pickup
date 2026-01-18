@echo off
REM Скрипт для запуску Laundry Pickup системи на Windows

cd /d c:\Users\User\Laundry-pickup

echo.
echo ====================================
echo    LAUNDRY PICKUP - Запуск системи
echo ====================================
echo.

REM Перевіримо Node.js
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo ❌ Node.js не встановлено!
    exit /b 1
)

echo ✅ Node.js знайдено

REM Перевіримо залежності
if not exist node_modules (
    echo 📦 Встановлюю залежності...
    call npm install
)

echo.
echo 🚀 Запускаю сервер на http://localhost:3000
echo.
echo 📋 Інтерфейси:
echo    • Адміністратор:  http://localhost:3000/admin  (login: admin, password: admin1234)
echo    • Клієнт:          http://localhost:3000/client
echo    • Водій:           http://localhost:3000/driver
echo    • Пральня:         http://localhost:3000/laundry
echo    • Логін:           http://localhost:3000/login
echo.
echo ⚠️  Щоб зупинити сервер: натисни Ctrl+C
echo.

REM Запускаємо сервер
call node server.js

pause
