import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, ArrowRight } from 'lucide-react';
import LogoMark from './LogoMark.jsx';

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const isHome = location.pathname === '/';

  const navLinks = [
    { label: 'Highlights', href: isHome ? '#highlights' : '/#highlights' },
    { label: 'Domains', href: isHome ? '#domains' : '/#domains' },
    { label: 'Prizes', href: isHome ? '#prizes' : '/#prizes' },
    { label: 'Venue', href: isHome ? '#venue' : '/#venue' },
    { label: 'Contact', href: isHome ? '#contact' : '/#contact' },
  ];

  return (
    <header className="no-print sticky top-0 z-50 border-b border-electric-500/15 bg-navy-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:h-18 sm:px-6 lg:px-8">
        <Link to="/" onClick={() => setOpen(false)}>
          <LogoMark />
        </Link>

        <nav className="hidden items-center gap-7 md:flex">
          {navLinks.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className="text-xs font-semibold uppercase tracking-widest text-slate-300 transition-colors hover:text-electric-300"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link to="/register" className="btn-accent !px-5 !py-2.5 !text-xs">
            Register Now <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-electric-500/25 bg-navy-900/70 text-slate-200 md:hidden"
          aria-label="Toggle navigation menu"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-electric-500/15 bg-navy-950/95 px-4 pb-5 pt-3 md:hidden">
          <div className="flex flex-col gap-3">
            {navLinks.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-navy-800"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/register"
              onClick={() => setOpen(false)}
              className="btn-accent mt-2 w-full"
            >
              Register Now <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
