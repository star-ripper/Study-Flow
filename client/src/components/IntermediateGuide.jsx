import { useCallback, useEffect, useRef, useState } from "react";
import katex from "katex";
import DOMPurify from "dompurify";
import { apiRequest } from "../api.js";
import { safeUrl } from "../utils/safeUrl.js";
import "katex/dist/katex.min.css";

const studyGroups = ["Pre-Medical", "Pre-Engineering", "ICS", "I.Com", "FA", "General Science", "Other"];
const materialTypes = ["Notes", "Past Paper", "Slides", "Other"];
const emptyForm = {
  title: "",
  board: "",
  grade: "11",
  studyGroup: "",
  subject: "",
  chapter: "",
  topic: "",
  type: "Notes",
  description: "",
  resourceUrl: ""
};

function StudyText({ children }) {
  const parts = String(children || "").split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/g);
  return parts.map((part, index) => {
    if (part.startsWith("$$") && part.endsWith("$$")) {
      try {
        const markup = katex.renderToString(part.slice(2, -2).trim(), { displayMode: true, throwOnError: false, trust: false });
        return <span key={index} className="block overflow-x-auto py-1" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(markup) }} />;
      } catch {
        return <span key={index}>{part}</span>;
      }
    }
    if (part.startsWith("$") && part.endsWith("$")) {
      try {
        const markup = katex.renderToString(part.slice(1, -1), { throwOnError: false, trust: false });
        return <span key={index} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(markup) }} />;
      } catch {
        return <span key={index}>{part}</span>;
      }
    }
    return <span key={index}>{part}</span>;
  });
}

