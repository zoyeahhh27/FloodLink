import { useState } from "react";
import { publicApi } from "./api";
import "./auth.css";

export default function LoginPage({ role, onSuccess, onGuest }) {
  const [register, setRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isCitizen = role === "citizen";
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await publicApi.post(register ? "/api/auth/register" : "/api/auth/login",
        register ? { name, email, password } : { email, password, role });
      onSuccess(data);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="fl-auth-page">
      <section className="fl-auth-card" aria-labelledby="fl-auth-title">
        <div className="fl-auth-brand"><span aria-hidden="true">🌊</span> FloodLink</div>
        <p className="fl-auth-kicker">{isCitizen ? "Citizen access" : "Responder operations"}</p>
        <h1 id="fl-auth-title">{register ? "Create your account" : isCitizen ? "Citizen sign in" : "Responder sign in"}</h1>
        <p>{isCitizen ? "Sign in to keep track of the reports you submit." : "Only accounts authorized by your response organization can access the operations dashboard."}</p>
        <form onSubmit={submit}>
          {register && <label>Full name<input required autoComplete="name" maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>}
          <label>Email address<input required type="email" autoComplete="username" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label>Password<input required type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 15 : undefined} maxLength={256} value={password} onChange={e => setPassword(e.target.value)} /></label>
          {register && <small>Use at least 15 characters. A long passphrase works well.</small>}
          {error && <p role="alert" className="fl-auth-error">{error}</p>}
          <button className="fl-auth-primary" disabled={busy} type="submit">{busy ? "Please wait…" : register ? "Create account" : "Sign in"}</button>
        </form>
        {isCitizen && <button className="fl-auth-link" disabled={busy} onClick={() => { setRegister(!register); setPassword(""); setError(""); }}>{register ? "Already have an account? Sign in" : "New to FloodLink? Create an account"}</button>}
        <div className="fl-auth-guest">
          <p>Need emergency help? You do not need an account to report an emergency.</p>
          <button type="button" disabled={busy} onClick={onGuest}>Continue to emergency reporting</button>
        </div>
      </section>
    </main>
  );
}
