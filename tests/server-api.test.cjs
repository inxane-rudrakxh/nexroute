const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { randomUUID } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");
const { Pool } = require("pg");
const { createApi } = require("../server/api.cjs");

const databaseUrl = process.env.NEXROUTE_TEST_DATABASE_URL;
const aiPlan = {
  provider: "NexRoute AI",
  model: "test-model",
  title: "Build a study planner",
  summary: "Ship a small study planner in deliberate, verifiable steps.",
  tasks: [
    { title: "Define core flows", description: "Document how a learner creates and reviews study sessions.", category: "planning", estimatedHours: 2, priority: "high" },
    { title: "Build the interface", description: "Create the main study planner interface and its session form.", category: "implementation", estimatedHours: 5, priority: "high" },
    { title: "Verify progress", description: "Test session creation, totals, and empty states with realistic entries.", category: "testing", estimatedHours: 3, priority: "medium" },
  ],
};

test("PostgreSQL account API scopes tools, settings, and roadmaps to the signed-in user", {
  skip: !databaseUrl && "Set NEXROUTE_TEST_DATABASE_URL to run the PostgreSQL integration test.",
}, async (t) => {
  const pool = new Pool({ connectionString: databaseUrl });
  const schema = await readFile(path.join(__dirname, "../server/schema.sql"), "utf8");
  await pool.query(schema);
  const emailA = `test-${randomUUID()}@example.test`;
  const emailB = `test-${randomUUID()}@example.test`;
  const api = createApi({
    pool,
    generateAiPlan: async (_idea, _days, preferences) => {
      assert.deepEqual(preferences, { detailLevel: "deep", planningMode: "quality" });
      return aiPlan;
    },
    allowUnverifiedSignUp: true,
  });
  const server = createServer(api);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [[emailA, emailB]]);
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
  });

  async function call(route, { method = "GET", token, body } = {}) {
    const response = await fetch(new URL(route, origin), {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }

  const signupA = await call("/api/auth/signup", {
    method: "POST",
    body: { email: emailA, displayName: "A", password: "correct horse battery staple" },
  });
  assert.equal(signupA.status, 201);
  assert.equal("password_hash" in signupA.data.user, false);
  const tokenA = signupA.data.token;

  const preferences = await call("/api/settings", {
    method: "PUT",
    token: tokenA,
    body: { detailLevel: "deep", planningMode: "quality" },
  });
  assert.equal(preferences.status, 200);
  assert.deepEqual((await call("/api/settings", { token: tokenA })).data, {
    detailLevel: "deep",
    planningMode: "quality",
  });

  const profile = await call("/api/tools/cursor", {
    method: "PUT",
    token: tokenA,
    body: { preferredRoles: ["frontend", "testing"], notes: "Prefer small reviewable UI tasks." },
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.data.profile.connection, "profile-only");
  assert.equal((await call("/api/tools", { token: tokenA })).data.profiles.length, 1);

  const roadmap = await call("/api/roadmaps", {
    method: "POST",
    token: tokenA,
    body: { idea: "Build a study planner", daysAvailable: 5 },
  });
  assert.equal(roadmap.status, 201);
  assert.equal(roadmap.data.plan.aiPlan.title, aiPlan.title);
  assert.deepEqual(roadmap.data.plan.toolAssignments[1], {
    taskIndex: 1,
    role: "frontend",
    toolIds: ["cursor"],
    basis: "user-declared-role",
  });
  assert.deepEqual((await call("/api/roadmaps", { token: tokenA })).data.plans[0].toolAssignments, roadmap.data.plan.toolAssignments);

  const signupB = await call("/api/auth/signup", {
    method: "POST",
    body: { email: emailB, displayName: "B", password: "correct horse battery staple" },
  });
  assert.equal(signupB.status, 201);
  const tokenB = signupB.data.token;
  assert.deepEqual((await call("/api/tools", { token: tokenB })).data.profiles, []);
  assert.equal((await call(`/api/roadmaps/${roadmap.data.plan.id}`, { method: "DELETE", token: tokenB })).status, 404);
  assert.equal((await call("/api/auth/me", { token: tokenA })).status, 200);
  assert.equal((await call("/api/auth/logout", { method: "POST", token: tokenA })).status, 200);
  assert.equal((await call("/api/auth/me", { token: tokenA })).status, 401);
  assert.equal((await call("/api/auth/account", {
    method: "DELETE",
    token: tokenB,
    body: { password: "correct horse battery staple" },
  })).status, 200);
  assert.equal((await call("/api/auth/me", { token: tokenB })).status, 401);
});
