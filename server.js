require("dotenv").config();

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const Database = require("better-sqlite3");
const { nanoid } = require("nanoid");
const { z } = require("zod");
const ExcelJS = require("exceljs");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const mime = require("mime-types");

const app = express();

// =======================
// sanity: Node 18+ (fetch/FormData/Blob)
// =======================
if (typeof fetch !== "function" || typeof FormData === "undefined" || typeof Blob === "undefined") {
  console.error("❌ Потрібен Node 18+ (fetch/FormData/Blob). Перевір: node -v");
}

// =======================
// CORS + JSON
// =======================
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true}));

// =======================
// sessions
// =======================
app.use(
  session({
    secret: process.env.SESSION_SECRET || "CHANGE_ME_TO_LONG_RANDOM_SECRET",
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax" },
  })
);

// =======================
// uploads
// =======================
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);
app.use("/uploads", express.static(UPLOAD_DIR));

// =======================
// database
// =======================
const db = new Database("db.sqlite");
db.pragma("journal_mode = WAL");

// ---------- base tables ----------
db.exec(`
  CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY,
    createdAt TEXT,
    city TEXT,
    address TEXT,
    note TEXT
  );

  CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE,
    createdAt TEXT
  );

  CREATE TABLE IF NOT EXISTS client_addresses (
    id TEXT PRIMARY KEY,
    clientId TEXT,
    label TEXT,
    city TEXT,
    address TEXT,
    defaultNote TEXT,
    contactName TEXT,
    contactPhone TEXT,
    createdAt TEXT,
    FOREIGN KEY(clientId) REFERENCES clients(id)
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK(role IN ('admin','laundry','client','driver')),
    login TEXT NOT NULL UNIQUE,
    name TEXT,
    phone TEXT,
    passHash TEXT NOT NULL,
    createdAt TEXT
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    unit TEXT NOT NULL CHECK(unit IN ('kg','pcs')),
    basePrice REAL NOT NULL DEFAULT 0,
    createdAt TEXT
  );

  CREATE TABLE IF NOT EXISTS client_prices (
    id TEXT PRIMARY KEY,
    clientId TEXT NOT NULL,
    productId TEXT NOT NULL,
    price REAL NOT NULL,
    createdAt TEXT,
    UNIQUE(clientId, productId),
    FOREIGN KEY(clientId) REFERENCES clients(id),
    FOREIGN KEY(productId) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    createdAt TEXT,
    clientId TEXT NOT NULL,
    requestId TEXT UNIQUE, -- 1 заявка = 1 накладна
    addressText TEXT,
    pickupDate TEXT,
    returnDate TEXT,
    bagsCount INTEGER,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'open', -- open/closed
    total REAL NOT NULL DEFAULT 0,
    FOREIGN KEY(clientId) REFERENCES clients(id)
  );

  CREATE TABLE IF NOT EXISTS invoice_items (
    id TEXT PRIMARY KEY,
    invoiceId TEXT NOT NULL,
    productId TEXT NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    weightKg REAL NOT NULL DEFAULT 0,
    unitPrice REAL NOT NULL DEFAULT 0,
    lineTotal REAL NOT NULL DEFAULT 0,
    note TEXT,
    createdAt TEXT,
    FOREIGN KEY(invoiceId) REFERENCES invoices(id),
    FOREIGN KEY(productId) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS invoice_client_items (
    id TEXT PRIMARY KEY,
    invoiceId TEXT NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL CHECK(unit IN ('kg','pcs')),
    qty INTEGER NOT NULL DEFAULT 0,
    weightKg REAL NOT NULL DEFAULT 0,
    note TEXT,
    createdAt TEXT,
    FOREIGN KEY(invoiceId) REFERENCES invoices(id)
  );

  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    clientId TEXT NOT NULL,
    invoiceId TEXT,
    amount REAL NOT NULL,
    createdAt TEXT,
    note TEXT,
    FOREIGN KEY(clientId) REFERENCES clients(id),
    FOREIGN KEY(invoiceId) REFERENCES invoices(id)
  );

  CREATE TABLE IF NOT EXISTS driver_locations (
    driverId TEXT PRIMARY KEY,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    updatedAt TEXT
  );

  CREATE TABLE IF NOT EXISTS driver_runs (
    id TEXT PRIMARY KEY,
    title TEXT,
    driverId TEXT NOT NULL,
    runNo INTEGER NOT NULL DEFAULT 1, -- 1/2/3
    runDate TEXT NOT NULL, -- yyyy-mm-dd
    status TEXT NOT NULL DEFAULT 'open', -- open/closed
    createdAt TEXT,
    FOREIGN KEY(driverId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS driver_workdays (
    id TEXT PRIMARY KEY,
    driverId TEXT NOT NULL,
    workDate TEXT NOT NULL, -- yyyy-mm-dd
    createdAt TEXT,
    UNIQUE(driverId, workDate),
    FOREIGN KEY(driverId) REFERENCES users(id)
  );
`);

// ---------- safe add columns to invoices ----------
const invoiceCols = db.prepare("PRAGMA table_info(invoices)").all().map((c) => c.name);
function addInvoiceCol(name, sql) {
  if (!invoiceCols.includes(name)) db.exec(sql);
}
addInvoiceCol("requestId", "ALTER TABLE invoices ADD COLUMN requestId TEXT;");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_requestId ON invoices(requestId);");
addInvoiceCol("addressText", "ALTER TABLE invoices ADD COLUMN addressText TEXT;");
addInvoiceCol("pickupDate", "ALTER TABLE invoices ADD COLUMN pickupDate TEXT;");
addInvoiceCol("returnDate", "ALTER TABLE invoices ADD COLUMN returnDate TEXT;");
addInvoiceCol("bagsCount", "ALTER TABLE invoices ADD COLUMN bagsCount INTEGER;");
addInvoiceCol("note", "ALTER TABLE invoices ADD COLUMN note TEXT;");
addInvoiceCol("weightKg", "ALTER TABLE invoices ADD COLUMN weightKg REAL DEFAULT 0;");
addInvoiceCol("status", "ALTER TABLE invoices ADD COLUMN status TEXT NOT NULL DEFAULT 'open';");
addInvoiceCol("total", "ALTER TABLE invoices ADD COLUMN total REAL NOT NULL DEFAULT 0;");

// ---------- safe add columns to requests ----------
const reqCols = db.prepare("PRAGMA table_info(requests)").all().map((c) => c.name);
function addReqCol(name, sql) {
  if (!reqCols.includes(name)) db.exec(sql);
}

addReqCol("pickupDate", "ALTER TABLE requests ADD COLUMN pickupDate TEXT;");
addReqCol("returnDate", "ALTER TABLE requests ADD COLUMN returnDate TEXT;");
addReqCol("bagsCount", "ALTER TABLE requests ADD COLUMN bagsCount INTEGER;");
addReqCol("photo", "ALTER TABLE requests ADD COLUMN photo TEXT;");

addReqCol("clientName", "ALTER TABLE requests ADD COLUMN clientName TEXT;");
addReqCol("clientId", "ALTER TABLE requests ADD COLUMN clientId TEXT;");

addReqCol("invoiceId", "ALTER TABLE requests ADD COLUMN invoiceId TEXT;");

addReqCol("status", "ALTER TABLE requests ADD COLUMN status TEXT;");
addReqCol("statusUpdatedAt", "ALTER TABLE requests ADD COLUMN statusUpdatedAt TEXT;");

// telegram message linkage
addReqCol("tgChatId", "ALTER TABLE requests ADD COLUMN tgChatId TEXT;");
addReqCol("tgMessageId", "ALTER TABLE requests ADD COLUMN tgMessageId INTEGER;");
addReqCol("tgHasMedia", "ALTER TABLE requests ADD COLUMN tgHasMedia INTEGER;");

// driver + run
addReqCol("driverId", "ALTER TABLE requests ADD COLUMN driverId TEXT;");
addReqCol("runId", "ALTER TABLE requests ADD COLUMN runId TEXT;");

// driver result fields
addReqCol("driverNote", "ALTER TABLE requests ADD COLUMN driverNote TEXT;");
addReqCol("isPaidToDriver", "ALTER TABLE requests ADD COLUMN isPaidToDriver INTEGER;");
addReqCol("deliveredAt", "ALTER TABLE requests ADD COLUMN deliveredAt TEXT;");
// pairing
addReqCol("pairId", "ALTER TABLE requests ADD COLUMN pairId TEXT;");
addReqCol("pairRole", "ALTER TABLE requests ADD COLUMN pairRole TEXT;");
addReqCol("pairKey", "ALTER TABLE requests ADD COLUMN pairKey TEXT;");

// ---------- safe add columns to users (phone exists in CREATE, but for old db.sqlite) ----------
const userCols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
function addUserCol(name, sql) {
  if (!userCols.includes(name)) db.exec(sql);
}
addUserCol("name", "ALTER TABLE users ADD COLUMN name TEXT;");
addUserCol("phone", "ALTER TABLE users ADD COLUMN phone TEXT;");
addUserCol("salaryPerVisit", "ALTER TABLE users ADD COLUMN salaryPerVisit REAL DEFAULT 50.0;");
addUserCol("salaryPerKg", "ALTER TABLE users ADD COLUMN salaryPerKg REAL DEFAULT 1.0;");

// ---------- safe add columns to clients ----------
const clientCols = db.prepare("PRAGMA table_info(clients)").all().map((c) => c.name);
function addClientCol(name, sql) {
  if (!clientCols.includes(name)) db.exec(sql);
}
addClientCol("pricePerKg", "ALTER TABLE clients ADD COLUMN pricePerKg REAL DEFAULT 30.0;");
addClientCol("deliveryPrice", "ALTER TABLE clients ADD COLUMN deliveryPrice REAL DEFAULT 50.0;");
addClientCol("specifications", "ALTER TABLE clients ADD COLUMN specifications TEXT;");

// ---------- safe add columns to client_addresses ----------
const clientAddrCols = db.prepare("PRAGMA table_info(client_addresses)").all().map((c) => c.name);
function addClientAddrCol(name, sql) {
  if (!clientAddrCols.includes(name)) db.exec(sql);
}
addClientAddrCol("contactName", "ALTER TABLE client_addresses ADD COLUMN contactName TEXT;");
addClientAddrCol("contactPhone", "ALTER TABLE client_addresses ADD COLUMN contactPhone TEXT;");
addClientAddrCol("defaultDriverId", "ALTER TABLE client_addresses ADD COLUMN defaultDriverId TEXT;");
addClientAddrCol("routeOrder", "ALTER TABLE client_addresses ADD COLUMN routeOrder INTEGER;");
addClientAddrCol("routeTag", "ALTER TABLE client_addresses ADD COLUMN routeTag TEXT;");
addClientAddrCol("scheduleType", "ALTER TABLE client_addresses ADD COLUMN scheduleType TEXT DEFAULT 'on_demand';");
addClientAddrCol("executionHours", "ALTER TABLE client_addresses ADD COLUMN executionHours INTEGER DEFAULT 48;");

// Оновлюємо всі існуючі точки: встановлюємо 48 годин (2 дні) за умовчанням для усіх
db.prepare("UPDATE client_addresses SET executionHours = 48 WHERE executionHours IS NULL OR executionHours = 0 OR executionHours != 48;").run();

// ---------- safe add columns to driver_locations ----------
const drvLocCols = db.prepare("PRAGMA table_info(driver_locations)").all().map((c) => c.name);
function addDrvLocCol(name, sql) {
  if (!drvLocCols.includes(name)) db.exec(sql);
}
addDrvLocCol("updatedAt", "ALTER TABLE driver_locations ADD COLUMN updatedAt TEXT;");

// =======================
// BOOTSTRAP FIRST ADMIN (create once if no admin)
// =======================
function bootstrapAdmin() {
  const hasAdmin = db.prepare(`SELECT id FROM users WHERE role='admin' LIMIT 1`).get();
  if (hasAdmin) return;

  const login = String(process.env.BOOTSTRAP_ADMIN_LOGIN || "admin").trim();
  const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || "").trim();
  const name = String(process.env.BOOTSTRAP_ADMIN_NAME || "Admin").trim();

  if (!password || password.length < 4) {
    console.warn("⚠️ BOOTSTRAP_ADMIN_PASSWORD не заданий або <4. Адмін НЕ створений.");
    return;
  }

  const exists = db.prepare(`SELECT id FROM users WHERE login=? LIMIT 1`).get(login);
  if (exists) {
    console.warn("⚠️ Логін bootstrap admin вже існує, але адміна нема (дивно).");
    return;
  }

  const id = nanoid();
  const passHash = bcrypt.hashSync(password, 10);

  db.prepare(`
    INSERT INTO users (id, role, login, name, phone, passHash, createdAt)
    VALUES (?, 'admin', ?, ?, NULL, ?, ?)
  `).run(id, login, name, passHash, new Date().toISOString());

  console.log(`✅ Створено першого admin: ${login}`);
}
bootstrapAdmin();

// =======================
// multer
// =======================
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname || "");
    cb(null, Date.now() + "-" + nanoid() + ext);
  },
});
const upload = multer({ storage });
const parseForm = multer().none();
// =======================
// helpers
// =======================
function isoTodayLocal() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function statusLabel(s) {
  const map = {
    new: "🆕 Забір брудної білизни",
    accepted: "✅ Водій забрав брудну білизну",
    onway: "🚗 Курʼєр виїхав",
    inwork: "🧺 В роботі",
    ready: "📦 Готово",
    delivered: "🏁 Доставлено",
    not_delivered: "⚠️ Доставка перенесена",
    pickup_postponed: "⏳ Забір перенесений",
    canceled: "❌ Скасовано",
  };
  return map[s] || s;
}

