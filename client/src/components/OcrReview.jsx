import { useCallback, useEffect, useId, useState } from "react";
import katex from "katex";
import DOMPurify from "dompurify";
import { apiRequest } from "../api.js";
import { safeUrl } from "../utils/safeUrl.js";
import "katex/dist/katex.min.css";

const allowedMathNames = new Set(["sqrt", "abs", "sin", "cos", "tan", "asin", "acos", "atan", "log", "log10", "exp", "pi", "e"]);

function MathPreview({ latex }) {
  if (!latex) return <p className="text-sm text-slate-500">No LaTeX formula was recognized.</p>;
  try {
    const markup = katex.renderToString(latex, { displayMode: true, throwOnError: false, trust: false });
    return <div className="overflow-x-auto py-2" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(markup) }} />;
  } catch {
    return <p className="text-sm text-red-700">This formula could not be rendered. Correct its LaTeX before verifying.</p>;
  }
}

function MathCalculator() {
  const inputId = useId();
  const [expression, setExpression] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [calculating, setCalculating] = useState(false);

  const calculate = async (event) => {
    event.preventDefault();
    setResult("");
    setError("");
    if (expression.length > 180 || !/^[0-9+\-*/^().,\sA-Za-z]*$/.test(expression)) {
      setError("Enter a short arithmetic expression using supported functions only.");
      return;
    }
    const names = expression.match(/[A-Za-z_][A-Za-z_0-9]*/g) || [];
    if (names.some((name) => !allowedMathNames.has(name))) {
      setError("Use only numbers, arithmetic operators, and supported functions such as sqrt or sin.");
      return;
    }
    setCalculating(true);
    try {
      const { evaluate } = await import("mathjs");
      const value = evaluate(expression);
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error("This expression does not produce a finite real number.");
      }
      setResult(String(value));
    } catch (evaluationError) {
      setError(evaluationError.message);
    } finally {
      setCalculating(false);
    }
  };

  return (
    <form onSubmit={calculate} className="mt-3 flex flex-wrap items-start gap-2">
      <label className="sr-only" htmlFor={inputId}>Test a mathematical expression</label>
      <input
        id={inputId}
        value={expression}
        onChange={(event) => setExpression(event.target.value)}
        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        placeholder="Try e.g. sqrt(81) or 3/4 + 1/2"
      />
      <button disabled={calculating} className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50">{calculating ? "Calculating..." : "Calculate"}</button>
      {result && <p role="status" className="w-full text-sm text-slate-700">Result: <strong>{result}</strong></p>}
      {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
    </form>
  );
}

