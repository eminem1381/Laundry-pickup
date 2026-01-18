# 🧺 Laundry Pickup - Система управління пральнею

Монолітний Node.js додаток для управління прийомом, обробкою та доставкою білизни з 4 ролями користувачів, Telegram-інтеграцією та GPS-відстеженням.

**Статус:** ✅ Сервер запущено | **Версія:** 1.0.0

---

## 🚀 Швидкий старт

### 1. Запуск сервера

**Windows (Batch):**
```bash
run.bat
```

**або вручну:**
```bash
node server.js
```

**Сервер запущено на:** http://localhost:3000

### 2. Доступні інтерфейси

| Роль | URL | Login | Пароль |
|------|-----|-------|--------|
| **Адміністратор** | http://localhost:3000/admin | `admin` | `admin1234` |
| **Клієнт** | http://localhost:3000/client | Будь-яке ім'я | - |
| **Водій** | http://localhost:3000/driver | Телефон | (з адміна) |
| **Пральня** | http://localhost:3000/laundry | Логін | (з адміна) |

### 3. Тестування

Детальний план тестування в **[TESTING.md](TESTING.md)** (5 фаз)

---

## 👥 Ролі користувачів

Система має **4 ролі** з різними інтерфейсами:

| Роль | URL | Опис |
|------|-----|------|
| **Admin** | `/admin` | 7 вкладок: користувачі, клієнти, водії, робітники, GPS, замовлення, аналітика |
| **Client** | `/client` | Замовлення, накладні, фінанси, GPS водія |
| **Laundry** | `/laundry` | Накладні, позиції, ходки, статуси |
| **Driver** | `/driver` | Завдання, статуси, GPS, платежі, фото |
4. Створи інших користувачів через `/admin`

## 🗂️ Структура проекту

```
├── server.js              # Єдиний backend файл (1700+ рядків)
├── admin.html             # Інтерфейс адміністратора
├── client.html            # Кабінет клієнта
├── laundry.html           # Інтерфейс оператора пральні
├── driver.html            # Додаток для водія
├── login.html             # Сторінка входу
├── db.sqlite              # SQLite база даних (створюється автоматично)
├── uploads/               # Завантажені фото заявок
├── .env                   # Конфігурація (створи вручну)
└── package.json           # Залежності
```

## 📊 База даних

**11 таблиць SQLite** (створюються автоматично):
- `users` — користувачі (admin/client/laundry/driver)
- `clients` — клієнти пральні
- `requests` — заявки на прання
- `invoices` — накладні (1:1 з заявками)
- `invoice_items` — товари в накладній (з цінами)
- `invoice_client_items` — речі клієнта (без цін)
- `products` — товари/послуги
- `client_prices` — індивідуальні ціни для клієнтів
- `payments` — платежі
- `driver_runs` — ходки водіїв
- `driver_locations` — GPS координати водіїв

База працює в **WAL режимі** для кращої конкурентності.

## 🔐 Безпека

- **Аутентифікація**: Express Session (cookie-based)
- **Паролі**: bcrypt (10 раундів)
- **Авторизація**: Role-based middleware (`requireRole`, `pageGuard`)
- **File uploads**: Обмежено типами файлів (multer)

## 📱 Telegram інтеграція

**Функціонал**:
- 📤 Автоматична відправка нових заявок в Telegram
- 📸 Підтримка фото заявок
- ⌨️ Inline клавіатура для зміни статусів
- 🔄 Long polling для отримання оновлень

**Налаштування**:
1. Створи бота через @BotFather
2. Отримай токен і додай в `.env` → `TG_BOT_TOKEN`
3. Додай бота в групу/канал
4. Отримай Chat ID і додай в `.env` → `TG_CHAT_ID`

**Статуси заявок**:
```
new → accepted → onway → inwork → ready → delivered
                                         ↓
                                    canceled
```

## 🛠️ API Endpoints

### Аутентифікація
- `POST /api/auth/login` — Вхід
- `POST /api/auth/logout` — Вихід
- `GET /api/auth/me` — Поточний користувач

