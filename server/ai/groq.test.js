const assert = require("node:assert/strict");
const test = require("node:test");
const { generateLearningContent, parseModelContent } = require("./groq.js");

const validPack = {
  title: "Chemical Reactions",
  summary: "A reaction rearranges atoms to form new substances while conserving each element.",
  sections: [
    { title: "Reactants and products", content: "Reactants change into products during a chemical reaction." },
    { title: "Balancing equations", content: "A balanced equation has the same number of each atom on both sides." }
  ],
  keyPoints: ["Atoms are conserved.", "Coefficients balance equations."],
  questions: [
    { question: "What does a coefficient show?", options: ["Atoms in a molecule", "Molecules reacting", "The element charge", "The reaction time"], answerIndex: 1, explanation: "A coefficient indicates the relative number of molecules." },
    { question: "What is conserved in a balanced equation?", options: ["Atoms of each element", "Temperature", "Volume", "Reaction speed"], answerIndex: 0, explanation: "Each element has equal atom counts on both sides." },
    { question: "Where are products written?", options: ["Before the arrow", "After the arrow", "Above the equation", "In the coefficient"], answerIndex: 1, explanation: "Products are written to the right of the reaction arrow." }
  ]
};

test("parses and validates a Groq study pack", () => {
  assert.deepEqual(parseModelContent(JSON.stringify(validPack)), validPack);
});

test("parses a JSON fenced response", () => {
  assert.deepEqual(parseModelContent(`\`\`\`json\n${JSON.stringify(validPack)}\n\`\`\``), validPack);
});

test("rejects quiz questions that do not have four options", () => {
  const invalidPack = structuredClone(validPack);
  invalidPack.questions[0].options.pop();
  assert.throws(() => parseModelContent(JSON.stringify(invalidPack)), /multiple-choice question/);
});

test("sends a bounded JSON-mode request to Groq and parses its response", async () => {
  const originalApiKey = process.env.API_Key;
  const originalGroqApiKey = process.env.GROQ_API_KEY;
  const originalModel = process.env.GROQ_MODEL;
  const originalFetch = global.fetch;
  process.env.API_Key = "test-key-not-real";
  delete process.env.GROQ_API_KEY;
  process.env.GROQ_MODEL = "openai/gpt-oss-20b";
  global.fetch = async (url, options) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer test-key-not-real");
    const request = JSON.parse(options.body);
    assert.equal(request.model, "openai/gpt-oss-20b");
    assert.equal(request.response_format.type, "json_object");
    assert.equal(request.max_completion_tokens, 8000);
    assert.equal(request.messages.length, 1);
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(validPack) } }] })
    };
  };
  try {
    const result = await generateLearningContent({
      sourceText: "A verified educational source.",
      metadata: { subject: "Science" }
    });
    assert.deepEqual(result, validPack);
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.API_Key;
    else process.env.API_Key = originalApiKey;
    if (originalGroqApiKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroqApiKey;
    if (originalModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = originalModel;
  }
});

test("rejects oversized sources before making a Groq request", async () => {
  const originalApiKey = process.env.API_Key;
  const originalGroqApiKey = process.env.GROQ_API_KEY;
  const originalFetch = global.fetch;
  process.env.API_Key = "test-key-not-real";
  delete process.env.GROQ_API_KEY;
  global.fetch = async () => {
    throw new Error("The Groq request should not be made.");
  };
  try {
    await assert.rejects(
      generateLearningContent({ sourceText: "x".repeat(40001), metadata: {} }),
      (error) => error.statusCode === 413
    );
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.API_Key;
    else process.env.API_Key = originalApiKey;
    if (originalGroqApiKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroqApiKey;
  }
});
