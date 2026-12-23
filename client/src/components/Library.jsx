import { useEffect, useState } from "react";
import { apiRequest } from "../api.js";
import { safeUrl } from "../utils/safeUrl.js";

export default function Library({ subjects }) {
  const [subjectId, setSubjectId] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], totalPages: 1 });
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const params = new URLSearchParams({ page });
        if (subjectId) {
          params.set("subjectId", subjectId);
        }
        const result = await apiRequest(`/api/materials?${params}`);
        if (active) {
          setData(result);
          setError("");
        }
      } catch (e) {
        if (active) {
          setError(e.message);
        }
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [subjectId, page]);

  const changeSubject = (e) => {
    setSubjectId(e.target.value);
    setPage(1);
  };

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Shared Study Library</h2>
        <select value={subjectId} onChange={changeSubject} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="mb-3 rounded-lg bg-red-100 p-3 text-red-700">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {data.items.map((m) => (
          <article key={m.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-medium text-indigo-700">{m.type}</span>
              <span className="text-slate-500">{m.subjectName}</span>
            </div>
            <h3 className="font-semibold">{m.title}</h3>
            <p className="mt-1 text-sm text-slate-600">{m.description}</p>
            <p className="mt-3 text-xs text-slate-500">Shared by {m.uploader}</p>
            {safeUrl(m.resourceUrl) && (
              <a href={safeUrl(m.resourceUrl)} target="_blank" rel="noreferrer noopener" className="mt-3 inline-block rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
                {m.fileName ? `Download ${m.fileName}` : "Open PDF"}
              </a>
            )}
          </article>
        ))}
      </div>
      <div className="mt-6 flex items-center justify-center gap-4">
        <button
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-sm text-slate-600">
          Page {data.page || page} of {data.totalPages}
        </span>
        <button
          disabled={page >= data.totalPages}
          onClick={() => setPage(page + 1)}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </section>
  );
}