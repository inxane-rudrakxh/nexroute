const assert = require("node:assert/strict");
const { mkdtemp, readFile, rm, stat } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { createAccountClient, validateBaseUrl } = require("../desktop/account.cjs");

function createStorage() {
  return {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => Buffer.from(`encrypted:${value}`),
    decryptStringAsync: async (value) => ({ result: value.toString().slice("encrypted:".length) }),
  };
}

function response(status, payload) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) };
}

test("stores the account session encrypted and keeps the token out of returned UI data", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexroute-account-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sessionPath = join(directory, "account-session.json");
  const token = "x".repeat(43);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/api/auth/signup")) {
      return response(201, { token, user: { id: "user-1", email: "person@example.test", displayName: "Person" } });
    }
    if (String(url).endsWith("/api/auth/me")) {
      return response(200, { user: { id: "user-1", email: "person@example.test", displayName: "Person" } });
    }
    throw new Error("Unexpected request");
  };
  const client = createAccountClient({
    safeStorage: createStorage(),
    sessionPath,
    baseUrl: "https://api.example.test/",
    fetchImpl,
  });

  const user = await client.signUp({
    email: "person@example.test",
    displayName: "Person",
    password: "correct horse battery staple",
  });
  assert.deepEqual(user, { id: "user-1", email: "person@example.test", displayName: "Person" });
  assert.equal(JSON.stringify(user).includes(token), false);
  assert.match(calls[0].options.body, /correct horse battery staple/);

  const savedSession = await readFile(sessionPath, "utf8");
  assert.equal(savedSession.includes(token), false);
  assert.equal((await stat(sessionPath)).mode & 0o777, 0o600);
  assert.equal((await client.getAccount()).email, user.email);
  assert.equal(calls[1].options.headers.authorization, `Bearer ${token}`);
});

test("only permits HTTPS for remote account services", () => {
  assert.equal(validateBaseUrl("https://api.example.test/", false), "https://api.example.test");
  assert.equal(validateBaseUrl("http://127.0.0.1:4174/", true), "http://127.0.0.1:4174");
  assert.throws(() => validateBaseUrl("http://api.example.test/", true), /HTTPS/);
  assert.throws(() => validateBaseUrl("http://192.168.1.4:4174/", true), /HTTPS/);
});
