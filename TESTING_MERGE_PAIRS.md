# Тестирование функции слияния пар (Merge Pairs)

## Что было исправлено

API эндпоинт `/api/client/requests` теперь возвращает поля:
- `pairId` — уникальный идентификатор пары заявок
- `pairRole` — роль в паре (pickup или delivery)
- `pairKey` — ключ для нормализованного адреса

## Как протестировать

### 1. Создай две заявки на одну адресу с одним клиентом:
   - **Заявка 1:** Город: Київ, Адреса: вул. Прикладна 10
     - Дата забору: 2025-01-15
     - Дата повернення: (пусто)
   
   - **Заявка 2:** Город: Київ, Адреса: вул. Прикладна 10  
     - Дата забору: (пусто)
     - Дата повернення: 2025-01-15

### 2. Система должна автоматически связать эти заявки:
   - Первая заявка будет иметь роль "pickup" (забір)
   - Вторая заявка будет иметь роль "delivery" (доставка)
   - Обе получат одинаковый `pairId`

### 3. Открой DevTools (F12) в браузере и проверь Console:
   ```
   Pair Lookup Debug:
   Total filtered requests: 2
   Requests with pairId: 2
   Pair groups: 1 (Map { ... })
   clientMergePairs toggle: false (по умолчанию false)
   ```

### 4. Нажми кнопку "🔗 Пари: вимк." (merge pairs button):
   - Консоль должна показать:
     ```
     btnMergePairs clicked! Current state: false
     Toggled to: true
     applyClientMergeBtnState() called, btn: <button>, clientMergePairs: true
     Button updated. Text: 🔗 Пари: увімк. Classes: btn small btnMergePairs toggled
     Pair Lookup Debug: ...
     clientMergePairs toggle: true
     ```

### 5. Проверь визуальное изменение:
   - Текст кнопки должен измениться с "🔗 Пари: вимк." на "🔗 Пари: увімк."
   - Кнопка должна получить CSS класс "toggled" (зеленая подсветка)
   - Таблица должна перерисоваться и показать две заявки в одной строке:
     - Слева: 🔗 Забір (pickup) — Заявка 1
     - Справа: 🔗 Доставка (delivery) — Заявка 2
     - Зеленый фон (rgba(34,197,94,.04))

### 6. Нажми кнопку еще раз:
   - Текст должен вернуться на "🔗 Пари: вимк."
   - Таблица должна показать заявки отдельными строками
   - localStorage должен обновиться (проверь в DevTools > Application > Local Storage)

## Если что-то не работает

### Проверь консоль браузера:
```javascript
// Проверь, возвращает ли API pairId
fetch("/api/client/requests")
  .then(r => r.json())
  .then(rows => {
    console.log("Rows with pairId:", rows.filter(r => r.pairId));
    console.log("Sample row:", rows[0]);
  });
```

### Проверь переменные:
```javascript
// В консоли браузера:
console.log("clientMergePairs:", clientMergePairs);
console.log("CLIENT_MERGE_PAIRS_KEY:", CLIENT_MERGE_PAIRS_KEY);
console.log("localStorage value:", localStorage.getItem(CLIENT_MERGE_PAIRS_KEY));
console.log("Button element:", document.querySelector("#btnMergePairs"));
```

### Очисти кеш браузера:
- Ctrl+Shift+Delete
- Выбери "Cookies and cached images and files"
- Нажми "Clear data"
- Перезагрузи страницу (Ctrl+F5)

## Если нужна полная отладка

В браузере открой DevTools и добавь точку останова в `btnMergePairs.addEventListener`:

```javascript
// Открой консоль и вставь:
$("#btnMergePairs").addEventListener("click", function() {
  console.log("=== CLICK EVENT ===");
  console.log("clientMergePairs before:", clientMergePairs);
  clientMergePairs = !clientMergePairs;
  console.log("clientMergePairs after:", clientMergePairs);
  localStorage.setItem(CLIENT_MERGE_PAIRS_KEY, clientMergePairs ? "1" : "0");
  console.log("localStorage saved");
  applyClientMergeBtnState();
  console.log("applyClientMergeBtnState called");
  loadMyRequests().catch(err => {
    console.error("loadMyRequests error:", err);
    toast("Помилка");
  });
});
```

## Успешный результат

✅ Кнопка должна менять текст при клике
✅ Консоль должна показывать все console.log сообщения
✅ localStorage должна сохранять значение
✅ Заявки с pairId должны группироваться в 2-колонную таблицу
✅ Пустые заявки должны показываться обычными строками
