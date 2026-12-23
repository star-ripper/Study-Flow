const publicQuestions = (questions) => questions.map(({ question, options }) => ({ question, options }));

const answerQuestion = (question, choice) => ({
  correct: choice === question.answerIndex,
  correctIndex: question.answerIndex,
  explanation: question.explanation
});

module.exports = { answerQuestion, publicQuestions };