function canEditDraft(status) {
  const s = String(status || "new").toLowerCase();
  // драфт редагуємо до моменту “у водія”
  return ["new", "accepted"].includes(s);
}

function recalcInvoiceTotal(invoiceId) {
  const sum = db
    .prepare(`SELECT COALESCE(SUM(lineTotal),0) AS s FROM invoice_items WHERE invoiceId = ?`)
    .get(invoiceId).s;

  db.prepare(`UPDATE invoices SET total = ? WHERE id = ?`).run(sum, invoiceId);
  return Number(sum || 0);
}

function getClientPrice(clientId, productId) {
  const cp = db.prepare(`SELECT price FROM client_prices WHERE clientId = ? AND productId = ?`).get(clientId, productId);
  if (cp && cp.price != null) return Number(cp.price);
  const p = db.prepare(`SELECT basePrice FROM products WHERE id = ?`).get(productId);
  return p ? Number(p.basePrice) : 0;
}

function getDebtByClientId(clientId) {
  const invoicesSum = db.prepare(`SELECT COALESCE(SUM(total),0) AS s FROM invoices WHERE clientId = ?`).get(clientId).s;
  const paymentsSum = db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE clientId = ?`).get(clientId).s;
  const invoicesTotal = Number(invoicesSum || 0);
  const paymentsTotal = Number(paymentsSum || 0);
  return {
    invoicesTotal,
    paymentsTotal,
    debt: invoicesTotal - paymentsTotal, // >0 борг, <0 переплата
  };
}

function ensureClientByLogin(login) {
  const name = String(login || "").trim();
  let c = db.prepare(`SELECT * FROM clients WHERE name = ?`).get(name);
  if (c) return c;
  const id = nanoid();
  db.prepare(`INSERT INTO clients (id, name, createdAt) VALUES (?, ?, ?)`).run(id, name, new Date().toISOString());
  return db.prepare(`SELECT * FROM clients WHERE id = ?`).get(id);
}

function normalizePhone(p) {
  const s = String(p || "").trim();
  const cleaned = s.replace(/[^\d+]/g, "");
  if (cleaned.startsWith("00")) return "+" + cleaned.slice(2);
  return cleaned;
}

function makeLoginForDriver(login, phone) {
  const l = String(login || "").trim();
  if (l) return l;
  const ph = normalizePhone(phone);
  return ph; // phone as login
}

function normalizeAddressKey(city, address) {
  return `${String(city || "").trim().toLowerCase()}|${String(address || "").trim().toLowerCase()}`;
}

function driverHasWorkday(driverId, workDate) {
  if (!driverId || !workDate) return false;
  const drv = db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'driver'`).get(driverId);
  if (!drv) return false;
  const wd = db.prepare(`SELECT 1 FROM driver_workdays WHERE driverId = ? AND workDate = ?`).get(driverId, workDate);
  return !!wd;
}

function findAutoDriverForRequest(clientId, city, address, pickupDate, returnDate) {
  const cityNorm = city || "";
  const addrNorm = address || "";

  // 1) пріоритет — закріплений водій для адреси, якщо має робочий день
  if (clientId) {
    const addrRow = db
      .prepare(
        `SELECT defaultDriverId FROM client_addresses WHERE clientId = ? AND lower(city) = lower(?) AND lower(address) = lower(?) ORDER BY createdAt DESC LIMIT 1`
      )
      .get(clientId, cityNorm, addrNorm);

    if (addrRow?.defaultDriverId && driverHasWorkday(addrRow.defaultDriverId, pickupDate)) return addrRow.defaultDriverId;
    if (addrRow?.defaultDriverId && returnDate && driverHasWorkday(addrRow.defaultDriverId, returnDate)) return addrRow.defaultDriverId;
  }

  // 2) fallback — будь-який водій з робочим днем на дату забору/повернення
  if (pickupDate) {
    const wd = db
      .prepare(`SELECT driverId FROM driver_workdays WHERE workDate = ? ORDER BY createdAt ASC LIMIT 1`)
      .get(pickupDate);
    if (wd?.driverId && driverHasWorkday(wd.driverId, pickupDate)) return wd.driverId;
  }

  if (returnDate) {
    const wd = db
      .prepare(`SELECT driverId FROM driver_workdays WHERE workDate = ? ORDER BY createdAt ASC LIMIT 1`)
      .get(returnDate);
    if (wd?.driverId && driverHasWorkday(wd.driverId, returnDate)) return wd.driverId;
  }

  return null;
}

function pairRoleFromStatus(status) {
  const s = String(status || "new").toLowerCase();
  return ["ready", "delivered", "not_delivered"].includes(s) ? "delivery" : "pickup";
}

function enforceSinglePickupPerDay(clientId, city, address, pickupDate, excludeId = null) {
  if (!clientId || !pickupDate) return null;
  const sql = excludeId
    ? `SELECT id FROM requests WHERE clientId = ? AND lower(city) = lower(?) AND lower(address) = lower(?) AND pickupDate = ? AND id != ? LIMIT 1`
    : `SELECT id FROM requests WHERE clientId = ? AND lower(city) = lower(?) AND lower(address) = lower(?) AND pickupDate = ? LIMIT 1`;
  const params = excludeId
    ? [clientId, city || "", address || "", pickupDate, excludeId]
    : [clientId, city || "", address || "", pickupDate];
  const conflict = db.prepare(sql).get(...params);
  return conflict ? conflict.id : null;
}

function autoPairForRequest(requestId) {
  try {
    const r = db
      .prepare(
        `SELECT id, clientId, city, address, pickupDate, returnDate, status, pairId
         FROM requests WHERE id = ?`
      )
      .get(requestId);
    if (!r || !r.clientId || !r.city || !r.address) return;

    const pairKey = normalizeAddressKey(r.city, r.address);

    let partner = null;
    if (r.pickupDate) {
      partner = db
        .prepare(
          `SELECT id, clientId, city, address, pickupDate, returnDate, status, pairId
           FROM requests
           WHERE id != ? AND clientId = ? AND lower(city) = lower(?) AND lower(address) = lower(?) AND returnDate = ?
           LIMIT 1`
        )
        .get(requestId, r.clientId, r.city, r.address, r.pickupDate);
    }

    if (!partner && r.returnDate) {
      partner = db
        .prepare(
          `SELECT id, clientId, city, address, pickupDate, returnDate, status, pairId
           FROM requests
           WHERE id != ? AND clientId = ? AND lower(city) = lower(?) AND lower(address) = lower(?) AND pickupDate = ?
           LIMIT 1`
        )
        .get(requestId, r.clientId, r.city, r.address, r.returnDate);
    }

    if (!partner) {
      if (r.pairId) {
        db.prepare(`UPDATE requests SET pairId = NULL, pairRole = NULL, pairKey = ? WHERE pairId = ?`).run(pairKey, r.pairId);
      } else {
        db.prepare(`UPDATE requests SET pairId = NULL, pairRole = NULL, pairKey = ? WHERE id = ?`).run(pairKey, requestId);
      }
      return;
    }

    const pairId = r.pairId || partner.pairId || nanoid();
    db.prepare(`UPDATE requests SET pairId = ?, pairRole = ?, pairKey = ? WHERE id = ?`).run(
      pairId,
      pairRoleFromStatus(r.status),
      pairKey,
      requestId
    );
    db.prepare(`UPDATE requests SET pairId = ?, pairRole = ?, pairKey = ? WHERE id = ?`).run(
      pairId,
      pairRoleFromStatus(partner.status),
      pairKey,
      partner.id
    );
  } catch (e) {
    console.error("autoPairForRequest error", e?.message || e);
  }
}

// Periodically rebuild pairs for all requests (safety net for legacy records)
function rePairAllRequests() {
  try {
    const rows = db
      .prepare(
        `SELECT id, clientId, city, address, pickupDate, returnDate, status, pairId
         FROM requests
         WHERE clientId IS NOT NULL`
      )
      .all();

    const groups = {};
    for (const r of rows) {
      const k = normalizeAddressKey(r.city, r.address);
      (groups[k] = groups[k] || []).push(r);
    }

    const visited = new Set();
    const updatePair = db.prepare(`UPDATE requests SET pairId = ?, pairRole = ? WHERE id = ?`);
    let paired = 0;

    for (const list of Object.values(groups)) {
      for (const r of list) {
        if (visited.has(r.id)) continue;
        const partner = list.find(
          (p) =>
            p.id !== r.id &&
            !visited.has(p.id) &&
            ((p.returnDate && p.returnDate === r.pickupDate) || (r.returnDate && r.returnDate === p.pickupDate))
        );
        if (!partner) continue;

        const pairId = r.pairId || partner.pairId || nanoid();
        const roleA = pairRoleFromStatus(r.status);
        const roleB = pairRoleFromStatus(partner.status);

        updatePair.run(pairId, roleA, r.id);
        updatePair.run(pairId, roleB, partner.id);

        visited.add(r.id);
        visited.add(partner.id);
        paired += 1;
      }
    }

    return paired;
  } catch (e) {
    console.error("rePairAllRequests error", e?.message || e);
    return 0;
  }
}

// =======================
// AUTH middleware
// =======================
function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Не авторизовано" });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    console.log(`🔐 requireRole: roles=${JSON.stringify(roles)}, userId=${req.session.userId}, sessionRole=${req.session.role}`);
    
    if (!req.session.userId) {
      console.log(`❌ requireRole: No userId in session`);
      return res.status(401).json({ error: "Не авторизовано" });
    }
    
    if (!roles.includes(req.session.role)) {
      console.log(`❌ requireRole: Role "${req.session.role}" not in allowed roles ${JSON.stringify(roles)}`);
      return res.status(403).json({ error: "Немає доступу" });
    }
    
    console.log(`✅ requireRole: Access granted for role "${req.session.role}"`);
    next();
  };
}

// =======================
// PAGE GUARDS (через /login)
// =======================
function pageGuard(role) {
  return (req, res, next) => {
    if (!req.session.userId) return res.redirect("/login");
    if (role && req.session.role !== role) return res.redirect("/login");
    next();
  };
}

// =======================
// Telegram (native FormData/Blob, NO form-data package)
// =======================
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN || "";
const TG_CHAT_ID = process.env.TG_CHAT_ID || "";
let TG_LAST_UPDATE_ID = 0;
let TG_POLL_RUNNING = false;

function tgApiUrl(method) {
  return `https://api.telegram.org/bot${TG_BOT_TOKEN}/${method}`;
}

async function tgReadJson(res) {
  const txt = await res.text().catch(() => "");
  try {
    return JSON.parse(txt);
  } catch {
    return { ok: false, raw: txt };
  }
}

async function tgPostJson(method, payload) {
  if (!TG_BOT_TOKEN) return null;
  const res = await fetch(tgApiUrl(method), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await tgReadJson(res);
  if (!res.ok || !data?.ok) {
    console.error(`Telegram ${method} error:`, res.status, data);
    return null;
  }
  return data;
}

async function tgPostMultipart(method, form) {
  if (!TG_BOT_TOKEN) return null;
  const res = await fetch(tgApiUrl(method), { method: "POST", body: form });
  const data = await tgReadJson(res);
  if (!res.ok || !data?.ok) {
    console.error(`Telegram ${method} error:`, res.status, data);
    return null;
  }
  return data;
}

async function tgSendMessage(text, replyMarkup = null) {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return null;
  const payload = { chat_id: TG_CHAT_ID, text, disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return tgPostJson("sendMessage", payload);
}

async function tgSendPhoto(localFilePath, caption = "", replyMarkup = null) {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return null;
  if (!fs.existsSync(localFilePath)) return null;

  const buffer = fs.readFileSync(localFilePath);
  const filename = path.basename(localFilePath);
  const contentType = mime.lookup(localFilePath) || "application/octet-stream";

  const form = new FormData();
  form.append("chat_id", TG_CHAT_ID);
  if (caption) form.append("caption", caption);
  if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));
  form.append("photo", new Blob([buffer], { type: contentType }), filename);

  return tgPostMultipart("sendPhoto", form);
}

async function tgSendDocument(localFilePath, caption = "", replyMarkup = null) {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return null;
  if (!fs.existsSync(localFilePath)) return null;

  const buffer = fs.readFileSync(localFilePath);
  const filename = path.basename(localFilePath);
  const contentType = mime.lookup(localFilePath) || "application/octet-stream";

  const form = new FormData();
  form.append("chat_id", TG_CHAT_ID);
  if (caption) form.append("caption", caption);
  if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));
  form.append("document", new Blob([buffer], { type: contentType }), filename);

  return tgPostMultipart("sendDocument", form);
}

async function tgAnswerCallbackQuery(callback_query_id, text = "") {
  if (!TG_BOT_TOKEN) return null;
  return tgPostJson("answerCallbackQuery", { callback_query_id, text, show_alert: false });
}

