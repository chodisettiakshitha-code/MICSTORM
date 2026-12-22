import React from 'react';

export default function CyberBackground() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {/* Subtle luminous grid & cyber starfield */}
      <div className="circuit-overlay absolute inset-0" />
      <div className="starfield-overlay absolute inset-0 opacity-75" />

      {/* Diagonal soft energy beams */}
      <div className="absolute -left-24 -top-24 h-[520px] w-[520px] rotate-12 rounded-full bg-gradient-to-br from-electric-500/20 via-indigo-500/12 to-transparent blur-[110px] animate-aurora-drift" />
      <div className="absolute -right-20 top-[10%] h-[480px] w-[480px] -rotate-12 rounded-full bg-gradient-to-bl from-storm-orange/20 via-storm-amber/12 to-transparent blur-[115px] animate-pulse-glow" />
      <div className="absolute left-[18%] top-[52%] h-[420px] w-[420px] rounded-full bg-indigo-500/15 blur-[120px] animate-pulse-glow" />
      <div className="absolute -bottom-24 right-[15%] h-[460px] w-[460px] rounded-full bg-gradient-to-tr from-electric-400/18 via-electric-600/10 to-transparent blur-[120px] animate-aurora-drift" />

      {/* Subtle horizon accent line */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-electric-400/60 to-transparent" />
    </div>
  );
}
