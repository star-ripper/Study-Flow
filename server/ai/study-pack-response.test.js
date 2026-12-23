const assert = require("node:assert/strict");
const test = require("node:test");
const { answerQuestion, publicQuestions } = require("./study-pack-response.js");

test("public study pack questions do not include answers", () => {
  const questions = [{
    question: "Which answer is correct?",
    options: ["A", "B", "C", "D"],
    answerIndex: 2,
    explanation: "C is correct."
  }];

  assert.deepEqual(publicQuestions(questions), [{
    question: "Which answer is correct?",
    options: ["A", "B", "C", "D"]
  }]);
});

test("answer check returns correctness and explanation for one choice", () => {
  const question = {
    answerIndex: 2,
    explanation: "C is correct."
  };

  assert.deepEqual(answerQuestion(question, 2), {
    correct: true,
    correctIndex: 2,
    explanation: "C is correct."
  });
  assert.deepEqual(answerQuestion(question, 0), {
    correct: false,
    correctIndex: 2,
    explanation: "C is correct."
  });
});
