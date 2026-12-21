import { getProgress, subjectSummary, levelClass } from "../progress.js";

const Badge = ({ level }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${levelClass(level)}`}>{level}</span>
);

export default function Dashboard({ subjects }) {
  const progress = getProgress();
  const summaries = subjects.map((s) => subjectSummary(s, progress));
  const revise = summaries
    .flatMap((s) => s.topics.map((t) => ({ ...t, subjectName: s.name })))
    .filter((t) => t.level === "Low" || t.level === "Medium")
    .sort((a, b) => a.accuracy - b.accuracy);

  return (
    <section className="grid gap-6 lg:grid-cols-3">
      <div className="grid gap-4 lg:col-span-2">
        {summaries.map((s) => (
          <article key={s.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{s.name}</h3>
              <div className="flex items-center gap-2 text-sm">
                <span>{s.accuracy !== null && `${s.accuracy}%`}{s.accuracy === null && "No data"}</span>
                <Badge level={s.level} />
                <span className="text-slate-500">{s.attempts} answers</span>
              </div>
            </div>
            <ul className="mt-3 grid gap-2">
              {s.topics.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{t.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-slate-500">{t.attempts} answers</span>
                    <Badge level={t.level} />
                  </span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <aside className="h-fit rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 font-semibold">Revise next</h3>
        {revise.length === 0 && <p className="text-sm text-slate-500">Take a quiz to get recommendations.</p>}
        <ul className="grid gap-2">
          {revise.map((t) => (
            <li key={t.id} className="text-sm">
              <span className="font-medium">{t.name}</span>
              <span className="block text-xs text-slate-500">
                {t.subjectName} - {t.accuracy}%
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </section>
  );
}
