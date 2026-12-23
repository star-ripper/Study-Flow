const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

process.env.NODE_ENV = "test";
process.env.AUTH_RATE_LIMIT_MAX = "5";
process.env.CLIENT_ORIGIN = "http://localhost:5173";

const { app, User, Material } = require("../index.js");

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("sets Helmet security headers and restricts CORS origin", async () => {
  const allowed = await fetch(`${baseUrl}/api/subjects`, {
    headers: { Origin: "http://localhost:5173" }
  });
  assert.equal(allowed.headers.get("x-content-type-options"), "nosniff");
  assert.equal(allowed.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:5173");

  const blocked = await fetch(`${baseUrl}/api/subjects`, {
    headers: { Origin: "https://evil.example" }
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
});

test("rejects unauthenticated requests to private and admin routes with 401", async () => {
  const endpoints = [
    ["GET", "/api/auth/me"],
    ["GET", "/api/my/materials"],
    ["POST", "/api/materials"],
    ["PATCH", "/api/materials/507f1f77bcf86cd799439011"],
    ["DELETE", "/api/materials/507f1f77bcf86cd799439011"],
    ["GET", "/api/admin/materials/pending"],
    ["POST", "/api/admin/subjects"]
  ];
  for (const [method, path] of endpoints) {
    const res = await fetch(`${baseUrl}${path}`, { method });
    assert.equal(res.status, 401, `${method} ${path} should return 401`);
  }
});

test("rejects NoSQL injection operators and malformed payloads with 400", async () => {
  const nosqlLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: { $ne: null }, password: "Password123!" })
  });
  assert.equal(nosqlLogin.status, 400);

  const badRegister = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "A", email: "not-an-email", password: "123" })
  });
  assert.equal(badRegister.status, 400);

  const badQuery = await fetch(`${baseUrl}/api/materials?subjectId=abc`);
  assert.equal(badQuery.status, 400);

  const badFilter = await fetch(`${baseUrl}/api/intermediate/materials?board[$ne]=x`);
  assert.equal(badFilter.status, 400);

  const badJson = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid-json"
  });
  assert.equal(badJson.status, 400);
  const body = await badJson.json();
  assert.equal(body.stack, undefined);
});

test("enforces RBAC (403) and IDOR ownership check (403)", async () => {
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  const originalMaterialFindById = Material.findById;

  const regularUser = {
    _id: { toString: () => "507f1f77bcf86cd799439011" },
    name: "Regular User",
    email: "user@example.com",
    role: "user",
    passwordHash: "$2a$12$invalidhashplaceholder"
  };

  User.findOne = () => ({
    select: async () => ({
      ...regularUser,
      // Compare against real bcrypt hash of "Password123!"
      passwordHash: require("bcryptjs").hashSync("Password123!", 10)
    })
  });
  User.findById = async () => regularUser;
  Material.findById = async () => ({
    _id: "507f1f77bcf86cd799439022",
    uploadedBy: { toString: () => "507f1f77bcf86cd799439099" }
  });

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "user@example.com", password: "Password123!" })
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get("set-cookie").split(";")[0];

    const adminRes = await fetch(`${baseUrl}/api/admin/materials/pending`, {
      headers: { Cookie: cookie }
    });
    assert.equal(adminRes.status, 403);

    const idorPatchRes = await fetch(`${baseUrl}/api/materials/507f1f77bcf86cd799439022`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Tampered" })
    });
    assert.equal(idorPatchRes.status, 403);

    const idorDeleteRes = await fetch(`${baseUrl}/api/materials/507f1f77bcf86cd799439022`, {
      method: "DELETE",
      headers: { Cookie: cookie }
    });
    assert.equal(idorDeleteRes.status, 403);
  } finally {
    User.findById = originalFindById;
    User.findOne = originalFindOne;
    Material.findById = originalMaterialFindById;
  }
});

test("rate limits rapid login attempts with 429 Too Many Requests", async () => {
  const statuses = [];
  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "missing@example.com", password: "wrong" })
    });
    statuses.push(res.status);
  }
  assert.ok(statuses.includes(429), `Expected 429 in ${JSON.stringify(statuses)}`);
});
