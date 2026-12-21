import "./auth.css";

export default function PortalHome({ onSelect, onGuest }) {
  return (
    <main className="fl-portal-page">
      <header className="fl-portal-header"><span aria-hidden="true">🌊</span> FloodLink</header>
      <section className="fl-portal-content" aria-labelledby="fl-portal-heading">
        <h1 id="fl-portal-heading">Welcome to FloodLink</h1>
        <p>Choose your portal to get started.</p>
        <div className="fl-portal-grid">
          <section className="fl-portal-option fl-portal-citizen">
            <span className="fl-portal-icon" aria-hidden="true">👤</span>
            <h2>Citizen portal</h2>
            <p>Request emergency assistance and track your reports.</p>
            <button className="fl-portal-primary" onClick={() => onSelect("citizen", "register")}>Register as citizen</button>
            <button className="fl-portal-secondary" onClick={() => onSelect("citizen", "login")}>Already registered? Sign in</button>
          </section>
          <section className="fl-portal-option fl-portal-responder">
            <span className="fl-portal-icon" aria-hidden="true">🚑</span>
            <h2>Responder portal</h2>
            <p>Coordinate rescues, hazards and shelters. Registration requires approval.</p>
            <button className="fl-portal-primary" onClick={() => onSelect("responder", "register")}>Register as responder</button>
            <button className="fl-portal-secondary" onClick={() => onSelect("responder", "login")}>Already approved? Sign in</button>
          </section>
        </div>
        <section className="fl-portal-guest">
          <div><h2>Need urgent assistance?</h2><p>No account is required to submit an emergency report.</p></div>
          <button onClick={onGuest}>Emergency SOS</button>
        </section>
      <div className="fl-portal-admin"><button onClick={() => onSelect("admin", "login")}>Administrator sign in</button></div>
      </section>
    </main>
  );
}
