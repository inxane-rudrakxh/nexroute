const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createMistralPlanner, MODEL } = require("../desktop/mistral.cjs");

const validPlan = {
  title: "Build a music discovery app",
  summary: "Start with personalized discovery and a small set of reliable music features.",
  tasks: [
    { title: "Define discovery requirements", description: "Document listener profiles, playlists, and search behavior.", category: "planning", estimatedHours: 3, priority: "high" },
    { title: "Build the discovery experience", description: "Create search, recommendations, and a saved playlist flow.", category: "implementation", estimatedHours: 8, priority: "high" },
    { title: "Test core listening journeys", description: "Verify discovery, playback handoff, and empty-state behavior.", category: "testing", estimatedHours: 4, priority: "medium" },
  ],
};

function responseFor(plan) {
  return {
    choices: [{
      message: { content: JSON.stringify(plan) },
    }],
  };
}

test("sends a structured Mistral request without putting its key in the URL", async () => {
  let requestUrl;
  let requestOptions;
  const generate = createMistralPlanner({
    getApiKey: async () => "mistral-test-secret-key-123456789",
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return { ok: true, status: 200, text: async () => JSON.stringify(responseFor(validPlan)) };
    },
  });

  const result = await generate("Build a music discovery app", 7, {
    detailLevel: "concise",
    planningMode: "time",
  });
  const requestBody = JSON.parse(requestOptions.body);

  assert.equal(requestUrl, "https://api.mistral.ai/v1/chat/completions");
  assert.equal(requestUrl.includes("mistral-test-secret"), false);
  assert.equal(requestOptions.headers.authorization, "Bearer mistral-test-secret-key-123456789");
  assert.equal(requestBody.model, MODEL);
  assert.deepEqual(requestBody.response_format, { type: "json_object" });
  assert.match(requestBody.messages[1].content, /Target deadline: 7 days/);
  assert.match(requestBody.messages[1].content, /Plan depth: concise/);
  assert.match(requestBody.messages[1].content, /Planning priority: time/);
  assert.equal(result.provider, "Mistral AI");
  assert.equal(result.tasks.length, 3);
});

test("reports invalid Mistral credentials and rate limits without leaking response details", async () => {
  const invalidKey = createMistralPlanner({
    getApiKey: async () => "mistral-test-secret-key-123456789",
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ message: "secret provider response" }),
    }),
  });
  await assert.rejects(invalidKey("Build a music app", 5), (error) => {
    assert.match(error.message, /Mistral rejected the API key/);
    assert.doesNotMatch(error.message, /secret provider response|mistral-test-secret/);
    return true;
  });

  const rateLimited = createMistralPlanner({
    getApiKey: async () => "mistral-test-secret-key-123456789",
    fetchImpl: async () => ({ ok: false, status: 429, text: async () => "" }),
  });
  await assert.rejects(rateLimited("Build a music app", 5), /rate limit was reached/);
});

test("rejects malformed Mistral plans instead of saving provider output", async () => {
  const generate = createMistralPlanner({
    getApiKey: async () => "mistral-test-secret-key-123456789",
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(responseFor({ ...validPlan, tasks: [] })),
    }),
  });

  await assert.rejects(generate("Build a music app", 5), /incomplete plan/);
});
