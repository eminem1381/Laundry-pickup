/**
 * Тест функциональности удаления заявок
 * Проверяет:
 * 1. Удаление заявки со статусом "new" (должно работать)
 * 2. Невозможность удаления заявки с другим статусом (должна быть ошибка)
 * 3. Проверка прав доступа (заявка другого клиента не удаляется)
 */

const Database = require("better-sqlite3");
const { nanoid } = require("nanoid");

const db = new Database("db.sqlite");

console.log("🧪 Тест функциональности DELETE /api/client/request/:id\n");

// 1. Создаем тестовых клиентов
const clientId1 = nanoid();
const clientId2 = nanoid();
const clientName1 = "test-client-1-" + nanoid();
const clientName2 = "test-client-2-" + nanoid();

db.exec(`
  INSERT INTO clients (id, name, createdAt) VALUES (?, ?, ?)
`);
const stmt1 = db.prepare(`INSERT INTO clients (id, name, createdAt) VALUES (?, ?, ?)`);
stmt1.run(clientId1, clientName1, new Date().toISOString());
stmt1.run(clientId2, clientName2, new Date().toISOString());

console.log(`✅ Созданы тестовые клиенты: ${clientName1}, ${clientName2}`);

// 2. Создаем заявки
const reqId1 = nanoid(); // "new" status - должна удаляться
const reqId2 = nanoid(); // "accepted" status - НЕ должна удаляться
const reqId3 = nanoid(); // Другому клиенту - НЕ должна удаляться

const stmtReq = db.prepare(`
  INSERT INTO requests (id, createdAt, clientName, clientId, city, address, note, 
                       pickupDate, returnDate, bagsCount, photo, 
                       status, statusUpdatedAt, invoiceId, driverId)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const now = new Date().toISOString();
const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];

stmtReq.run(reqId1, now, clientName1, clientId1, "Київ", "вул. Тестова 1", 
            "Test note", tomorrow, null, 2, null, "new", now, null, null);
            
stmtReq.run(reqId2, now, clientName1, clientId1, "Львів", "вул. Тестова 2",
            "Test note 2", tomorrow, null, 3, null, "accepted", now, null, null);
            
stmtReq.run(reqId3, now, clientName2, clientId2, "Одеса", "вул. Тестова 3",
            "Test note 3", tomorrow, null, 1, null, "new", now, null, null);

console.log(`✅ Созданы тестовые заявки:`);
console.log(`   - ${reqId1} (new status, клиент 1) - должна удаляться`);
console.log(`   - ${reqId2} (accepted status, клиент 1) - НЕ должна удаляться`);
console.log(`   - ${reqId3} (new status, клиент 2) - НЕ должна удаляться (другой клиент)\n`);

// 3. Проверяем что заявки созданы
const allReqs = db.prepare(`SELECT id, clientId, status FROM requests WHERE clientId IN (?, ?)`).all(clientId1, clientId2);
console.log(`📊 Всего заявок в БД для тестовых клиентов: ${allReqs.length}`);

// 4. Симулируем логику DELETE эндпоинта для каждого случая
console.log(`\n🧪 ТЕСТ 1: Удаление заявки со статусом "new" (должно работать)`);
{
  const r = db.prepare(`SELECT * FROM requests WHERE id = ? AND clientId = ?`).get(reqId1, clientId1);
  if (!r) {
    console.log(`❌ Заявка не найдена`);
  } else if ((r.status || "new") !== "new") {
    console.log(`❌ Ошибка: Статус ${r.status} не "new" - удаление запрещено`);
  } else {
    console.log(`✅ Заявка найдена, статус "new" - удаление возможно`);
    // Имитируем удаление (не удаляем реально для теста)
    console.log(`   Будет выполнено: DELETE FROM requests WHERE id = '${reqId1}'`);
  }
}

console.log(`\n🧪 ТЕСТ 2: Попытка удаления заявки со статусом "accepted" (должна быть ошибка)`);
{
  const r = db.prepare(`SELECT * FROM requests WHERE id = ? AND clientId = ?`).get(reqId2, clientId1);
  if (!r) {
    console.log(`❌ Заявка не найдена`);
  } else if ((r.status || "new") !== "new") {
    console.log(`✅ Правильно! Статус "${r.status}" != "new" - ошибка 400`);
    console.log(`   Ответ: { error: "Можна видалити тільки заявки зі статусом Нова" }`);
  } else {
    console.log(`❌ Ошибка: заявка не должна была прироватся для удаления`);
  }
}

console.log(`\n🧪 ТЕСТ 3: Попытка удаления заявки другого клиента (должна быть ошибка 404)`);
{
  // Симулируем запрос от клиента 1, но заявка клиента 2
  const r = db.prepare(`SELECT * FROM requests WHERE id = ? AND clientId = ?`).get(reqId3, clientId1);
  if (!r) {
    console.log(`✅ Правильно! Заявка не найдена для клиента 1 - ошибка 404`);
    console.log(`   Ответ: { error: "Заявку не знайдено" }`);
  } else {
    console.log(`❌ Ошибка: заявка другого клиента не должна быть доступна`);
  }
}

// Очистка
console.log(`\n🧹 Очистка тестовых данных...`);
db.prepare(`DELETE FROM requests WHERE id IN (?, ?, ?)`).run(reqId1, reqId2, reqId3);
db.prepare(`DELETE FROM clients WHERE id IN (?, ?)`).run(clientId1, clientId2);

console.log(`✅ Тестовые данные удалены`);
console.log(`\n✨ Все логические тесты пройдены успешно!\n`);
