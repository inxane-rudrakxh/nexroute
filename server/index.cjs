const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { Pool } = require("pg");
const { createApi } = require("./api.cjs");
const { createGeminiPlanner } = require("../desktop/gemini.cjs");
const { createMistralPlanner } = require("../desktop/mistral.cjs");

async function main() {
  const isProduction = process.env.NODE_ENV === "production";
  if (!process.env.DATABASE_URL && isProduction) {
    throw new Error("Set DATABASE_URL before starting the NexRoute backend.");
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL ??
      "postgres://nexroute:local-development-only@127.0.0.1:54329/nexroute",
  });
  const schema = await readFile(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(schema);

  const provider = process.env.NEXROUTE_AI_PROVIDER;
  if (provider && !["gemini", "mistral"].includes(provider)) {
    throw new Error("NEXROUTE_AI_PROVIDER must be gemini or mistral.");
  }
  const apiKey = provider === "gemini"
    ? process.env.GEMINI_API_KEY
    : provider === "mistral"
      ? process.env.MISTRAL_API_KEY
      : null;
  const planner = provider === "gemini" && apiKey
    ? createGeminiPlanner({ getApiKey: async () => apiKey })
    : provider === "mistral" && apiKey
      ? createMistralPlanner({ getApiKey: async () => apiKey })
      : null;

  const api = createApi({ pool, generateAiPlan: planner });
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 4174);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port.");
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && process.env.NEXROUTE_HTTPS_TERMINATED !== "true") {
    throw new Error("Non-loopback backend binds require a trusted HTTPS-terminating reverse proxy.");
  }
  const server = createServer(api);
  server.listen(port, host, () => {
    console.log(`NexRoute backend listening on http://${host}:${port}`);
  });
  server.on("close", () => pool.end());
  process.on("SIGINT", () => server.close());
  process.on("SIGTERM", () => server.close());
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
