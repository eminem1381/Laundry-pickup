const Database = require("better-sqlite3");
const { nanoid } = require("nanoid");

const db = new Database("db.sqlite");

// Назви міст для різноманітності
const cities = [
  "Київ", "Львів", "Харків", "Одеса", "Полтава",
  "Вінниця", "Луцьк", "Суми", "Запоріжжя", "Кривий Ріг"
];

// Назви вулиць/адрес
const streets = [
  "вул. Головна",
  "вул. Центральна",
  "бул. Незалежності",
  "вул. Короленка",
  "пр. Перемоги",
  "вул. Шевченка",
  "вул. Грушевського",
  "бул. Лесі Українки",
  "вул. Мазепи",
  "вул. Богдана Хмельницького"
];

// Випадкова адреса
function generateAddress() {
  const city = cities[Math.floor(Math.random() * cities.length)];
  const street = streets[Math.floor(Math.random() * streets.length)];
  const building = Math.floor(Math.random() * 200) + 1;
  const apartment = Math.random() > 0.5 ? `, кв. ${Math.floor(Math.random() * 100) + 1}` : "";
  
  return {
    city,
    address: `${street}, ${building}${apartment}`
  };
}

// Знайти клієнта Client1
const client = db.prepare("SELECT id FROM clients WHERE name = 'Client1'").get();
if (!client) {
  console.error("❌ Клієнт Client1 не знайдено!");
  process.exit(1);
}

console.log(`✅ Знайдено клієнта Client1: ${client.id}`);

// Дата початку (05.01.2026)
const startDate = new Date(2026, 0, 5); // місяць 0-indexed, тому 1 = січень

// Створити 10 точок доставки та заявок
for (let i = 0; i < 10; i++) {
  const { city, address } = generateAddress();
  
  // Дата забору
  const pickupDate = new Date(startDate);
  pickupDate.setDate(startDate.getDate() + i);
  const pickupDateStr = pickupDate.toISOString().split('T')[0];
  
  // Дата повернення (наступний день)
  const returnDate = new Date(pickupDate);
  returnDate.setDate(returnDate.getDate() + 1);
  const returnDateStr = returnDate.toISOString().split('T')[0];
  
  // Створити точку доставки
  const addressId = nanoid();
  const label = `Точка ${i + 1}`;
  
  db.prepare(`
    INSERT INTO client_addresses (id, clientId, label, city, address, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(addressId, client.id, label, city, address, new Date().toISOString());
  
  // Створити заявку
  const requestId = nanoid();
  const invoiceId = nanoid();
  
  db.prepare(`
    INSERT INTO requests (
      id, createdAt, clientName, clientId, city, address, 
      pickupDate, returnDate, bagsCount, status, statusUpdatedAt,
      invoiceId
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    requestId,
    new Date().toISOString(),
    "Client1",
    client.id,
    city,
    address,
    pickupDateStr,
    returnDateStr,
    0,
    "new",
    new Date().toISOString(),
    invoiceId
  );
  
  // Створити накладну 1:1
  db.prepare(`
    INSERT INTO invoices (
      id, createdAt, clientId, requestId, addressText, 
      pickupDate, returnDate, bagsCount, status, total
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    invoiceId,
    new Date().toISOString(),
    client.id,
    requestId,
    `${city} ${address}`,
    pickupDateStr,
    returnDateStr,
    0,
    "open",
    0
  );
  
  console.log(`✅ Заявка ${i + 1}/10: ${city} | Забір: ${pickupDateStr} | Повернення: ${returnDateStr}`);
}

console.log("\n✅ Готово! Створено 10 точок доставки та 10 заявок для Client1");
console.log("📍 Забір: 05.01 — 14.01.2026");
console.log("📦 Повернення: 06.01 — 15.01.2026");
console.log("🔄 Всі статуси: 'new'");

db.close();
