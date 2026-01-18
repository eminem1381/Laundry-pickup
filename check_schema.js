const Database = require("better-sqlite3");
const db = new Database("db.sqlite");

console.log("Структура таблиці 'requests':");
console.log("━".repeat(80));

const cols = db.prepare("PRAGMA table_info(requests)").all();

cols.forEach(col => {
  const notNull = col.notnull ? "NOT NULL" : "nullable";
  const pk = col.pk ? "PRIMARY KEY" : "";
  console.log(`${col.name.padEnd(20)} ${col.type.padEnd(15)} ${notNull.padEnd(12)} ${pk}`);
});

console.log("━".repeat(80));
console.log("\nПеревірка: чи є колонка 'status'?");
const hasStatus = cols.some(c => c.name === "status");
console.log(`Результат: ${hasStatus ? "✅ ДА" : "❌ НІ"}`);

const hasStatusUpdatedAt = cols.some(c => c.name === "statusUpdatedAt");
console.log(`Результат (statusUpdatedAt): ${hasStatusUpdatedAt ? "✅ ДА" : "❌ НІ"}`);
