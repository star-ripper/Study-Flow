import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { apiRequest } from "../api.js";
import { safeUrl } from "../utils/safeUrl.js";

const OcrReview = lazy(() => import("./OcrReview.jsx"));

export default function AdminReview({ subjects = [], onSubjectAdded = () => {} }) {
  const [view, setView] = useState("submissions");
  const [items, setItems] = useState([]);
  const [reasons, setReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [topicNames, setTopicNames] = useState("");
  const [savingSubject, setSavingSubject] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await apiRequest("/api/admin/materials/pending"));
      setError("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const review = async (item, action) => {
    setError("");
    setMessage("");
    if (action === "reject") {
      const trimmedReason = (reasons[item.id] || "").trim();
      if (trimmedReason.length < 5 || trimmedReason.length > 500) {
        setError("Provide a rejection reason between 5 and 500 characters.");
        return;
      }
    }
    setWorkingId(item.id);
    try {
      await apiRequest(`/api/admin/materials/${item.id}/${action}`, {
        method: "PATCH",
        ...(action === "reject" ? { body: JSON.stringify({ reason: reasons[item.id] || "" }) } : {})
      });
      setMessage(action === "approve" ? "Material approved and published." : "Material rejected with feedback.");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setWorkingId("");
    }
  };

  const addSubject = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const trimmedSubject = subjectName.trim();
    const parsedTopics = topicNames.split(",").map((topic) => topic.trim()).filter(Boolean);
    if (trimmedSubject.length < 2 || trimmedSubject.length > 100) {
      setError("Subject name must be between 2 and 100 characters.");
      return;
    }
    if (parsedTopics.length > 30 || parsedTopics.some((topic) => topic.length > 100)) {
      setError("Add up to 30 topics, each 100 characters or fewer.");
      return;
    }
    setSavingSubject(true);
    try {
      await apiRequest("/api/admin/subjects", {
        method: "POST",
        body: JSON.stringify({
          name: subjectName,
          topics: topicNames.split(",").map((topic) => topic.trim()).filter(Boolean)
        })
      });
      setSubjectName("");
      setTopicNames("");
      setMessage("Subject added. It is now available throughout the app.");
      await onSubjectAdded();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingSubject(false);
    }
  };

  return (
    <section>
      <div className="mb-5 flex flex-wrap gap-2">
        <button onClick={() => setView("submissions")} className={`rounded-lg px-3 py-2 text-sm font-medium ${view === "submissions" ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white"}`}>Submissions</button>
        <button onClick={() => setView("ocr")} className={`rounded-lg px-3 py-2 text-sm font-medium ${view === "ocr" ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white"}`}>Scientific OCR</button>
      </div>
      {view === "ocr" ? <Suspense fallback={<p className="text-sm text-slate-600">Loading scientific OCR tools...</p>}><OcrReview /></Suspense> : <>
        <div className="mb-4">
          <h2 className="text-lg font-semibold">Admin review</h2>
          <p className="text-sm text-slate-600">Review submissions before they appear in the shared study library.</p>
        </div>
        {error && <p role="alert" className="mb-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="mb-3 rounded-lg bg-green-100 p-3 text-sm text-green-800">{message}</p>}
        <form onSubmit={addSubject} className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="font-semibold">Add a subject</h3>
        <p className="mb-4 mt-1 text-sm text-slate-600">New subjects become available for study materials and dashboard tracking.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">Subject name
            <input required minLength="2" maxLength="100" value={subjectName} onChange={(event) => setSubjectName(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. Computer Networks" />
          </label>
          <label className="grid gap-1 text-sm font-medium">Topics <span className="font-normal text-slate-500">(optional, comma separated)</span>
            <input maxLength="3000" value={topicNames} onChange={(event) => setTopicNames(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. Routing, TCP/IP, Security" />
          </label>
        </div>
        <button disabled={savingSubject} className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{savingSubject ? "Adding..." : "Add subject"}</button>
        {subjects.length > 0 && <p className="mt-3 text-xs text-slate-500">Current subjects: {subjects.map((subject) => subject.name).join(" · ")}</p>}
        </form>
        {loading ? <p className="text-sm text-slate-600">Loading pending submissions...</p> : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-600">There are no pending submissions.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">Pending</span>
                <span className="text-right text-xs text-slate-500">
                  {item.module === "pakistan-intermediate"
                    ? `${item.board} · Class ${item.grade} · ${item.studyGroup} · ${item.subject} · ${item.type}`
                    : `${item.subjectName} · ${item.type}`}
                </span>
              </div>
              <h3 className="font-semibold">{item.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{item.description}</p>
              <p className="mt-3 text-xs text-slate-500">Submitted by {item.owner?.name || "Unknown"} ({item.owner?.email || "no email"})</p>
              {safeUrl(item.resourceUrl) && <a className="mt-2 inline-block text-sm text-indigo-700 underline" href={safeUrl(item.resourceUrl)} target="_blank" rel="noreferrer noopener">Review {item.fileName || "linked PDF"}</a>}
              <div className="mt-4 grid gap-2">
                <button disabled={workingId === item.id} onClick={() => review(item, "approve")} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Approve and publish</button>
                <textarea rows="2" minLength="5" maxLength="500" value={reasons[item.id] || ""} onChange={(e) => setReasons({ ...reasons, [item.id]: e.target.value })} placeholder="Reason required to reject" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button disabled={workingId === item.id} onClick={() => review(item, "reject")} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">Reject with reason</button>
              </div>
            </article>
          ))}
        </div>
        )}
      </>}
    </section>
  );
}
