import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BrainCircuit,
  Calendar,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  Globe2,
  IndianRupee,
  Layers,
  Link2,
  MapPin,
  Phone,
  Shield,
  Sparkles,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import heroStorm from '../assets/hero-storm.jpg';
import CountdownTimer from '../components/CountdownTimer.jsx';
import Footer from '../components/Footer.jsx';
import Navbar from '../components/Navbar.jsx';
import { DEFAULT_EVENT_INFO, DOMAIN_DETAILS } from '../lib/config.js';

const DOMAIN_ICONS = {
  'AI / ML': BrainCircuit,
  Cybersecurity: Shield,
  Blockchain: Link2,
  'Emerging Technologies': Cpu,
};

export default function HomePage({ eventInfo = DEFAULT_EVENT_INFO }) {
  const highlights = [
    { label: 'Team Size', value: '2 Members Max', sub: 'Solo or Duo (2nd Optional)', icon: Users, accent: 'text-electric-300' },
    { label: 'Registration Fee', value: `₹${eventInfo.feePerPerson} / Person`, sub: 'Solo ₹200 • Duo ₹400', icon: IndianRupee, accent: 'text-storm-yellow' },
    { label: 'Duration', value: `${eventInfo.durationHours} Hours`, sub: eventInfo.eventTiming, icon: Clock, accent: 'text-electric-300' },
    { label: 'Outsiders', value: 'Allowed', sub: 'Open to all colleges', icon: Globe2, accent: 'text-emerald-400' },
    { label: 'Prizes', value: 'Top 3', sub: 'Exciting Awards & Honors', icon: Trophy, accent: 'text-storm-amber' },
    { label: 'Domains', value: '4 Tracks', sub: 'Pick your specialty', icon: Layers, accent: 'text-electric-400' },
  ];

  const prizes = [
    {
      place: '2nd Prize',
      title: 'First Runner-Up',
      desc: 'Cash Award, DEVNOVATE Recognition & Winner Certificates',
      border: 'border-electric-400/35',
      glow: 'from-electric-500/20 to-transparent',
      badge: 'text-electric-300 bg-electric-500/15 border-electric-400/30',
      order: 'md:order-1 md:mt-6',
    },
    {
      place: '1st Prize',
      title: 'Grand Champion',
      desc: 'Top Cash Prize, Champion Trophy, Partner Spotlight & Excellence Certificates',
      border: 'border-storm-yellow/55 shadow-neon-orange',
      glow: 'from-storm-orange/25 to-transparent',
      badge: 'text-storm-yellow bg-storm-orange/20 border-storm-yellow/40',
      order: 'md:order-2',
    },
    {
      place: '3rd Prize',
      title: 'Second Runner-Up',
      desc: 'Cash Award, Special Merit Trophy & Winner Certificates',
      border: 'border-storm-amber/35',
      glow: 'from-storm-amber/15 to-transparent',
      badge: 'text-storm-amber bg-storm-amber/15 border-storm-amber/30',
      order: 'md:order-3 md:mt-6',
    },
  ];

  const benefits = [
    {
      title: 'National-Standard Exposure',
      desc: `Compete in a high-energy 6-hour sprint co-hosted with ${eventInfo.partner}.`,
      icon: Sparkles,
    },
    {
      title: 'Industry & Mentor Feedback',
      desc: 'Pitch prototypes directly to technical evaluators and sharpen your engineering craft.',
      icon: Zap,
    },
    {
      title: 'Verified Participation Certificates',
      desc: 'Official event credentials and QR-verified digital passes for every checked-in builder.',
      icon: Award,
    },
    {
      title: 'Cross-College Networking',
      desc: 'Outsiders are welcome — collaborate and compete alongside ambitious student innovators.',
      icon: Users,
    },
  ];

  return (
    <div className="min-h-screen">
      <Navbar />

      {/* HERO SECTION */}
      <section className="relative overflow-hidden border-b border-electric-500/25">
        <div className="absolute inset-0 -z-10">
          <img
            src={heroStorm}
            alt="MIC STORM 2027 futuristic lightning circuit background"
            className="h-full w-full object-cover object-center opacity-55 mix-blend-screen"
          />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_36%,rgba(0,180,255,0.2),rgba(4,9,28,0.82)_52%,#020513_100%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_35%_at_50%_28%,rgba(255,115,0,0.14),transparent_70%)]" />
          <div className="absolute inset-0 bg-gradient-to-t from-navy-950 via-transparent to-navy-950/55" />
        </div>

        <div className="mx-auto flex max-w-7xl flex-col items-center px-4 py-14 text-center sm:px-6 sm:py-20 lg:px-8 lg:py-24">
          {/* Centered Hexagonal Lightning Emblem */}
          <div className="relative mb-6 flex h-20 w-20 items-center justify-center sm:h-24 sm:w-24">
            <div className="absolute inset-0 rounded-full bg-electric-500/25 blur-2xl" />
            <svg
              viewBox="0 0 100 112"
              className="relative h-full w-full drop-shadow-[0_0_18px_rgba(0,170,255,0.55)]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="hexBorderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#29d8ff" />
                  <stop offset="55%" stopColor="#00aaff" />
                  <stop offset="100%" stopColor="#ff8800" />
                </linearGradient>
                <linearGradient id="boltFillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="60%" stopColor="#d9f5ff" />
                  <stop offset="100%" stopColor="#ffd199" />
                </linearGradient>
              </defs>
              <polygon
                points="50,4 94,29 94,83 50,108 6,83 6,29"
                fill="#061029"
                fillOpacity="0.92"
                stroke="url(#hexBorderGrad)"
                strokeWidth="5"
                strokeLinejoin="round"
              />
              <polygon
                points="55,24 30,61 48,61 44,88 70,50 52,50"
                fill="url(#boltFillGrad)"
              />
            </svg>
          </div>

          {/* Kicker */}
          <p className="inline-flex items-center gap-3 font-mono text-xs font-bold uppercase tracking-[0.36em] text-storm-amber sm:text-sm">
            <Zap className="h-3.5 w-3.5 fill-storm-orange text-storm-orange" />
            HACKATHON 2027
            <Zap className="h-3.5 w-3.5 fill-storm-orange text-storm-orange" />
          </p>

          {/* Main Centered Title */}
          <h1 className="mt-4 w-full text-center font-display text-4xl font-black leading-[1.06] tracking-[0.06em] sm:text-6xl lg:text-7xl xl:text-[5.25rem]">
            <span className="text-white drop-shadow-[0_0_24px_rgba(255,255,255,0.22)]">MIC</span>{' '}
            <span className="bg-gradient-to-r from-electric-300 via-electric-400 to-electric-600 bg-clip-text text-transparent drop-shadow-[0_0_28px_rgba(0,170,255,0.45)]">
              STORM
            </span>{' '}
            <span className="bg-gradient-to-r from-storm-orange via-storm-amber to-storm-yellow bg-clip-text text-transparent drop-shadow-[0_0_28px_rgba(255,136,0,0.45)]">
              2027
            </span>
          </h1>

          {/* Main & Secondary Taglines */}
          <p className="mt-5 font-display text-lg font-bold uppercase tracking-[0.22em] text-electric-300 sm:text-2xl">
            {eventInfo.mainTagline}
          </p>

          <p className="mt-2.5 font-mono text-xs font-semibold uppercase tracking-[0.32em] text-slate-300 sm:text-sm">
            {eventInfo.secondaryTagline}
          </p>

          {/* Event Details Pill Bar */}
          <div className="mt-9 inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 rounded-2xl border border-electric-400/20 bg-navy-900/75 px-6 py-3.5 text-xs text-slate-200 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.35)] sm:rounded-full sm:px-8 sm:text-sm">
            <span className="inline-flex items-center gap-2">
              <Calendar className="h-4 w-4 text-storm-amber" />
              <span className="text-slate-400">Event Date:</span>{' '}
              <strong className="text-white">{eventInfo.eventDateLabel}</strong>
            </span>
            <span className="inline-flex items-center gap-2">
              <Clock className="h-4 w-4 text-electric-400" />
              <strong className="text-white">{eventInfo.eventTiming}</strong>
            </span>
            <a
              href={eventInfo.venueMapUrl || DEFAULT_EVENT_INFO.venueMapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 transition-colors hover:text-electric-300"
            >
              <MapPin className="h-4 w-4 text-storm-orange" />
              <span className="text-slate-300 hover:text-electric-300 underline decoration-electric-400/40 underline-offset-4">
                Kanchikacherla, NTR District, AP
              </span>
            </a>
          </div>

          {/* Countdown Timer */}
          <div className="mt-10 flex w-full flex-col items-center">
            <div className="mb-4 inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.28em] text-electric-300 sm:text-xs">
              <Clock className="h-3.5 w-3.5 text-storm-amber" />
              REGISTRATION DEADLINE COUNTDOWN
            </div>
            <CountdownTimer deadlineIso={eventInfo.registrationDeadlineIso} />
            <p className="mt-5 text-xs text-slate-400 sm:text-sm">
              Deadline:{' '}
              <strong className="text-white">{eventInfo.registrationDeadlineLabel}</strong>
            </p>
          </div>

          {/* Primary CTAs */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Link to="/register" className="btn-accent !px-8 !py-3.5">
              Register Now <ArrowRight className="h-4 w-4" />
            </Link>
            <a href="#domains" className="btn-ghost !px-7 !py-3.5">
              Explore Domains
            </a>
          </div>
        </div>
      </section>

      {/* EVENT HIGHLIGHTS GRID */}
      <section id="highlights" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-electric-400">
              // Mission Briefing
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white sm:text-4xl">
              Event Highlights
            </h2>
          </div>
          <p className="max-w-md text-sm text-slate-400">
            Fast-paced, fair, and engineered for real prototypes. Choose to compete solo or bring a
            teammate — second member registration is completely optional.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="cyber-card-hover cyber-bracket p-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-electric-500/25 bg-navy-950/90">
                  <Icon className={`h-5 w-5 ${item.accent}`} />
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  {item.label}
                </div>
                <div className="mt-1 font-heading text-lg font-bold text-white">{item.value}</div>
                <div className="mt-1 text-xs text-slate-400">{item.sub}</div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="neon-divider mx-auto max-w-5xl" />

      {/* DOMAINS SECTION */}
      <section id="domains" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-storm-amber">
            // Choose Your Arena
          </p>
          <h2 className="mt-2 font-display text-3xl font-extrabold text-white sm:text-4xl">
            Four Flagship <span className="text-gradient-electric">Domains</span>
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-400 sm:text-base">
            Select one preferred innovation track during registration. Build a working solution
            within 6 high-intensity hours.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {DOMAIN_DETAILS.map((domain, idx) => {
            const Icon = DOMAIN_ICONS[domain.id] || Cpu;
            return (
              <div
                key={domain.id}
                className={`cyber-card-hover group flex flex-col justify-between border p-7 ${domain.glow}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-navy-950/90 shadow-neon-blue">
                      <Icon className="h-7 w-7 text-electric-300 transition-transform duration-300 group-hover:scale-110" />
                    </div>
                    <span className="font-mono text-xs font-bold text-slate-500">
                      0{idx + 1} / TRACK
                    </span>
                  </div>

                  <h3
                    className={`mt-5 bg-gradient-to-r bg-clip-text font-display text-2xl font-extrabold text-transparent ${domain.accent}`}
                  >
                    {domain.title}
                  </h3>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-slate-400">
                    {domain.short}
                  </p>
                  <p className="mt-4 text-sm leading-relaxed text-slate-300">
                    {domain.description}
                  </p>

                  <div className="mt-5 flex flex-wrap gap-2">
                    {domain.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-electric-500/20 bg-navy-950/80 px-2.5 py-1 font-mono text-[11px] text-electric-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-7 pt-4 border-t border-white/5">
                  <Link
                    to={`/register?domain=${encodeURIComponent(domain.id)}`}
                    className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-storm-yellow transition-colors hover:text-white"
                  >
                    Select {domain.title} & Register <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* PRIZES SECTION */}
      <section id="prizes" className="border-y border-electric-500/15 bg-navy-900/35 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-storm-yellow">
              // Rewards & Recognition
            </p>
            <h2 className="mt-2 font-display text-3xl font-extrabold text-white sm:text-4xl">
              Top 3 <span className="text-gradient-storm">Prizes</span>
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-slate-400">
              High-impact builds take the podium. The top three teams walk away with cash rewards,
              trophies, and official recognition from {eventInfo.college} &amp; {eventInfo.partner}.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3 md:items-start">
            {prizes.map((p) => (
              <div
                key={p.place}
                className={`cyber-card relative overflow-hidden border p-7 text-center ${p.border} ${p.order}`}
              >
                <div className={`pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b ${p.glow}`} />
                <div className="relative">
                  <span
                    className={`inline-flex rounded-full border px-3 py-1 font-mono text-xs font-bold uppercase tracking-widest ${p.badge}`}
                  >
                    {p.place}
                  </span>
                  <div className="mx-auto mt-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-navy-950/90">
                    <Trophy
                      className={`h-8 w-8 ${p.place === '1st Prize' ? 'text-storm-yellow' : 'text-electric-300'}`}
                    />
                  </div>
                  <h3 className="mt-5 font-display text-xl font-bold text-white">{p.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-300">{p.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BENEFITS SECTION */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-electric-400">
              // Why Join
            </p>
            <h2 className="mt-2 font-display text-3xl font-extrabold text-white sm:text-4xl">
              Built for Builders Who Ship
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
              Whether you are prototyping your first AI model or defending distributed systems, MIC
              STORM 2027 gives you a high-voltage arena to think boldly, build cleanly, and transform
              ideas into working demos.
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-slate-200">
              {[
                'Instant unique Registration ID & QR Pass on submission',
                'Transparent fee: ₹200 (1 member) or ₹400 (2 members)',
                'Server-verified registration & admin check-in',
                'Open to both MIC College & external college students',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <Link to="/register" className="btn-primary mt-8">
              Claim Your Slot <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {benefits.map((b) => {
              const Icon = b.icon;
              return (
                <div key={b.title} className="cyber-card-hover p-6">
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-electric-400/30 bg-electric-500/10">
                    <Icon className="h-5 w-5 text-electric-300" />
                  </div>
                  <h3 className="font-heading text-lg font-bold text-white">{b.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{b.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* VENUE & CONTACT SECTION */}
      <section id="venue" className="border-t border-electric-500/15 bg-navy-900/35 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="cyber-card cyber-bracket p-8">
              <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.22em] text-electric-400">
                <MapPin className="h-4 w-4 text-storm-orange" /> Venue Details
              </div>
              <h2 className="mt-3 font-display text-2xl font-bold text-white">
                {eventInfo.college}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">{eventInfo.venue}</p>
              <a
                href={eventInfo.venueMapUrl || DEFAULT_EVENT_INFO.venueMapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-ghost mt-4 !px-4 !py-2 !text-xs"
              >
                <MapPin className="h-4 w-4 text-storm-orange" /> Open Location in Google Maps{' '}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <div className="mt-6 grid grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl border border-electric-500/20 bg-navy-950/75 p-4">
                  <div className="text-slate-400">Event Date</div>
                  <div className="mt-1 font-heading text-sm font-bold text-storm-yellow">
                    {eventInfo.eventDateLabel}
                  </div>
                </div>
                <div className="rounded-xl border border-electric-500/20 bg-navy-950/75 p-4">
                  <div className="text-slate-400">Event Timing</div>
                  <div className="mt-1 font-heading text-sm font-bold text-white">
                    {eventInfo.eventTiming}
                  </div>
                </div>
                <div className="rounded-xl border border-electric-500/20 bg-navy-950/75 p-4">
                  <div className="text-slate-400">Duration</div>
                  <div className="mt-1 font-heading text-sm font-bold text-electric-300">
                    {eventInfo.durationHours} Hours Sprint
                  </div>
                </div>
                <div className="rounded-xl border border-electric-500/20 bg-navy-950/75 p-4">
                  <div className="text-slate-400">Registration Deadline</div>
                  <div className="mt-1 font-heading text-sm font-bold text-white">
                    {eventInfo.registrationDeadlineLabel}
                  </div>
                </div>
              </div>
            </div>

            <div id="contact" className="cyber-card cyber-bracket p-8">
              <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.22em] text-storm-amber">
                <Phone className="h-4 w-4 text-electric-400" /> Student Coordinators
              </div>
              <h2 className="mt-3 font-display text-2xl font-bold text-white">
                Questions? Reach Out
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Contact our official student coordinators for registration queries, payment
                confirmations, or campus directions.
              </p>

              <div className="mt-6 space-y-4">
                {(eventInfo.coordinators || DEFAULT_EVENT_INFO.coordinators).map((coord) => (
                  <a
                    key={coord.phone}
                    href={`tel:${coord.phone}`}
                    className="flex items-center justify-between rounded-xl border border-electric-500/25 bg-navy-950/80 p-4 transition-all hover:border-storm-yellow/55 hover:bg-navy-850"
                  >
                    <div>
                      <div className="font-heading text-base font-bold text-white">{coord.name}</div>
                      <div className="text-xs text-slate-400">Student Coordinator</div>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-sm font-bold text-electric-300">
                      <Phone className="h-4 w-4 text-storm-yellow" />
                      {coord.phone}
                    </div>
                  </a>
                ))}
              </div>

              <div className="mt-7 rounded-xl border border-storm-orange/30 bg-storm-orange/10 p-4 text-xs text-slate-200">
                Ready to build? Registration takes under 3 minutes.
                <Link
                  to="/register"
                  className="ml-2 font-bold text-storm-yellow underline underline-offset-4 hover:text-white"
                >
                  Open Registration Form →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer eventInfo={eventInfo} />
    </div>
  );
}
