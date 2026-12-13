import { AuthStory } from "./AuthStory";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ROUTES } from "@/lib/constants";
import { ArrowRight, Eye, EyeOff, Lock, Mail } from "@/components/ui/aero-icons";
import { authService } from "@/services/auth.service";
import { apiRequest } from "@/services/api";
import { DEMO_MODE } from "@/lib/demo-mode";
import { DEMO_ACCOUNTS } from "@/demo/session";

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await authService.login(email, password);
      if (params.get("next") === "/robot-screen") {
        navigate("/robot-screen");
        return;
      }
      const access = await apiRequest<{ role?: string }>("/v1/access").catch(() => null);
      navigate(access?.role === "robot" ? ROUTES.ENVIRONMENT : ROUTES.DASHBOARD);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login belum berhasil.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <AuthStory />
      <section className="login-form-panel" aria-labelledby="login-heading">
        <div className="login-form-inner">
          <h1 id="login-heading">Masuk</h1>
          <form onSubmit={handleSubmit}>
            {DEMO_MODE && (
              <div className="demo-login">
                <strong>Pilih akses</strong>
                <div>
                  {DEMO_ACCOUNTS.map((akun) => (
                    <button
                      type="button"
                      key={akun.role}
                      onClick={() => {
                        setEmail(akun.email);
                        setPassword(akun.password);
                        setError("");
                      }}
                    >
                      {akun.label} <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {error && (
              <p className="live-notice" role="alert">
                {error}
              </p>
            )}
            <label htmlFor="login-email">Email</label>
            <div className="login-input">
              <Mail size={18} />
              <input
                id="login-email"
                autoComplete="username"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="nama@email.com"
              />
            </div>
            <label htmlFor="login-password">Kata sandi</label>
            <div className="login-input">
              <Lock size={18} />
              <input
                id="login-password"
                autoComplete="current-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="Kata sandi Anda"
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <button type="submit" className="login-submit" disabled={busy}>
              {busy ? "Sedang masuk…" : "Masuk"}
              <ArrowRight size={18} />
            </button>
          </form>
          <p className="login-register">
            Belum punya akun? <Link to={ROUTES.REGISTER}>Daftar</Link>
          </p>
          <Link to={ROUTES.DASHBOARD} className="login-guest">
            Lihat pemantauan <ArrowRight size={16} />
          </Link>
        </div>
      </section>
    </div>
  );
}
