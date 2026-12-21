const KEY = "studyflow-progress";
const RECENT = 20;

export const getProgress = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};

export const recordAnswer = (topicId, correct) => {
  const progress = getProgress();
  const history = progress[topicId] || [];
  history.push(correct ? 1 : 0);
  progress[topicId] = history.slice(-RECENT);
  localStorage.setItem(KEY, JSON.stringify(progress));
};

export const accuracyOf = (history) => {
  if (!history || history.length === 0) {
    return null;
  }
  const correct = history.reduce((sum, value) => sum + value, 0);
  return Math.round((correct / history.length) * 100);
};

export const levelOf = (accuracy) => {
  if (accuracy === null) {
    return "None";
  }
  if (accuracy >= 80) {
    return "High";
  }
  if (accuracy >= 50) {
    return "Medium";
  }
  return "Low";
};

export const subjectSummary = (subject, progress) => {
  const topics = subject.topics.map((topic) => {
    const history = progress[topic.id] || [];
    const accuracy = accuracyOf(history);
    return { ...topic, attempts: history.length, accuracy, level: levelOf(accuracy) };
  });
  const attempted = topics.filter((t) => t.accuracy !== null);
  let accuracy = null;
  if (attempted.length > 0) {
    accuracy = Math.round(attempted.reduce((sum, t) => sum + t.accuracy, 0) / attempted.length);
  }
  const attempts = topics.reduce((sum, t) => sum + t.attempts, 0);
  return { ...subject, topics, accuracy, attempts, level: levelOf(accuracy) };
};

export const levelClass = (level) => {
  if (level === "High") {
    return "bg-green-100 text-green-700";
  }
  if (level === "Medium") {
    return "bg-yellow-100 text-yellow-700";
  }
  if (level === "Low") {
    return "bg-red-100 text-red-700";
  }
  return "bg-slate-100 text-slate-500";
};
