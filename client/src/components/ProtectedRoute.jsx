import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';

export default function ProtectedRoute({ children }) {
  const [state, setState] = useState({ checking: true, allowed: false, admin: null });

  useEffect(() => {
    let active = true;
    api
      .adminMe()
      .then((res) => {
        if (active) setState({ checking: false, allowed: true, admin: res.admin });
      })
      .catch(() => {
        if (active) setState({ checking: false, allowed: false, admin: null });
      });
    return () => {
      active = false;
    };
  }, []);

  if (state.checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy-950">
        <div className="flex items-center gap-3 rounded-xl border border-electric-500/30 bg-navy-900/80 px-6 py-4 text-sm text-electric-300">
          <Loader2 className="h-5 w-5 animate-spin" /> Verifying admin session…
        </div>
      </div>
    );
  }

  if (!state.allowed) {
    return <Navigate to="/admin/login" replace />;
  }

  return typeof children === 'function' ? children(state.admin) : children;
}
