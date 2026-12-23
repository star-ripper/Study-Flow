import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "../api.js";
import { safeUrl } from "../utils/safeUrl.js";

const emptyForm = {
  module: "study-flow",
  title: "",
  subjectId: "",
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
const intermediateGroups = ["Pre-Medical", "Pre-Engineering", "ICS", "I.Com", "FA", "General Science", "Other"];
const statusClass = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800"
};
const statusLabel = { pending: "Pending", approved: "Approved", rejected: "Rejected" };

export default function MyCatalogue({ subjects }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [existingFileName, setExistingFileName] = useState("");
  const fileInputRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await apiRequest("/api/my/materials"));
      setError("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const reset = () => {
    setForm(emptyForm);
    setEditingId("");
    setSelectedFile(null);
    setExistingFileName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const title = form.title.trim();
    const description = form.description.trim();
    const resourceUrl = form.resourceUrl.trim();
    if (title.length < 2 || title.length > 120) {
      setError("Title must be between 2 and 120 characters.");
      return;
    }
    if (description.length < 5 || description.length > 2000) {
      setError("Description must be between 5 and 2000 characters.");
      return;
    }
    if (form.module === "study-flow" && !form.subjectId) {
      setError("Choose a valid subject.");
      return;
    }
    if (resourceUrl) {
      const validatedUrl = safeUrl(resourceUrl, { allowRelative: false });
      if (!validatedUrl || !/\.pdf$/i.test(new URL(validatedUrl).pathname)) {
        setError("Resource links must be HTTPS links to a PDF file.");
        return;
      }
    }
    if (selectedFile && selectedFile.size > 20 * 1024 * 1024) {
      setError("Files must be 20 MB or smaller.");
      return;
    }
    setSaving(true);
    try {
      const body = selectedFile ? new FormData() : JSON.stringify(form);
      if (selectedFile) {
        Object.entries(form).forEach(([key, value]) => body.append(key, value));
        body.append("file", selectedFile);
      }
      await apiRequest(editingId ? `/api/materials/${editingId}` : "/api/materials", {
        method: editingId ? "PATCH" : "POST",
        body
      });
      setMessage(editingId ? "Material updated and sent for review." : "Material submitted for review.");
      reset();
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const edit = (item) => {
    setEditingId(item.id);
    setForm({
      module: item.module || "study-flow",
      title: item.title,
      subjectId: String(item.subjectId),
      board: item.board || "",
      grade: item.grade || "11",
      studyGroup: item.studyGroup || "",
      subject: item.subject || "",
      chapter: item.chapter || "",
      topic: item.topic || "",
      type: item.type,
      description: item.description,
      resourceUrl: item.fileName ? "" : item.resourceUrl || ""
    });
    setExistingFileName(item.fileName || "");
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setMessage("");
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete "${item.title}"?`)) return;
    setError("");
    setMessage("");
    try {
      await apiRequest(`/api/materials/${item.id}`, { method: "DELETE" });
      setMessage("Material deleted.");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <form onSubmit={submit} className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold">{editingId ? "Edit study material" : "Submit study material"}</h2>
        <p className="mb-4 mt-1 text-sm text-slate-600">Submissions stay private until an administrator approves them.</p>
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm font-medium">Title
            <input required minLength="2" maxLength="120" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          {form.module === "pakistan-intermediate" ? (
            <>
              <label className="grid gap-1 text-sm font-medium">Board
                <input required minLength="2" maxLength="120" value={form.board} onChange={(e) => setForm({ ...form, board: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="grid gap-1 text-sm font-medium">Class
                <select required value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <option value="11">XI (First year)</option>
                  <option value="12">XII (Second year)</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium">Study group
                <select required value={form.studyGroup} onChange={(e) => setForm({ ...form, studyGroup: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <option value="">Choose a group</option>
                  {intermediateGroups.map((group) => <option key={group}>{group}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium">Subject
                <input required minLength="2" maxLength="100" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="grid gap-1 text-sm font-medium">Chapter <span className="font-normal text-slate-500">(optional)</span>
                <input maxLength="120" value={form.chapter} onChange={(e) => setForm({ ...form, chapter: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="grid gap-1 text-sm font-medium">Topic <span className="font-normal text-slate-500">(optional)</span>
                <input maxLength="120" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
              </label>
            </>
          ) : (
            <label className="grid gap-1 text-sm font-medium">Subject
              <select required value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Choose a subject</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </label>
          )}
          <label className="grid gap-1 text-sm font-medium">Material type
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
              {["Notes", "Past Paper", "Slides", "Other"].map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">Description
            <textarea required minLength="5" maxLength="2000" rows="3" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <label className="grid gap-1 text-sm font-medium">PDF link <span className="font-normal text-slate-500">(optional, HTTPS PDF only)</span>
            <input type="url" value={form.resourceUrl} onChange={(e) => { setForm({ ...form, resourceUrl: e.target.value }); if (e.target.value) { setSelectedFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; } }} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="https://example.org/notes.pdf" />
          </label>
          <label className="grid gap-1 text-sm font-medium">Or upload from your computer <span className="font-normal text-slate-500">(PDF, image, Word, PowerPoint, Excel, or text; 20 MB max)</span>
            <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx" onChange={(e) => { const file = e.target.files?.[0] || null; setSelectedFile(file); if (file) setForm({ ...form, resourceUrl: "" }); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            {selectedFile && <span className="font-normal text-slate-500">Selected: {selectedFile.name}</span>}
            {existingFileName && <span className="font-normal text-slate-500">Current file: {existingFileName}. Upload another file or enter a link to replace it.</span>}
          </label>
        </div>
        <div className="mt-4 flex gap-2">
          <button disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-50">
            {saving ? "Saving..." : editingId ? "Save and resubmit" : "Submit for review"}
          </button>
          {editingId && <button type="button" onClick={reset} className="rounded-lg border border-slate-300 px-4 py-2">Cancel</button>}
        </div>
      </form>
      <div>
        <h2 className="mb-3 text-lg font-semibold">My catalogue</h2>
        {error && <p role="alert" className="mb-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="mb-3 rounded-lg bg-green-100 p-3 text-sm text-green-800">{message}</p>}
        {loading ? <p className="text-sm text-slate-600">Loading your materials...</p> : items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-600">You have not submitted any study materials yet.</p>
        ) : (
          <div className="grid gap-3">
            {items.map((item) => (
              <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{item.title}</h3>
                    <p className="text-sm text-slate-500">
                      {item.module === "pakistan-intermediate"
                        ? [item.board, `Class ${item.grade}`, item.studyGroup, item.subject, item.chapter, item.topic].filter(Boolean).join(" · ")
                        : item.subjectName} · {item.type}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass[item.status]}`}>{statusLabel[item.status]}</span>
                </div>
                <p className="mt-2 text-sm text-slate-600">{item.description}</p>
                {safeUrl(item.resourceUrl) && <a className="mt-2 inline-block text-sm text-indigo-700 underline" href={safeUrl(item.resourceUrl)} target="_blank" rel="noreferrer noopener">{item.fileName ? `View ${item.fileName}` : "Open linked PDF"}</a>}
                {item.status === "rejected" && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-800"><strong>Review note:</strong> {item.rejectionReason}</p>}
                <div className="mt-3 flex gap-2">
                  <button onClick={() => edit(item)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">Edit and resubmit</button>
                  <button onClick={() => remove(item)} className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50">Delete</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
