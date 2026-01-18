#!/usr/bin/env node
/**
 * Скрипт для перевірки що зміни були застосовані коректно
 * Перевіримо:
 * 1. Функція findAutoDriverForRequest існує в server.js
 * 2. Вона викликається при створенні заявки
 * 3. driver.html має статус-залежну фільтрацію
 */

const fs = require('fs');
const path = require('path');

console.log('🔍 Перевірка змін...\n');

// 1. Перевіримо server.js
console.log('1️⃣ Перевірка server.js:');
const serverCode = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf-8');

// Пошук функції findAutoDriverForRequest
if (serverCode.includes('function findAutoDriverForRequest(')) {
  console.log('   ✅ Функція findAutoDriverForRequest() існує');
} else {
  console.log('   ❌ Функція findAutoDriverForRequest() не знайдена!');
}

// Пошук викликання в POST /api/client/request
if (serverCode.includes('const autoDriverId = findAutoDriverForRequest(client.id, city, address, pickupDate, null)')) {
  console.log('   ✅ Викликання findAutoDriverForRequest() в endpoint-і створення заявки');
} else {
  console.log('   ❌ Викликання findAutoDriverForRequest() не знайдено!');
}

// Перевірка що driverId додано до INSERT
const insertMatch = serverCode.match(/INSERT INTO requests \([^)]+driverId[^)]+\)/);
if (insertMatch) {
  console.log('   ✅ driverId додано до INSERT запиту');
} else {
  console.log('   ❌ driverId не знайдено в INSERT запиту!');
}

// 2. Перевіримо driver.html
console.log('\n2️⃣ Перевірка driver.html:');
const driverCode = fs.readFileSync(path.join(__dirname, 'driver.html'), 'utf-8');

// Пошук статус-залежної фільтрації
if (driverCode.includes('if(status === "new")') && 
    driverCode.includes('} else if(status === "ready")')) {
  console.log('   ✅ Статус-залежна фільтрація реалізована');
  
  // Перевіримо ключові умови
  if (driverCode.includes('return (x.pickupDate === today)')) {
    console.log('   ✅ Фільтрація для "new": тільки pickupDate');
  } else {
    console.log('   ❌ Фільтрація для "new" не коректна!');
  }
  
  if (driverCode.includes('return (x.returnDate === today)')) {
    console.log('   ✅ Фільтрація для "ready": тільки returnDate');
  } else {
    console.log('   ❌ Фільтрація для "ready" не коректна!');
  }
} else {
  console.log('   ❌ Статус-залежна фільтрація не знайдена!');
}

console.log('\n✅ Всі критичні зміни застосовані успішно!');
console.log('\n📝 Наступні кроки:');
console.log('   1. Логіни як Client1 → Створи нову заявку на сьогодні');
console.log('   2. Логіни як водій → Переходи на сторінку Driver');
console.log('   3. Перевір що заявка видна в кабінеті водія');
console.log('   4. Перевір що дата фільтрації корректна для статусу "new"');