async function tgEditMessageText(chatId, messageId, text, replyMarkup = null) {
  const payload = { chat_id: chatId, message_id: messageId, text, disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return tgPostJson("editMessageText", payload);
}

async function tgEditMessageCaption(chatId, messageId, caption, replyMarkup = null) {
  const payload = { chat_id: chatId, message_id: messageId, caption };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return tgPostJson("editMessageCaption", payload);
}

function buildStatusKeyboard(requestId, currentStatus = "new") {
  const mk = (st, text) => ({
    text: (currentStatus === st ? "∙ " : "") + text,
    callback_data: `st:${requestId}:${st}`,
  });
  return {
    inline_keyboard: [
      [mk("accepted", "✅ Водій забрав брудну білизну"), mk("onway", "🚗 Виїхав")],
      [mk("inwork", "🧺 В роботі"), mk("ready", "📦 Готово")],
      [mk("delivered", "🏁 Доставлено"), mk("canceled", "❌ Скасовано")],
    ],
  };
}

function buildRequestText(r) {
  const bags = r.bagsCount != null ? Number(r.bagsCount) : 0;
  return (
    `🧺 Заявка\n` +
    `ID: ${r.id}\n` +
    `Статус: ${statusLabel(r.status || "new")}\n` +
    `Клієнт: ${r.clientName || "—"}\n` +
    `Забір: ${r.pickupDate || "—"}\n` +
    `Повернення: ${r.returnDate || "—"}\n` +
    `Мішки: ${bags}\n` +
    `Місто: ${r.city || "—"}\n` +
    `Адреса: ${r.address || "—"}\n` +
    `Примітка: ${r.note ? r.note : "—"}`
  );
}

async function refreshTelegramMessage(requestId) {
  try {
    const r = db
      .prepare(
        `SELECT id, clientName, city, address, note, pickupDate, returnDate, bagsCount, status,
                tgChatId, tgMessageId, tgHasMedia
         FROM requests
         WHERE id = ?`
      )
      .get(requestId);

    if (!r || !r.tgChatId || !r.tgMessageId) return;

    const text = buildRequestText(r);
    const kb = buildStatusKeyboard(r.id, r.status || "new");

    if (r.tgHasMedia) await tgEditMessageCaption(r.tgChatId, r.tgMessageId, text, kb);
    else await tgEditMessageText(r.tgChatId, r.tgMessageId, text, kb);
  } catch (e) {
    console.error("refreshTelegramMessage error:", e?.message || e);
  }
}

async function notifyTelegramAboutRequest(requestId) {
  const r = db
    .prepare(
      `
    SELECT id, clientName, city, address, note, pickupDate, returnDate, bagsCount, photo, status
    FROM requests
    WHERE id = ?
  `
    )
    .get(requestId);

  if (!r) return;

  const text = buildRequestText(r);
  const keyboard = buildStatusKeyboard(r.id, r.status || "new");

  let tgResp = null;
  let hasMedia = 0;

  if (r.photo) {
    const filePath = path.join(UPLOAD_DIR, r.photo);
    const ext = (path.extname(r.photo) || "").toLowerCase();
    const isImage = [".jpg", ".jpeg", ".png", ".webp"].includes(ext);
    tgResp = isImage ? await tgSendPhoto(filePath, text, keyboard) : await tgSendDocument(filePath, text, keyboard);
    hasMedia = 1;
  } else {
    tgResp = await tgSendMessage(text, keyboard);
    hasMedia = 0;
  }

  if (tgResp?.result?.message_id) {
    db.prepare(
      `
      UPDATE requests
      SET tgChatId = ?, tgMessageId = ?, tgHasMedia = ?
      WHERE id = ?
    `
    ).run(String(TG_CHAT_ID), tgResp.result.message_id, hasMedia, requestId);
  }
}

async function tgPollOnce() {
  if (!TG_BOT_TOKEN) return;

  const allowed = encodeURIComponent(JSON.stringify(["callback_query"]));
  const offset = TG_LAST_UPDATE_ID ? `&offset=${TG_LAST_UPDATE_ID + 1}` : "";
  const url = `${tgApiUrl("getUpdates")}?timeout=25&allowed_updates=${allowed}${offset}`;

  const res = await fetch(url);
  const data = await res.json().catch(() => null);
  if (!data || !data.ok) return;

  for (const upd of data.result || []) {
    TG_LAST_UPDATE_ID = upd.update_id;
    if (!upd.callback_query) continue;

    const cq = upd.callback_query;
    const dataStr = cq.data || "";
    const m = /^st:([^:]+):([^:]+)$/.exec(dataStr);
    if (!m) {
      await tgAnswerCallbackQuery(cq.id, "Невідома дія");
      continue;
    }

    const requestId = m[1];
    const newStatus = m[2];

    try {
      const r = db
        .prepare(
          `
        SELECT id, clientName, city, address, pickupDate, returnDate, bagsCount, note, status,
               tgChatId, tgMessageId, tgHasMedia
        FROM requests
        WHERE id = ?
      `
        )
        .get(requestId);

      if (!r) {
        await tgAnswerCallbackQuery(cq.id, "Заявку не знайдено");
        continue;
      }

      db.prepare(
        `
        UPDATE requests
        SET status = ?, statusUpdatedAt = ?
        WHERE id = ?
      `
      ).run(newStatus, new Date().toISOString(), requestId);

      autoPairForRequest(requestId);

      await tgAnswerCallbackQuery(cq.id, `Статус: ${statusLabel(newStatus)}`);

      const updated = { ...r, status: newStatus };
      const text = buildRequestText(updated);
      const keyboard = buildStatusKeyboard(requestId, newStatus);

      if (r.tgChatId && r.tgMessageId) {
        if (r.tgHasMedia) await tgEditMessageCaption(r.tgChatId, r.tgMessageId, text, keyboard);
        else await tgEditMessageText(r.tgChatId, r.tgMessageId, text, keyboard);
      } else {
        await tgSendMessage(`🔁 ${statusLabel(newStatus)}\nЗаявка #${requestId}`);
      }
    } catch (e) {
      console.error("Status update error:", e);
      await tgAnswerCallbackQuery(cq.id, "Помилка оновлення");
    }
  }
}

function startTelegramPolling() {
  if (!TG_BOT_TOKEN) return;
  if (TG_POLL_RUNNING) return;
  TG_POLL_RUNNING = true;

  const loop = async () => {
    try {
      await tgPollOnce();
    } catch (e) {
      console.error("tgPoll loop error:", e?.message || e);
    } finally {
      setTimeout(loop, 900);
    }
  };
  loop();
}

// =======================
// validation schemas
// =======================

// AUTH register is now ADMIN-only (no public registration)
const RegisterSchema = z.object({
  role: z.enum(["admin", "laundry", "client", "driver"]),
  login: z.string().min(2).optional(), // може бути відсутній для driver
  phone: z.string().optional(),
  password: z.string().min(4),
  name: z.string().optional(),
});

const LoginSchema = z.object({
  login: z.string().min(2),
  password: z.string().min(4),
});

const ClientCreateRequestSchema = z.object({
  city: z.string().min(2),
  address: z.string().min(5),
  note: z.string().optional(),
  pickupDate: z.string().min(10),
  returnDate: z.string().optional().nullable(),
  bagsCount: z.coerce.number().int().min(0).optional().default(0),
  items: z
    .array(
      z.object({
        name: z.string().min(1),
        unit: z.enum(["kg", "pcs"]).default("pcs"),
        qty: z.coerce.number().optional().default(0),
        weightKg: z.coerce.number().optional().default(0),
        note: z.string().optional().default(""),
      })
    )
    .optional()
    .default([]),
});

const UpdateDraftSchema = z.object({
  city: z.string().min(2).optional(),
  address: z.string().min(5).optional(),
  note: z.string().optional(),
  pickupDate: z.string().min(10).optional(),
  returnDate: z.string().min(10).optional().nullable(),
  bagsCount: z.number().int().min(0).optional(),
  items: z
    .array(
      z.object({
        name: z.string().min(1),
        unit: z.enum(["kg", "pcs"]).default("pcs"),
        qty: z.number().optional().default(0),
        weightKg: z.number().optional().default(0),
        note: z.string().optional().default(""),
      })
    )
    .optional(),
});

// =======================
// AUTH API
// =======================
app.get("/api/auth/me", (req, res) => {
  if (!req.session.userId) return res.json({ ok: false });
  
  // Get user data including salary rates
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.session.userId);
  
  res.json({
    ok: true,
    id: req.session.userId,
    role: req.session.role,
    login: req.session.login,
    name: req.session.name || req.session.login,
    salaryPerVisit: user?.salaryPerVisit || 50,
    salaryPerKg: user?.salaryPerKg || 1,
  });
});

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ✅ ADMIN-only register (compat). Driver can be created without login (login=phone)
app.post("/api/auth/register", requireRole("admin"), (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Невірні дані" });

  const { role, password } = parsed.data;
  const name = String(parsed.data.name || "").trim() || null;
  const phone = parsed.data.phone ? normalizePhone(parsed.data.phone) : null;

  let login = String(parsed.data.login || "").trim();
  if (!login) {
    if (role === "driver") {
      login = makeLoginForDriver(login, phone);
      if (!login || login.length < 6) {return res.status(400).json({ error: "Для водія потрібен телефон (буде логіном)" });
    }
    } else {
      return res.status(400).json({ error: "login обов'язковий" });
    }
  }

  const exists = db.prepare("SELECT id FROM users WHERE login = ?").get(login);
  if (exists) return res.status(400).json({ error: "Такий логін вже існує" });

  const id = nanoid();
  const passHash = bcrypt.hashSync(String(password).trim(), 10);

  db.prepare(
    `INSERT INTO users (id, role, login, name, phone, passHash, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, role, login, name, phone, passHash, new Date().toISOString());

  if (role === "client") ensureClientByLogin(login);

  res.json({ ok: true, id, login });
});
app.post("/api/admin/set-password",
  requireRole("admin"),
  async (req, res) => {
    try {
      const login = String(req.body.login || "").trim();
      const userId = String(req.body.userId || "").trim();
      const newPassword = String(req.body.newPassword || "").trim();

      if (!login && !userId) return res.status(400).json({ error: "NO_LOGIN_OR_USERID" });
      if (newPassword.length < 4) return res.status(400).json({ error: "WEAK_PASSWORD" });

      const passHash = await bcrypt.hash(newPassword, 10);

      let r;
      if (userId) {
        r = db.prepare(`UPDATE users SET passHash = ? WHERE id = ?`).run(passHash, userId);
      } else {
        r = db.prepare(`UPDATE users SET passHash = ? WHERE login = ?`).run(passHash, login);
      }

      if (r.changes === 0) return res.status(404).json({ error: "NOT_FOUND" });

      return res.json({ ok: true, login: login || userId });
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: "SERVER" });
    }
  }
);

app.post("/api/auth/login", (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Невірні дані" });

  const { login, password } = parsed.data;
  const u = db.prepare("SELECT * FROM users WHERE login = ?").get(login.trim());
  if (!u) return res.status(400).json({ error: "Невірний логін або пароль" });

  const ok = bcrypt.compareSync(password, u.passHash);
  if (!ok) return res.status(400).json({ error: "Невірний логін або пароль" });

  req.session.userId = u.id;
  req.session.role = u.role;
  req.session.login = u.login;
  req.session.name = u.name || u.login;

  // для client гарантуємо існування clients-рядка
  if (u.role === "client") ensureClientByLogin(u.login);

  res.json({ ok: true, role: u.role, name: u.name || u.login });
});

// =======================
// ADMIN API (ONLY admin) — main endpoint for admin panel
// =======================
const AdminCreateUserSchema = z.object({
  role: z.enum(["admin", "laundry", "client", "driver"]),
  login: z.string().min(2).optional(), // може бути відсутній для driver
  password: z.string().min(4),
  name: z.string().optional(),
  phone: z.string().optional(),
  salaryPerVisit: z.number().nonnegative().optional(), // для водіїв та робітників пральні
  salaryPerKg: z.number().nonnegative().optional(), // для водіїв та робітників пральні
});

app.post("/api/admin/users", requireRole("admin"), parseForm, (req, res) => {
  const parsed = AdminCreateUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Невірні дані" });

  const role = parsed.data.role;
  const password = String(parsed.data.password || "").trim();
  const name = String(parsed.data.name || "").trim() || null;
  const phone = parsed.data.phone ? normalizePhone(parsed.data.phone) : null;
  const salaryPerVisit = parsed.data.salaryPerVisit !== undefined ? Number(parsed.data.salaryPerVisit) : (role === "driver" || role === "laundry" ? 50 : null);
  const salaryPerKg = parsed.data.salaryPerKg !== undefined ? Number(parsed.data.salaryPerKg) : (role === "driver" || role === "laundry" ? 1 : null);

  let login = String(parsed.data.login || "").trim();
  if (!login) {
    if (role === "driver") {
      login = makeLoginForDriver(login, phone);
      if (!login || login.length < 6) return res.status(400).json({ error: "Для водія потрібен телефон (буде логіном)" });
    } else {
      return res.status(400).json({ error: "login обов'язковий" });
    }
  }

  const exists = db.prepare("SELECT id FROM users WHERE login = ?").get(login);
  if (exists) return res.status(400).json({ error: "Такий логін вже існує" });

  const id = nanoid();
  const passHash = bcrypt.hashSync(password, 10);

  db.prepare(
    `INSERT INTO users (id, role, login, name, phone, passHash, salaryPerVisit, salaryPerKg, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, role, login, name, phone, passHash, salaryPerVisit, salaryPerKg, new Date().toISOString());

  if (role === "client") ensureClientByLogin(login);

  res.json({ ok: true, id, login });
});

app.get("/api/admin/drivers", requireRole("admin"), (req, res) => {
  const rows = db.prepare(`
    SELECT id, login, createdAt
    FROM users
    WHERE role = 'driver'
    ORDER BY createdAt DESC
  `).all();

  res.json({ ok: true, rows });
});

// =======================
// FORM-DATA parser for admin.html (it sends FormData, not JSON)
// =======================
const formParser = multer(); // no disk storage needed for plain form fields


// =======================
// ADMIN API - missing endpoints required by admin.html
// =======================

// ✅ admin.html calls GET /api/admin/clients (list clients)
app.get("/api/admin/clients", requireRole("admin"), (req, res) => {
  const clients = db.prepare(`
    SELECT id, name, createdAt
    FROM clients
    ORDER BY createdAt DESC
  `).all();

  // add debt summary for each client (admin panel usually needs it)
  const rows = clients.map((c) => {
    const d = getDebtByClientId(c.id);
    return {
      ...c,
      invoicesTotal: d.invoicesTotal,
      paymentsTotal: d.paymentsTotal,
      debt: d.debt,
    };
  });

  res.json({ ok: true, rows });
});

// ✅ admin.html calls GET /api/requests?pickupDate=YYYY-MM-DD
app.get("/api/requests", requireRole("admin"), (req, res) => {
  const pickupDate = String(req.query.pickupDate || "").trim();

  const rows = pickupDate
    ? db.prepare(`
        SELECT *
        FROM requests
        WHERE pickupDate = ?
        ORDER BY createdAt DESC
      `).all(pickupDate)
    : db.prepare(`
        SELECT *
        FROM requests
        ORDER BY pickupDate ASC, createdAt DESC
      `).all();

  res.json({ ok: true, rows });
});



// ✅ admin.html calls POST /api/admin/create-driver (legacy compatibility)
// IMPORTANT: admin.html sends FormData => use parseForm here
app.post("/api/admin/create-driver", requireRole("admin"), parseForm, (req, res) => {
  const name = String(req.body.name || req.body.driverName || "").trim();

const phone = normalizePhone(req.body.phone || req.body.login || req.body.mobile);

const password = String(
  req.body.password || req.body.pin || req.body.pass || req.body.pwd || ""
).trim();

const role = req.body.role === "laundry" ? "laundry" : "driver";

  if (!phone || !password) return res.status(400).json({ error: "BAD DATA" });

  const login = phone; // phone is login for driver
  const exists = db.prepare("SELECT id FROM users WHERE login = ?").get(login);
  if (exists) return res.status(400).json({ error: "EXISTS" });

  const id = nanoid();
  const passHash = bcrypt.hashSync(password, 10);

  db.prepare(`
  INSERT INTO users (id, role, login, phone, passHash, createdAt)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(
  id,
  role,
  login,
  phone,
  passHash,
  new Date().toISOString()
);


  res.json({ ok: true, id, login });
});
app.post("/api/admin/create-client",
  requireRole("admin"),
  async (req, res) => {
    try {
      const login = String(req.body?.login || "").trim();
      const password = String(req.body?.password || "").trim();

      if (!login) return res.status(400).json({ error: "NO_LOGIN" });
      if (password.length < 4) return res.status(400).json({ error: "WEAK_PASSWORD" });

      const hash = await bcrypt.hash(password, 10);

      // перевірка дубля (щоб не 500)
      const exists = db.prepare("SELECT id FROM users WHERE login=?").get(login);
      if (exists) return res.status(409).json({ error: "EXISTS" });

      db.prepare(`
        INSERT INTO users (id, login, passHash, role, createdAt)
        VALUES (?, ?, ?, 'client', datetime('now'))
      `).run(nanoid(), login, hash);

      return res.json({ ok: true, login });
    } catch (e) {
      // якщо все ж виліз UNIQUE — віддамо нормальну помилку
      if (String(e?.message || "").includes("UNIQUE")) {
        return res.status(409).json({ error: "EXISTS" });
      }
      console.error(e);
      return res.status(500).json({ error: "SERVER" });
    }
  }
);

// ✅ optional: admin.html may send FormData to /api/admin/users too
// If your admin.html uses FormData for /api/admin/users, add parseForm there as well.
// Just change your existing route signature to:
// app.post("/api/admin/users", requireRole("admin"), parseForm, (req, res) => { ... })

// GET all users (admin panel)
app.get("/api/admin/users/all", requireRole("admin"), (req, res) => {
  const rows = db.prepare(`SELECT id, login, name, phone, role, createdAt FROM users ORDER BY createdAt DESC`).all();
  res.json(rows);
});

// GET users by role (admin panel)
app.get("/api/admin/users/:role", requireRole("admin"), (req, res) => {
  const roleRaw = String(req.params.role || "").trim();
  const role = roleRaw.toLowerCase();
  const allowed = ["admin", "client", "driver", "laundry"];

  if (!allowed.includes(role)) {
    return res.status(403).json({ error: "Невірна роль" });
  }

  const rows = db.prepare(`SELECT id, login, name, phone, createdAt FROM users WHERE role = ? ORDER BY createdAt DESC`).all(role);
  res.json(rows);
});

// UPDATE user (name, phone)
app.post("/api/admin/user/:id/update", requireRole("admin"), parseForm, (req, res) => {
  const userId = String(req.params.id || "").trim();
  const name = String(req.body.name || "").trim() || null;
  const phone = String(req.body.phone || "").trim() || null;
  
  // Зарплатні ставки (якщо передані)
  const salaryPerVisit = req.body.salaryPerVisit !== null && req.body.salaryPerVisit !== undefined 
    ? Number(req.body.salaryPerVisit) 
    : null;
  const salaryPerKg = req.body.salaryPerKg !== null && req.body.salaryPerKg !== undefined 
    ? Number(req.body.salaryPerKg) 
    : null;
  
  // Тарифи клієнта (ціна білизни та доставка)
  const pricePerKg = req.body.pricePerKg !== null && req.body.pricePerKg !== undefined 
    ? Number(req.body.pricePerKg) 
    : null;
  const deliveryPrice = req.body.deliveryPrice !== null && req.body.deliveryPrice !== undefined 
    ? Number(req.body.deliveryPrice) 
    : null;

  const u = db.prepare(`SELECT id, login FROM users WHERE id = ?`).get(userId);
  if (!u) return res.status(404).json({ error: "Користувача не знайдено" });

  // Оновлюємо базові поля користувача
  if(salaryPerVisit !== null && salaryPerKg !== null){
    db.prepare(`UPDATE users SET name = ?, phone = ?, salaryPerVisit = ?, salaryPerKg = ? WHERE id = ?`)
      .run(name, phone, salaryPerVisit, salaryPerKg, userId);
  } else {
    db.prepare(`UPDATE users SET name = ?, phone = ? WHERE id = ?`).run(name, phone, userId);
  }
  
  // Якщо передані тарифи клієнта - оновлюємо дані клієнта
  if(pricePerKg !== null || deliveryPrice !== null){
    // Отримуємо clientId за login користувача
    const client = db.prepare(`SELECT id FROM clients WHERE name = ?`).get(u.login);
    if(client){
      // Оновлюємо тарифи клієнта (базова ціна за кг та ціна доставки)
      if(pricePerKg !== null && deliveryPrice !== null){
        db.prepare(`UPDATE clients SET pricePerKg = ?, deliveryPrice = ? WHERE id = ?`)
          .run(pricePerKg, deliveryPrice, client.id);
      } else if(pricePerKg !== null){
        db.prepare(`UPDATE clients SET pricePerKg = ? WHERE id = ?`)
          .run(pricePerKg, client.id);
      } else if(deliveryPrice !== null){
        db.prepare(`UPDATE clients SET deliveryPrice = ? WHERE id = ?`)
          .run(deliveryPrice, client.id);
      }
    }
  }
  
  res.json({ ok: true });
});

// DELETE user
app.delete("/api/admin/user/:id", requireRole("admin"), (req, res) => {
  const userId = String(req.params.id || "").trim();
  
  db.prepare(`DELETE FROM users WHERE id = ? AND role != 'admin'`).run(userId);
  res.json({ ok: true });
});

// CHANGE PASSWORD for user (admin override)
app.post("/api/admin/user/:id/password", requireRole("admin"), parseForm, (req, res) => {
  const userId = String(req.params.id || "").trim();
  const newPassword = String(req.body.password || "").trim();

  if (newPassword.length < 4) return res.status(400).json({ error: "Пароль занадто короткий (мін. 4 символи)" });

  const passHash = bcrypt.hashSync(newPassword, 10);
  db.prepare(`UPDATE users SET passHash = ? WHERE id = ?`).run(passHash, userId);

  res.json({ ok: true });
});

// MANAGE CLIENT ADDRESSES
app.get("/api/admin/client/:id/addresses", requireRole("admin"), (req, res) => {
  const clientId = String(req.params.id || "").trim();
  const rows = db.prepare(`SELECT * FROM client_addresses WHERE clientId = ? ORDER BY createdAt DESC`).all(clientId);
  res.json(rows);
});

app.post("/api/admin/client/:id/address", requireRole("admin"), parseForm, (req, res) => {
  const clientId = String(req.params.id || "").trim();
  const label = String(req.body.label || "").trim();
  const city = String(req.body.city || "").trim();
  const address = String(req.body.address || "").trim();
  const defaultNote = String(req.body.defaultNote || "").trim();
  const contactName = String(req.body.contactName || "").trim();
  const contactPhone = normalizePhone(req.body.contactPhone || "");

  if (!label || !city || !address) return res.status(400).json({ error: "Заповни всі поля" });

  const id = nanoid();
  db.prepare(`
    INSERT INTO client_addresses (id, clientId, label, city, address, defaultNote, contactName, contactPhone, createdAt, scheduleType, executionHours)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_demand', 48)
  `).run(id, clientId, label, city, address, defaultNote, contactName || null, contactPhone || null, new Date().toISOString());

  res.json({ ok: true, id });
});

app.delete("/api/admin/address/:id", requireRole("admin"), (req, res) => {
  const addressId = String(req.params.id || "").trim();
  db.prepare(`DELETE FROM client_addresses WHERE id = ?`).run(addressId);
  res.json({ ok: true });
});

// POST assign driver to address
app.post("/api/admin/address/:addressId/driver", requireRole("admin"), (req, res) => {
  try {
    const addressId = String(req.params.addressId || "").trim();
    const defaultDriverId = req.body.defaultDriverId || req.body.driverId || null;
    
    if (!addressId) {
      return res.status(400).json({ error: "addressId обов'язковий" });
    }
    
    // Перевіримо, чи існує адреса
    const addr = db.prepare(`SELECT id FROM client_addresses WHERE id = ?`).get(addressId);
    if (!addr) {
      return res.status(404).json({ error: "Адресу не знайдено" });
    }
    
    // Update defaultDriverId for this address
    db.prepare(`UPDATE client_addresses SET defaultDriverId = ? WHERE id = ?`)
      .run(defaultDriverId || null, addressId);
    
    res.json({ ok: true });
  } catch (error) {
    console.error("Error assigning driver to address:", error);
    res.status(500).json({ error: "Помилка збереження водія" });
  }
});

// POST set schedule preference for address (automatic or on_demand)
app.post("/api/admin/address/:addressId/schedule", requireRole("admin"), (req, res) => {
  try {
    const addressId = String(req.params.addressId || "").trim();
    const scheduleType = String(req.body.scheduleType || "on_demand").trim();
    
    if (!addressId) {
      return res.status(400).json({ error: "addressId обов'язковий" });
    }
    
    // Валідація значення
    if (!["automatic", "on_demand"].includes(scheduleType)) {
      return res.status(400).json({ error: "scheduleType має бути 'automatic' або 'on_demand'" });
    }
    
    // Перевіримо, чи існує адреса
    const addr = db.prepare(`SELECT id FROM client_addresses WHERE id = ?`).get(addressId);
    if (!addr) {
      return res.status(404).json({ error: "Адресу не знайдено" });
    }
    
    // Update schedule type for this address
    db.prepare(`UPDATE client_addresses SET scheduleType = ? WHERE id = ?`)
      .run(scheduleType, addressId);
    
    res.json({ ok: true, scheduleType });
  } catch (error) {
    console.error("Error setting schedule for address:", error);
    res.status(500).json({ error: "Помилка збереження розкладу" });
  }
});

// POST execution hours (24/48) for address
app.post("/api/admin/address/:addressId/execution-hours", requireRole("admin"), (req, res) => {
  try {
    const addressId = String(req.params.addressId || "").trim();
    const executionHours = Number(req.body.executionHours || 0);

    if (!addressId) return res.status(400).json({ error: "addressId обов'язковий" });
    if (![24, 48].includes(executionHours)) return res.status(400).json({ error: "executionHours має бути 24 або 48" });

    const addr = db.prepare(`SELECT id FROM client_addresses WHERE id = ?`).get(addressId);
    if (!addr) return res.status(404).json({ error: "Адресу не знайдено" });

    db.prepare(`UPDATE client_addresses SET executionHours = ? WHERE id = ?`).run(executionHours, addressId);

    res.json({ ok: true, executionHours });
  } catch (error) {
    console.error("Error saving execution hours:", error);
    res.status(500).json({ error: "Помилка збереження часу виконання" });
  }
});

// GET schedule preference for address
app.get("/api/admin/address/:addressId/schedule", requireRole("admin"), (req, res) => {
  try {
    const addressId = String(req.params.addressId || "").trim();
    
    if (!addressId) {
      return res.status(400).json({ error: "addressId обов'язковий" });
    }
    
    const addr = db.prepare(`SELECT scheduleType FROM client_addresses WHERE id = ?`).get(addressId);
    if (!addr) {
      return res.status(404).json({ error: "Адресу не знайдено" });
    }
    
    res.json({ ok: true, scheduleType: addr.scheduleType || "on_demand" });
  } catch (error) {
    console.error("Error getting schedule for address:", error);
    res.status(500).json({ error: "Помилка отримання розкладу" });
  }
});

// GET driver locations (for map)

// POST specifications for client (custom product/service names)
app.post("/api/admin/client/:id/specifications", requireRole("admin"), (req, res) => {
  try {
    const clientId = String(req.params.id || "").trim();
    const specifications = String(req.body.specifications || "").trim();
    
    if (!clientId) {
      return res.status(400).json({ error: "Client ID required" });
    }
    
    // Update the specifications column in clients table
    db.prepare(`UPDATE clients SET specifications = ? WHERE id = ?`)
      .run(specifications, clientId);
    
    res.json({ ok: true, message: "Specifications saved" });
  } catch (err) {
    res.status(500).json({ error: err.message || "Server error" });
  }
});

app.get("/api/admin/drivers-locations", requireRole("admin"), (req, res) => {
  const rows = db.prepare(`
    SELECT dl.driverId, dl.lat, dl.lng, dl.updatedAt, u.login, u.name
    FROM driver_locations dl
    LEFT JOIN users u ON u.id = dl.driverId
    ORDER BY dl.updatedAt DESC
  `).all();
  res.json(rows);
});

// UPDATE REQUEST DATE (move order)
app.post("/api/admin/request/:id/date", requireRole("admin"), parseForm, (req, res) => {
  const requestId = String(req.params.id || "").trim();
  const pickupDate = String(req.body.pickupDate || "").trim();
  const returnDate = String(req.body.returnDate || "").trim() || null;

  if (!pickupDate) return res.status(400).json({ error: "Дата забору обов'язкова" });

  db.prepare(`UPDATE requests SET pickupDate = ?, returnDate = ? WHERE id = ?`).run(pickupDate, returnDate, requestId);

  autoPairForRequest(requestId);

  res.json({ ok: true });
});

// LAUNDRY WORKERS CRUD
app.get("/api/admin/laundry-workers", requireRole("admin"), (req, res) => {
  const rows = db.prepare(`SELECT id, login, name, phone, createdAt FROM users WHERE role = 'laundry' ORDER BY createdAt DESC`).all();
  res.json(rows);
});

// =======================
// CLIENT API
// =======================

// create request + auto create invoice (1:1)
app.post("/api/client/request", requireRole("client"), upload.single("photo"), async (req, res) => {
  // FormData: беремо payload з поля payloadJson, щоб можна було і фото, і items
  const payloadJson = String(req.body.payloadJson || "").trim();
  let body = null;
  try {
    body = payloadJson ? JSON.parse(payloadJson) : req.body;
  } catch {
    return res.status(400).json({ error: "payloadJson некоректний JSON" });
  }

  const parsed = ClientCreateRequestSchema.safeParse(body);
  if (!parsed.success) return res.status(400).json({ error: "Невірні дані" });

  const today = isoTodayLocal();
  if (parsed.data.pickupDate <= today) {
    return res.status(400).json({ error: "Дата забору має бути не раніше завтра" });
  }

  const requestId = nanoid();
  const photoFile = req.file ? req.file.filename : null;

  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const city = parsed.data.city.trim();
  const address = parsed.data.address.trim();
  const note = (parsed.data.note || "").trim();
  const pickupDate = parsed.data.pickupDate;
  const returnDate = parsed.data.returnDate ? String(parsed.data.returnDate).trim() : null;
  const bagsCount = Number(parsed.data.bagsCount || 0);

  const dupeId = enforceSinglePickupPerDay(client.id, city, address, pickupDate);
  if (dupeId) return res.status(400).json({ error: "На цю адресу вже є забір у вибраний день" });

  // auto-assign driver by pickupDate (for status "new")
  const autoDriverId = findAutoDriverForRequest(client.id, city, address, pickupDate, null);

  // create request
  db.prepare(`
    INSERT INTO requests (
      id, createdAt, clientName, clientId, city, address, note, pickupDate, returnDate, bagsCount, photo,
      status, statusUpdatedAt, invoiceId, driverId
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    requestId,
    new Date().toISOString(),
    clientLogin,
    client.id,
    city,
    address,
    note,
    pickupDate,
    returnDate,
    bagsCount,
    photoFile,
    "new",
    new Date().toISOString(),
    null,
    autoDriverId || null
  );

  // create invoice 1:1
  const invoiceId = nanoid();
  const addressText = `${city} ${address}`.trim();

  db.prepare(`
    INSERT INTO invoices (id, createdAt, clientId, requestId, addressText, pickupDate, returnDate, bagsCount, note, status, total)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 0)
  `).run(
    invoiceId,
    new Date().toISOString(),
    client.id,
    requestId,
    addressText,
    pickupDate,
    returnDate,
    bagsCount,
    note
  );

  db.prepare(`UPDATE requests SET invoiceId = ? WHERE id = ?`).run(invoiceId, requestId);

  // insert client draft items
  if (Array.isArray(parsed.data.items) && parsed.data.items.length) {
    const ins = db.prepare(`
      INSERT INTO invoice_client_items (id, invoiceId, name, unit, qty, weightKg, note, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = new Date().toISOString();
    for (const it of parsed.data.items) {
      const unit = it.unit || "pcs";
      const qty = unit === "pcs" ? Math.max(0, Math.round(Number(it.qty || 0))) : 0;
      const weightKg = unit === "kg" ? Math.max(0, Number(it.weightKg || 0)) : 0;
      ins.run(nanoid(), invoiceId, String(it.name).trim(), unit, qty, weightKg, String(it.note || "").trim(), now);
    }
  }

  // telegram notify
  await notifyTelegramAboutRequest(requestId);

  autoPairForRequest(requestId);

  res.json({ ok: true, requestId, invoiceId });
});

// list my requests
app.get("/api/client/requests", requireRole("client"), (req, res) => {
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const rows = db
    .prepare(
      `
      SELECT id, createdAt, pickupDate, returnDate, city, address, note, photo, status, statusUpdatedAt,
             bagsCount, invoiceId, driverId, runId, driverNote, isPaidToDriver, deliveredAt,
             pairId, pairRole, pairKey
      FROM requests
      WHERE clientId = ?
      ORDER BY createdAt DESC
    `
    )
    .all(client.id);

  res.json(rows);
});

// get single request
app.get("/api/client/request/:id", requireRole("client"), (req, res) => {
  const requestId = String(req.params.id || "").trim();
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const r = db.prepare(`SELECT * FROM requests WHERE id = ? AND clientId = ?`).get(requestId, client.id);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });

  res.json({ ok: true, request: r });
});

// delete request (only for "new" status)
app.delete("/api/client/request/:id", requireRole("client"), (req, res) => {
  const requestId = String(req.params.id || "").trim();
  const clientLogin = req.session.login;
  
  console.log(`🗑 DELETE request: ${requestId}, client: ${clientLogin}`);
  
  // Знайдемо заявку за ID і перевіримо, що вона належить цьому клієнту (через clientName)
  const r = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);
  
  console.log(`Found request:`, r ? `id=${r.id}, clientName=${r.clientName}, status=${r.status}` : 'NOT FOUND');
  
  if (!r) {
    return res.status(404).json({ error: "Заявку не знайдено" });
  }
  
  // Перевіряємо, що заявка належить цьому клієнту (порівнюємо clientName з login)
  if (r.clientName !== clientLogin) {
    console.log(`❌ Access denied: request.clientName=${r.clientName}, session.login=${clientLogin}`);
    return res.status(404).json({ error: "Заявку не знайдено" });
  }

  // Only allow deletion of "new" requests
  if ((r.status || "new") !== "new") {
    console.log(`❌ Status check failed: ${r.status}`);
    return res.status(400).json({ error: "Можна видалити тільки заявки зі статусом Нова" });
  }

  console.log(`✅ Deleting request ${requestId}...`);

  // КРОК 1: Відв'язуємо парні заявки якщо є
  if (r.pairId) {
    console.log(`Unbinding pair: ${r.pairId}`);
    db.prepare(`UPDATE requests SET pairId = NULL, pairRole = NULL WHERE pairId = ?`).run(r.pairId);
  }

  // КРОК 2: Відв'язуємо водія та ходку
  if (r.driverId || r.runId) {
    console.log(`Unbinding driver/run: driverId=${r.driverId}, runId=${r.runId}`);
    db.prepare(`UPDATE requests SET driverId = NULL, runId = NULL WHERE id = ?`).run(requestId);
  }

  // КРОК 3: Видаляємо пов'язані дані накладної
  if (r.invoiceId) {
    console.log(`Deleting invoice data: ${r.invoiceId}`);
    db.prepare(`DELETE FROM invoice_client_items WHERE invoiceId = ?`).run(r.invoiceId);
    db.prepare(`DELETE FROM invoice_items WHERE invoiceId = ?`).run(r.invoiceId);
    db.prepare(`DELETE FROM invoices WHERE id = ?`).run(r.invoiceId);
  }

  // КРОК 4: Видаляємо саму заявку
  db.prepare(`DELETE FROM requests WHERE id = ?`).run(requestId);

  console.log(`✅ Request ${requestId} deleted successfully`);
  res.json({ ok: true });
});

// create invoice for existing request (якщо не створилась автоматично)
app.post("/api/client/invoice", requireRole("client"), (req, res) => {
  const requestId = String(req.body.requestId || "").trim();
  if (!requestId) return res.status(400).json({ error: "requestId обов'язковий" });

  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const r = db.prepare(`SELECT * FROM requests WHERE id = ? AND clientId = ?`).get(requestId, client.id);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });

  if (r.invoiceId) {
    return res.json({ ok: true, already: true, invoiceId: r.invoiceId });
  }

  const invoiceId = nanoid();
  const addressText = `${r.city || ""} ${r.address || ""}`.trim();

  db.prepare(`
    INSERT INTO invoices (id, createdAt, clientId, requestId, addressText, pickupDate, returnDate, bagsCount, note, status, total)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 0)
  `).run(
    invoiceId,
    new Date().toISOString(),
    client.id,
    requestId,
    addressText,
    r.pickupDate,
    r.returnDate,
    r.bagsCount || 0,
    r.note || ""
  );

  db.prepare(`UPDATE requests SET invoiceId = ? WHERE id = ?`).run(invoiceId, requestId);

  res.json({ ok: true, invoiceId });
});

// get invoice with clientItems + laundryItems + debt
app.get("/api/client/invoice/:id", requireRole("client"), (req, res) => {
  const invoiceId = String(req.params.id || "").trim();
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const inv = db.prepare(`SELECT * FROM invoices WHERE id = ? AND clientId = ?`).get(invoiceId, client.id);
  if (!inv) return res.status(404).json({ error: "Накладну не знайдено" });

  const items = db.prepare(`SELECT * FROM invoice_items WHERE invoiceId = ? ORDER BY createdAt ASC`).all(invoiceId);
  const clientItems = db
    .prepare(`SELECT * FROM invoice_client_items WHERE invoiceId = ? ORDER BY createdAt ASC`)
    .all(invoiceId);

  const debt = getDebtByClientId(client.id);
  const reqRow = inv.requestId
    ? db.prepare(`SELECT id, photo FROM requests WHERE id = ?`).get(inv.requestId)
    : null;

  res.json({
    ok: true,
    invoice: inv,
    items,
    clientItems,
    debt,
    // дублікат полів для існуючого фронтенду
    ...inv,
    requestId: inv.requestId || null,
    photo: reqRow?.photo || null,
  });
});

// client can upload invoice photo (stored on request)
app.post(
  "/api/client/invoice/:id/photo",
  requireRole("client"),
  upload.single("photo"),
  (req, res) => {
    const invoiceId = String(req.params.id || "").trim();
    const clientLogin = req.session.login;
    const client = ensureClientByLogin(clientLogin);

    const inv = db
      .prepare(`SELECT id, clientId, requestId FROM invoices WHERE id = ? AND clientId = ?`)
      .get(invoiceId, client.id);
    if (!inv) return res.status(404).json({ error: "Накладну не знайдено" });

    if (!req.file) return res.status(400).json({ error: "Фото обов'язкове" });
    const filename = req.file.filename;

    if (inv.requestId) {
      db.prepare(`UPDATE requests SET photo = ? WHERE id = ?`).run(filename, inv.requestId);
    }

    res.json({ ok: true, photo: filename, requestId: inv.requestId || null });
  }
);

// ===== CLIENT: точки доставки =====
app.get("/api/client/addresses", requireRole("client"), (req, res) => {
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const addrs = db.prepare(`SELECT * FROM client_addresses WHERE clientId = ? ORDER BY createdAt DESC`).all(client.id);
  res.json(addrs);
});

app.post("/api/client/address", requireRole("client"), (req, res) => {
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const label = String(req.body.label || "").trim();
  const city = String(req.body.city || "").trim();
  const address = String(req.body.address || "").trim();
  const defaultNote = String(req.body.defaultNote || "").trim();
  const contactName = String(req.body.contactName || "").trim();
  const contactPhone = normalizePhone(req.body.contactPhone || "");

  if (!label || !city || !address) return res.status(400).json({ error: "Заповни всі обов'язкові поля" });

  const id = nanoid();
  db.prepare(`
    INSERT INTO client_addresses (id, clientId, label, city, address, defaultNote, contactName, contactPhone, createdAt, scheduleType, executionHours)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_demand', 48)
  `).run(id, client.id, label, city, address, defaultNote, contactName || null, contactPhone || null, new Date().toISOString());

  res.json({ ok: true, id });
});

app.delete("/api/client/address/:id", requireRole("client"), (req, res) => {
  const addressId = String(req.params.id || "").trim();
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const addr = db.prepare(`SELECT * FROM client_addresses WHERE id = ? AND clientId = ?`).get(addressId, client.id);
  if (!addr) return res.status(404).json({ error: "Адресу не знайдено" });

  db.prepare(`DELETE FROM client_addresses WHERE id = ?`).run(addressId);
  res.json({ ok: true });
});

// POST set schedule preference for client's own address
app.post("/api/client/address/:id/schedule", requireRole("client"), (req, res) => {
  try {
    const addressId = String(req.params.id || "").trim();
    const clientLogin = req.session.login;
    const client = ensureClientByLogin(clientLogin);
    const scheduleType = String(req.body.scheduleType || "on_demand").trim();
    
    if (!addressId) {
      return res.status(400).json({ error: "addressId обов'язковий" });
    }
    
    // Валідація значення
    if (!["automatic", "on_demand"].includes(scheduleType)) {
      return res.status(400).json({ error: "scheduleType має бути 'automatic' або 'on_demand'" });
    }
    
    // Перевіримо, що адреса належить цьому клієнту
    const addr = db.prepare(`SELECT id FROM client_addresses WHERE id = ? AND clientId = ?`).get(addressId, client.id);
    if (!addr) {
      return res.status(404).json({ error: "Адресу не знайдено" });
    }
    
    // Update schedule type for this address
    db.prepare(`UPDATE client_addresses SET scheduleType = ? WHERE id = ?`)
      .run(scheduleType, addressId);
    
    res.json({ ok: true, scheduleType });
  } catch (error) {
    console.error("Error setting schedule for client address:", error);
    res.status(500).json({ error: "Помилка збереження розкладу" });
  }
});

// GET schedule preference for client's own address
app.get("/api/client/address/:id/schedule", requireRole("client"), (req, res) => {
  try {
    const addressId = String(req.params.id || "").trim();
    const clientLogin = req.session.login;
    const client = ensureClientByLogin(clientLogin);
    
    if (!addressId) {
      return res.status(400).json({ error: "addressId обов'язковий" });
    }
    
    // Перевіримо, що адреса належить цьому клієнту
    const addr = db.prepare(`SELECT scheduleType FROM client_addresses WHERE id = ? AND clientId = ?`).get(addressId, client.id);
    if (!addr) {
      return res.status(404).json({ error: "Адресу не знайдено" });
    }
    
    res.json({ ok: true, scheduleType: addr.scheduleType || "on_demand" });
  } catch (error) {
    console.error("Error getting schedule for client address:", error);
    res.status(500).json({ error: "Помилка отримання розкладу" });
  }
});

// ===== CLIENT: отримати продукти =====
app.get("/api/client/products", requireRole("client"), (req, res) => {
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const products = db.prepare(`SELECT * FROM products ORDER BY name ASC`).all();

  // для кожного продукту отримати ціну клієнта або базову
  const result = products.map(p => {
    const clientPrice = db.prepare(`SELECT price FROM client_prices WHERE clientId = ? AND productId = ?`).get(client.id, p.id);
    return {
      ...p,
      price: clientPrice ? Number(clientPrice.price) : Number(p.basePrice || 0)
    };
  });

  res.json(result);
});

// update draft by requestId (до onway)
app.post("/api/client/request/:id/update-draft", requireRole("client"), (req, res) => {
  const requestId = String(req.params.id || "").trim();
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const r0 = db.prepare(`SELECT * FROM requests WHERE id = ? AND clientId = ?`).get(requestId, client.id);
  if (!r0) return res.status(404).json({ error: "Заявку не знайдено" });

  if (!canEditDraft(r0.status)) {
    return res.status(400).json({ error: "Драфт вже не можна редагувати (заявка у процесі/у водія)" });
  }

  const parsed = UpdateDraftSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Невірні дані" });

  const patch = parsed.data;

  if (patch.pickupDate) {
    const today = isoTodayLocal();
    if (patch.pickupDate <= today) return res.status(400).json({ error: "Дата забору має бути не раніше завтра" });
  }

  const next = {
    city: patch.city != null ? String(patch.city).trim() : r0.city,
    address: patch.address != null ? String(patch.address).trim() : r0.address,
    note: patch.note != null ? String(patch.note).trim() : r0.note || "",
    pickupDate: patch.pickupDate != null ? String(patch.pickupDate).trim() : r0.pickupDate,
    returnDate:
      patch.returnDate !== undefined ? (patch.returnDate ? String(patch.returnDate).trim() : null) : r0.returnDate,
    bagsCount: patch.bagsCount != null ? Number(patch.bagsCount) : Number(r0.bagsCount || 0),
  };

  const dupeId = enforceSinglePickupPerDay(client.id, next.city, next.address, next.pickupDate, requestId);
  if (dupeId) return res.status(400).json({ error: "На цю адресу вже є забір у вибраний день" });

  db.prepare(`
    UPDATE requests
    SET city = ?, address = ?, note = ?, pickupDate = ?, returnDate = ?, bagsCount = ?
    WHERE id = ? AND clientId = ?
  `).run(next.city, next.address, next.note, next.pickupDate, next.returnDate, next.bagsCount, requestId, client.id);

  // sync invoice header + client items
  if (r0.invoiceId) {
    db.prepare(`
      UPDATE invoices
      SET addressText = ?, pickupDate = ?, returnDate = ?, bagsCount = ?, note = ?
      WHERE id = ? AND clientId = ?
    `).run(
      `${next.city} ${next.address}`.trim(),
      next.pickupDate,
      next.returnDate,
      next.bagsCount,
      next.note,
      r0.invoiceId,
      client.id
    );

    if (patch.items) {
      db.prepare(`DELETE FROM invoice_client_items WHERE invoiceId = ?`).run(r0.invoiceId);

      const ins = db.prepare(`
        INSERT INTO invoice_client_items (id, invoiceId, name, unit, qty, weightKg, note, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const now = new Date().toISOString();
      for (const it of patch.items) {
        const unit = it.unit || "pcs";
        const qty = unit === "pcs" ? Math.max(0, Math.round(Number(it.qty || 0))) : 0;
        const weightKg = unit === "kg" ? Math.max(0, Number(it.weightKg || 0)) : 0;
        ins.run(nanoid(), r0.invoiceId, String(it.name).trim(), unit, qty, weightKg, String(it.note || "").trim(), now);
      }
    }
  }

  // update telegram message if exists
  refreshTelegramMessage(requestId).catch(() => {});

  autoPairForRequest(requestId);

  res.json({ ok: true });
});

// client debt (live)
app.get("/api/client/debt", requireRole("client"), (req, res) => {
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);
  const d = getDebtByClientId(client.id);
  res.json({ ok: true, clientId: client.id, clientName: client.name, ...d });
});

// get client profile with specifications
app.get("/api/client/profile", requireRole("client"), (req, res) => {
  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);
  
  const specs = client.specifications ? String(client.specifications).split(",").map(s => s.trim()).filter(s => s.length > 0) : [];
  
  res.json({ 
    ok: true, 
    clientId: client.id, 
    clientName: client.name,
    specifications: specs
  });
});

