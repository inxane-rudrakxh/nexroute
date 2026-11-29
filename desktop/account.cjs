const { mkdir, open, readFile, rename, stat, unlink } = require("node:fs/promises");
const { dirname, join } = require("node:path");
const { randomUUID } = require("node:crypto");

const MAX_SESSION_FILE_BYTES = 8192;
const MAX_RESPONSE_BYTES = 256 * 1024;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function validateBaseUrl(value, allowInsecureLocalhost) {
  if (typeof value !== "string" || !value) {
    throw new Error("NexRoute account service is not configured for this build.");
  }
  const url = new URL(value);
  const isLoopback =
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
    url.protocol === "http:";
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" && !(allowInsecureLocalhost && isLoopback))
  ) {
    throw new Error("The NexRoute account service must use HTTPS.");
  }
  return url.origin;
}

function createAccountClient({
  safeStorage,
  sessionPath,
  baseUrl,
  allowInsecureLocalhost = false,
  fetchImpl = globalThis.fetch,
}) {
  if (!safeStorage || typeof sessionPath !== "string" || typeof fetchImpl !== "function") {
    throw new TypeError("Account client requires secure storage, a session path, and fetch.");
  }
  const serviceOrigin = baseUrl ? validateBaseUrl(baseUrl, allowInsecureLocalhost) : null;
  let tokenCache;

  async function saveToken(token) {
    if (!TOKEN_PATTERN.test(token)) throw new Error("The NexRoute service returned an invalid session.");
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error("Set up your operating system's secure credential store before signing in.");
    }
    const directory = dirname(sessionPath);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporaryPath = join(directory, `.account-session-${randomUUID()}.tmp`);
    const file = await open(temporaryPath, "wx", 0o600);
    let renamed = false;
    try {
      const encrypted = await safeStorage.encryptStringAsync(token);
      await file.writeFile(`${JSON.stringify({ version: 1, token: encrypted.toString("base64") })}\n`, "utf8");
      await file.sync();
      await file.close();
      await rename(temporaryPath, sessionPath);
      renamed = true;
      tokenCache = token;
    } finally {
      if (!renamed) {
        await file.close().catch(() => {});
        await unlink(temporaryPath).catch(() => {});
      }
    }
  }

  async function getToken() {
    if (tokenCache) return tokenCache;
    let record;
    try {
      const fileInfo = await stat(sessionPath);
      if (fileInfo.size > MAX_SESSION_FILE_BYTES) {
        throw new Error("Saved NexRoute session data is too large.");
      }
      record = JSON.parse((await readFile(sessionPath, "utf8")));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
    if (
      !record ||
      record.version !== 1 ||
      typeof record.token !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(record.token)
    ) {
      throw new Error("Saved NexRoute session data is invalid.");
    }
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error("Your operating system's secure credential store is unavailable.");
    }
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(record.token, "base64"));
    if (!TOKEN_PATTERN.test(decrypted.result)) throw new Error("Saved NexRoute session is invalid.");
    tokenCache = decrypted.result;
    return tokenCache;
  }

  async function clearToken() {
    tokenCache = null;
    try {
      await unlink(sessionPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  async function request(path, { method = "GET", body, authenticated = true } = {}) {
    if (!serviceOrigin) {
      throw new Error("NexRoute account service is not configured for this build.");
    }
    const headers = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (authenticated) {
      const token = await getToken();
      if (!token) throw new Error("Sign in to your NexRoute account.");
      headers.authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetchImpl(new URL(path, `${serviceOrigin}/`), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new Error("The NexRoute service timed out. Try again.");
      }
      throw new Error("Could not reach the NexRoute account service.");
    }

    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("The NexRoute service returned an oversized response.");
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("The NexRoute service returned an invalid response.");
    }
    if (!response.ok) {
      if (response.status === 401 && authenticated) await clearToken();
      throw Object.assign(
        new Error(typeof payload.error === "string" ? payload.error : "The NexRoute service could not complete this request."),
        { status: response.status },
      );
    }
    return payload;
  }

  async function authenticate(path, credentials) {
    const result = await request(path, { method: "POST", body: credentials, authenticated: false });
    if (!result.user || typeof result.user.email !== "string" || typeof result.token !== "string") {
      throw new Error("The NexRoute service returned an invalid sign-in response.");
    }
    await saveToken(result.token);
    return result.user;
  }

  return Object.freeze({
    signUp: (credentials) => authenticate("/api/auth/signup", credentials),
    signIn: (credentials) => authenticate("/api/auth/login", credentials),
    async signOut() {
      try {
        await request("/api/auth/logout", { method: "POST" });
      } finally {
        await clearToken();
      }
      return { signedOut: true };
    },
    async deleteAccount(password) {
      const result = await request("/api/auth/account", { method: "DELETE", body: { password } });
      await clearToken();
      return result;
    },
    async getAccount() {
      if (!(await getToken())) return null;
      try {
        return (await request("/api/auth/me")).user;
      } catch (error) {
        if (error.status === 401 || /Sign in to your NexRoute account/.test(error.message)) return null;
        throw error;
      }
    },
    async getPlans() {
      return request("/api/roadmaps");
    },
    async createPlan(input) {
      return (await request("/api/roadmaps", { method: "POST", body: input })).plan;
    },
    async deletePlan(planId) {
      return request(`/api/roadmaps/${encodeURIComponent(planId)}`, { method: "DELETE" });
    },
    async getToolCatalog() {
      return request("/api/tools/catalog");
    },
    async getToolProfiles() {
      return request("/api/tools");
    },
    async getSettings() {
      return request("/api/settings");
    },
    async saveSettings(preferences) {
      return request("/api/settings", { method: "PUT", body: preferences });
    },
    async saveToolProfile(toolId, profile) {
      return request(`/api/tools/${encodeURIComponent(toolId)}`, { method: "PUT", body: profile });
    },
    async deleteToolProfile(toolId) {
      return request(`/api/tools/${encodeURIComponent(toolId)}`, { method: "DELETE" });
    },
  });
}

module.exports = { createAccountClient, validateBaseUrl };
