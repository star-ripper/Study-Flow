import { useState } from "react";
import { apiRequest } from "../api.js";
import { recordAnswer } from "../progress.js";

const optionClass = (index, result) => {
  const base = "w-full rounded-lg border px-4 py-3 text-left";
  if (!result) {
    return `${base} border-slate-300 bg-white hover:bg-indigo-50`;
  }
  if (index === result.correctIndex) {
    return `${base} border-green-500 bg-green-100`;
  }
  if (index === result.choice) {
    return `${base} border-red-500 bg-red-100`;
  }
  return `${base} border-slate-200 bg-white opacity-60`;
};

export default function Quiz({ subjects }) {
  const [subjectId, setSubjectId] = useState("");
  const [questions, setQuestions] = useState([]);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState(null);
  const [score, setScore] = useState(0);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  const start = async () => {
    if (!subjectId) {
      return;
    }
    setStatus("loading");
    setError("");
    try {
      const list = await apiRequest(`/api/quiz?subjectId=${subjectId}&count=5`);
      setQuestions(list);
      setIndex(0);
      setScore(0);
      setResult(null);
      setStatus("running");
    } catch (e) {
      setError(e.message);
      setStatus("idle");
    }
  };

  const choose = async (choice) => {
    if (result) {
      return;
    }
    const question = questions[index];
    try {
      const response = await apiRequest(`/api/questions/${question.id}/check?choice=${choice}`);
      recordAnswer(question.topicId, response.correct);
      setResult({ ...response, choice });
      if (response.correct) {
        setScore((s) => s + 1);
      }
    } catch (e) {
      setError(e.message);
    }
  };

  const next = () => {
    if (index + 1 >= questions.length) {
      setStatus("done");
      return;
    }
    setIndex(index + 1);
    setResult(null);
  };

  if (status === "running") {
    const question = questions[index];
    return (
      <section className="mx-auto max-w-2xl">
        <p className="mb-2 text-sm text-slate-500">
          Question {index + 1} of {questions.length}
        </p>
        <h2 className="mb-4 text-lg font-semibold">{question.question}</h2>
        {error && <p className="mb-3 rounded-lg bg-red-100 p-3 text-red-700">{error}</p>}
        <div className="flex flex-col gap-3">
          {question.options.map((option, i) => (
            <button key={i} className={optionClass(i, result)} onClick={() => choose(i)}>
              {option}
            </button>
          ))}
        </div>
        {result && (
          <div className="mt-4 rounded-lg bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-600">{result.explanation}</p>
            <button onClick={next} className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-white">
              Continue
            </button>
          </div>
        )}
      </section>
    );
  }

  if (status === "done") {
    return (
      <section className="mx-auto max-w-md rounded-xl bg-white p-6 text-center shadow-sm">
        <h2 className="text-lg font-semibold">Quiz complete</h2>
        <p className="mt-2 text-3xl font-bold text-indigo-600">
          {score} / {questions.length}
        </p>
        <button onClick={() => setStatus("idle")} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-white">
          Try another quiz
        </button>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-md rounded-xl bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-lg font-semibold">Practice Quiz</h2>
      {error && <p className="mb-3 rounded-lg bg-red-100 p-3 text-red-700">{error}</p>}
      <select
        value={subjectId}
        onChange={(e) => setSubjectId(e.target.value)}
        className="w-full rounded-lg border border-slate-300 px-3 py-2"
      >
        <option value="">Choose a subject</option>
        {subjects.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <button
        onClick={start}
        disabled={!subjectId || status === "loading"}
        className="mt-4 w-full rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-40"
      >
        Start quiz
      </button>
    </section>
  );
}