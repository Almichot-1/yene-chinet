import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { adminApi } from '../services/adminApi';
import { AlertCircle, Loader2, Eye, EyeOff } from 'lucide-react';
import logo from '../assets/yene_chinet_logo.png';

export const Login: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const setAuth = useAuthStore((state) => state.setAuth);
  const navigate = useNavigate();
  const location = useLocation();

  const from = (location.state as any)?.from?.pathname || '/';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const response = await adminApi.login(email, password);
      if (response.success && response.data) {
        const { user, tokens } = response.data;
        // Staff only: identity-service returns the account role (design 9.1).
        if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
          await adminApi.logout(tokens.refresh.token).catch(() => undefined);
          setError('This account does not have admin access.');
          return;
        }
        setAuth(user, tokens.access.token, tokens.refresh.token);
        navigate(from, { replace: true });
      } else {
        setError(response.message || 'Failed to login');
      }
    } catch (err: any) {
      const message =
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        'Invalid email or password. Please check your credentials.';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
      <div className="w-full max-w-md space-y-8 rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 p-2 text-amber-500 shadow-inner">
            <img src={logo} alt="Yene Chinet Logo" className="h-10 w-10 object-contain" onError={(e) => {
              (e.target as HTMLElement).style.display = 'none';
            }} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Yene Chinet Admin</h1>
          <p className="mt-1 text-sm text-slate-400">
            Logistics & Freight Management Control Center
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-400">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="mt-6 space-y-5">
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Admin Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@yenechinet.com"
              className="h-11 w-full rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 text-sm text-white placeholder-slate-500 shadow-inner transition-colors focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              required
              autoComplete="email"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="h-11 w-full rounded-xl border border-slate-700 bg-slate-800/80 pl-3.5 pr-11 text-sm text-white placeholder-slate-500 shadow-inner transition-colors focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                required
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 transition-colors"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 font-semibold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Authenticating...</span>
              </>
            ) : (
              <span>Sign In to Dashboard</span>
            )}
          </button>
        </form>

        <div className="border-t border-slate-800/80 pt-4 text-center text-xs text-slate-500">
          Protected System • Authorized Logistics Personnel Only
        </div>
      </div>
    </div>
  );
};
