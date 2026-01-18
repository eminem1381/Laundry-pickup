#!/usr/bin/env node

const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'db.sqlite'));

// Get statistics
const stats = db.prepare(`
  SELECT 
    COUNT(*) as total,
    COUNT(CASE WHEN driverId IS NOT NULL THEN 1 END) as assigned,
    COUNT(CASE WHEN driverId IS NULL THEN 1 END) as unassigned
  FROM requests
`).get();

console.log('📊 Статистика заявок:');
console.log(`   Всього заявок: ${stats.total}`);
console.log(`   Призначено водію: ${stats.assigned}`);
console.log(`   Без водія: ${stats.unassigned}`);

// Get recent requests with details
const recent = db.prepare(`
  SELECT 
    id,
    clientName,
    city,
    address,
    pickupDate,
    returnDate,
    status,
    driverId,
    createdAt
  FROM requests
  ORDER BY createdAt DESC
  LIMIT 5
`).all();

if(recent.length > 0){
  console.log('\n📋 Останні 5 заявок:');
  recent.forEach((r, i) => {
    console.log(`\n   ${i+1}. ${r.clientName || '—'}`);
    console.log(`      ID: ${r.id.slice(0,8)}`);
    console.log(`      Адреса: ${r.city} ${r.address}`);
    console.log(`      Забір: ${r.pickupDate || '—'} | Повернення: ${r.returnDate || '—'}`);
    console.log(`      Статус: ${r.status || 'new'}`);
    console.log(`      Водій: ${r.driverId ? r.driverId.slice(0,8) : 'НЕ ПРИЗНАЧЕНО'}`);
  });
} else {
  console.log('\n⚠️  Немає заявок в БД');
}

// Get available drivers
const drivers = db.prepare(`
  SELECT id, login, name 
  FROM users 
  WHERE role = 'driver'
`).all();

console.log(`\n🚗 Доступні водії: ${drivers.length}`);
drivers.forEach(d => {
  console.log(`   • ${d.login} (${d.name || '—'})`);
});

// Get clients
const clients = db.prepare(`
  SELECT id, name 
  FROM clients
`).all();

console.log(`\n👥 Клієнти: ${clients.length}`);
clients.forEach(c => {
  console.log(`   • ${c.name}`);
});

db.close();