// driver gps for client (only onway)
app.get("/api/client/driver-location", requireRole("client"), (req, res) => {
  const requestId = String(req.query.requestId || "").trim();
  if (!requestId) return res.status(400).json({ ok: false, error: "requestId обов'язковий" });

  const clientLogin = req.session.login;
  const client = ensureClientByLogin(clientLogin);

  const r = db.prepare(`SELECT id, status, driverId, clientId FROM requests WHERE id = ?`).get(requestId);
  if (!r || r.clientId !== client.id) return res.status(404).json({ ok: false, error: "Заявку не знайдено" });

  if (String(r.status || "") !== "onway" || !r.driverId) return res.json({ ok: true, has: false });

  const loc = db.prepare(`SELECT lat, lng, updatedAt FROM driver_locations WHERE driverId = ?`).get(r.driverId);
  if (!loc) return res.json({ ok: true, has: false });

  res.json({ ok: true, has: true, lat: loc.lat, lng: loc.lng, updatedAt: loc.updatedAt });
});

// =======================
// DRIVER API
// =======================
app.get("/api/driver/requests", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const runId = String(req.query.runId || "").trim();

  const rows = runId
    ? db
        .prepare(
          `
          SELECT *
          FROM requests
          WHERE driverId = ? AND runId = ?
          ORDER BY pickupDate ASC, createdAt ASC
        `
        )
        .all(driverId, runId)
    : db
        .prepare(
          `
          SELECT *
          FROM requests
          WHERE driverId = ?
          ORDER BY pickupDate ASC, createdAt ASC
        `
        )
        .all(driverId);

  res.json(rows);
});

