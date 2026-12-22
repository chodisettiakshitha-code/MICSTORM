import React from 'react';
import { Zap } from 'lucide-react';

export default function LogoMark({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-electric-400/50 bg-gradient-to-br from-navy-800 to-navy-950 shadow-neon-blue">
        <Zap className="h-5 w-5 text-storm-yellow drop-shadow-[0_0_8px_rgba(255,214,10,0.8)]" />
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-electric-400 shadow-[0_0_10px_#00b4ff]" />
      </div>
      {!compact && (
        <div className="leading-none">
          <div className="font-display text-sm font-extrabold tracking-wider text-white sm:text-base">
            <span className="mic-storm-title">
              MIC <span className="text-electric-400">STORM</span>
            </span>{' '}
            <span className="text-storm-amber">2027</span>
          </div>
          <div className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.22em] text-slate-400">
            Create Without Limits
          </div>
        </div>
      )}
    </div>
  );
}
