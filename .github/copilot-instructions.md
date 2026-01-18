# Laundry Pickup — інструкції для AI агентів

## Архітектура

**Монолітний Node.js додаток** (Express + SQLite + vanilla HTML/CSS/JS) для управління прийомом/видачею білизни з 4 ролями користувачів.

### Компоненти системи
- **Backend**: [server.js](../server.js) — єдиний файл з усіма API (1800+ рядків)
- **Frontend**: роздільні HTML для кожної ролі — [admin.html](../admin.html), [client.html](../client.html), [laundry.html](../laundry.html), [driver.html](../driver.html)
- **База даних**: `db.sqlite` (better-sqlite3) в WAL режимі
- **Завантаження**: `uploads/` для фото заявок

## Критичні патерни кодової бази

### 1. Ролі користувачів і маршрути
Система має **4 ролі**: `admin`, `client`, `laundry`, `driver`

**Захист маршрутів**:
```javascript
requireRole("admin")  // middleware для API
pageGuard("client")   // middleware для HTML сторінок
```

**Структура API**:
- `/api/auth/*` — реєстрація/логін (session-based)
- `/api/admin/*` — управління користувачами, водіями, клієнтами
- `/api/client/*` — створення заявок, перегляд накладних
- `/api/laundry/*` — управління продуктами, накладними, платежами
- `/api/driver/*` — отримання завдань, оновлення статусів

### 2. Структура бази даних

**Основні таблиці** (11 таблиць):
- `requests` — заявки на прання (id, clientId, status, photo, pickupDate, returnDate)
- `invoices` — накладні (1 заявка = 1 накладна через requestId UNIQUE)
- `invoice_items` — товари в накладній (productId, qty, weightKg, unitPrice, lineTotal)
- `invoice_client_items` — речі клієнта без цін (для обліку)
- `clients` — клієнти, `client_addresses` — адреси клієнтів
- `products` — товари (name, unit: kg/pcs, basePrice)
- `client_prices` — індивідуальні ціни для клієнтів
- `payments` — платежі клієнтів
- `driver_runs` — ходки водіїв (1/2/3 за день)
- `driver_locations` — геолокація водіїв

### 3. Динамічне додавання колонок
Використовується патерн **безпечної міграції** без версіонування:
```javascript
const reqCols = db.prepare("PRAGMA table_info(requests)").all().map(c => c.name);
function addReqCol(name, sql) {
  if (!reqCols.includes(name)) db.exec(sql);
}
addReqCol("tgChatId", "ALTER TABLE requests ADD COLUMN tgChatId TEXT;");
```

### 4. Telegram інтеграція (native Node.js 18+)
**БЕЗ зовнішніх пакетів** — використовується `fetch` + `FormData` + `Blob`:
- `tgSendMessage()` — текст з inline клавіатурою
- `tgSendPhoto()` — фото з caption
- `tgEditMessageText()` / `tgEditMessageCaption()` — редагування
- `buildStatusKeyboard(requestId, status)` — inline кнопки для статусів

**Статуси заявок**: `new` → `accepted` → `onway` → `inwork` → `ready` → `delivered`

### 5. Upload файлів
```javascript
upload.single("photo")  // multer для /api/client/request
parseForm              // multer().none() для form-data без файлів
```
Файли зберігаються в `uploads/` як `{timestamp}-{nanoid}.{ext}`

### 6. Валідація (Zod)
Валідація через `.refine()` для складних правил:
```javascript
const productSchema = z.object({
  name: z.string().min(1),
  unit: z.enum(["kg", "pcs"]),
  basePrice: z.number().nonnegative()
});
```

### 7. Сесії (express-session)
- Логін → `req.session.userId`, `req.session.role`, `req.session.login`
- Secret з `.env`: `SESSION_SECRET`
- Cookie: `httpOnly: true, sameSite: "lax"`

## Workflow розробки

### Запуск проекту
```bash
node server.js  # порт 3000 або PORT з .env
```

**Bootstrap першого адміна** (автоматично при старті):
```env
BOOTSTRAP_ADMIN_LOGIN=admin
BOOTSTRAP_ADMIN_PASSWORD=secure_password
BOOTSTRAP_ADMIN_NAME=Admin
```

### Змінні оточення (.env)
```env
SESSION_SECRET=random_secret
TG_BOT_TOKEN=123:ABC...
TG_CHAT_ID=-100...
PORT=3000
```

### Експорт даних
`GET /admin/export.xlsx` — генерує Excel з заявками (ExcelJS)

## Конвенції UI

**CSS змінні** (однакові для всіх HTML):
```css
--bg0, --bg1: фонові градієнти
--brand: #0ea5e9 (основний синій)
--brand2: #22c55e (зелений)
--danger: #ef4444
--r: 18px (border-radius)
```

**Патерн gradient background**:
```css
background: 
  radial-gradient(..., rgba(14,165,233,.18), transparent),
  radial-gradient(..., rgba(34,197,94,.14), transparent),
  linear-gradient(180deg, var(--bg0), var(--bg1));
```

**Карткова структура**: `.card` → `.hd` (header) + `.bd` (body)

## Важливі особливості

1. **Немає TypeScript** — чистий CommonJS
2. **Немає фреймворків** — vanilla JS з `fetch()` на frontend
3. **Немає збірки** — HTML файли статичні, підключають JS інлайн
4. **UUID**: використовується `nanoid()` для всіх ID
5. **Дати**: ISO формат `new Date().toISOString()`
6. **Переліки**: жорстко задані в CHECK (role IN (...), unit IN (...))
7. **Українська мова**: всі UI тексти, коментарі, помилки українською

## Типові помилки (ВИПРАВЛЕНІ)

❌ **Дублікати маршрутів** — були видалені:
- `GET /api/admin/drivers` (був двічі) → залишено 1
- `POST /api/admin/set-password` (був двічі) → залишено 1
- `POST /api/admin/create-client` (був двічі) → залишено 1
- `POST /api/admin/create-driver` (був двічі) → залишено 1

❌ **Відсутній імпорт crypto** — додано `const crypto = require("crypto")`

❌ **Використання crypto.randomUUID** — замінено на `nanoid()` для консистентності

⚠️ **Уникай створення дублікатів** при додаванні нових маршрутів!

## Коментарі структурування
Розділи коду позначені:
```javascript
// =======================
// НАЗВА РОЗДІЛУ
// =======================
```

## Інтеграційні точки

- **Telegram API** — повністю кастомна реалізація через fetch
- **SQLite WAL** — `db.pragma("journal_mode = WAL")`
- **bcryptjs** — хешування паролів (10 раундів)
- **ExcelJS** — генерація звітів .xlsx

---
**Архітектурна філософія**: простота, одностайловість, мінімум залежностей. Один великий файл краще, ніж десятки дрібних модулів.
