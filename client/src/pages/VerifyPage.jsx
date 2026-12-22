import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import Footer from '../components/Footer.jsx';
import Navbar from '../components/Navbar.jsx';
import { api } from '../lib/api.js';
import { DEFAULT_EVENT_INFO } from '../lib/config.js';

export default function VerifyPage({ eventInfo = DEFAULT_EVENT_INFO }) {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  useEffect(() => {
    let active = true;
    api
      .verifyByToken(token)
      .then((res) => {
        if (active) setState({ loading: false, data: res.verification, error: '' });
      })
      .catch((err) => {
        if (active) {
          setState({
            loading: false,
            data: null,
            error: err.message || 'Invalid or expired verification QR code.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [token]);

  const v = state.data;

  const statusBadge = (status) => {
    if (status === 'Verified' || status === 'Confirmed') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" /> {status}
        </span>
      );
    }
    if (status === 'Rejected' || status === 'Cancelled') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/15 px-3 py-1 text-xs font-bold text-red-300">
          <XCircle className="h-3.5 w-3.5" /> {status}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-storm-yellow/40 bg-storm-orange/15 px-3 py-1 text-xs font-bold text-storm-yellow">
        <Clock className="h-3.5 w-3.5" /> {status}
      </span>
    );
  };

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <div className="cyber-card cyber-bracket p-7 sm:p-9">
          {state.loading ? (
            <div className="flex flex-col items-center py-12 text-electric-300">
              <Loader2 className="h-8 w-8 animate-spin" />
              <p className="mt-3 text-sm">Verifying QR pass securely…</p>
            </div>
          ) : state.error || !v ? (
            <div className="py-8 text-center">
              <AlertTriangle className="mx-auto h-12 w-12 text-red-400" />
              <h1 className="mt-4 font-display text-xl font-bold text-white">
                Verification Failed
              </h1>
              <p className="mt-2 text-sm text-slate-400">{state.error}</p>
              <Link to="/" className="btn-ghost mt-6">
                Back to {eventInfo.name}
              </Link>
            </div>
          ) : (
            <div>
              <div className="text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-electric-400/40 bg-electric-500/15 shadow-neon-blue">
                  <ShieldCheck className="h-7 w-7 text-electric-300" />
                </div>
                <p className="mt-4 font-mono text-[11px] font-bold uppercase tracking-[0.25em] text-electric-300">
                  Official Pass Verification
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold text-white">
                  {eventInfo.name}
                </h1>
                <p className="mt-2 font-mono text-lg font-bold text-storm-yellow">
                  {v.registrationId}
                </p>
              </div>

              <div className="neon-divider my-6" />

              <div className="space-y-3 text-sm">
                {[
                  ['Team Name', v.teamName],
                  ['Team Leader', v.teamLeaderName],
                  v.secondMemberName ? ['Second Member', v.secondMemberName] : null,
                  ['Selected Domain', v.domain],
                  ['Participants', `${v.participantCount}`],
                ]
                  .filter(Boolean)
                  .map(([k, val]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-4 border-b border-white/5 pb-2.5"
                    >
                      <span className="text-slate-400">{k}</span>
                      <span className="font-semibold text-white">{val}</span>
                    </div>
                  ))}

                <div className="flex items-center justify-between gap-4 border-b border-white/5 pb-2.5">
                  <span className="text-slate-400">Registration Status</span>
                  {statusBadge(v.registrationStatus)}
                </div>

                <div className="flex items-center justify-between gap-4 border-b border-white/5 pb-2.5">
                  <span className="text-slate-400">Payment Status</span>
                  {statusBadge(v.paymentStatus)}
                </div>

                <div className="flex items-center justify-between gap-4 pt-1">
                  <span className="text-slate-400">Event Check-In</span>
                  {v.checkedIn ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Checked In
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">Not Checked In Yet</span>
                  )}
                </div>
              </div>

              <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-electric-500/20 bg-navy-950/75 p-3.5 text-[11px] text-slate-400">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-electric-400" />
                <span>
                  Privacy protected: personal contact details, college IDs, and transaction
                  references are restricted to authenticated organizers only.
                </span>
              </div>

              <div className="mt-6 text-center">
                <Link to="/admin/login" className="text-xs font-semibold text-electric-300 hover:underline">
                  Organizer? Sign in for full details &amp; check-in →
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>
      <Footer eventInfo={eventInfo} />
    </div>
  );
}
