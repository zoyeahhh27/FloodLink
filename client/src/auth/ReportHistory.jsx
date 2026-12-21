import { useEffect, useState } from "react";
import { publicApi, bearer } from "./api";

export default function ReportHistory({ token, onExpired, onBack }) {
  const [reports, setReports] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    publicApi.get("/api/emergencies/mine", { headers: bearer(token), signal: controller.signal })
      .then(({ data }) => setReports(data.emergencies))
      .catch(err => {
        if (controller.signal.aborted) return;
        if (err.response?.status === 401 || err.response?.status === 403) onExpired();
        else setError("Unable to load your reports.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, onExpired, refresh]);
  return <main className="fl-auth-page"><section className="fl-auth-card fl-history">
    <h1>My emergency reports</h1>
    <p>Only reports sent while signed in appear here. Status is not a guarantee of dispatch.</p>
    <div className="fl-history-actions"><button onClick={onBack}>Back to SOS</button><button onClick={() => { setLoading(true); setError(""); setRefresh(n => n + 1); }}>Refresh</button></div>
    {loading ? <p role="status">Loading reports…</p> : error ? <p role="alert">{error}</p> :
      reports.length ? <ul>{reports.map(report => <li key={report._id}><strong>{report.emergencyType} · {report.status}</strong><span>{new Date(report.createdAt).toLocaleString()}</span><small>Reference: {report._id}</small></li>)}</ul> : <p>No reports yet.</p>}
  </section></main>;
}
