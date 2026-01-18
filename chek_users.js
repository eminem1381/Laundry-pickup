const Database = require("better-sqlite3");

const db = new Database("./db.sqlite");

const row = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
  .get();

console.log("SQL:", row?.sql);

const cols = db.prepare("PRAGMA table_info(users)").all();
console.log("COLUMNS:", cols);
