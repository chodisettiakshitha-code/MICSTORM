import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import jsQR from 'jsqr';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  LogOut,
  Mail,
  QrCode,
  RefreshCw,
  Save,
  ScanLine,
  Search,
  Send,
  Settings as SettingsIcon,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import LogoMark from '../components/LogoMark.jsx';
import { api, setAdminToken } from '../lib/api.js';
import { DEFAULT_EVENT_INFO } from '../lib/config.js';
import { downloadDataUrl, downloadReceiptHtml } from '../lib/receipt.js';

const TABS = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'registrations', label: 'Registrations', icon: Users },
  { id: 'checkin', label: 'QR & Check-In', icon: ScanLine },
  { id: 'emails', label: 'Email Logs', icon: Mail },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

export default function AdminDashboardPage({ admin, eventInfo = DEFAULT_EVENT_INFO }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState(null);

  const [stats, setStats] = useState(null);
  const [registrations, setRegistrations] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [filters, setFilters] = useState({
    search: '',
    domain: '',
    paymentStatus: '',
    collegeCategory: '',
    page: 1,
  });
  const [loadingList, setLoadingList] = useState(false);

  // Detail modal
  const [detailModal, setDetailModal] = useState(null);
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Check-in scanner
  const [checkInInput, setCheckInInput] = useState('');
  const [checkInResult, setCheckInResult] = useState(null);
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  // Settings & Email logs
  const [settings, setSettings] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [emailLogs, setEmailLogs] = useState([]);

  const showToast = useCallback((type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }, []);

  const loadStats = useCallback(async () => {
    try {
      const res = await api.getStats();
      setStats(res.stats);
    } catch (err) {
      showToast('error', err.message);
    }
  }, [showToast]);

  const loadRegistrations = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.getRegistrations({ ...filters, limit: 20 });
      setRegistrations(res.items || []);
      setPagination(res.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoadingList(false);
    }
  }, [filters, showToast]);

  const loadSettings = useCallback(async () => {
    try {
      const res = await api.getSettings();
      setSettings(res.settings);
    } catch (err) {
      showToast('error', err.message);
    }
  }, [showToast]);

  const loadEmailLogs = useCallback(async () => {
    try {
      const res = await api.getEmailLogs();
      setEmailLogs(res.logs || []);
    } catch (err) {
      showToast('error', err.message);
    }
  }, [showToast]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    if (tab === 'registrations') loadRegistrations();
    if (tab === 'settings' && !settings) loadSettings();
    if (tab === 'emails') loadEmailLogs();
  }, [tab, loadRegistrations, loadSettings, loadEmailLogs, settings]);

  // Clean up camera when leaving check-in tab
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (tab !== 'checkin') stopCamera();
    return stopCamera;
  }, [tab, stopCamera]);

  const handleLogout = async () => {
    try {
      await api.adminLogout();
    } catch {
      // ignore
    }
    setAdminToken('');
    navigate('/admin/login', { replace: true });
  };

  const openDetail = async (regId) => {
    try {
      setScreenshotUrl('');
      setRejectReason('');
      const res = await api.getRegistrationDetail(regId);
      setDetailModal(res);

      // Load screenshot securely if stored in backend database
      const shot = res.payment?.screenshot;
      if (
        ['database', 'sqlite', 'postgres'].includes(shot?.storageProvider) &&
        shot.screenshotDocId
      ) {
        const blob = await api.fetchScreenshotBlob(shot.screenshotDocId);
        setScreenshotUrl(URL.createObjectURL(blob));
      } else if (shot?.url && /^https?:\/\//.test(shot.url)) {
        setScreenshotUrl(shot.url);
      }
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const closeDetail = () => {
    if (screenshotUrl && screenshotUrl.startsWith('blob:')) {
      URL.revokeObjectURL(screenshotUrl);
    }
    setScreenshotUrl('');
    setDetailModal(null);
  };

  const handlePaymentAction = async (status) => {
    if (!detailModal?.registration) return;
    setActionBusy(true);
    try {
      const res = await api.updatePaymentStatus(detailModal.registration._id, {
        status,
        rejectionReason: status === 'Rejected' ? rejectReason : '',
        notifyLeader: true,
      });
      showToast('success', res.message);
      await openDetail(detailModal.registration._id);
      loadRegistrations();
      loadStats();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleResendEmail = async (regId) => {
    setActionBusy(true);
    try {
      const res = await api.resendEmail(regId);
      showToast(
        'success',
        `Emails processed — Organizer: ${res.result.organizer}, Leader: ${res.result.leader}`
      );
      if (detailModal?.registration?._id === regId) {
        await openDetail(regId);
      }
      loadEmailLogs();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckIn = async (identifierOverride, method = 'manual_admin') => {
    const target = (identifierOverride || checkInInput).trim();
    if (!target) return;
    setCheckInBusy(true);
    setCheckInResult(null);
    try {
      const res = await api.checkInAttendance({ identifier: target, method });
      setCheckInResult({ ok: true, ...res });
      setCheckInInput('');
      loadStats();
    } catch (err) {
      setCheckInResult({
        ok: false,
        code: err.code,
        message: err.message,
        registration: err.data?.registration || null,
        attendance: err.data?.attendance || null,
      });
    } finally {
      setCheckInBusy(false);
    }
  };

  const handleQrImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (decoded?.data) {
        setCheckInInput(decoded.data);
        handleCheckIn(decoded.data, 'qr_scan');
      } else {
        setCheckInResult({
          ok: false,
          message: 'Could not detect a valid QR code in the uploaded image.',
        });
      }
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const scanFrame = () => {
        if (!streamRef.current || !videoRef.current) return;
        const video = videoRef.current;
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height);
          if (decoded?.data) {
            stopCamera();
            setCheckInInput(decoded.data);
            handleCheckIn(decoded.data, 'qr_scan');
            return;
          }
        }
        requestAnimationFrame(scanFrame);
      };
      requestAnimationFrame(scanFrame);
    } catch {
      showToast('error', 'Camera access denied or unavailable. Use QR image upload or manual input.');
    }
  };

  const handleQrFileToSettings = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showToast('error', 'Official Payment QR must be a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 1024 * 1024) {
      showToast('error', 'Payment QR image must be under 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSettings((prev) => ({ ...prev, paymentQrDataUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await api.updateSettings({
        upiId: settings.upiId || '',
        upiPayeeName: settings.upiPayeeName || '',
        upiInstructions: settings.upiInstructions || '',
        paymentQrDataUrl: settings.paymentQrDataUrl || '',
        registrationDeadlineIso: settings.registrationDeadlineIso || '',
        registrationDeadlineLabel: settings.registrationDeadlineLabel || '',
        eventDateLabel: settings.eventDateLabel || '',
        eventTiming: settings.eventTiming || '',
        venue: settings.venue || '',
        organizerNotificationEmail: settings.organizerNotificationEmail || '',
        registrationsOpen: settings.registrationsOpen !== false,
        paymentProvider: settings.paymentProvider || 'manual_upi',
      });
      setSettings(res.settings);
      showToast('success', 'Settings saved and updated live.');
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const badgeClass = (status) => {
    if (status === 'Verified' || status === 'Confirmed' || status === 'Sent')
      return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300';
    if (status === 'Rejected' || status === 'Failed')
      return 'border-red-400/35 bg-red-500/15 text-red-300';
    return 'border-storm-yellow/35 bg-storm-orange/15 text-storm-yellow';
  };

  return (
    <div className="min-h-screen bg-navy-950">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-electric-500/20 bg-navy-950/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <LogoMark compact />
            <div>
              <div className="font-display text-sm font-bold text-white">
                ADMIN COMMAND CENTER
              </div>
              <div className="text-[11px] text-slate-400">
                {admin?.name} • <span className="text-electric-300">{admin?.role}</span>
              </div>
            </div>
          </div>

          <button type="button" onClick={handleLogout} className="btn-ghost !px-4 !py-2 !text-xs">
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed right-4 top-20 z-50 max-w-sm rounded-xl border border-white/15 bg-navy-900 px-4 py-3 text-xs font-semibold shadow-2xl">
          <div className={`flex items-center gap-2 ${toast.type === 'error' ? 'text-red-300' : 'text-emerald-300'}`}>
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Tab Nav */}
        <div className="mb-8 flex flex-wrap gap-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-all ${
                  active
                    ? 'border-electric-400 bg-electric-500/20 text-white shadow-neon-blue'
                    : 'border-white/10 bg-navy-900/70 text-slate-400 hover:border-electric-500/35 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" /> {t.label}
              </button>
            );
          })}
        </div>

        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="font-display text-2xl font-bold text-white">Event Analytics</h1>
              <button type="button" onClick={loadStats} className="btn-ghost !px-4 !py-2 !text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>

            {!stats ? (
              <div className="cyber-card flex items-center justify-center py-16 text-electric-300">
                <Loader2 className="h-6 w-6 animate-spin mr-2" /> Loading statistics…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  {[
                    { label: 'Total Registrations', value: stats.totalRegistrations, color: 'text-white' },
                    { label: 'Total Participants', value: stats.totalParticipants, color: 'text-electric-300' },
                    { label: 'Single Member Teams', value: stats.singleMemberTeams, color: 'text-slate-200' },
                    { label: 'Two Member Teams', value: stats.twoMemberTeams, color: 'text-storm-yellow' },
                    { label: 'Pending Payments', value: stats.pendingPayments, color: 'text-storm-amber' },
                    { label: 'Verified Payments', value: stats.verifiedPayments, color: 'text-emerald-400' },
                    { label: 'Rejected Payments', value: stats.rejectedPayments, color: 'text-red-400' },
                    { label: 'Checked-In Teams', value: stats.checkedInTeams, color: 'text-electric-300' },
                  ].map((card) => (
                    <div key={card.label} className="cyber-card p-5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        {card.label}
                      </div>
                      <div className={`mt-2 font-display text-3xl font-extrabold ${card.color}`}>
                        {card.value}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="cyber-card p-6">
                    <h2 className="font-heading text-base font-bold text-white">
                      Domain-wise Registrations
                    </h2>
                    <div className="mt-5 space-y-4">
                      {stats.domains.map((d) => {
                        const pct =
                          stats.totalRegistrations > 0
                            ? Math.round((d.count / stats.totalRegistrations) * 100)
                            : 0;
                        return (
                          <div key={d.domain}>
                            <div className="flex justify-between text-xs mb-1.5">
                              <span className="font-semibold text-slate-200">{d.domain}</span>
                              <span className="font-mono text-electric-300">
                                {d.count} teams ({d.participants} participants)
                              </span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-navy-950">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-electric-500 to-storm-amber transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="cyber-card p-6 space-y-4">
                    <h2 className="font-heading text-base font-bold text-white">
                      Revenue &amp; Email Delivery Summary
                    </h2>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="rounded-xl border border-white/10 bg-navy-950/75 p-4">
                        <div className="text-xs text-slate-400">Expected Fee Total</div>
                        <div className="mt-1 font-display text-2xl font-bold text-white">
                          ₹{stats.expectedRevenue}
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/25 p-4">
                        <div className="text-xs text-emerald-300">Verified Revenue</div>
                        <div className="mt-1 font-display text-2xl font-bold text-emerald-400">
                          ₹{stats.verifiedRevenue}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-center text-xs">
                      {[
                        ['Sent', stats.emailSummary.Sent, 'text-emerald-300'],
                        ['Failed', stats.emailSummary.Failed, 'text-red-300'],
                        ['Skipped', stats.emailSummary.Skipped, 'text-storm-amber'],
                        ['Pending', stats.emailSummary.Pending, 'text-slate-300'],
                      ].map(([lbl, val, cls]) => (
                        <div key={lbl} className="rounded-lg border border-white/10 bg-navy-950/70 p-2.5">
                          <div className="text-[10px] uppercase text-slate-400">{lbl}</div>
                          <div className={`mt-1 font-mono text-base font-bold ${cls}`}>{val}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* REGISTRATIONS TAB */}
        {tab === 'registrations' && (
          <div className="space-y-5">
            <div className="cyber-card p-5">
              <div className="grid gap-3 md:grid-cols-12">
                <div className="relative md:col-span-4">
                  <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
                  <input
                    className="cyber-input !pl-9"
                    placeholder="Search ID, team, email, UTR…"
                    value={filters.search}
                    onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value, page: 1 }))}
                  />
                </div>
                <select
                  className="cyber-input md:col-span-2"
                  value={filters.domain}
                  onChange={(e) => setFilters((p) => ({ ...p, domain: e.target.value, page: 1 }))}
                >
                  <option value="" className="bg-navy-950">All Domains</option>
                  {eventInfo.domains.map((d) => (
                    <option key={d} value={d} className="bg-navy-950">{d}</option>
                  ))}
                </select>
                <select
                  className="cyber-input md:col-span-2"
                  value={filters.paymentStatus}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, paymentStatus: e.target.value, page: 1 }))
                  }
                >
                  <option value="" className="bg-navy-950">All Payments</option>
                  <option value="Pending Verification" className="bg-navy-950">Pending Verification</option>
                  <option value="Verified" className="bg-navy-950">Verified</option>
                  <option value="Rejected" className="bg-navy-950">Rejected</option>
                </select>
                <select
                  className="cyber-input md:col-span-2"
                  value={filters.collegeCategory}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, collegeCategory: e.target.value, page: 1 }))
                  }
                >
                  <option value="" className="bg-navy-950">All Colleges</option>
                  <option value="MIC College" className="bg-navy-950">MIC College</option>
                  <option value="Other College" className="bg-navy-950">Other College</option>
                </select>
                <div className="flex gap-2 md:col-span-2">
                  <button
                    type="button"
                    onClick={() => api.downloadExport('csv', filters).catch((e) => showToast('error', e.message))}
                    className="btn-ghost flex-1 !px-2 !py-2 !text-[11px]"
                    title="Export CSV"
                  >
                    <Download className="h-3.5 w-3.5" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => api.downloadExport('excel', filters).catch((e) => showToast('error', e.message))}
                    className="btn-primary flex-1 !px-2 !py-2 !text-[11px]"
                    title="Export Excel"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> XLSX
                  </button>
                </div>
              </div>
            </div>

            <div className="cyber-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-xs">
                  <thead className="border-b border-white/10 bg-navy-950/90 text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3.5">Reg ID</th>
                      <th className="px-4 py-3.5">Team / Leader</th>
                      <th className="px-4 py-3.5">Domain</th>
                      <th className="px-4 py-3.5">Size / Fee</th>
                      <th className="px-4 py-3.5">Txn ID</th>
                      <th className="px-4 py-3.5">Payment</th>
                      <th className="px-4 py-3.5">Email</th>
                      <th className="px-4 py-3.5">Check-In</th>
                      <th className="px-4 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {loadingList ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-12 text-center text-electric-300">
                          <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                        </td>
                      </tr>
                    ) : registrations.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-12 text-center text-slate-400">
                          No registrations match your current filters.
                        </td>
                      </tr>
                    ) : (
                      registrations.map((r) => (
                        <tr key={r._id} className="hover:bg-navy-850/60">
                          <td className="px-4 py-3 font-mono font-bold text-storm-yellow">
                            {r.registrationId}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-white">{r.teamName}</div>
                            <div className="text-[11px] text-slate-400">
                              {r.teamLeader?.fullName} • {r.teamLeader?.email}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-electric-300">{r.domain}</td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-white">{r.participantCount}</span>{' '}
                            <span className="text-slate-400">/ ₹{r.registrationFee}</span>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                            {r.transactionId}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badgeClass(r.paymentStatus)}`}>
                              {r.paymentStatus}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(r.emailDeliveryStatus?.organizer?.status)}`}>
                              {r.emailDeliveryStatus?.organizer?.status || 'Pending'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {r.attendance ? (
                              <span className="text-emerald-400 font-semibold">Checked In</span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openDetail(r._id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-electric-400/35 bg-electric-500/10 px-2.5 py-1.5 font-semibold text-electric-300 hover:bg-electric-500/20"
                            >
                              <Eye className="h-3.5 w-3.5" /> View
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-white/10 px-4 py-3 text-xs text-slate-400">
                <span>
                  Total: <strong className="text-white">{pagination.total}</strong> registrations
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={filters.page <= 1}
                    onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
                    className="rounded-lg border border-white/10 px-3 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span>
                    Page {pagination.page} / {pagination.pages}
                  </span>
                  <button
                    type="button"
                    disabled={filters.page >= pagination.pages}
                    onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
                    className="rounded-lg border border-white/10 px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* QR & CHECK-IN TAB */}
        {tab === 'checkin' && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="cyber-card p-6 space-y-5">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  QR Verification &amp; Attendance
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Scan a participant pass using camera, upload a QR image, or enter a Registration
                  ID manually. Duplicate check-ins are blocked automatically.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCheckIn(checkInInput, 'manual_admin');
                }}
                className="flex gap-2"
              >
                <input
                  className="cyber-input font-mono"
                  placeholder="MS27-1001-XXXX or verification URL/token"
                  value={checkInInput}
                  onChange={(e) => setCheckInInput(e.target.value)}
                />
                <button type="submit" disabled={checkInBusy} className="btn-accent shrink-0">
                  {checkInBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check In'}
                </button>
              </form>

              <div className="flex flex-wrap gap-3">
                {!cameraActive ? (
                  <button type="button" onClick={startCamera} className="btn-primary !text-xs">
                    <ScanLine className="h-4 w-4" /> Start Camera Scanner
                  </button>
                ) : (
                  <button type="button" onClick={stopCamera} className="btn-ghost !text-xs">
                    Stop Camera
                  </button>
                )}

                <label className="btn-ghost !text-xs cursor-pointer">
                  <Upload className="h-4 w-4" /> Scan QR Image
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleQrImageUpload}
                  />
                </label>
              </div>

              {cameraActive && (
                <div className="overflow-hidden rounded-xl border border-electric-400/40 bg-black">
                  <video ref={videoRef} className="w-full max-h-72 object-cover" playsInline muted />
                </div>
              )}
            </div>

            <div className="cyber-card p-6">
              <h3 className="font-heading text-base font-bold text-white">Check-In Status</h3>
              {!checkInResult ? (
                <div className="mt-8 text-center text-sm text-slate-500">
                  <QrCode className="mx-auto h-12 w-12 opacity-40" />
                  <p className="mt-3">Scan or enter a participant pass to verify attendance.</p>
                </div>
              ) : (
                <div
                  className={`mt-4 rounded-xl border p-5 ${
                    checkInResult.ok
                      ? 'border-emerald-400/40 bg-emerald-950/30'
                      : 'border-red-400/40 bg-red-950/30'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {checkInResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-red-400" />
                    )}
                    <div>
                      <div className="font-heading text-base font-bold text-white">
                        {checkInResult.ok ? 'Check-In Approved' : 'Check-In Blocked'}
                      </div>
                      <p className="mt-1 text-xs text-slate-200">{checkInResult.message}</p>
                    </div>
                  </div>
                  {checkInResult.registration && (
                    <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3 text-xs text-slate-200">
                      <div>ID: <strong className="font-mono text-storm-yellow">{checkInResult.registration.registrationId}</strong></div>
                      <div>Team: <strong>{checkInResult.registration.teamName}</strong></div>
                      <div>Domain: <strong>{checkInResult.registration.domain}</strong></div>
                      <div>Leader: <strong>{checkInResult.registration.teamLeaderName}</strong></div>
                      {checkInResult.registration.secondMemberName && (
                        <div>2nd Member: <strong>{checkInResult.registration.secondMemberName}</strong></div>
                      )}
                      <div>Payment: <strong>{checkInResult.registration.paymentStatus}</strong></div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* EMAIL LOGS TAB */}
        {tab === 'emails' && (
          <div className="cyber-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 p-5">
              <h2 className="font-display text-lg font-bold text-white">Email Delivery Audit Log</h2>
              <button type="button" onClick={loadEmailLogs} className="btn-ghost !px-3 !py-1.5 !text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-white/10 bg-navy-950/80 text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Reg ID</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Attempts</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {emailLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                        No email logs yet.
                      </td>
                    </tr>
                  ) : (
                    emailLogs.map((log) => (
                      <tr key={log._id}>
                        <td className="px-4 py-3 font-mono text-storm-yellow">{log.registrationId}</td>
                        <td className="px-4 py-3 capitalize text-slate-300">{log.recipientType}</td>
                        <td className="px-4 py-3 text-slate-200">{log.to}</td>
                        <td className="px-4 py-3 uppercase text-slate-400">{log.provider}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(log.status)}`}>
                            {log.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-300">{log.attempts}</td>
                        <td className="px-4 py-3 text-[11px] text-slate-400 max-w-xs truncate">
                          {log.lastError || (log.sentAt ? new Date(log.sentAt).toLocaleString('en-IN') : '—')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SETTINGS TAB */}
        {tab === 'settings' && (
          <div className="cyber-card p-6 sm:p-8">
            <h2 className="font-display text-xl font-bold text-white">
              Event, Payment &amp; Email Configuration
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Configure your official UPI ID, payment QR code, deadlines, and notification target.
              Changes go live immediately across the registration site.
            </p>

            {!settings ? (
              <div className="py-12 text-center text-electric-300">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" />
              </div>
            ) : (
              <form onSubmit={handleSaveSettings} className="mt-6 grid gap-5 md:grid-cols-2">
                <div>
                  <label className="cyber-label">Official UPI ID</label>
                  <input
                    className="cyber-input font-mono"
                    placeholder="yourcollege@upi"
                    value={settings.upiId || ''}
                    onChange={(e) => setSettings((p) => ({ ...p, upiId: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="cyber-label">UPI Payee Name</label>
                  <input
                    className="cyber-input"
                    value={settings.upiPayeeName || ''}
                    onChange={(e) => setSettings((p) => ({ ...p, upiPayeeName: e.target.value }))}
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="cyber-label">UPI Payment Instructions</label>
                  <textarea
                    rows={3}
                    className="cyber-input"
                    value={settings.upiInstructions || ''}
                    onChange={(e) => setSettings((p) => ({ ...p, upiInstructions: e.target.value }))}
                  />
                </div>

                <div className="md:col-span-2 rounded-xl border border-electric-500/25 bg-navy-950/70 p-4">
                  <label className="cyber-label">Official Payment QR Code Image</label>
                  <div className="flex flex-wrap items-center gap-4 mt-2">
                    {settings.paymentQrDataUrl ? (
                      <img
                        src={settings.paymentQrDataUrl}
                        alt="Configured Payment QR"
                        className="h-28 w-28 rounded-lg bg-white p-1.5 object-contain"
                      />
                    ) : (
                      <div className="flex h-28 w-28 items-center justify-center rounded-lg border border-dashed border-slate-600 text-[10px] text-slate-400">
                        No QR Uploaded
                      </div>
                    )}
                    <div className="space-y-2">
                      <label className="btn-ghost !text-xs cursor-pointer">
                        <Upload className="h-3.5 w-3.5" /> Upload QR Image (PNG/JPG/WebP)
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={handleQrFileToSettings}
                        />
                      </label>
                      {settings.paymentQrDataUrl && (
                        <button
                          type="button"
                          onClick={() => setSettings((p) => ({ ...p, paymentQrDataUrl: '' }))}
                          className="block text-xs text-red-400 hover:underline"
                        >
                          Remove QR Image
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="cyber-label">Registration Deadline (Label)</label>
                  <input
                    className="cyber-input"
                    value={settings.registrationDeadlineLabel || ''}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, registrationDeadlineLabel: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="cyber-label">Registration Deadline (ISO Timestamp)</label>
                  <input
                    className="cyber-input font-mono"
                    value={settings.registrationDeadlineIso || ''}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, registrationDeadlineIso: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="cyber-label">Event Date Label</label>
                  <input
                    className="cyber-input"
                    value={settings.eventDateLabel || ''}
                    onChange={(e) => setSettings((p) => ({ ...p, eventDateLabel: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="cyber-label">Event Timing</label>
                  <input
                    className="cyber-input"
                    value={settings.eventTiming || ''}
                    onChange={(e) => setSettings((p) => ({ ...p, eventTiming: e.target.value }))}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="cyber-label">Venue Address</label>
                  <input
                    className="cyber-input"
                    value={settings.venue || ''}
                    onChange={(e) => setSettings((p) => ({ ...p, venue: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="cyber-label">Organizer Notification Email</label>
                  <input
                    type="email"
                    className="cyber-input"
                    value={settings.organizerNotificationEmail || ''}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, organizerNotificationEmail: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="cyber-label">Payment Verification Provider</label>
                  <select
                    className="cyber-input"
                    value={settings.paymentProvider || 'manual_upi'}
                    onChange={(e) => setSettings((p) => ({ ...p, paymentProvider: e.target.value }))}
                  >
                    <option value="manual_upi" className="bg-navy-950">Manual UPI (Admin Verification)</option>
                    <option value="razorpay" className="bg-navy-950">Razorpay API</option>
                    <option value="cashfree" className="bg-navy-950">Cashfree API</option>
                  </select>
                </div>

                <div className="md:col-span-2 flex items-center gap-3">
                  <input
                    id="reg-open-toggle"
                    type="checkbox"
                    checked={settings.registrationsOpen !== false}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, registrationsOpen: e.target.checked }))
                    }
                    className="h-4 w-4 accent-electric-500"
                  />
                  <label htmlFor="reg-open-toggle" className="text-sm font-semibold text-white">
                    Accepting New Registrations
                  </label>
                </div>

                <div className="md:col-span-2 pt-2">
                  <button type="submit" disabled={savingSettings} className="btn-accent">
                    {savingSettings ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4" /> Save Configuration
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </main>

      {/* REGISTRATION DETAIL MODAL */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="cyber-card max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <div className="font-mono text-sm font-bold text-storm-yellow">
                  {detailModal.registration.registrationId}
                </div>
                <h2 className="font-display text-2xl font-bold text-white">
                  {detailModal.registration.teamName}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-navy-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-6 grid gap-6 md:grid-cols-12">
              <div className="space-y-4 text-xs md:col-span-7">
                <div className="rounded-xl border border-white/10 bg-navy-950/75 p-4 space-y-2">
                  <div className="font-bold uppercase tracking-wider text-electric-300">Team Info</div>
                  <div>College: <strong className="text-white">{detailModal.registration.collegeName}</strong> ({detailModal.registration.collegeCategory})</div>
                  <div>Dept / Year: <strong className="text-white">{detailModal.registration.department} • {detailModal.registration.yearOfStudy}</strong></div>
                  <div>Domain: <strong className="text-storm-yellow">{detailModal.registration.domain}</strong></div>
                  <div>Participants: <strong className="text-white">{detailModal.registration.participantCount}</strong> • Fee: <strong className="text-storm-yellow">₹{detailModal.registration.registrationFee}</strong></div>
                </div>

                <div className="rounded-xl border border-white/10 bg-navy-950/75 p-4 space-y-1.5">
                  <div className="font-bold uppercase tracking-wider text-electric-300">Team Leader</div>
                  <div>Name: <strong className="text-white">{detailModal.registration.teamLeader.fullName}</strong></div>
                  <div>Email: <strong className="text-white">{detailModal.registration.teamLeader.email}</strong></div>
                  <div>Mobile: <strong className="text-white">{detailModal.registration.teamLeader.mobile}</strong></div>
                  <div>College ID: <strong className="text-slate-300">{detailModal.registration.teamLeader.collegeId || '—'}</strong></div>
                </div>

                {detailModal.registration.hasSecondMember && detailModal.registration.secondMember && (
                  <div className="rounded-xl border border-white/10 bg-navy-950/75 p-4 space-y-1.5">
                    <div className="font-bold uppercase tracking-wider text-storm-amber">Second Member</div>
                    <div>Name: <strong className="text-white">{detailModal.registration.secondMember.fullName}</strong></div>
                    <div>Email: <strong className="text-white">{detailModal.registration.secondMember.email}</strong></div>
                    <div>Mobile: <strong className="text-white">{detailModal.registration.secondMember.mobile}</strong></div>
                    <div>College ID: <strong className="text-slate-300">{detailModal.registration.secondMember.collegeId || '—'}</strong></div>
                  </div>
                )}

                <div className="rounded-xl border border-electric-500/25 bg-navy-950/80 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase tracking-wider text-electric-300">Payment Verification</span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badgeClass(detailModal.registration.paymentStatus)}`}>
                      {detailModal.registration.paymentStatus}
                    </span>
                  </div>
                  <div>Transaction ID: <strong className="font-mono text-white">{detailModal.registration.transactionId}</strong></div>
                  {detailModal.payment?.providerResponseSummary && (
                    <div className="text-slate-400">{detailModal.payment.providerResponseSummary}</div>
                  )}

                  <input
                    className="cyber-input !py-2 !text-xs"
                    placeholder="Optional rejection reason (sent to leader if rejected)"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handlePaymentAction('Verified')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 font-bold text-navy-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Verify Payment
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handlePaymentAction('Rejected')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-2 font-bold text-white hover:bg-red-400 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject Payment
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleResendEmail(detailModal.registration._id)}
                      className="btn-ghost !px-3 !py-2 !text-xs"
                    >
                      <Send className="h-3.5 w-3.5" /> Resend Emails
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-4 md:col-span-5">
                <div className="rounded-xl border border-white/10 bg-navy-950/75 p-4 text-center">
                  <div className="text-xs font-bold uppercase tracking-wider text-electric-300 mb-3">
                    Payment Screenshot
                  </div>
                  {screenshotUrl ? (
                    <a href={screenshotUrl} target="_blank" rel="noreferrer">
                      <img
                        src={screenshotUrl}
                        alt="Payment proof"
                        className="mx-auto max-h-56 rounded-lg border border-white/10 object-contain"
                      />
                    </a>
                  ) : (
                    <p className="py-6 text-xs text-slate-500">No screenshot preview available.</p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-navy-950/75 p-4 text-center">
                  <div className="text-xs font-bold uppercase tracking-wider text-electric-300 mb-2">
                    Unique QR Pass
                  </div>
                  {detailModal.registration.qrCodeDataUrl && (
                    <img
                      src={detailModal.registration.qrCodeDataUrl}
                      alt="Registration QR"
                      className="mx-auto h-40 w-40 rounded-lg bg-white p-2"
                    />
                  )}
                  <div className="mt-3 flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadDataUrl(
                          detailModal.registration.qrCodeDataUrl,
                          `${detailModal.registration.registrationId}-QR.png`
                        )
                      }
                      className="btn-ghost !px-3 !py-1.5 !text-[11px]"
                    >
                      <Download className="h-3.5 w-3.5" /> QR
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadReceiptHtml(detailModal.registration)}
                      className="btn-primary !px-3 !py-1.5 !text-[11px]"
                    >
                      <Download className="h-3.5 w-3.5" /> Receipt
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