export default function IntermediateGuide({ user, onAuthRequired }) {
  const [filters, setFilters] = useState({ board: "", grade: "", studyGroup: "", subject: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], totalPages: 1, options: { boards: [], subjects: [] } });
  const [studyPacks, setStudyPacks] = useState([]);
  const [selectedPack, setSelectedPack] = useState(null);
  const [answers, setAnswers] = useState({});
  const [checkingAnswers, setCheckingAnswers] = useState({});
  const [form, setForm] = useState(emptyForm);
  const [selectedFile, setSelectedFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingId, setGeneratingId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fileInputRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      Object.entries(filters).forEach(([key, value]) => {
        if (value) params.set(key, value);
      });
      const [materials, packs] = await Promise.all([
        apiRequest(`/api/intermediate/materials?${params}`),
        apiRequest("/api/intermediate/study-packs")
      ]);
      setData(materials);
      setStudyPacks(packs.items);
      setError("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => { load(); }, [load]);

  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const generateStudyPack = async (item) => {
    if (!user) {
      onAuthRequired("Login");
      return;
    }
    const alreadyGenerated = item.studyPackStatus === "generated";
    setGeneratingId(item.id);
    setError("");
    setMessage("");
    try {
      const pack = await apiRequest(`/api/intermediate/materials/${item.id}/study-pack`, { method: "POST" });
      setStudyPacks((current) => [pack, ...current.filter((existing) => existing.materialId !== pack.materialId)]);
      setSelectedPack(pack);
      setAnswers({});
      setCheckingAnswers({});
      setData((current) => ({
        ...current,
        items: current.items.map((material) => material.id === item.id ? { ...material, studyPackStatus: "generated" } : material)
      }));
      setMessage(alreadyGenerated ? "Loaded the shared study pack." : "The AI-generated study pack is now shared with everyone.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setGeneratingId("");
    }
  };

  const answerQuestion = async (pack, questionIndex, choice) => {
    const answerKey = `${pack.id}:${questionIndex}`;
    setCheckingAnswers((current) => ({ ...current, [answerKey]: true }));
    setError("");
    try {
      const result = await apiRequest(`/api/intermediate/study-packs/${pack.id}/questions/${questionIndex}/check`, {
        method: "POST",
        body: JSON.stringify({ choice, sourceType: pack.sourceType })
      });
      setAnswers((current) => ({ ...current, [answerKey]: { choice, ...result } }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCheckingAnswers((current) => ({ ...current, [answerKey]: false }));
    }
  };

  const resetForm = () => {
    setForm(emptyForm);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      let body = JSON.stringify(form);
      if (selectedFile) {
        body = new FormData();
        Object.entries(form).forEach(([key, value]) => body.append(key, value));
        body.append("file", selectedFile);
      }
      await apiRequest("/api/intermediate/materials", { method: "POST", body });
      setMessage("Submitted for admin review. It will appear in the guide after approval.");
      resetForm();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section>
      <div className="mb-6 rounded-2xl bg-indigo-50 p-5 sm:p-7">
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700">Pakistan · Grades XI–XII</p>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">Intermediate Help Guide</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-700">
          Find and share study notes, past papers, and other learning resources. Select a board, class, group, or subject to narrow the library.
        </p>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-600">
          Approved uploaded PDFs with selectable text can be used to generate shared AI study packs directly. Scanned or image-only PDFs need administrator-run Scientific OCR with every page verified first. Extracted text is sent to Groq; the original PDF is not.
        </p>
      </div>

      <div className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-sm font-medium">Board
          <select value={filters.board} onChange={(event) => changeFilter("board", event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="">All boards</option>
            {data.options.boards.map((board) => <option key={board}>{board}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Class
          <select value={filters.grade} onChange={(event) => changeFilter("grade", event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="">XI and XII</option>
            <option value="11">XI (First year)</option>
            <option value="12">XII (Second year)</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Study group
          <select value={filters.studyGroup} onChange={(event) => changeFilter("studyGroup", event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="">All groups</option>
            {studyGroups.map((group) => <option key={group}>{group}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Subject
          <select value={filters.subject} onChange={(event) => changeFilter("subject", event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="">All subjects</option>
            {data.options.subjects.map((subject) => <option key={subject}>{subject}</option>)}
          </select>
        </label>
      </div>

      {error && <p role="alert" className="mb-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mb-4 rounded-lg bg-green-100 p-3 text-sm text-green-800">{message}</p>}

      <div className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Shared intermediate resources</h3>
          <button disabled={loading} onClick={load} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50">Refresh resources and study packs</button>
        </div>
        {loading ? <p className="text-sm text-slate-600">Loading resources...</p> : data.items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-600">No approved resources match these filters yet. You can contribute one below.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {data.items.map((item) => (
              <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-medium text-indigo-700">{item.type}</span>
                  <span className="text-slate-500">{item.board} · Class {item.grade} · {item.studyGroup}</span>
                </div>
                <h4 className="font-semibold">{item.title}</h4>
                <p className="mt-1 text-sm text-slate-600">{item.subject}</p>
                <p className="mt-2 text-sm text-slate-600">{item.description}</p>
                <p className="mt-3 text-xs text-slate-500">Shared by {item.uploader}</p>
                {safeUrl(item.resourceUrl) && (
                  <a href={safeUrl(item.resourceUrl)} target="_blank" rel="noreferrer noopener" className="mt-3 inline-block rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
                    {item.fileName ? `Download ${item.fileName}` : "Open PDF"}
                  </a>
                )}
                {item.studyPackStatus !== "unavailable" && (
                  <div className="mt-3">
                    {item.studyPackStatus === "generated" ? (
                      <button onClick={() => {
                        const pack = studyPacks.find((existing) => existing.materialId === item.id);
                        if (pack) {
                          setSelectedPack(pack);
                          setAnswers({});
                          setCheckingAnswers({});
                        } else {
                          generateStudyPack(item);
                        }
                      }} className="rounded-lg border border-indigo-300 px-3 py-1.5 text-sm font-medium text-indigo-700">
                        View shared study pack
                      </button>
                    ) : (
                      <button
                        disabled={item.studyPackStatus === "generating" || generatingId === item.id}
                        onClick={() => generateStudyPack(item)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                      >
                        {item.studyPackStatus === "generating" ? "Generating..." : generatingId === item.id ? "Generating..." : item.studyPackStatus === "failed" ? "Retry study pack" : user ? "Generate shared study pack" : "Log in to generate study pack"}
                      </button>
                    )}
                    {item.studyPackStatus === "ready" && item.canGenerateTextStudyPack && <p className="mt-1 text-xs text-slate-500">Uses selectable PDF text when available; scanned PDFs require verified OCR.</p>}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        {studyPacks.length > 0 && (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold">Shared AI study packs</h3>
            <p className="mb-3 mt-1 text-sm text-slate-600">Available to all students. AI-generated explanations and answers can be imperfect; compare them with the source material.</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {studyPacks.map((pack) => (
                <button key={pack.id} onClick={() => { setSelectedPack(pack); setAnswers({}); setCheckingAnswers({}); }} className={`rounded-lg border px-3 py-2 text-sm ${selectedPack?.id === pack.id ? "border-indigo-500 bg-indigo-50 text-indigo-800" : "border-slate-300 text-slate-700"}`}>
                  {pack.material?.title || pack.title}
                </button>
              ))}
            </div>
            {selectedPack && (
              <article className="space-y-4 border-t border-slate-200 pt-4">
                <div>
                  <h4 className="text-lg font-semibold">{selectedPack.title}</h4>
                  <p className="mt-1 text-sm text-slate-500">{[selectedPack.material?.board, selectedPack.material?.grade && `Class ${selectedPack.material.grade}`, selectedPack.material?.subject, selectedPack.material?.chapter, selectedPack.material?.topic].filter(Boolean).join(" · ")}</p>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700"><StudyText>{selectedPack.summary}</StudyText></p>
                </div>
                {selectedPack.sections.map((section, index) => (
                  <section key={`${section.title}-${index}`}>
                    <h5 className="font-semibold">{section.title}</h5>
                    <div className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700"><StudyText>{section.content}</StudyText></div>
                  </section>
                ))}
                <section>
                  <h5 className="font-semibold">Key points</h5>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {selectedPack.keyPoints.map((point, index) => <li key={`${point}-${index}`}>{point}</li>)}
                  </ul>
                </section>
                <section className="space-y-4">
                  <h5 className="font-semibold">Practice quiz</h5>
                  {selectedPack.questions.map((question, questionIndex) => (
                    <div key={`${question.question}-${questionIndex}`} className="rounded-lg border border-slate-200 p-3">
                      <p className="text-sm font-medium">{questionIndex + 1}. <StudyText>{question.question}</StudyText></p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {question.options.map((option, optionIndex) => {
                          const answerKey = `${selectedPack.id}:${questionIndex}`;
                          const answer = answers[answerKey];
                          const answered = answer !== undefined;
                          const isCorrect = answered && optionIndex === answer.correctIndex;
                          const isSelected = answered && answer.choice === optionIndex;
                          const className = answered && isCorrect
                            ? "border-green-500 bg-green-50 text-green-900"
                            : answered && isSelected
                              ? "border-red-400 bg-red-50 text-red-900"
                              : "border-slate-300 hover:bg-slate-50";
                          return (
                            <button key={`${option}-${optionIndex}`} disabled={answered || checkingAnswers[answerKey]} onClick={() => answerQuestion(selectedPack, questionIndex, optionIndex)} className={`rounded-lg border px-3 py-2 text-left text-sm ${className}`}>
                              <StudyText>{option}</StudyText>
                            </button>
                          );
                        })}
                      </div>
                      {checkingAnswers[`${selectedPack.id}:${questionIndex}`] && <p className="mt-2 text-sm text-slate-500">Checking answer...</p>}
                      {answers[`${selectedPack.id}:${questionIndex}`] && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{answers[`${selectedPack.id}:${questionIndex}`].correct ? "Correct. " : "Not quite. "}<StudyText>{answers[`${selectedPack.id}:${questionIndex}`].explanation}</StudyText></p>}
                    </div>
                  ))}
                </section>
              </article>
            )}
          </section>
        )}
        <div className="mt-5 flex items-center justify-center gap-4">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-40">Previous</button>
          <span className="text-sm text-slate-600">Page {data.page || page} of {data.totalPages}</span>
          <button disabled={page >= data.totalPages} onClick={() => setPage(page + 1)} className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-40">Next</button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-lg font-semibold">Contribute a resource</h3>
        <p className="mb-4 mt-1 text-sm text-slate-600">Submissions are visible in the guide only after admin approval.</p>
        {!user ? (
          <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
            <p className="mb-3">Log in or register to upload notes, past papers, and other materials.</p>
            <div className="flex gap-2">
              <button onClick={() => onAuthRequired("Login")} className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white">Log in</button>
              <button onClick={() => onAuthRequired("Register")} className="rounded-lg border border-slate-300 px-3 py-2 font-medium">Register</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">Title
              <input required minLength="2" maxLength="120" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            </label>
            <label className="grid gap-1 text-sm font-medium">Board
              <input required minLength="2" maxLength="120" list="pakistan-boards" value={form.board} onChange={(event) => setForm({ ...form, board: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. FBISE or BISE Lahore" />
              <datalist id="pakistan-boards">{data.options.boards.map((board) => <option key={board} value={board} />)}</datalist>
            </label>
            <label className="grid gap-1 text-sm font-medium">Class
              <select required value={form.grade} onChange={(event) => setForm({ ...form, grade: event.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="11">XI (First year)</option>
                <option value="12">XII (Second year)</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">Study group
              <select required value={form.studyGroup} onChange={(event) => setForm({ ...form, studyGroup: event.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Choose a group</option>
                {studyGroups.map((group) => <option key={group}>{group}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">Subject
              <input required minLength="2" maxLength="100" list="intermediate-subjects" value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="Enter the subject" />
              <datalist id="intermediate-subjects">{data.options.subjects.map((subject) => <option key={subject} value={subject} />)}</datalist>
            </label>
            <label className="grid gap-1 text-sm font-medium">Chapter <span className="font-normal text-slate-500">(optional)</span>
              <input maxLength="120" value={form.chapter} onChange={(event) => setForm({ ...form, chapter: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            </label>
            <label className="grid gap-1 text-sm font-medium">Topic <span className="font-normal text-slate-500">(optional)</span>
              <input maxLength="120" value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            </label>
            <label className="grid gap-1 text-sm font-medium">Material type
              <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                {materialTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">Description
              <textarea required minLength="5" maxLength="2000" rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            </label>
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">PDF link <span className="font-normal text-slate-500">(optional; HTTPS PDF only)</span>
              <input type="url" value={form.resourceUrl} onChange={(event) => { setForm({ ...form, resourceUrl: event.target.value }); if (event.target.value) { setSelectedFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; } }} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="https://example.org/past-paper.pdf" />
            </label>
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">Or upload a file <span className="font-normal text-slate-500">(PDF, image, Word, PowerPoint, Excel, or text; 20 MB max)</span>
              <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx" onChange={(event) => { const file = event.target.files?.[0] || null; setSelectedFile(file); if (file) setForm({ ...form, resourceUrl: "" }); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
              {selectedFile && <span className="font-normal text-slate-500">Selected: {selectedFile.name}</span>}
            </label>
            <div className="sm:col-span-2">
              <button disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-50">{saving ? "Submitting..." : "Submit for review"}</button>
            </div>
          </form>
        )}
        <p className="mt-4 text-xs text-slate-500">Uploaded PDFs with selectable text can be used for shared AI study packs after approval. Scanned PDFs and page photos can be shared too; an administrator can run Scientific OCR and verify the results before study-pack generation. Extracted text, not the original PDF, is sent to Groq in the searchable-PDF path.</p>
      </div>
    </section>
  );
}
