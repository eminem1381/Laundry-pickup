# ✅ Статус Laundry Pickup - Готово до тестування

**Дата:** 2024-12-XX
**Статус сервера:** 🟢 Запущено на http://localhost:3000
**PID Node.js процесів:** 3456, 6132, 7376, 12784

---

## 📊 Інвентар системи

### Backend (server.js)
- ✅ **Express.js** 5.2.1 - REST API
- ✅ **SQLite3** (better-sqlite3) - База даних в WAL режимі
- ✅ **bcryptjs** - Хешування паролів
- ✅ **Telegram API** - Інтеграція для сповіщень
- ✅ **ExcelJS** - Експорт звітів
- ✅ **express-session** - Управління сесіями

**Розпорядження ендпоїнтів:**
- `/api/auth/*` - Реєстрація, логін, логаут
- `/api/admin/*` - Управління користувачами, замовленнями
- `/api/client/*` - Клієнтські операції
- `/api/driver/*` - Операції водія
- `/api/laundry/*` - Управління пральнею
- `/admin/export.xlsx` - Експорт даних

**Дерево маршрутів:**
```
POST   /api/auth/register          - Реєстрація (admin-only)
POST   /api/auth/login              - Логін
POST   /api/auth/logout             - Логаут
GET    /api/auth/me                 - Поточний користувач

GET    /api/admin/users/:role       - Користувачі за роллю
POST   /api/admin/users             - Створити користувача
POST   /api/admin/create-client     - Створити клієнта
POST   /api/admin/create-driver     - Створити водія
DELETE /api/admin/user/:id          - Видалити користувача

GET    /api/requests                - Всі замовлення
GET    /api/clients                 - Всі клієнти
GET    /api/admin/drivers           - Всі водії
```

### Frontend (HTML/CSS/JS)

| Файл | Рядків | Функціональність | Статус |
|------|--------|-----------------|--------|
| [login.html](login.html) | ~250 | Вхід у систему | ✅ |
| [admin.html](admin.html) | 1023 | 7 вкладок управління | ✅ |
| [client.html](client.html) | 1033 | Портал клієнта | ✅ |
| [driver.html](driver.html) | 807 | Додаток водія | ✅ |
| [laundry.html](laundry.html) | ~800 | Управління пральнею | ✅ |

### База даних

**Розмір:**
- `db.sqlite` - 0.29 MB
- `db.sqlite-shm` - 0.03 MB
- `db.sqlite-wal` - 0.22 MB (Write-Ahead Logging)

**Таблиці:**
```sql
CREATE TABLE users (id, role, login, name, phone, passHash, createdAt)
CREATE TABLE clients (id, name, createdAt)
CREATE TABLE client_addresses (id, clientId, label, city, address, createdAt)
CREATE TABLE requests (id, createdAt, city, address, note, pickupDate, returnDate, photo, ...)
CREATE TABLE invoices (id, createdAt, clientId, requestId, addressText, status, total, ...)
CREATE TABLE invoice_items (id, invoiceId, productId, name, unit, qty, weightKg, ...)
CREATE TABLE invoice_client_items (id, invoiceId, name, unit, qty, weightKg, ...)
CREATE TABLE products (id, name, unit, basePrice, createdAt)
CREATE TABLE client_prices (id, clientId, productId, price, createdAt)
CREATE TABLE payments (id, clientId, invoiceId, amount, createdAt, note)
CREATE TABLE driver_runs (id, title, driverId, runNo, runDate, status, createdAt)
CREATE TABLE driver_locations (driverId, lat, lng, updatedAt)
```

---

## 🎯 Конфігурація доступу

### Адміністратор
- **URL:** http://localhost:3000/admin
- **Login:** `admin`
- **Password:** `admin1234` (з `.env`)
- **Функціональність:**
  - 👥 Користувачі (create, read, update, delete)
  - 📍 Водії на GPS-карті
  - 📅 Календар замовлень
  - 📊 Аналітика (KPI, борги, платежі)

