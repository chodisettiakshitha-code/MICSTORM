import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileDown,
  Mail,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import Footer from '../components/Footer.jsx';
import Navbar from '../components/Navbar.jsx';
import { DEFAULT_EVENT_INFO } from '../lib/config.js';
import { downloadDataUrl, downloadReceiptHtml } from '../lib/receipt.js';

export default function ConfirmationPage({ eventInfo = DEFAULT_EVENT_INFO }) {
  const location = useLocation();
  const registration = location.state?.registration;
  const serverMessage = location.state?.message;

  if (!registration) {
    return (
      <div className="min-h-screen">
        <Navbar />
        <main className="mx-auto max-w-2xl px-4 py-24 text-center">
          <div className="cyber-card p-10">
            <h1 className="font-display text-2xl font-bold text-white">No Active Confirmation</h1>
            <p className="mt-3 text-sm text-slate-400">
              Complete the registration form to generate your unique Registration ID, QR pass, and
              receipt.
            </p>
            <Link to="/register" className="btn-accent mt-6">
              Go to Registration
            </Link>
          </div>
        </main>
        <Footer eventInfo={eventInfo} />
      </div>
    );
  }

  const isVerified = registration.paymentStatus === 'Verified';

  return (
    <div className="min-h-screen">
      <Navbar />

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="print-surface cyber-card cyber-bracket overflow-hidden">
          {/* Top banner */}
          <div className="border-b border-electric-500/25 bg-gradient-to-r from-navy-900 via-navy-850 to-navy-900 p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Application Saved
                </div>
                <h1 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
                  {eventInfo.name} Confirmation
                </h1>
                <p className="mt-1 text-sm text-slate-300">
                  {serverMessage || 'Your registration has been saved to the official database.'}
                </p>
              </div>
              <div className="rounded-xl border border-storm-yellow/40 bg-navy-950/90 px-4 py-3 text-center">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Registration ID
                </div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-storm-yellow">
                  {registration.registrationId}
                </div>
              </div>
            </div>
          </div>

          {/* Body */}
          <div className="grid gap-8 p-6 sm:p-8 md:grid-cols-12">
            <div className="space-y-3 text-sm md:col-span-7">
              {[
                ['Team Name', registration.teamName],
                ['College', `${registration.collegeName} (${registration.collegeCategory})`],
                ['Department / Year', `${registration.department} • ${registration.yearOfStudy}`],
                ['Selected Domain', registration.domain],
                ['Team Leader', registration.teamLeaderName],
                registration.secondMemberName ? ['Second Member', registration.secondMemberName] : null,
                ['Participants', `${registration.participantCount}`],
                ['Registration Fee', `₹${registration.registrationFee}`],
                ['Transaction Ref (Masked)', registration.transactionIdMasked],
                ['Registration Status', registration.registrationStatus],
                ['Payment Status', registration.paymentStatus],
              ]
                .filter(Boolean)
                .map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-4 border-b border-white/5 pb-2.5"
                  >
                    <span className="text-slate-400">{label}</span>
                    <span
                      className={`text-right font-semibold ${
                        label === 'Payment Status'
                          ? isVerified
                            ? 'text-emerald-400'
                            : 'text-storm-yellow'
                          : 'text-white'
                      }`}
                    >
                      {value}
                    </span>
                  </div>
                ))}

              <div className="mt-4 rounded-xl border border-electric-500/20 bg-navy-950/75 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-electric-300">
                  <Mail className="h-3.5 w-3.5" /> Email Notification Status
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-slate-300">
                  <div>
                    Organizer:{' '}
                    <strong className="text-white">
                      {registration.emailNotifications?.organizer || 'Logged'}
                    </strong>
                  </div>
                  <div>
                    Team Leader:{' '}
                    <strong className="text-white">
                      {registration.emailNotifications?.leader || 'Logged'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Unique QR Pass */}
            <div className="flex flex-col items-center justify-between rounded-2xl border border-electric-400/30 bg-navy-950/90 p-5 text-center md:col-span-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-electric-300">
                  <ShieldCheck className="h-4 w-4" /> Unique Check-In Pass
                </div>
                {registration.qrCodeDataUrl && (
                  <img
                    src={registration.qrCodeDataUrl}
                    alt="Unique registration verification QR code"
                    className="mx-auto mt-4 h-48 w-48 rounded-xl bg-white p-2.5 shadow-neon-blue"
                  />
                )}
                <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                  Contains only your Registration ID and secure verification token — zero personal
                  data stored inside the QR code.
                </p>
              </div>

              {registration.verifyToken && (
                <Link
                  to={`/verify/${registration.verifyToken}`}
                  className="no-print mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-storm-yellow hover:text-white"
                >
                  Preview Verification Page <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>

          {!isVerified && (
            <div className="mx-6 mb-6 flex items-start gap-2.5 rounded-xl border border-storm-amber/35 bg-storm-orange/10 p-4 text-xs text-slate-200 sm:mx-8">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-storm-yellow" />
              <span>
                Your payment status is currently <strong>Pending Verification</strong>. Once the
                organizing team verifies your transaction ID and screenshot, your pass status will
                update to <strong>Verified</strong>.
              </span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="no-print flex flex-wrap items-center justify-center gap-3 border-t border-white/10 bg-navy-950/60 p-5">
            <button
              type="button"
              onClick={() =>
                downloadDataUrl(
                  registration.qrCodeDataUrl,
                  `${registration.registrationId}-QR.png`
                )
              }
              className="btn-primary !text-xs"
            >
              <Download className="h-4 w-4" /> Download QR
            </button>
            <button
              type="button"
              onClick={() => downloadReceiptHtml(registration)}
              className="btn-accent !text-xs"
            >
              <FileDown className="h-4 w-4" /> Download Receipt
            </button>
            <button type="button" onClick={() => window.print()} className="btn-ghost !text-xs">
              <Printer className="h-4 w-4" /> Print Receipt
            </button>
          </div>
        </div>

        <div className="no-print mt-6 text-center">
          <Link to="/" className="text-xs font-semibold uppercase tracking-widest text-slate-400 hover:text-electric-300">
            ← Return to {eventInfo.name} Home
          </Link>
        </div>
      </main>

      <Footer eventInfo={eventInfo} />
    </div>
  );
}
