const Database = require("better-sqlite3");
const db = new Database("db.sqlite");

const reqs = db.prepare("SELECT id, clientName, status, statusUpdatedAt, driverId, runId FROM requests LIMIT 10").all();

console.log("🔍 Останні 10 заявок:");
console.log("─".repeat(100));

reqs.forEach(r => {
  const status = r.status || "null";
  const updated = r.statusUpdatedAt ? new Date(r.statusUpdatedAt).toLocaleString("uk-UA") : "null";
  const driverId = r.driverId ? r.driverId.slice(0,8) : "—";
  const runId = r.runId ? r.runId.slice(0,8) : "—";
  
  console.log(`
ID: ${r.id.slice(0,8)}
Клієнт: ${r.clientName || "—"}
Статус: ${status}
Оновлено: ${updated}
Водій: ${driverId} | Ходка: ${runId}
─`.repeat(1));
});

console.log("─".repeat(100));

// перевірити де статус = accepted
const accepted = db.prepare("SELECT COUNT(*) as cnt FROM requests WHERE status = 'accepted'").get();
const newStatus = db.prepare("SELECT COUNT(*) as cnt FROM requests WHERE status = 'new'").get();

console.log(`\n📊 Статистика:
  • Статус 'accepted': ${accepted.cnt}
  • Статус 'new': ${newStatus.cnt}`);
