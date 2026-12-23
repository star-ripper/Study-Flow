import { useEffect, useState } from "react";
import Library from "./components/Library.jsx";
import Quiz from "./components/Quiz.jsx";
import Dashboard from "./components/Dashboard.jsx";
import Account from "./components/Account.jsx";
import MyCatalogue from "./components/MyCatalogue.jsx";
import AdminReview from "./components/AdminReview.jsx";
import IntermediateGuide from "./components/IntermediateGuide.jsx";
import { apiRequest } from "./api.js";

const MODULES = [
  { id: "study-flow", label: "Study Flow" },
  { id: "pakistan-intermediate", label: "Pakistan Intermediate" }
];

export default function App() {
  const [module, setModule] = useState("study-flow");
  const [tab, setTab] = useState("Library");
  const [subjects, setSubjects] = useState([]);
  const [error, setError] = useState("");
  const [user, setUser] = useState(null);

  const loadSubjects = () => apiRequest("/api/subjects").then(setSubjects);

  useEffect(() => {
    loadSubjects().catch((requestError) => setError(requestError.message));
    apiRequest("/api/auth/me", { ignoreUnauthorizedEvent: true })
      .then((result) => setUser(result.user))
      .catch((requestError) => {
        if (!requestError.message.includes("log in")) setError(requestError.message);
      });
  }, []);

  useEffect(() => {
    const handleUnauthorized = (event) => {
      setUser(null);
      sessionStorage.clear();
      setTab("Login");
      setError(event.detail?.message || "Your session expired. Please log in again.");
    };
    window.addEventListener("studyflow:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("studyflow:unauthorized", handleUnauthorized);
  }, []);

  useEffect(() => {
    if (tab === "My Catalogue" && !user) {
      setTab("Login");
    } else if (tab === "Admin Review") {
      if (!user) {
        setTab("Login");
      } else if (user.role !== "admin") {
        setTab(module === "study-flow" ? "Library" : "Help Guide");
        setError("403 Forbidden: Administrator access is required.");
      }
    }
  }, [tab, user, module]);

  const authenticate = (authenticatedUser) => {
    setUser(authenticatedUser);
    setError("");
    setTab(module === "study-flow" ? "Library" : "Help Guide");
  };

  const logout = async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST", ignoreUnauthorizedEvent: true });
    } catch (requestError) {
      // Clear client auth state even if the server session already expired.
    } finally {
      setUser(null);
      sessionStorage.clear();
      setTab("Login");
      setError("");
    }
  };

  const tabs = [
    ...(module === "study-flow" ? ["Library", "Practice", "Dashboard"] : ["Help Guide"]),
    ...(user ? ["My Catalogue"] : []),
    ...(user?.role === "admin" ? ["Admin Review"] : [])
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="bg-indigo-600 text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <h1 className="text-xl font-bold">Study Flow</h1>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <span>Module</span>
              <select
                aria-label="Select learning module"
                value={module}
                onChange={(event) => {
                  const nextModule = event.target.value;
                  setModule(nextModule);
                  setTab(nextModule === "study-flow" ? "Library" : "Help Guide");
                }}
                className="rounded-lg border border-indigo-300 bg-indigo-700 px-3 py-1.5 text-white"
              >
                {MODULES.map((item) => <option key={item.id} value={item.id} className="bg-white text-slate-800">{item.label}</option>)}
              </select>
            </label>
            <nav className="flex flex-wrap gap-2">
              {tabs.map((name) => {
                let style = "rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-indigo-500";
                if (tab === name) {
                  style = "rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-indigo-700";
                }
                return (
                  <button key={name} className={style} onClick={() => setTab(name)}>
                    {name}
                  </button>
                );
              })}
            </nav>
            {user ? (
              <div className="flex items-center gap-2 text-sm">
                <span>{user.name} · {user.role}</span>
                <button onClick={logout} className="rounded-lg border border-indigo-300 px-3 py-1.5 hover:bg-indigo-500">Log out</button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button onClick={() => setTab("Login")} className="rounded-lg border border-indigo-300 px-3 py-1.5 text-sm hover:bg-indigo-500">Log in</button>
                <button onClick={() => setTab("Register")} className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-indigo-700">Register</button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        {error && <p className="rounded-lg bg-red-100 p-3 text-red-700">{error}</p>}
        {tab === "Library" && <Library subjects={subjects} />}
        {tab === "Practice" && <Quiz subjects={subjects} />}
        {tab === "Dashboard" && <Dashboard subjects={subjects} />}
        {tab === "Help Guide" && module === "pakistan-intermediate" && <IntermediateGuide user={user} onAuthRequired={setTab} />}
        {tab === "Login" && <Account mode="login" onAuthenticated={authenticate} onModeChange={(mode) => setTab(mode === "register" ? "Register" : "Login")} />}
        {tab === "Register" && <Account mode="register" onAuthenticated={authenticate} onModeChange={(mode) => setTab(mode === "login" ? "Login" : "Register")} />}
        {tab === "My Catalogue" && user && <MyCatalogue subjects={subjects} />}
        {tab === "Admin Review" && user?.role === "admin" && <AdminReview subjects={subjects} onSubjectAdded={loadSubjects} />}
      </main>
    </div>
  );
}