// get full request details with invoice, client info, payment sum
app.get("/api/driver/request/:id/details", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const requestId = String(req.params.id || "").trim();

  const r = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });
  if (String(r.driverId || "") !== String(driverId)) return res.status(403).json({ error: "Це не твоя заявка" });

  // get client info
  const client = r.clientId ? db.prepare(`SELECT * FROM clients WHERE id = ?`).get(r.clientId) : null;

  // get client addresses for contact info
  const addresses = r.clientId
    ? db.prepare(`SELECT * FROM client_addresses WHERE clientId = ? ORDER BY createdAt DESC`).all(r.clientId)
    : [];

  // get invoice with items if exists
  let invoice = null;
  let invoiceItems = [];
  let clientItems = [];
  let debt = { invoicesTotal: 0, paymentsTotal: 0, debt: 0 };

  if (r.invoiceId) {
    invoice = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(r.invoiceId);
    invoiceItems = db.prepare(`SELECT * FROM invoice_items WHERE invoiceId = ? ORDER BY createdAt ASC`).all(r.invoiceId);
    clientItems = db.prepare(`SELECT * FROM invoice_client_items WHERE invoiceId = ? ORDER BY createdAt ASC`).all(r.invoiceId);

    if (r.clientId) {
      debt = getDebtByClientId(r.clientId);
    }
  }

  res.json({
    ok: true,
    request: r,
    client: client || { name: r.clientName || "—" },
    addresses,
    invoice,
    invoiceItems,
    clientItems,
    debt,
  });
});

