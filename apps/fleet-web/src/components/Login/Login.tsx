import { useState } from "react";
import { fleetApi } from "../../api/fleetApi";
import fleetLogo from "../../assets/yene_chinet_logo.png";
import "./style.css";

/** Fleet owner login (identity-service POST /auth/login through the gateway). */
export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fleetApi.login(identifier.trim(), password);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="fleet-login">
      <form className="fleet-login-card" onSubmit={submit}>
        <img src={fleetLogo} alt="Yene Chinet logo" />
        <h1>Fleet Portal</h1>
        <p>Sign in with your fleet owner account.</p>
        <label>
          Phone or email
          <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="09XXXXXXXX" required autoComplete="username" />
        </label>
        <label>
          Password / PIN
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </label>
        {error && <p className="fleet-login-error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
