const { randomUUID, randomBytes } = require("node:crypto");
const {
  createSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} = require("./auth.cjs");
const { validateAiPlan } = require("../desktop/gemini.cjs");

const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 16 * 1024;
const passwordLimits = new Map();
const toolIds = new Set(["antigravity", "codex", "cursor", "kiro"]);
const toolRoles = new Set(["frontend", "backend", "design", "research", "testing", "documentation"]);
const toolCatalog = [
  { id: "kiro", name: "Kiro", integration: "profile-only" },
  { id: "codex", name: "Codex", integration: "profile-only" },
  { id: "antigravity", name: "Antigravity", integration: "profile-only" },
  { id: "cursor", name: "Cursor", integration: "profile-only" },
];

function json(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const contentType = request.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw Object.assign(new Error("Send a JSON request body."), { status: 415 });
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      throw Object.assign(new Error("The request body is too large."), { status: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("The request body is not valid JSON."), { status: 400 });
  }
}

function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function validatePassword(value) {
  return (
    typeof value === "string" &&
    Buffer.byteLength(value, "utf8") >= 12 &&
    Buffer.byteLength(value, "utf8") <= 128 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function rateLimit(request, now) {
  const key = request.socket.remoteAddress ?? "unknown";
  if (passwordLimits.size > 5000) {
    for (const [address, limit] of passwordLimits) {
      if (limit.resetAt <= now) passwordLimits.delete(address);
    }
  }
  const current = passwordLimits.get(key);
  if (!current || current.resetAt <= now) {
    passwordLimits.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return false;
  }
  current.count += 1;
  return current.count > 12;
}

function safeUser(row) {
  return { id: row.id, email: row.email, displayName: row.display_name };
}

function validateToolProfile(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  if (!Array.isArray(input.preferredRoles) || input.preferredRoles.length > toolRoles.size) return null;
  if (!input.preferredRoles.every((role) => toolRoles.has(role))) return null;
  if (typeof input.notes !== "string" || input.notes.length > 500) return null;
  return {
    preferredRoles: [...new Set(input.preferredRoles)],
    notes: input.notes.trim(),
  };
}

function validateRoadmapInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  if (typeof input.idea !== "string" || !input.idea.trim() || Buffer.byteLength(input.idea.trim(), "utf8") > 4000) return null;
  if (!Number.isInteger(input.daysAvailable) || input.daysAvailable < 1 || input.daysAvailable > 30) return null;
  return { idea: input.idea.trim(), daysAvailable: input.daysAvailable };
}

function validatePreferences(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !["concise", "balanced", "deep"].includes(input.detailLevel) ||
    !["balanced", "quality", "time"].includes(input.planningMode)
  ) {
    return null;
  }
  return { detailLevel: input.detailLevel, planningMode: input.planningMode };
}

function taskRole(task) {
  if (task.category === "planning") return "research";
  if (task.category === "design") return "design";
  if (task.category === "testing") return "testing";
  if (task.category === "deployment") return "backend";
  const text = `${task.title} ${task.description}`.toLowerCase();
  const frontend = /\b(front[- ]end|ui|interface|screen|component|css|react|web page|client-side)\b/.test(text);
  const backend = /\b(back[- ]end|api|database|server|authentication|auth|endpoint|schema|migration)\b/.test(text);
  if (frontend === backend) return null;
  return frontend ? "frontend" : "backend";
}

function createToolAssignments(aiPlan, profiles) {
  return aiPlan.tasks.map((task, taskIndex) => {
    const role = taskRole(task);
    const toolIds = role
      ? profiles
          .filter((profile) => profile.preferred_roles.includes(role))
          .map((profile) => profile.tool_id)
          .sort()
      : [];
    return {
      taskIndex,
      role,
      toolIds,
      basis: "user-declared-role",
    };
  });
}

