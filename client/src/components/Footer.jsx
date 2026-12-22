import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Phone, Clock, ShieldCheck } from 'lucide-react';
import LogoMark from './LogoMark.jsx';
import { DEFAULT_EVENT_INFO } from '../lib/config.js';

export default function Footer({ eventInfo = DEFAULT_EVENT_INFO }) {
  return (
    <footer className="no-print border-t border-electric-500/15 bg-navy-950/90">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            <LogoMark />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
              {eventInfo.college} in association with{' '}
              <span className="font-semibold text-electric-300">{eventInfo.partner}</span> presents{' '}
              <span className="font-semibold text-white">{eventInfo.name}</span>.{' '}
              {eventInfo.secondaryTagline}.
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-electric-500/25 bg-navy-900 px-3 py-1 text-xs font-semibold text-electric-300">
              <Clock className="h-3.5 w-3.5 text-storm-yellow" /> {eventInfo.eventTiming} •{' '}
              {eventInfo.durationHours} Hours
            </div>
          </div>

          <div>
            <h3 className="font-heading text-xs font-bold uppercase tracking-widest text-electric-300">
              Venue & Coordinators
            </h3>
            <a
              href={eventInfo.venueMapUrl || DEFAULT_EVENT_INFO.venueMapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 flex items-start gap-2 text-sm text-slate-300 transition-colors hover:text-electric-300"
            >
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-storm-orange" />
              <span>{eventInfo.venue}</span>
            </a>
            <div className="mt-4 space-y-2 text-sm text-slate-300">
              {(eventInfo.coordinators || DEFAULT_EVENT_INFO.coordinators).map((c) => (
                <a
                  key={c.phone}
                  href={`tel:${c.phone}`}
                  className="flex items-center gap-2 transition-colors hover:text-storm-yellow"
                >
                  <Phone className="h-4 w-4 text-electric-400" />
                  <span className="font-medium">{c.name}</span>
                  <span className="font-mono text-slate-400">– {c.phone}</span>
                </a>
              ))}
            </div>
          </div>

          <div>
            <h3 className="font-heading text-xs font-bold uppercase tracking-widest text-electric-300">
              Quick Links
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-300">
              <li>
                <Link to="/register" className="hover:text-electric-300">
                  Team & Solo Registration
                </Link>
              </li>
              <li>
                <a href="/#domains" className="hover:text-electric-300">
                  Hackathon Domains (4)
                </a>
              </li>
              <li>
                <a href="/#prizes" className="hover:text-electric-300">
                  Prizes & Participant Benefits
                </a>
              </li>
              <li>
                <Link
                  to="/admin/login"
                  className="inline-flex items-center gap-1.5 text-slate-400 hover:text-storm-amber"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Organizer Portal
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="neon-divider my-8" />
        <div className="flex flex-col items-center justify-between gap-3 text-xs text-slate-500 sm:flex-row">
          <p>© 2027 {eventInfo.college} × {eventInfo.partner}. All rights reserved.</p>
          <p className="font-mono tracking-wide text-slate-400">
            Deadline: {eventInfo.registrationDeadlineLabel} • Fee: ₹{eventInfo.feePerPerson}/person
          </p>
        </div>
      </div>
    </footer>
  );
}