app.post("/api/driver/location", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ error: "lat/lng обов'язкові" });

  db.prepare(`
    INSERT INTO driver_locations (driverId, lat, lng, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(driverId) DO UPDATE SET
      lat = excluded.lat,
      lng = excluded.lng,
      updatedAt = excluded.updatedAt
  `).run(driverId, lat, lng, new Date().toISOString());

  res.json({ ok: true });
});

app.post("/api/driver/request/:id/status", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const id = String(req.params.id || "").trim();

  const allowed = ["accepted", "inwork", "onway", "delivered", "not_delivered", "pickup_postponed"];
  const status = String(req.body.status || "").trim();
  const reason = String(req.body.reason || "").trim();
  const paid = !!req.body.paid;

  if (!allowed.includes(status)) return res.status(400).json({ error: "Невірний статус" });

  const r0 = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(id);
  if (!r0) return res.status(404).json({ error: "Заявку не знайдено" });
  if (String(r0.driverId || "") !== String(driverId)) return res.status(403).json({ error: "Це не твоя заявка" });

  let driverNote = r0.driverNote || "";
  let isPaidToDriver = r0.isPaidToDriver || 0;
  let deliveredAt = r0.deliveredAt || null;

  if (status === "not_delivered") driverNote = reason || "Не доставлено (без причини)";
  if (status === "pickup_postponed") driverNote = reason || "Забір перенесено";
  if (status === "delivered") {
    isPaidToDriver = paid ? 1 : 0;
    deliveredAt = new Date().toISOString();
  }

  db.prepare(`
    UPDATE requests
    SET status = ?, statusUpdatedAt = ?, driverNote = ?, isPaidToDriver = ?, deliveredAt = ?
    WHERE id = ?
  `).run(status, new Date().toISOString(), driverNote, isPaidToDriver, deliveredAt, id);

  refreshTelegramMessage(id).catch(() => {});

  autoPairForRequest(id);

  res.json({ ok: true });
});

