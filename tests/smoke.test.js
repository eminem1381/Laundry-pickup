const { test } = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const app = require("../server");

test("/api/auth/me без сесії повертає ok:false", async () => {
  const res = await request(app).get("/api/auth/me").expect(200);
  assert.strictEqual(res.body.ok, false);
});

test("/api/admin/clients без авторизації дає 401", async () => {
  const res = await request(app).get("/api/admin/clients").expect(401);
  assert.match(String(res.body.error || ""), /авториз/i);
});

test("/api/auth/login з некоректними даними дає 400", async () => {
  // мінімальні довжини валідатора: login >=2, password >=4
  await request(app)
    .post("/api/auth/login")
    .send({ login: "x", password: "123" })
    .expect(400);
});
