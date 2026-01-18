const Database = require("better-sqlite3");
const db = new Database("db.sqlite");
const { nanoid } = require("nanoid");

// Беремо першу заявку
const req = db.prepare("SELECT id FROM requests LIMIT 1").get();
if (!req) {
  console.log("❌ Немає заявок у БД");
  process.exit(1);
}

console.log(`Тестуємо заявку: ${req.id}`);
console.log("Поточні дані:");

const before = db.prepare("SELECT id, status, statusUpdatedAt, driverId, runId FROM requests WHERE id = ?").get(req.id);
console.log(before);

// Спробуємо оновити як в /api/laundry/assign
const testDriverId = nanoid();
const testRunId = nanoid();
const now = new Date().toISOString();

console.log("\n🔄 Оновлюємо...");
console.log(`  status = 'accepted'`);
console.log(`  statusUpdatedAt = '${now}'`);
console.log(`  driverId = '${testDriverId}'`);
console.log(`  runId = '${testRunId}'`);

db.prepare(`
  UPDATE requests 
  SET driverId = ?, runId = ?, status = 'accepted', statusUpdatedAt = ? 
  WHERE id = ?
`).run(testDriverId, testRunId, now, req.id);

const after = db.prepare("SELECT id, status, statusUpdatedAt, driverId, runId FROM requests WHERE id = ?").get(req.id);
console.log("\n✅ Після оновлення:");
console.log(after);

console.log("\nПеревірка: статус='accepted'?", after.status === 'accepted' ? "✅ ДА" : `❌ НІ (=${after.status})`);