// collect payment from client
app.post("/api/driver/request/:id/collect-payment", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const requestId = String(req.params.id || "").trim();
  const amount = Number(req.body.amount || 0);
  const method = String(req.body.method || "cash").trim(); // cash/card

  const r = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });
  if (String(r.driverId || "") !== String(driverId)) return res.status(403).json({ error: "Це не твоя заявка" });

  if (amount <= 0) return res.status(400).json({ error: "Сума має бути > 0" });

  db.prepare(`UPDATE requests SET isPaidToDriver = 1 WHERE id = ?`).run(requestId);

  // optionally record payment to payments table
  if (r.clientId && r.invoiceId) {
    const paymentId = nanoid();
    db.prepare(`
      INSERT INTO payments (id, clientId, invoiceId, amount, createdAt, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(paymentId, r.clientId, r.invoiceId, amount, new Date().toISOString(), `Оплата водію (${method})`);
  }

  res.json({ ok: true });
});

// upload proof photo (delivery confirmation)
app.post("/api/driver/request/:id/upload-proof", requireRole("driver"), upload.single("proof"), (req, res) => {
  const driverId = req.session.userId;
  const requestId = String(req.params.id || "").trim();

  const r = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });
  if (String(r.driverId || "") !== String(driverId)) return res.status(403).json({ error: "Це не твоя заявка" });

  const photoFile = req.file ? req.file.filename : null;
  if (!photoFile) return res.status(400).json({ error: "Фото обов'язкове" });

  // store proof photo path in driverNote or create separate field
  const note = (r.driverNote || "") + `\nФото: /uploads/${photoFile}`;
  db.prepare(`UPDATE requests SET driverNote = ? WHERE id = ?`).run(note.trim(), requestId);

  res.json({ ok: true, photo: photoFile });
});

// driver workdays CRUD (self-service calendar)
app.get("/api/driver/workdays", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const rows = db
    .prepare(`SELECT workDate FROM driver_workdays WHERE driverId = ? ORDER BY workDate ASC`)
    .all(driverId);
  res.json(rows.map((r) => r.workDate));
});

app.post("/api/driver/workdays", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const workDate = String(req.body.workDate || "").trim();
  if (!workDate || workDate.length < 10) return res.status(400).json({ error: "workDate обов'язковий (yyyy-mm-dd)" });

  const id = nanoid();
  try {
    db.prepare(
      `INSERT INTO driver_workdays (id, driverId, workDate, createdAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(driverId, workDate) DO NOTHING`
    ).run(id, driverId, workDate, new Date().toISOString());
    res.json({ ok: true });
  } catch (e) {
    console.error("driver workday add error", e?.message || e);
    res.status(500).json({ error: "SERVER" });
  }
});

app.delete("/api/driver/workdays/:date", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const workDate = String(req.params.date || "").trim();
  if (!workDate) return res.status(400).json({ error: "date обов'язковий" });
  db.prepare(`DELETE FROM driver_workdays WHERE driverId = ? AND workDate = ?`).run(driverId, workDate);
  res.json({ ok: true });
});

// get driver stats for today
app.get("/api/driver/stats", requireRole("driver"), (req, res) => {
  const driverId = req.session.userId;
  const today = isoTodayLocal();

  const all = db.prepare(`SELECT * FROM requests WHERE driverId = ? AND pickupDate = ?`).all(driverId, today);

  const total = all.length;
  const delivered = all.filter((x) => x.status === "delivered").length;
  const notDelivered = all.filter((x) => x.status === "not_delivered").length;
  const pending = all.filter((x) => !["delivered", "not_delivered", "canceled"].includes(x.status || "new")).length;

  // sum collected payments
  let collected = 0;
  for (const r of all.filter((x) => x.isPaidToDriver)) {
    if (r.invoiceId) {
      const inv = db.prepare(`SELECT total FROM invoices WHERE id = ?`).get(r.invoiceId);
      if (inv) collected += Number(inv.total || 0);
    }
  }

  res.json({
    ok: true,
    today,
    total,
    delivered,
    notDelivered,
    pending,
    collected,
  });
});

// =======================
// LAUNDRY API (runs + assign + invoices + payments + products)
// =======================

// drivers list
app.get("/api/laundry/drivers", requireRole("laundry"), (req, res) => {
  const rows = db.prepare(`SELECT id, login, name FROM users WHERE role = 'driver' ORDER BY login ASC`).all();
  res.json(rows);
});

// ✅ requests list for laundry
// admin теж має бачити список заявок у пральні (для контролю)
app.get("/api/laundry/requests", requireRole("laundry", "admin"), (req, res) => {
  const pickupDate = String(req.query.pickupDate || "").trim();

  const rows = pickupDate
    ? db.prepare(`
        SELECT *
        FROM requests
        WHERE pickupDate = ?
        ORDER BY createdAt DESC
      `).all(pickupDate)
    : db.prepare(`
        SELECT *
        FROM requests
        ORDER BY pickupDate ASC, createdAt DESC
      `).all();

  res.json({ ok: true, rows });
});

// runs list/create
app.get("/api/laundry/runs", requireRole("laundry", "admin"), (req, res) => {
  const runDate = String(req.query.runDate || "").trim();
  const where = runDate ? "WHERE runDate = ?" : "";

  const rows = runDate
    ? db
        .prepare(
          `
          SELECT r.*, u.login AS driverLogin, u.name AS driverName
          FROM driver_runs r
          JOIN users u ON u.id = r.driverId
          ${where}
          ORDER BY r.runDate DESC, r.runNo ASC
        `
        )
        .all(runDate)
    : db
        .prepare(
          `
          SELECT r.*, u.login AS driverLogin, u.name AS driverName
          FROM driver_runs r
          JOIN users u ON u.id = r.driverId
          ORDER BY r.runDate DESC, r.runNo ASC
        `
        )
        .all();

  res.json(rows);
});

app.post("/api/laundry/runs", requireRole("laundry", "admin"), (req, res) => {
  const driverId = String(req.body.driverId || "").trim();
  const runNo = Number(req.body.runNo || 1);
  const runDate = String(req.body.runDate || "").trim(); // yyyy-mm-dd
  const title = String(req.body.title || "").trim();

  if (!driverId) return res.status(400).json({ error: "driverId обов'язковий" });
  if (![1, 2, 3].includes(runNo)) return res.status(400).json({ error: "runNo має бути 1/2/3" });
  if (!runDate || runDate.length < 10) return res.status(400).json({ error: "runDate обов'язковий" });

  const drv = db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'driver'`).get(driverId);
  if (!drv) return res.status(400).json({ error: "Водія не знайдено" });

  const id = nanoid();
  db.prepare(`
    INSERT INTO driver_runs (id, title, driverId, runNo, runDate, status, createdAt)
    VALUES (?, ?, ?, ?, ?, 'open', ?)
  `).run(id, title || `Ходка ${runNo}`, driverId, runNo, runDate, new Date().toISOString());

  res.json({ ok: true, id });
});

// assign request to driver+run
app.post("/api/laundry/assign", requireRole("laundry"), (req, res) => {
  const requestId = String(req.body.requestId || "").trim();
  const driverId = String(req.body.driverId || "").trim();
  const runId = String(req.body.runId || "").trim();

  console.log(`📍 /api/laundry/assign called:`, { requestId, driverId, runId });

  if (!requestId) return res.status(400).json({ error: "requestId обов'язковий" });
  if (!driverId) return res.status(400).json({ error: "driverId обов'язковий" });
  if (!runId) return res.status(400).json({ error: "runId обов'язковий" });

  const r = db.prepare(`SELECT id, status, driverId FROM requests WHERE id = ?`).get(requestId);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });

  // визначаємо всі заявки у парі (якщо є)
  const pairRequests = r.pairId
    ? db.prepare(`SELECT id, driverId FROM requests WHERE pairId = ?`).all(r.pairId)
    : [r];

  const conflict = pairRequests.find((pr) => pr.driverId && pr.driverId !== driverId);
  if (conflict) {
    return res.status(409).json({
      error: `Заявка вже призначена іншому водію ${String(conflict.driverId).slice(0, 8)} (призначення для пари цілісне)`,
    });
  }

  const drv = db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'driver'`).get(driverId);
  if (!drv) return res.status(400).json({ error: "Водія не знайдено" });

  const run = db.prepare(`SELECT id FROM driver_runs WHERE id = ? AND driverId = ?`).get(runId, driverId);
  if (!run) return res.status(400).json({ error: "Ходку не знайдено/не відповідає водію" });

  console.log(`✅ /api/laundry/assign: updating request ${requestId.slice(0,8)} to status='accepted' for driver ${driverId.slice(0,8)}`);

  const now = new Date().toISOString();
  for (const pr of pairRequests) {
    db.prepare(`UPDATE requests SET driverId = ?, runId = ?, status = 'accepted', statusUpdatedAt = ? WHERE id = ?`).run(
      driverId,
      runId,
      now,
      pr.id
    );
    refreshTelegramMessage(pr.id).catch(() => {});
  }

  res.json({ ok: true });
});

// products CRUD
app.get("/api/laundry/products", requireRole("laundry"), (req, res) => {
  const rows = db.prepare(`SELECT id, name, unit, basePrice FROM products ORDER BY createdAt DESC`).all();
  res.json(rows);
});

app.post("/api/laundry/products", requireRole("laundry"), (req, res) => {
  const name = String(req.body.name || "").trim();
  const unit = String(req.body.unit || "").trim();
  const basePrice = Number(req.body.basePrice || 0);

  if (name.length < 2) return res.status(400).json({ error: "Назва мін. 2 символи" });
  if (!["kg", "pcs"].includes(unit)) return res.status(400).json({ error: "unit має бути kg або pcs" });
  if (!(basePrice >= 0)) return res.status(400).json({ error: "Ціна має бути >= 0" });

  const id = nanoid();
  db.prepare(`INSERT INTO products (id, name, unit, basePrice, createdAt) VALUES (?, ?, ?, ?, ?)`).run(
    id,
    name,
    unit,
    basePrice,
    new Date().toISOString()
  );

  res.json({ ok: true, id });
});

app.delete("/api/laundry/products/:id", requireRole("laundry"), (req, res) => {
  const id = String(req.params.id || "").trim();
  db.prepare(`DELETE FROM client_prices WHERE productId = ?`).run(id);
  db.prepare(`DELETE FROM products WHERE id = ?`).run(id);
  res.json({ ok: true });
});

// client price override
app.post("/api/laundry/client-price", requireRole("laundry"), (req, res) => {
  const clientName = String(req.body.clientName || "").trim(); // login
  const productId = String(req.body.productId || "").trim();
  const price = req.body.price;

  if (!clientName || !productId) return res.status(400).json({ error: "clientName/productId обов'язкові" });

  const client = ensureClientByLogin(clientName);
  if (!client) return res.status(400).json({ error: "Клієнта не знайдено" });

  if (price === null) {
    db.prepare(`DELETE FROM client_prices WHERE clientId = ? AND productId = ?`).run(client.id, productId);
    return res.json({ ok: true, cleared: true });
  }

  const p = Number(price);
  if (!(p >= 0)) return res.status(400).json({ error: "Ціна має бути >= 0" });

  const existing = db
    .prepare(`SELECT id FROM client_prices WHERE clientId = ? AND productId = ?`)
    .get(client.id, productId);

  if (existing) {
    db.prepare(`UPDATE client_prices SET price = ? WHERE id = ?`).run(p, existing.id);
    return res.json({ ok: true, id: existing.id });
  }

  const id = nanoid();
  db.prepare(`INSERT INTO client_prices (id, clientId, productId, price, createdAt) VALUES (?, ?, ?, ?, ?)`).run(
    id,
    client.id,
    productId,
    p,
    new Date().toISOString()
  );

  res.json({ ok: true, id });
});

// list invoices
app.get("/api/laundry/invoices", requireRole("laundry"), (req, res) => {
  const filter = String(req.query.filter || "all");
  let where = "";
  if (filter === "open") where = "WHERE i.status = 'open'";
  if (filter === "closed") where = "WHERE i.status = 'closed'";

  const rows = db
    .prepare(
      `
      SELECT i.id, i.createdAt, i.status, i.total, c.name AS clientName, i.requestId, i.pickupDate, i.returnDate
      FROM invoices i
      JOIN clients c ON c.id = i.clientId
      ${where}
      ORDER BY i.createdAt DESC
    `
    )
    .all();

  res.json(rows);
});

// get invoice full
app.get("/api/laundry/invoice/:id", requireRole("laundry"), (req, res) => {
  const invoiceId = String(req.params.id || "").trim();

  const inv = db
    .prepare(
      `
      SELECT i.*, c.name AS clientName
      FROM invoices i
      JOIN clients c ON c.id = i.clientId
      WHERE i.id = ?
    `
    )
    .get(invoiceId);

  if (!inv) return res.status(404).json({ error: "Накладну не знайдено" });

  const items = db.prepare(`SELECT * FROM invoice_items WHERE invoiceId = ? ORDER BY createdAt ASC`).all(invoiceId);
  const clientItems = db
    .prepare(`SELECT * FROM invoice_client_items WHERE invoiceId = ? ORDER BY createdAt ASC`)
    .all(invoiceId);

  const debt = getDebtByClientId(inv.clientId);

  res.json({ ok: true, invoice: inv, items, clientItems, debt });
});

// add laundry item
app.post("/api/laundry/invoice/:id/items", requireRole("laundry"), (req, res) => {
  const invoiceId = String(req.params.id || "").trim();
  const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
  if (!inv) return res.status(404).json({ error: "Накладну не знайдено" });
  if (inv.status !== "open") return res.status(400).json({ error: "Накладна закрита" });

  const productId = String(req.body.productId || "").trim();
  const qty = Number(req.body.qty || 0);
  const weightKg = Number(req.body.weightKg || 0);
  const unitPriceOverride =
    req.body.unitPrice === null || req.body.unitPrice === undefined ? null : Number(req.body.unitPrice);
  const note = String(req.body.note || "").trim();

  const p = db.prepare(`SELECT * FROM products WHERE id = ?`).get(productId);
  if (!p) return res.status(400).json({ error: "Позицію не знайдено" });

  if (p.unit === "pcs" && !(qty > 0)) return res.status(400).json({ error: "Кількість має бути > 0" });
  if (p.unit === "kg" && !(weightKg > 0)) return res.status(400).json({ error: "Вага має бути > 0" });

  const unitPrice =
    unitPriceOverride !== null && unitPriceOverride >= 0 ? unitPriceOverride : getClientPrice(inv.clientId, productId);

  const lineTotal = p.unit === "kg" ? weightKg * unitPrice : qty * unitPrice;

  const id = nanoid();
  db.prepare(`
    INSERT INTO invoice_items
      (id, invoiceId, productId, name, unit, qty, weightKg, unitPrice, lineTotal, note, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    invoiceId,
    productId,
    p.name,
    p.unit,
    p.unit === "pcs" ? Math.round(qty) : 1,
    p.unit === "kg" ? weightKg : 0,
    unitPrice,
    lineTotal,
    note,
    new Date().toISOString()
  );

  const total = recalcInvoiceTotal(invoiceId);
  res.json({ ok: true, id, lineTotal, total });
});