export default function OcrReview() {
  const [data, setData] = useState({ materials: [], jobs: [] });
  const [selectedJobId, setSelectedJobId] = useState("");
  const [details, setDetails] = useState(null);
  const [edits, setEdits] = useState({});
  const [quizSource, setQuizSource] = useState(null);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState("");
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await apiRequest("/api/admin/ocr"));
      setError("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadJob = useCallback(async (jobId) => {
    try {
      const result = await apiRequest(`/api/admin/ocr/jobs/${jobId}`);
      setDetails(result);
      setEdits(Object.fromEntries(result.pages.map((page) => [
        page.id,
        page.blocks.map((block) => ({
          id: block._id,
          type: block.type,
          text: block.text,
          latex: block.latex,
          confidence: block.confidence,
          needsReview: block.needsReview
        }))
      ])));
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!selectedJobId || !["queued", "processing"].includes(details?.job.status)) return undefined;
    const timer = window.setInterval(() => loadJob(selectedJobId), 2500);
    return () => window.clearInterval(timer);
  }, [details?.job.status, loadJob, selectedJobId]);

  const startOcr = async (material) => {
    setWorkingId(material.id);
    setError("");
    setMessage("");
    try {
      const job = await apiRequest(`/api/admin/materials/${material.id}/ocr`, { method: "POST" });
      setSelectedJobId(job.id);
      setDetails(null);
      setQuizSource(null);
      setMessage("Local OCR queued. The first run may download open-source model files.");
      await Promise.all([load(), loadJob(job.id)]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setWorkingId("");
    }
  };

  const selectJob = async (jobId) => {
    setSelectedJobId(jobId);
    setQuizSource(null);
    setError("");
    await loadJob(jobId);
  };

  const deleteJob = async (job) => {
    setWorkingId(job.id);
    setError("");
    setMessage("");
    try {
      await apiRequest(`/api/admin/ocr/jobs/${job.id}`, { method: "DELETE" });
      setConfirmDeleteJobId("");
      if (selectedJobId === job.id) {
        setSelectedJobId("");
        setDetails(null);
        setEdits({});
        setQuizSource(null);
      }
      setMessage("OCR job and its saved results deleted.");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setWorkingId("");
    }
  };

  const editBlock = (pageId, blockId, field, value) => {
    setEdits((current) => ({
      ...current,
      [pageId]: current[pageId].map((block) => block.id === blockId ? { ...block, [field]: value } : block)
    }));
  };

  const verifyPage = async (page) => {
    setWorkingId(page.id);
    setError("");
    setMessage("");
    try {
      await apiRequest(`/api/admin/ocr/pages/${page.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ blocks: (edits[page.id] || []).map(({ id, text, latex }) => ({ id, text, latex })) })
      });
      setMessage(`Page ${page.pageNumber} saved as reviewed.`);
      await Promise.all([loadJob(selectedJobId), load()]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setWorkingId("");
    }
  };

  const previewQuizSource = async () => {
    setError("");
    try {
      setQuizSource(await apiRequest(`/api/admin/ocr/jobs/${selectedJobId}/quiz-source`));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const hasActiveJob = (materialId) => data.jobs.some((job) =>
    job.material?.id === materialId && ["queued", "processing"].includes(job.status)
  );

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Local scientific OCR</h2>
        <p className="mt-1 text-sm text-slate-600">
          Admin-only, on-demand OCR runs locally with Pix2Text. Every page must be checked and verified before it can be used as quiz source; formula blocks and low-confidence text are highlighted. Handwriting recognition is best-effort, not guaranteed.
        </p>
        <p className="mt-1 text-xs text-slate-500">OCR runs on CPU without GPU acceleration, so large documents may take longer to process.</p>
        <p className="mt-1 text-xs text-slate-500">OCR confidence is a model score, not proof of mathematical correctness. Compare results with the source image before verifying.</p>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-green-100 p-3 text-sm text-green-800">{message}</p>}

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Approved files ready for OCR</h3>
          <button onClick={load} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">Refresh</button>
        </div>
        {loading ? <p className="text-sm text-slate-600">Loading files...</p> : data.materials.length === 0 ? (
          <p className="text-sm text-slate-600">No approved uploaded PDFs or images are ready for OCR.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.materials.map((material) => (
              <article key={material.id} className="rounded-lg border border-slate-200 p-4">
                <h4 className="font-medium">{material.title}</h4>
                <p className="mt-1 text-xs text-slate-500">
                  {[material.board, material.grade && `Class ${material.grade}`, material.subjectName, material.chapter, material.topic].filter(Boolean).join(" · ")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {safeUrl(material.resourceUrl) && <a href={safeUrl(material.resourceUrl)} target="_blank" rel="noreferrer noopener" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">View original</a>}
                  <button disabled={workingId === material.id || hasActiveJob(material.id)} onClick={() => startOcr(material)} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                    {hasActiveJob(material.id) ? "OCR in progress" : workingId === material.id ? "Queueing..." : "Run local OCR"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)]">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 font-semibold">OCR jobs</h3>
          {data.jobs.length === 0 ? <p className="text-sm text-slate-600">No OCR jobs yet.</p> : (
            <div className="grid gap-2">
              {data.jobs.map((job) => {
                const canDelete = !["queued", "processing", "deleting"].includes(job.status)
                  && job.studyPackStatus !== "generating";
                return (
                  <div key={job.id} className={`flex items-start gap-2 rounded-lg border p-3 ${selectedJobId === job.id ? "border-indigo-500 bg-indigo-50" : "border-slate-200"}`}>
                    <button onClick={() => selectJob(job.id)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm font-medium">{job.material?.title || "Deleted material"}</span>
                      <span className="mt-1 block break-words text-xs text-slate-500">{job.status} · {job.pageCount} page(s) · {new Date(job.createdAt).toLocaleString()}</span>
                      {job.error && <span className="mt-1 line-clamp-2 block break-all text-xs text-red-700" title={job.error}>{job.error}</span>}
                    </button>
                    {canDelete && (
                      confirmDeleteJobId === job.id ? (
                        <div className="w-40 shrink-0 space-y-2">
                          <p className="text-xs text-red-700">Delete this job, its page results, and any generated study pack?</p>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              disabled={workingId === job.id}
                              onClick={() => deleteJob(job)}
                              className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              {workingId === job.id ? "Deleting..." : "Delete"}
                            </button>
                            <button
                              type="button"
                              disabled={workingId === job.id}
                              onClick={() => setConfirmDeleteJobId("")}
                              className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete ${job.status} OCR job for ${job.material?.title || "deleted material"}`}
                          title="Delete this finished OCR job and its results"
                          disabled={workingId === job.id}
                          onClick={() => setConfirmDeleteJobId(job.id)}
                          className="shrink-0 rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-600 disabled:opacity-50"
                        >
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6" />
                          </svg>
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {details?.job && (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold">{details.job.title}</h3>
                    <p className="mt-1 break-words text-sm text-slate-600">
                      {[details.job.board, details.job.grade && `Class ${details.job.grade}`, details.job.subject, details.job.chapter, details.job.topic].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">Provider: {details.job.provider} · Status: {details.job.status}</p>
                  </div>
                  {["completed", "verified"].includes(details.job.status) && (
                    <button onClick={previewQuizSource} className="rounded-lg border border-indigo-300 px-3 py-2 text-sm text-indigo-700">Preview verified quiz source</button>
                  )}
                </div>
                {details.job.error && <p role="alert" className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-red-50 p-3 text-sm text-red-800">{details.job.error}</p>}
              </div>

              {details.pages.map((page) => (
                <article key={page.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold">Page {page.pageNumber}</h4>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${page.reviewStatus === "needs-review" ? "bg-amber-100 text-amber-800" : page.reviewStatus === "verified" ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>
                      {page.reviewStatus} · confidence {page.confidenceScore === null ? "unavailable" : `${Math.round(page.confidenceScore * 100)}%`}
                    </span>
                  </div>
                  {safeUrl(page.imageUrl) && <img src={safeUrl(page.imageUrl)} alt={`Original uploaded page ${page.pageNumber}`} className="mb-4 max-h-[32rem] w-full rounded-lg border border-slate-200 bg-slate-50 object-contain" />}
                  {page.blocks.map((block, index) => {
                    const edit = (edits[page.id] || [])[index] || block;
                    return (
                      <div key={block._id} className={`mb-3 rounded-lg border p-3 ${block.needsReview ? "border-amber-300 bg-amber-50/50" : "border-slate-200"}`}>
                        <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs">
                          <span className="font-medium uppercase text-slate-600">{block.type}</span>
                          <span className={block.needsReview ? "font-medium text-amber-800" : "text-slate-500"}>
                            {block.confidence === null ? "Confidence unavailable" : `Confidence ${Math.round(block.confidence * 100)}%`}
                            {block.type === "formula" && " · Verify equation"}
                          </span>
                        </div>
                        {block.type === "formula" ? (
                          <>
                            <label className="grid gap-1 text-sm font-medium">LaTeX
                              <textarea rows="3" maxLength="12000" value={edit.latex} onChange={(event) => editBlock(page.id, edit.id, "latex", event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm" />
                            </label>
                            <MathPreview latex={edit.latex} />
                            <MathCalculator />
                          </>
                        ) : (
                          <label className="grid gap-1 text-sm font-medium">Recognized text
                            <textarea rows="2" maxLength="20000" value={edit.text} onChange={(event) => editBlock(page.id, edit.id, "text", event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                          </label>
                        )}
                      </div>
                    );
                  })}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">Check the recognized content against the page image before saving.</p>
                    <button disabled={workingId === page.id || page.reviewStatus === "verified"} onClick={() => verifyPage(page)} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                      {page.reviewStatus === "verified" ? "Page verified" : workingId === page.id ? "Saving..." : "Save corrections and verify"}
                    </button>
                  </div>
                </article>
              ))}
            </>
          )}
        </div>
      </div>

      {quizSource && (
        <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-5">
          <h3 className="font-semibold">Verified OCR content for quiz authoring</h3>
          <p className="mt-1 text-sm text-slate-600">This reviewed text and LaTeX is available as quiz-generation context. OCR does not create questions automatically.</p>
          <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-3 text-xs">{JSON.stringify(quizSource, null, 2)}</pre>
        </section>
      )}
    </section>
  );
}
