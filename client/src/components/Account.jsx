import { useState } from "react";
import { apiRequest } from "../api.js";

export default function Account({ mode, onAuthenticated, onModeChange }) {
  const isRegister = mode === "register";
  const [values, setValues] = useState({ name: "", email: "", password: "", confirmation: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const update = (event) => {
    setValues({ ...values, [event.target.name]: event.target.value });
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    const trimmedName = values.name.trim();
    const trimmedEmail = values.email.trim().toLowerCase();
    if (isRegister && (trimmedName.length < 2 || trimmedName.length > 80)) {
      setError("Name must be between 2 and 80 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) || trimmedEmail.length > 254) {
      setError("Enter a valid email address.");
      return;
    }
    if (values.password.length < 8 || values.password.length > 72) {
      setError("Password must be between 8 and 72 characters.");
      return;
    }
    if (isRegister && values.password !== values.confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const user = await apiRequest(`/api/auth/${isRegister ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify({
          ...values,
          name: trimmedName,
          email: trimmedEmail
        })
      });
      onAuthenticated(user.user);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold">{isRegister ? "Create your Study Flow account" : "Log in to Study Flow"}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {isRegister ? "Join the learning community and share study materials." : "Access your catalogue and study materials."}
      </p>
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</p>}
      <form className="mt-5 grid gap-4" onSubmit={submit}>
        {isRegister && (
          <label className="grid gap-1 text-sm font-medium">
            Name
            <input required minLength="2" maxLength="80" name="name" value={values.name} onChange={update} className="rounded-lg border border-slate-300 px-3 py-2" autoComplete="name" />
          </label>
        )}
        <label className="grid gap-1 text-sm font-medium">
          Email
          <input required type="email" name="email" value={values.email} onChange={update} className="rounded-lg border border-slate-300 px-3 py-2" autoComplete="email" />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Password
          <input required minLength="8" maxLength="72" type="password" name="password" value={values.password} onChange={update} className="rounded-lg border border-slate-300 px-3 py-2" autoComplete={isRegister ? "new-password" : "current-password"} />
        </label>
        {isRegister && (
          <label className="grid gap-1 text-sm font-medium">
            Confirm password
            <input required minLength="8" maxLength="72" type="password" name="confirmation" value={values.confirmation} onChange={update} className="rounded-lg border border-slate-300 px-3 py-2" autoComplete="new-password" />
          </label>
        )}
        <button disabled={loading} className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          {loading ? "Please wait..." : isRegister ? "Create account" : "Log in"}
        </button>
      </form>
      <p className="mt-4 text-sm text-slate-600">
        {isRegister ? "Already registered?" : "New to Study Flow?"}{" "}
        <button className="font-medium text-indigo-700 hover:underline" onClick={() => onModeChange(isRegister ? "login" : "register")}>
          {isRegister ? "Log in" : "Create an account"}
        </button>
      </p>
    </section>
  ); 
}
