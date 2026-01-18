#!/usr/bin/env node

const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'db.sqlite'));

console.log('🔍 Перевірка робочих днів водіїв:\n');

// Get all drivers
const drivers = db.prepare(`SELECT id, login, name FROM users WHERE role = 'driver'`).all();

drivers.forEach(driver => {
  const workdays = db.prepare(`
    SELECT workDate 
    FROM driver_workdays 
    WHERE driverId = ? 
    ORDER BY workDate ASC
  `).all(driver.id);
  
  console.log(`🚗 ${driver.login || driver.name || driver.id.slice(0,8)}`);
  
  if(workdays.length === 0) {
    console.log('   ❌ Немає робочих днів!');
  } else {
    console.log(`   ✅ ${workdays.length} робочих днів:`);
    workdays.slice(0, 5).forEach(w => {
      console.log(`      • ${w.workDate}`);
    });
    if(workdays.length > 5) {
      console.log(`      ... и ще ${workdays.length - 5}`);
    }
  }
  console.log('');
});

// Check upcoming pickup dates
console.log('\n📅 Дати забирання в базі (найближчі 10):');
const pickupDates = db.prepare(`
  SELECT DISTINCT pickupDate 
  FROM requests 
  WHERE pickupDate IS NOT NULL 
  ORDER BY pickupDate ASC 
  LIMIT 10
`).all();

pickupDates.forEach(p => {
  const count = db.prepare(`SELECT COUNT(*) as cnt FROM requests WHERE pickupDate = ?`).get(p.pickupDate);
  console.log(`   ${p.pickupDate}: ${count.cnt} заявок`);
});

// Check if there's overlap
console.log('\n🔗 Перевірка збігу дат:');
if(drivers.length > 0 && pickupDates.length > 0) {
  const hasOverlap = pickupDates.some(pd => {
    return drivers.some(d => {
      const wd = db.prepare(`
        SELECT 1 FROM driver_workdays 
        WHERE driverId = ? AND workDate = ?
      `).get(d.id, pd.pickupDate);
      return wd;
    });
  });
  
  if(hasOverlap) {
    console.log('   ✅ Є збіги між датами заявок та робочими днями водіїв');
  } else {
    console.log('   ❌ НЕ МА ЗБІГІВ! Водії не мають робочих днів на дати заявок');
  }
}

db.close();
