import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, Lock, ShieldCheck } from 'lucide-react';
import LogoMark from '../components/LogoMark.jsx';
import { api, setAdminToken } from '../lib/api.js';

export default function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.adminLogin({ email: email.trim(), password });
      if (res.token) setAdminToken(res.token);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err.message || 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div className="mb-8">
        <Link to="/">
          <LogoMark />
        </Link>
      </div>

      <div className="cyber-card cyber-bracket w-full max-w-md p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-electric-400/40 bg-electric-500/10">
            <ShieldCheck className="h-6 w-6 text-electric-300" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-white">
            Organizer Admin Portal
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Protected area. Authorized MIC STORM 2027 staff only.
          </p>
        </div>

        {error && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="cyber-label">Admin Email</label>
            <input
              type="email"
              required
              autoComplete="email"
              className="cyber-input"
              placeholder="admin@miccollege.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="cyber-label">Password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              className="cyber-input"
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full !mt-6">
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Authenticating…
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" /> Sign In to Dashboard
              </>
            )}
          </button>
        </form>

        <div className="mt-6 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-electric-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Return to Public Site
          </Link>
        </div>
      </div>
    </div>
  );
}
