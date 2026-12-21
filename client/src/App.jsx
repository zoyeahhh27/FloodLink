import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import ResponderDashboard from "./responder/ResponderDashboard";
import CitizenDashboard from "./citizen/CitizenDashboard";
import LoginPage from "./auth/LoginPage";
import ReportHistory from "./auth/ReportHistory";
import { publicApi, bearer } from "./auth/api";

function App() {
  const [view, setView] = useState("citizen");
  const [screen, setScreen] = useState("dashboard");
  // Token stays in memory: never saved to localStorage, sessionStorage or URL.
  const [session, setSession] = useState(null);
  const [notice, setNotice] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const currentToken = useRef(null);

  const expired = useCallback(() => {
    currentToken.current = null;
    setSession(null);
    setScreen("dashboard");
    setNotice("Session ended. Sign in again, or continue with guest SOS.");
  }, []);

  const sessionToken = session?.token;
  const expireCurrent = useCallback(() => {
    if (sessionToken && currentToken.current === sessionToken) expired();
  }, [sessionToken, expired]);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(expireCurrent, Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
    return () => clearTimeout(timer);
  }, [session, expireCurrent]);

  function switchView(next) {
    setView(next);
    setScreen("dashboard");
    setNotice("");
  }
  async function logout() {
    setLoggingOut(true);
    currentToken.current = null;
    try {
      await publicApi.post("/api/auth/logout", {}, { headers: bearer(session.token) });
      setSession(null);
      setNotice("Signed out.");
    } catch (error) {
      if (error.response?.status === 401) {
        setSession(null);
        setNotice("Session ended.");
      } else {
        // Remove the local token even if revocation cannot be confirmed.
        setSession(null);
        setNotice("Signed out on this device. Server revocation could not be confirmed; the session will expire.");
      }
    } finally {
      setScreen("dashboard");
      setLoggingOut(false);
    }
  }
  const loggedIn = session?.user.role === view;
  const needsLogin = screen === "login" || (view === "responder" && !loggedIn);
  return (
    <div>
      <div className="role-switch">
        <button disabled={loggingOut} className={view === "citizen" ? "active-role" : ""} onClick={() => switchView("citizen")}>👤 Citizen</button>
        <button disabled={loggingOut} className={view === "responder" ? "active-role" : ""} onClick={() => switchView("responder")}>🚑 Responder</button>
      </div>
      <div className="fl-account-bar">
        {session && <><span>Signed in as {session.user.name} ({session.user.role})</span><button disabled={loggingOut} onClick={logout}>{loggingOut ? "Signing out…" : "Sign out"}</button></>}
        {!session && view === "citizen" && screen !== "login" && <button onClick={() => setScreen("login")}>Citizen sign in / register</button>}
        {loggedIn && view === "citizen" && <button onClick={() => setScreen(screen === "history" ? "dashboard" : "history")}>{screen === "history" ? "Emergency report" : "My reports"}</button>}
        {session && !loggedIn && <span>Sign out to use a different account.</span>}
      </div>
      {notice && <div role="status" className="fl-account-alert">{notice}</div>}
      {needsLogin ? (
        session ? <main className="fl-auth-page"><section className="fl-auth-card"><h1>Different account required</h1><p>Sign out of your current account before accessing this portal.</p><button onClick={() => switchView("citizen")}>Back to citizen SOS</button></section></main> :
        <LoginPage key={view} role={view} onGuest={() => switchView("citizen")} onSuccess={data => {
          currentToken.current = data.token;
          setSession(data); setView(data.user.role); setScreen("dashboard"); setNotice("");
        }} />
      ) : view === "citizen" ? (
        screen === "history" && loggedIn ?
          <ReportHistory token={session.token} onExpired={expireCurrent} onBack={() => setScreen("dashboard")} /> :
          <CitizenDashboard token={loggedIn ? session.token : null} onExpired={expireCurrent} />
      ) : (
        <ResponderDashboard key={session.user.id} token={session.token} responderName={session.user.name} onExpired={expireCurrent} />
      )}
    </div>
  );
}
export default App;