### Admin API
- `GET /api/admin/clients` — Список клієнтів
- `GET /api/admin/drivers` — Список водіїв
- `POST /api/admin/create-client` — Створити клієнта
- `POST /api/admin/create-driver` — Створити водія
- `POST /api/admin/set-password` — Змінити пароль
- `GET /admin/export.xlsx` — Експорт заявок в Excel

### Client API
- `POST /api/client/request` — Створити заявку (+ фото)
- `GET /api/client/requests` — Мої заявки
- `GET /api/client/invoice/:id` — Накладна
- `POST /api/client/request/:id/update-draft` — Редагувати драфт
- `GET /api/client/debt` — Борг/переплата
- `GET /api/client/driver-location` — GPS водія (при статусі "onway")

### Laundry API
- `GET /api/laundry/drivers` — Водії
- `GET /api/laundry/runs` — Ходки
- `POST /api/laundry/runs` — Створити ходку
- `POST /api/laundry/assign` — Призначити заявку водію
- `GET/POST/DELETE /api/laundry/products` — Товари
- `POST /api/laundry/client-price` — Індивідуальна ціна
- `GET /api/laundry/invoices` — Накладні
- `GET /api/laundry/invoice/:id` — Деталі накладної
- `POST /api/laundry/invoice/:id/items` — Додати товар
- `POST /api/laundry/invoice/:id/close` — Закрити накладну
- `POST /api/laundry/payment` — Записати платіж

### Driver API
- `GET /api/driver/requests` — Мої завдання
- `POST /api/driver/location` — Оновити GPS
- `POST /api/driver/request/:id/status` — Змінити статус

## 🎨 UI Конвенції

**CSS змінні** (однакові для всіх HTML):
```css
--brand: #0ea5e9   /* Основний синій */
--brand2: #22c55e  /* Зелений */
--danger: #ef4444  /* Червоний */
--r: 18px          /* Border radius */
```

**Патерн**:
- Gradient backgrounds з radial-gradient
- Карткова структура: `.card` → `.hd` + `.bd`
- Sticky header з backdrop-filter
- Vanilla JS (без фреймворків)

## 📝 Розробка

### Перевірка коду
```bash
npm run check    # Синтаксис без запуску
node server.js   # Запуск сервера
```

### Важливі патерни

**Динамічні колонки** (безпечна міграція):
```javascript
const cols = db.prepare("PRAGMA table_info(requests)").all().map(c => c.name);
if (!cols.includes("newColumn")) {
  db.exec("ALTER TABLE requests ADD COLUMN newColumn TEXT;");
}
```

**UUID**: Використовується `nanoid()` для всіх ID
**Дати**: ISO формат `new Date().toISOString()`
**Переліки**: CHECK constraints в SQL

### Архітектура

**Філософія**: Простота > складність
- ✅ Один великий файл краще багатьох дрібних
- ✅ Vanilla JS без збірки
- ✅ Мінімум залежностей
- ✅ Native fetch (Node 18+) без зовнішніх HTTP клієнтів

## 📦 Залежності

| Пакет | Призначення |
|-------|-------------|
| express | Web сервер |
| better-sqlite3 | База даних |
| express-session | Сесії |
| bcryptjs | Хешування паролів |
| multer | Upload файлів |
| nanoid | Генерація ID |
| zod | Валідація |
| exceljs | Експорт в Excel |
| dotenv | Змінні оточення |

## 🐛 Troubleshooting

**Помилка: fetch is not defined**
→ Потрібен Node 18.0+. Оновись: `node -v`

**База блокується**
→ SQLite WAL mode. Закрий інші підключення або видали `.sqlite-shm`/`.sqlite-wal`

**Telegram не працює**
→ Перевір `TG_BOT_TOKEN` і `TG_CHAT_ID` в `.env`

**Помилка 401/403**
→ Session втратилася. Перелогінся через `/login`

## 📄 Ліцензія

ISC

## 🤝 Внесок

Проект розроблений як монолітний застосунок для швидкого розгортання.

---

**Версія**: 1.0.0  
**Node.js**: ≥18.0.0  
**База даних**: SQLite 3  
**Мова**: 🇺🇦 Українська
