import { useCallback, useEffect, useRef, useState } from "react";
import { publicApi, bearer } from "../auth/api";
import "./AdminDashboard.css";

const labels = { pending: "Pending applications", approved: "Approved responders", inactive: "Rejected / disabled" };
const actionLabels = { approve: "Approve", reject: "Reject", disable: "Disable" };

export default function AdminDashboard({ token, onExpired }) {
  const [filter, setFilter] = useState("pending");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const requestRef = useRef(null);
  const alive = useRef(true);
  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const { data: result } = await publicApi.get("/api/admin/responders", { params: { status: filter, page }, headers: bearer(token), signal: controller.signal });
      if (!controller.signal.aborted) {
        setData(result);
        if (page > 1 && result.responders.length === 0) setPage(page - 1);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if ([401, 403].includes(err.response?.status)) onExpired();
      else setError(err.response?.data?.message || "Unable to load responder applications.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filter, page, token, onExpired]);
  useEffect(() => {
    alive.current = true;
    // Schedule requests after the render; cancel when changing filter or leaving.
    queueMicrotask(() => { if (alive.current) void load(); });
    return () => { alive.current = false; requestRef.current?.abort(); };
  }, [load]);
  function choose(next) {
    setFilter(next); setPage(1); setData(null); setConfirmation(null); setNotice(""); setError("");
  }
  function confirm(responder, action) {
    setConfirmation({ responder, action }); setReason(""); setError(""); setNotice("");
  }
  async function submit(event) {
    event.preventDefault();
    if (!confirmation || busy) return;
    const { responder, action } = confirmation;
    setBusy(true); setError("");
    try {
      await publicApi.patch("/api/admin/responders/" + responder._id + "/" + action, { reason }, { headers: bearer(token) });
      if (!alive.current) return;
      setConfirmation(null);
      setNotice(action === "approve" ? "Responder approved. They can now sign in." : action === "reject" ? "Application rejected." : "Responder disabled and sessions revoked.");
      await load();
    } catch (err) {
      if (!alive.current) return;
      if ([401, 403].includes(err.response?.status)) onExpired();
      else setError(err.response?.data?.message || "Action failed. Refresh before retrying.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const counts = data?.counts;
  return (
    <main className="fl-admin-page">
      <header className="fl-admin-header">
        <div><p>FloodLink</p><h1>Responder management</h1></div>
        <button disabled={busy || loading} onClick={load}>Refresh</button>
      </header>
      <div className="fl-admin-content">
        <p className="fl-admin-intro">Review responder applications. Independently verify identity and organizational authorization before approving access.</p>
        <nav aria-label="Filter responders" className="fl-admin-filters">
          {Object.entries(labels).map(([key, label]) => <button key={key} aria-pressed={filter === key} disabled={busy} onClick={() => choose(key)}><span>{label}</span><strong>{counts?.[key] ?? "—"}</strong></button>)}
        </nav>
        {notice && <p className="fl-admin-notice" role="status">{notice}</p>}
        {error && <p className="fl-admin-error" role="alert">{error}</p>}
        {confirmation && <form className="fl-admin-confirm" onSubmit={submit}>
          <h2>{actionLabels[confirmation.action]} {confirmation.responder.name}?</h2>
          <p>{confirmation.action === "approve" ? "Confirm that you have independently verified this person's identity and response authority." : confirmation.action === "reject" ? "This application will be rejected and cannot be approved through the dashboard." : "This responder will lose access and existing sessions will be revoked."}</p>
          <label>Reason {confirmation.action === "approve" ? "(optional)" : "(required)"}<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={240} required={confirmation.action !== "approve"} disabled={busy} rows={2} /></label>
          <div className="fl-admin-actions"><button type="submit" disabled={busy} className={confirmation.action === "approve" ? "fl-admin-approve" : "fl-admin-danger"}>{busy ? "Saving…" : "Confirm " + actionLabels[confirmation.action].toLowerCase()}</button><button type="button" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button></div>
        </form>}
        <section aria-labelledby="fl-admin-list-title">
          <h2 id="fl-admin-list-title">{labels[filter]}</h2>
          {loading ? <p role="status">Loading responders…</p> : data?.responders.length ? <>
            <div className="fl-admin-list">
              {data.responders.map(responder => <article key={responder._id} className="fl-admin-card">
                <div className="fl-admin-card-top"><div><h3>{responder.name}</h3><span>{responder.email}</span></div><span className={"fl-admin-status " + filter}>{responder.approvalStatus || (responder.active ? "approved" : "disabled")}</span></div>
                <dl><div><dt>Organization</dt><dd>{responder.organization || "Not recorded"}</dd></div><div><dt>Responder ID</dt><dd>{responder.responderId || "Not recorded"}</dd></div><div><dt>Designation</dt><dd>{responder.designation || "Not recorded"}</dd></div><div><dt>Phone</dt><dd>{responder.phone || "Not recorded"}</dd></div></dl>
                <p className="fl-admin-date">Registered {new Date(responder.createdAt).toLocaleDateString()}{responder.reviewedAt ? " · Reviewed " + new Date(responder.reviewedAt).toLocaleDateString() : ""}</p>
                {responder.reviewReason && <p className="fl-admin-date">Review note: {responder.reviewReason}</p>}
                {filter !== "inactive" && <div className="fl-admin-actions">
                  {filter === "pending" ? <><button disabled={busy || !!confirmation} className="fl-admin-approve" onClick={() => confirm(responder, "approve")}>Approve</button><button disabled={busy || !!confirmation} className="fl-admin-danger" onClick={() => confirm(responder, "reject")}>Reject</button></> :
                    <button disabled={busy || !!confirmation} className="fl-admin-danger" onClick={() => confirm(responder, "disable")}>Disable access</button>}
                </div>}
              </article>)}
            </div>
            <div className="fl-admin-pagination"><button disabled={busy || !!confirmation || page === 1} onClick={() => setPage(n => n - 1)}>Previous</button><span>Page {page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><button disabled={busy || !!confirmation || page * data.pageSize >= data.total} onClick={() => setPage(n => n + 1)}>Next</button></div>
          </> : <p>{error ? "No results available." : "No responders in this category."}</p>}
        </section>
      </div>
    </main>
  );
}
