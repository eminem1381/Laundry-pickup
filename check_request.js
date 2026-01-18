const Database = require("better-sqlite3");
const db = new Database("db.sqlite");

const requestId = "zt5zcY13VWVZhdncQirfJ";

console.log(`🔍 Перевірка заявки: ${requestId}\n`);

const request = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);

if (!request) {
  console.log(`❌ Заявка НЕ ЗНАЙДЕНА в базі даних`);
  console.log(`\nПеревірка всіх заявок зі схожим ID:`);
  const similar = db.prepare(`SELECT id, clientName, status FROM requests WHERE id LIKE ?`).all(`%${requestId.slice(0, 10)}%`);
  if (similar.length) {
    console.log(`Знайдено ${similar.length} схожих заявок:`);
    similar.forEach(r => console.log(`  - ${r.id} | clientName: ${r.clientName} | status: ${r.status}`));
  } else {
    console.log(`Схожих заявок не знайдено`);
  }
} else {
  console.log(`✅ Заявка ЗНАЙДЕНА:`);
  console.log(`   ID: ${request.id}`);
  console.log(`   clientName: ${request.clientName}`);
  console.log(`   clientId: ${request.clientId || 'NULL'}`);
  console.log(`   status: ${request.status || 'NULL'}`);
  console.log(`   city: ${request.city}`);
  console.log(`   address: ${request.address}`);
  console.log(`   pickupDate: ${request.pickupDate}`);
  console.log(`   invoiceId: ${request.invoiceId || 'NULL'}`);
  console.log(`   driverId: ${request.driverId || 'NULL'}`);
  
  console.log(`\n📋 Перевірка умов для видалення:`);
  console.log(`   ✓ Заявка існує`);
  console.log(`   ${(request.status || 'new') === 'new' ? '✓' : '❌'} Статус = "new" (поточний: "${request.status || 'new'}")`);
  
  console.log(`\n👤 Перевірка клієнта:`);
  const client = db.prepare(`SELECT * FROM clients WHERE name = ?`).get(request.clientName);
  if (client) {
    console.log(`   ✓ Клієнт знайдений в таблиці clients:`);
    console.log(`     - id: ${client.id}`);
    console.log(`     - name: ${client.name}`);
  } else {
    console.log(`   ⚠️ Клієнт НЕ знайдений в таблиці clients (clientName: "${request.clientName}")`);
  }
  
  console.log(`\n💡 Для видалення цієї заявки:`);
  console.log(`   - session.login повинен дорівнювати: "${request.clientName}"`);
  console.log(`   - status повинен бути: "new" (зараз: "${request.status || 'new'}")`);
}

db.close();