// get full request details for laundry (same as driver but without driver check)
app.get("/api/laundry/request/:id/details", requireRole("laundry", "admin"), (req, res) => {
  const requestId = String(req.params.id || "").trim();

  const r = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });

  // get client info
  const client = r.clientId ? db.prepare(`SELECT * FROM clients WHERE id = ?`).get(r.clientId) : null;

  // get client addresses for contact info
  const addresses = r.clientId
    ? db.prepare(`SELECT * FROM client_addresses WHERE clientId = ? ORDER BY createdAt DESC`).all(r.clientId)
    : [];

  // get invoice with items if exists
  let invoice = null;
  let invoiceItems = [];
  let clientItems = [];
  let debt = { invoicesTotal: 0, paymentsTotal: 0, debt: 0 };

  if (r.invoiceId) {
    invoice = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(r.invoiceId);
    invoiceItems = db.prepare(`SELECT * FROM invoice_items WHERE invoiceId = ? ORDER BY createdAt ASC`).all(r.invoiceId);
    clientItems = db.prepare(`SELECT * FROM invoice_client_items WHERE invoiceId = ? ORDER BY createdAt ASC`).all(r.invoiceId);

    if (r.clientId) {
      debt = getDebtByClientId(r.clientId);
    }
  }

  res.json({
    ok: true,
    request: r,
    client: client || { name: r.clientName || "—" },
    addresses,
    invoice,
    invoiceItems,
    clientItems,
    debt,
  });
});

// upload photo for request (laundry)
app.post("/api/laundry/request/:id/upload-proof", requireRole("laundry", "admin"), upload.single("proof"), (req, res) => {
  const requestId = String(req.params.id || "").trim();

  const r = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(requestId);
  if (!r) return res.status(404).json({ error: "Заявку не знайдено" });

  const photoFile = req.file ? req.file.filename : null;
  if (!photoFile) return res.status(400).json({ error: "Фото обов'язкове" });

  // update photo field in requests table
  db.prepare(`UPDATE requests SET photo = ? WHERE id = ?`).run(photoFile, requestId);

  res.json({ ok: true, photo: photoFile });
});

// change request status (laundry/admin)
app.post("/api/laundry/request/:id/status", requireRole("laundry", "admin"), (req, res) => {
  const id = String(req.params.id || "").trim();

  const allowed = ["new", "accepted", "onway", "inwork", "ready", "delivered", "not_delivered", "pickup_postponed", "canceled"];
  const status = String(req.body.status || "").trim();

  if (!allowed.includes(status)) return res.status(400).json({ error: "Невірний статус" });

  const r0 = db.prepare(`SELECT * FROM requests WHERE id = ?`).get(id);
  if (!r0) return res.status(404).json({ error: "Заявку не знайдено" });

  db.prepare(`
    UPDATE requests
    SET status = ?, statusUpdatedAt = ?
    WHERE id = ?
  `).run(status, new Date().toISOString(), id);

  refreshTelegramMessage(id).catch(() => {});

  autoPairForRequest(id);

  res.json({ ok: true });
});

// save invoice weight and bags count (laundry/admin)
app.put("/api/laundry/invoice/:id/fields", requireRole("laundry", "admin"), (req, res) => {
  const invoiceId = String(req.params.id || "").trim();
  const weightKg = Number(req.body.weightKg || 0);
  const bagsCount = Number(req.body.bagsCount || 0);

  if (weightKg < 0) return res.status(400).json({ error: "Вага не може бути від'ємною" });
  if (bagsCount < 0) return res.status(400).json({ error: "Кількість мішків не може бути від'ємною" });

  const inv = db.prepare(`SELECT id FROM invoices WHERE id = ?`).get(invoiceId);
  if (!inv) return res.status(404).json({ error: "Накладну не знайдено" });

  db.prepare(`UPDATE invoices SET weightKg = ?, bagsCount = ? WHERE id = ?`).run(
    weightKg, bagsCount, invoiceId
  );

  const updated = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
  res.json({ ok: true, invoice: updated });
});

// =======================
// ADMIN: EXTRA ENDPOINTS (deduplicated)
// =======================

// GET financial dashboard (борги, платежі, статистика)
app.get("/api/admin/finance", requireRole("admin"), (req, res) => {
  try {
    const debts = db.prepare(`
      SELECT 
        SUM(debt) as totalDebt,
        COUNT(*) as clientsWithDebt
      FROM client_debts
      WHERE debt > 0
    `).get();

    const payments = db.prepare(`
      SELECT 
        p.id, p.clientId, p.amount, p.method, p.createdAt,
        u.name, u.login
      FROM payments p
      LEFT JOIN users u ON u.id = p.clientId
      ORDER BY p.createdAt DESC
      LIMIT 20
    `).all();

    const invStats = db.prepare(`
      SELECT 
        COUNT(*) as totalInvoices,
        SUM(total) as totalAmount,
        COUNT(CASE WHEN status = 'open' THEN 1 END) as openInvoices
      FROM invoices
    `).get();

    res.json({
      debts: debts || { totalDebt: 0, clientsWithDebt: 0 },
      payments: payments || [],
      invoices: invStats || { totalInvoices: 0, totalAmount: 0, openInvoices: 0 }
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST create admin (bootstrap)
app.post("/api/admin/create-admin", requireRole("admin"), (req, res) => {
  try {
    const { login, password, name } = req.body;

    if (!login || !password) {
      return res.status(400).json({ error: "Потрібні login та password" });
    }

    const existing = db.prepare("SELECT id FROM users WHERE login = ?").get(login);
    if (existing) {
      return res.status(400).json({ error: "Login вже існує" });
    }

    const id = nanoid();
    const passHash = bcrypt.hashSync(password, 10);

    db.prepare(`
      INSERT INTO users (id, role, login, name, phone, passHash, createdAt)
      VALUES (?, 'admin', ?, ?, NULL, ?, ?)
    `).run(id, login, name || login, passHash, new Date().toISOString());

    res.json({ ok: true, id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// DELETE invoice item (laundry)
app.delete("/api/laundry/invoice-item/:id", requireRole("laundry"), (req, res) => {
  const id = String(req.params.id || "").trim();
  const it = db.prepare(`SELECT invoiceId FROM invoice_items WHERE id = ?`).get(id);
  if (!it) return res.json({ ok: true });

  const inv = db.prepare(`SELECT status FROM invoices WHERE id = ?`).get(it.invoiceId);
  if (inv && inv.status !== "open") return res.status(400).json({ error: "Накладна закрита" });

  db.prepare(`DELETE FROM invoice_items WHERE id = ?`).run(id);
  const total = recalcInvoiceTotal(it.invoiceId);

  res.json({ ok: true, total });
});

// CLOSE invoice
app.post("/api/laundry/invoice/:id/close", requireRole("laundry"), (req, res) => {
  const invoiceId = String(req.params.id || "").trim();
  const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
  if (!inv) return res.status(404).json({ error: "Накладну не знайдено" });

  recalcInvoiceTotal(invoiceId);
  db.prepare(`UPDATE invoices SET status = 'closed' WHERE id = ?`).run(invoiceId);

  res.json({ ok: true });
});

// record payment (for debitor/overpay)
app.post("/api/laundry/payment", requireRole("laundry"), (req, res) => {
  const clientName = String(req.body.clientName || "").trim();
  const invoiceId = String(req.body.invoiceId || "").trim() || null;
  const amount = Number(req.body.amount || 0);
  const note = String(req.body.note || "").trim();

  if (!clientName) return res.status(400).json({ error: "clientName обов'язковий" });
  if (!(amount > 0)) return res.status(400).json({ error: "amount має бути > 0" });

  const client = ensureClientByLogin(clientName);

  const id = nanoid();
  db.prepare(`INSERT INTO payments (id, clientId, invoiceId, amount, createdAt, note) VALUES (?, ?, ?, ?, ?, ?)`).run(
    id,
    client.id,
    invoiceId,
    amount,
    new Date().toISOString(),
    note
  );

  const debt = getDebtByClientId(client.id);
  res.json({ ok: true, id, debt });
});

// =======================
// ADMIN export (optional)
// =======================
app.get("/admin/export.xlsx", requireRole("admin"), async (req, res) => {
  const pickupDate = String(req.query.pickupDate || "").trim();
  const rows = pickupDate
    ? db.prepare("SELECT * FROM requests WHERE pickupDate = ? ORDER BY createdAt ASC").all(pickupDate)
    : db.prepare("SELECT * FROM requests ORDER BY pickupDate ASC, createdAt ASC").all();

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Заявки");

  ws.columns = [
    { header: "№", key: "n", width: 6 },
    { header: "ID", key: "id", width: 18 },
    { header: "Статус", key: "status", width: 16 },
    { header: "Клієнт", key: "clientName", width: 22 },
    { header: "Місто", key: "city", width: 14 },
    { header: "Адреса", key: "address", width: 30 },
    { header: "Примітка", key: "note", width: 32 },
    { header: "Забір", key: "pickupDate", width: 14 },
    { header: "Повернення", key: "returnDate", width: 14 },
    { header: "Мішки", key: "bagsCount", width: 8 },
    { header: "Водій", key: "driverId", width: 18 },
    { header: "Ходка", key: "runId", width: 18 },
  ];

  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  rows.forEach((r, i) => {
    ws.addRow({
      n: i + 1,
      id: r.id,
      status: statusLabel(r.status || ""),
      clientName: r.clientName,
      city: r.city,
      address: r.address,
      note: r.note,
      pickupDate: r.pickupDate,
      returnDate: r.returnDate || "",
      bagsCount: r.bagsCount || 0,
      driverId: r.driverId || "",
      runId: r.runId || "",
    });
  });

  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="requests.xlsx"');
  await wb.xlsx.write(res);
  res.end();
});

// =======================
// pages
// =======================
app.get("/", (req, res) => res.redirect("/login"));
app.get("/login", (req, res) => res.sendFile(path.join(__dirname, "login.html")));
app.get("/admin", pageGuard("admin"), (req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.get("/laundry", pageGuard("laundry"), (req, res) => res.sendFile(path.join(__dirname, "laundry.html")));
app.get("/client", pageGuard("client"), (req, res) => res.sendFile(path.join(__dirname, "client.html")));
app.get("/driver", pageGuard("driver"), (req, res) => res.sendFile(path.join(__dirname, "driver.html")));

// =======================
// start
// =======================
async function startServer() {
  const port = process.env.PORT || 3000;
  const os = require("os");

  // Визначаємо всі зовнішні IPv4 адреси; пріоритезуємо приватні мережі для Wi‑Fi
  const getLocalIP = () => {
    const interfaces = os.networkInterfaces();
    const addrs = [];
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name]) {
        if (iface.family === "IPv4" && !iface.internal) addrs.push({ name, address: iface.address });
      }
    }
    const privateAddr = addrs.find((a) => /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(a.address));
    return { chosen: privateAddr?.address || addrs[0]?.address || "localhost", all: addrs };
  };

  const { chosen: localIP, all: allIPs } = getLocalIP();

  app.listen(port, "0.0.0.0", async () => {
    console.log(`🚀 Сервер запущено:`);
    console.log(`   Локально: http://localhost:${port}`);
    console.log(`   Мережа: http://${localIP}:${port}`);
    if (allIPs.length) console.log(`   Інші інтерфейси: ${allIPs.map((a) => `${a.name}:${a.address}`).join(", ")}`);
    startTelegramPolling();
    const paired = rePairAllRequests();
    if (paired) console.log(`🔗 Відновлено пар: ${paired}`);
    setInterval(() => {
      const n = rePairAllRequests();
      if (n) console.log(`🔗 Автопаринг: +${n}`);
    }, 10 * 60 * 1000);
    await tgSendMessage("✅ Сервер запущено, Telegram працює");
  });
}

if (require.main === module) {
  startServer();
}

module.exports = app;
