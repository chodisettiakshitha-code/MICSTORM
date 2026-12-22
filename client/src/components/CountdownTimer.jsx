import React, { useEffect, useState } from 'react';

function getRemaining(targetIso) {
  const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
  return {
    days: Math.floor(diff / (1000 * 60 * 60 * 24)),
    hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
    minutes: Math.floor((diff / (1000 * 60)) % 60),
    seconds: Math.floor((diff / 1000) % 60),
    expired: diff === 0,
  };
}

export default function CountdownTimer({ deadlineIso }) {
  const [timeLeft, setTimeLeft] = useState(() => getRemaining(deadlineIso));

  useEffect(() => {
    const id = setInterval(() => setTimeLeft(getRemaining(deadlineIso)), 1000);
    return () => clearInterval(id);
  }, [deadlineIso]);

  if (timeLeft.expired) {
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-storm-orange/40 bg-storm-orange/10 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-storm-yellow">
        Registration Deadline Reached
      </div>
    );
  }

  const units = [
    { label: 'Days', value: timeLeft.days },
    { label: 'Hours', value: timeLeft.hours },
    { label: 'Minutes', value: timeLeft.minutes },
    { label: 'Seconds', value: timeLeft.seconds },
  ];

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4">
      {units.map((u, idx) => (
        <React.Fragment key={u.label}>
          <div className="relative flex h-24 w-20 flex-col items-center justify-center rounded-2xl border border-electric-400/25 bg-navy-900/80 px-2 py-3 text-center backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(41,216,255,0.18)] sm:h-28 sm:w-28">
            <div className="font-display text-2xl font-extrabold tabular-nums tracking-wider text-white sm:text-4xl">
              {String(u.value).padStart(2, '0')}
            </div>
            <div className="mt-1.5 font-mono text-[9px] font-semibold uppercase tracking-[0.2em] text-electric-300/85 sm:text-[10px]">
              {u.label}
            </div>
          </div>
          {idx < units.length - 1 && (
            <span
              className="hidden select-none font-display text-2xl font-bold text-storm-amber/90 drop-shadow-[0_0_8px_rgba(255,153,0,0.5)] sm:inline-block"
              aria-hidden="true"
            >
              :
            </span>
          )}
        </React.Fragment>
      ))}
    </div>
  );
}