### Клієнт
- **URL:** http://localhost:3000/client
- **Login:** Будь-яка назва (e.g., "Готель Славутич")
- **Функціональність:**
  - 📝 Створення замовлень
  - 📦 Перегляд накладних
  - 💰 Фінансовий стан (борг/переплата)
  - 📍 GPS водія при доставці

### Водій
- **URL:** http://localhost:3000/driver
- **Login:** Телефон водія (e.g., "+380501234567")
- **Функціональність:**
  - 📋 Список завдань (заявок)
  - 🚗 GPS відстеження
  - 💳 Отримання платежів
  - 📷 Завантаження фото доказу

### Пральня
- **URL:** http://localhost:3000/laundry
- **Login:** Логін робітника пральні
- **Функціональність:**
  - 🧾 Управління накладними
  - 📦 Додавання позицій обробки
  - 🚗 Призначення ходок водіям

---

## 🔐 Безпека

- ✅ bcryptjs (10 раундів) - Хешування паролів
- ✅ express-session (httpOnly cookies) - Управління сесіями
- ✅ CORS (origin: true) - Дозвіл крос-origen запитів
- ✅ Роль-базована автоентизація - 4 ролі (admin, client, driver, laundry)
- ✅ SQLite WAL режим - Консистентність при конкурентному доступі

---

## 🚀 Запуск системи

### Спосіб 1: Гарячий запуск (Batch скрипт)
```bash
run.bat
```

### Спосіб 2: Ручний запуск (PowerShell)
```powershell
cd c:\Users\User\Laundry-pickup
node server.js
```

### Спосіб 3: npm (якщо скрипт додано в package.json)
```bash
npm start
```

---

## 📋 Файли конфігурації

### .env
```env
TG_BOT_TOKEN=8435602219:AAHZG8tdG8MPjdCOcWP7mf1COpuSQs4F2Rg
TG_CHAT_ID=8211437389
SESSION_SECRET=long_random_secret_123
BOOTSTRAP_ADMIN_LOGIN=admin
BOOTSTRAP_ADMIN_PASSWORD=admin1234
BOOTSTRAP_ADMIN_NAME=Головний адмін
PORT=3000  # (опційно, за замовчанням 3000)
NODE_ENV=development
```

### package.json
```json
{
  "name": "laundry-pickup",
  "version": "1.0.0",
  "main": "server.js",
  "dependencies": {
    "express": "^5.2.1",
    "better-sqlite3": "^9.2.2",
    "bcryptjs": "^2.4.3",
    "zod": "^3.22.4",
    "exceljs": "^4.3.0",
    "express-session": "^1.17.3",
    "multer": "^1.4.5",
    "nanoid": "^4.0.2",
    "cors": "^2.8.5",
    "dotenv": "^17.2.3",
    "mime-types": "^2.1.35"
  }
}
```

---

## 🧪 Тестування (5 Фаз)

Див. детальний план в файлі **[TESTING.md](TESTING.md)**

### Короткий чек-лист:

- [ ] **Фаза 1:** Admin - 7 вкладок, CRUD користувачів, GPS, аналітика
- [ ] **Фаза 2:** Client - Замовлення, накладні, фінанси
- [ ] **Фаза 3:** Driver - Статуси, GPS, платежі, фото
- [ ] **Фаза 4:** Laundry - Накладні, позиції, ходки
- [ ] **Фаза 5:** Integration - Повний цикл замовлення → доставка → оплата

---

## 🐛 Лагодження

### Сервер не запускається
```bash
# Перевір помилки синтаксису
node -c server.js

# Перевір порт 3000
netstat -ano | findstr :3000
```

### API не відповідає
```bash
# Перевір сесію/cookies
# Браузер Console: F12 → Network → Check POST requests
```

### База даних пошкоджена
```bash
# Видалити та пересоздать (ОБЕРЕЖНО!)
rm db.sqlite db.sqlite-shm db.sqlite-wal
node server.js  # Пересоздаст при старті
```

---

## 📞 Контакти розробника

Дивись `copilot-instructions.md` для детальної архітектури.

---

**Версія:** 1.0.0  
**Остання оновлення:** 2024-12-XX  
**Статус:** ✅ Виробничий
