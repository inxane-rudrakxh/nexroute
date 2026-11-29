const assert = require("node:assert/strict");
const { test } = require("node:test");
const { hashPassword, hashSessionToken, verifyPassword } = require("../server/auth.cjs");

test("hashes passwords with unique salts and verifies only the matching password", async () => {
  const firstHash = await hashPassword("correct horse battery staple");
  const secondHash = await hashPassword("correct horse battery staple");

  assert.notEqual(firstHash, secondHash);
  assert.match(firstHash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(await verifyPassword("correct horse battery staple", firstHash), true);
  assert.equal(await verifyPassword("wrong password", firstHash), false);
  assert.equal(await verifyPassword("anything", "not-a-valid-hash"), false);
  assert.notEqual(hashSessionToken("opaque-session-token"), "opaque-session-token");
});
