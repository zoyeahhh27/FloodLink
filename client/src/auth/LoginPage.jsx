import { useState } from "react";
import { publicApi } from "./api";
import "./auth.css";

export default function LoginPage({ role, mode, onMode, onSuccess, onGuest, onHome }) {
  const isAdmin = role === "admin";
  const register = !isAdmin && mode === "register";
  const isCitizen = role === "citizen";
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", confirmPassword: "", organization: "", responderId: "", designation: "" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const update = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (register && form.password !== form.confirmPassword) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      const { name, email, phone, password, confirmPassword, organization, responderId, designation } = form;
      const body = register ? { name, email, phone, password, confirmPassword, ...(!isCitizen ? { organization, responderId, designation } : {}) } : { email, password };
      const { data } = await publicApi.post("/api/auth/" + role + "/" + (register ? "register" : "login"), body);
      if (register && !isCitizen) {
        setPending(true);
        setForm(current => ({ ...current, password: "", confirmPassword: "" }));
      } else onSuccess(data);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="fl-auth-page">
      <section className="fl-auth-card" aria-labelledby="fl-auth-title">
        <button className="fl-auth-back" disabled={busy} onClick={onHome}>← All portals</button>
        <div className="fl-auth-brand"><span aria-hidden="true">🌊</span> FloodLink</div>
        <p className="fl-auth-kicker">{isAdmin ? "Administration" : isCitizen ? "Citizen portal" : "Responder portal"}</p>
        <h1 id="fl-auth-title">{pending ? "Application received" : register ? (isCitizen ? "Create a citizen account" : "Register as a responder") : (isAdmin ? "Administrator sign in" : isCitizen ? "Citizen sign in" : "Responder sign in")}</h1>
        {pending ? <>
          <div className="fl-auth-pending" role="status">Your application is awaiting verification. You can sign in only after an authorized operator approves your account.</div>
          <button className="fl-auth-link" onClick={() => { setPending(false); onMode("login"); }}>Go to responder sign in</button>
        </> : <>
          <p>{isAdmin ? "Authorized administrators only. Accounts are created by a trusted operator." : isCitizen ? "Create an account or sign in to track your reports." : "Only verified and approved responders can access the operations dashboard."}</p>
          <form onSubmit={submit}>
            {register && <label>Full name<input name="name" required autoComplete="name" maxLength={100} value={form.name} onChange={update} /></label>}
            <label>Email address<input name="email" required type="email" autoComplete="username" maxLength={254} value={form.email} onChange={update} /></label>
            {register && <label>Phone number<input name="phone" required type="tel" autoComplete="tel" maxLength={24} value={form.phone} onChange={update} /></label>}
            {register && !isCitizen && <>
              <label>Organization<input name="organization" required autoComplete="organization" maxLength={120} value={form.organization} onChange={update} /></label>
              <label>Responder ID<input name="responderId" required maxLength={80} value={form.responderId} onChange={update} /></label>
              <label>Designation<input name="designation" required autoComplete="organization-title" maxLength={100} value={form.designation} onChange={update} /></label>
            </>}
            <label>Password<input name="password" required type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 15 : undefined} maxLength={256} value={form.password} onChange={update} /></label>
            {register && <><label>Confirm password<input name="confirmPassword" required type="password" autoComplete="new-password" minLength={15} maxLength={256} value={form.confirmPassword} onChange={update} /></label><small>Use at least 15 characters.</small></>}
            {error && <p role="alert" className="fl-auth-error">{error}</p>}
            <button className="fl-auth-primary" disabled={busy} type="submit">{busy ? "Please wait…" : register ? (isCitizen ? "Create account" : "Submit application") : "Sign in"}</button>
          </form>
          {!isAdmin && <button className="fl-auth-link" disabled={busy} onClick={() => { setForm(current => ({ ...current, password: "", confirmPassword: "" })); setError(""); onMode(register ? "login" : "register"); }}>{register ? "Already registered? Sign in" : "New to FloodLink? Register"}</button>}
        </>}
        <div className="fl-auth-guest">
          <p>Need emergency help? No account is required.</p>
          <button type="button" disabled={busy} onClick={onGuest}>Emergency SOS without an account</button>
        </div>
      </section>
    </main>
  );
}
