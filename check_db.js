const db = require('better-sqlite3')('./db.sqlite');

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();

console.log('\n📊 Таблиці в базі даних:\n');
tables.forEach(t => {
  const columns = db.prepare(`PRAGMA table_info(${t.name})`).all();
  console.log(`✓ ${t.name} (${columns.length} колонок)`);
});

console.log('\n✅ База даних OK\n');
