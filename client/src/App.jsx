import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import ResponderDashboard from "./responder/ResponderDashboard";
import CitizenDashboard from "./citizen/CitizenDashboard";
import LoginPage from "./auth/LoginPage";
import PortalHome from "./auth/PortalHome";
import AdminDashboard from "./admin/AdminDashboard";
import ReportHistory from "./auth/ReportHistory";
import { publicApi, bearer } from "./auth/api";

function App() {
  const [view, setView] = useState("citizen");
  const [screen, setScreen] = useState("home");
  const [mode, setMode] = useState("register");
  // Token stays in memory: never saved to localStorage, sessionStorage or URL.
  const [session, setSession] = useState(null);
  const [notice, setNotice] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const currentToken = useRef(null);

  const expired = useCallback(() => {
    currentToken.current = null;
    setSession(null);
    setScreen("home");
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

  function openPortal(role, nextMode) {
    setView(role);
    setMode(nextMode);
    setScreen("auth");
    setNotice("");
  }
  function openGuest() {
    setScreen("guest");
    setNotice("");
  }
  async function logout() {
    setLoggingOut(true);
    currentToken.current = null;
    try {
      await publicApi.post("/api/auth/logout", {}, { headers: bearer(session.token) });
      setNotice("Signed out.");
    } catch (error) {
      setNotice(error.response?.status === 401 ? "Session ended." : "Signed out locally. Server revocation could not be confirmed; the session will expire.");
    } finally {
      setSession(null);
      setScreen("home");
      setLoggingOut(false);
    }
  }

  return <div>
    {notice && <div role="status" className="fl-account-alert">{notice}</div>}
    {!session ? (
      screen === "guest" ? <>
        <div className="fl-account-bar"><span>Guest emergency reporting</span><button onClick={() => setScreen("home")}>← All portals</button></div>
        <CitizenDashboard token={null} onExpired={expireCurrent} />
      </> : screen === "auth" ? (
        <LoginPage key={view} role={view} mode={mode} onMode={setMode} onGuest={openGuest} onHome={() => setScreen("home")} onSuccess={data => {
          currentToken.current = data.token;
          setSession(data); setView(data.user.role); setScreen("dashboard"); setNotice("");
        }} />
      ) : <PortalHome onSelect={openPortal} onGuest={openGuest} />
    ) : <>
      <div className="fl-account-bar">
        <span>Signed in as {session.user.name} ({session.user.role})</span>
        {session.user.role === "citizen" && <button disabled={loggingOut} onClick={() => setScreen(screen === "history" ? "dashboard" : "history")}>{screen === "history" ? "Emergency report" : "My reports"}</button>}
        <button disabled={loggingOut} onClick={logout}>{loggingOut ? "Signing out…" : "Sign out"}</button>
      </div>
      {session.user.role === "citizen" ? (
        screen === "history" ? <ReportHistory token={session.token} onExpired={expireCurrent} onBack={() => setScreen("dashboard")} /> :
          <CitizenDashboard token={session.token} onExpired={expireCurrent} />
      ) : session.user.role === "admin" ? <AdminDashboard token={session.token} onExpired={expireCurrent} /> : <ResponderDashboard key={session.user.id} token={session.token} responderName={session.user.name} onExpired={expireCurrent} />}
    </>}
  </div>;
}
export default App;