function createApi({
  pool,
  generateAiPlan,
  now = () => Date.now(),
  allowUnverifiedSignUp = process.env.NODE_ENV !== "production",
}) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("The NexRoute API requires a PostgreSQL connection pool.");
  }

  let dummyHashPromise;
  async function dummyHash() {
    dummyHashPromise ??= hashPassword(randomBytes(24).toString("base64url"));
    return dummyHashPromise;
  }

  async function getAuthenticatedUser(request) {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? "");
    if (!match) return null;
    const tokenHash = hashSessionToken(match[1]);
    const result = await pool.query(
      `SELECT users.id, users.email, users.display_name
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
      [tokenHash],
    );
    return result.rows[0] ?? null;
  }

  async function handle(request, response) {
    let url;
    try {
      url = new URL(request.url, "http://127.0.0.1");
      if (request.method === "GET" && url.pathname === "/health") {
        await pool.query("SELECT 1");
        return json(response, 200, { ok: true });
      }

      if (request.method === "POST" && url.pathname === "/api/auth/signup") {
        if (!allowUnverifiedSignUp) {
          return json(response, 503, { error: "Account registration is unavailable until email verification is configured." });
        }
        const time = now();
        if (rateLimit(request, time)) return json(response, 429, { error: "Too many sign-up or sign-in attempts. Try again later." });
        const input = await readJson(request);
        const email = normalizeEmail(input?.email);
        const displayName = typeof input?.displayName === "string" ? input.displayName.trim() : "";
        if (!email || displayName.length > 80 || !validatePassword(input?.password)) {
          return json(response, 400, { error: "Enter a valid email, a display name up to 80 characters, and a password of at least 12 characters." });
        }

        const id = randomUUID();
        const passwordHash = await hashPassword(input.password);
        const token = createSessionToken();
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(
            "INSERT INTO users (id, email, display_name, password_hash) VALUES ($1, $2, $3, $4)",
            [id, email, displayName || email.split("@")[0], passwordHash],
          );
          await client.query(
            "INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + ($4 * interval '1 day'))",
            [randomUUID(), id, hashSessionToken(token), SESSION_DAYS],
          );
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK").catch(() => {});
          if (error.code === "23505") return json(response, 409, { error: "An account with that email already exists." });
          throw error;
        } finally {
          client.release();
        }

        return json(response, 201, {
          token,
          user: { id, email, displayName: displayName || email.split("@")[0] },
        });
      }

      if (request.method === "POST" && url.pathname === "/api/auth/login") {
        if (rateLimit(request, now())) return json(response, 429, { error: "Too many sign-up or sign-in attempts. Try again later." });
        const input = await readJson(request);
        const email = normalizeEmail(input?.email);
        if (!email || typeof input?.password !== "string" || Buffer.byteLength(input.password, "utf8") > 128) {
          await verifyPassword("invalid", await dummyHash());
          return json(response, 401, { error: "Email or password is incorrect." });
        }
        const result = await pool.query(
          "SELECT id, email, display_name, password_hash FROM users WHERE email = $1",
          [email],
        );
        const user = result.rows[0];
        const valid = await verifyPassword(input.password, user?.password_hash ?? await dummyHash());
        if (!user || !valid) return json(response, 401, { error: "Email or password is incorrect." });

        const token = createSessionToken();
        await pool.query(
          "INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + ($4 * interval '1 day'))",
          [randomUUID(), user.id, hashSessionToken(token), SESSION_DAYS],
        );
        return json(response, 200, { token, user: safeUser(user) });
      }

      if (request.method === "GET" && url.pathname === "/api/auth/me") {
        const user = await getAuthenticatedUser(request);
        return user
          ? json(response, 200, { user: safeUser(user) })
          : json(response, 401, { error: "Sign in to continue." });
      }

      if (request.method === "POST" && url.pathname === "/api/auth/logout") {
        const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? "");
        if (!match) return json(response, 401, { error: "Sign in to continue." });
        await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashSessionToken(match[1])]);
        return json(response, 200, { signedOut: true });
      }

      const user = await getAuthenticatedUser(request);
      if (!user) return json(response, 401, { error: "Sign in to continue." });

      if (request.method === "DELETE" && url.pathname === "/api/auth/account") {
        const input = await readJson(request);
        if (typeof input?.password !== "string" || Buffer.byteLength(input.password, "utf8") > 128) {
          return json(response, 400, { error: "Enter your password to delete this account." });
        }
        const result = await pool.query("SELECT password_hash FROM users WHERE id = $1", [user.id]);
        if (!result.rows[0] || !(await verifyPassword(input.password, result.rows[0].password_hash))) {
          return json(response, 401, { error: "The password is incorrect." });
        }
        await pool.query("DELETE FROM users WHERE id = $1", [user.id]);
        return json(response, 200, { deleted: true });
      }

      if (request.method === "GET" && url.pathname === "/api/settings") {
        const result = await pool.query("SELECT preferences FROM users WHERE id = $1", [user.id]);
        return json(response, 200, result.rows[0].preferences);
      }

      if (request.method === "PUT" && url.pathname === "/api/settings") {
        const preferences = validatePreferences(await readJson(request));
        if (!preferences) {
          return json(response, 400, { error: "Choose a valid plan depth and planning priority." });
        }
        await pool.query("UPDATE users SET preferences = $1::jsonb WHERE id = $2", [
          JSON.stringify(preferences),
          user.id,
        ]);
        return json(response, 200, preferences);
      }

      if (request.method === "GET" && url.pathname === "/api/tools/catalog") {
        return json(response, 200, {
          tools: toolCatalog.map((tool) => ({
            ...tool,
            usageAccess: "unavailable",
            note: "This profile does not connect an account or read subscription and usage data.",
          })),
        });
      }

      if (request.method === "GET" && url.pathname === "/api/tools") {
        const result = await pool.query(
          "SELECT tool_id, preferred_roles, notes, updated_at FROM tool_profiles WHERE user_id = $1 ORDER BY tool_id",
          [user.id],
        );
        return json(response, 200, {
          profiles: result.rows.map((row) => ({
            toolId: row.tool_id,
            preferredRoles: row.preferred_roles,
            notes: row.notes,
            updatedAt: row.updated_at,
            connection: "profile-only",
          })),
        });
      }

      const toolMatch = /^\/api\/tools\/([a-z]+)$/.exec(url.pathname);
      if (toolMatch && toolIds.has(toolMatch[1]) && request.method === "PUT") {
        const profile = validateToolProfile(await readJson(request));
        if (!profile) return json(response, 400, { error: "Choose valid tool roles and notes up to 500 characters." });
        const result = await pool.query(
          `INSERT INTO tool_profiles (user_id, tool_id, preferred_roles, notes)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (user_id, tool_id) DO UPDATE SET
             preferred_roles = EXCLUDED.preferred_roles,
             notes = EXCLUDED.notes,
             updated_at = now()
           RETURNING tool_id, preferred_roles, notes, updated_at`,
          [user.id, toolMatch[1], JSON.stringify(profile.preferredRoles), profile.notes],
        );
        const row = result.rows[0];
        return json(response, 200, {
          profile: {
            toolId: row.tool_id,
            preferredRoles: row.preferred_roles,
            notes: row.notes,
            updatedAt: row.updated_at,
            connection: "profile-only",
          },
        });
      }

      if (toolMatch && toolIds.has(toolMatch[1]) && request.method === "DELETE") {
        const result = await pool.query(
          "DELETE FROM tool_profiles WHERE user_id = $1 AND tool_id = $2",
          [user.id, toolMatch[1]],
        );
        if (result.rowCount === 0) return json(response, 404, { error: "Tool profile not found." });
        return json(response, 200, { deleted: true });
      }

      if (request.method === "GET" && url.pathname === "/api/roadmaps") {
        const result = await pool.query(
          `SELECT id, idea, days_available, ai_plan, tool_assignments, created_at
           FROM roadmaps WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`,
          [user.id],
        );
        return json(response, 200, {
          plans: result.rows.map((row) => ({
            id: row.id,
            idea: row.idea,
            daysAvailable: row.days_available,
            aiPlan: row.ai_plan,
            toolAssignments: row.tool_assignments,
            createdAt: row.created_at,
          })),
        });
      }

      if (request.method === "POST" && url.pathname === "/api/roadmaps") {
        const input = validateRoadmapInput(await readJson(request));
        if (!input) return json(response, 400, { error: "Enter a project brief up to 4000 UTF-8 bytes and choose a target between 1 and 30 days." });
        if (typeof generateAiPlan !== "function") {
          return json(response, 503, { error: "NexRoute AI is not configured on this backend yet." });
        }
        const settingsResult = await pool.query("SELECT preferences FROM users WHERE id = $1", [user.id]);
        const aiPlan = await generateAiPlan(input.idea, input.daysAvailable, settingsResult.rows[0].preferences);
        if (!validateAiPlan(aiPlan)) return json(response, 502, { error: "NexRoute AI returned an invalid roadmap. Try again." });
        const profilesResult = await pool.query(
          "SELECT tool_id, preferred_roles FROM tool_profiles WHERE user_id = $1",
          [user.id],
        );
        const toolAssignments = createToolAssignments(aiPlan, profilesResult.rows);
        const id = randomUUID();
        const result = await pool.query(
          `INSERT INTO roadmaps (id, user_id, idea, days_available, ai_plan, tool_assignments)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
           RETURNING id, idea, days_available, ai_plan, tool_assignments, created_at`,
          [id, user.id, input.idea, input.daysAvailable, JSON.stringify(aiPlan), JSON.stringify(toolAssignments)],
        );
        const row = result.rows[0];
        return json(response, 201, {
          plan: {
            id: row.id,
            idea: row.idea,
            daysAvailable: row.days_available,
            aiPlan: row.ai_plan,
            toolAssignments: row.tool_assignments,
            createdAt: row.created_at,
          },
        });
      }

      if (request.method === "DELETE" && /^\/api\/roadmaps\/[0-9a-f-]{36}$/i.test(url.pathname)) {
        const id = url.pathname.split("/").at(-1);
        const result = await pool.query("DELETE FROM roadmaps WHERE id = $1 AND user_id = $2", [id, user.id]);
        if (result.rowCount === 0) return json(response, 404, { error: "Roadmap not found." });
        return json(response, 200, { deleted: true });
      }

      return json(response, 404, { error: "Not found." });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (error.status) return json(response, error.status, { error: error.message });
      return json(response, 500, { error: "The NexRoute service could not complete this request." });
    }
  }

  return handle;
}

module.exports = { createApi };
