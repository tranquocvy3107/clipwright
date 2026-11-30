export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" className={className} aria-hidden>
      <defs>
        <linearGradient id="cw-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2A2A31" />
          <stop offset="1" stopColor="#111114" />
        </linearGradient>
        <linearGradient id="cw-mark" x1="0.12" y1="0.08" x2="0.88" y2="0.96">
          <stop offset="0" stopColor="#FF9A3C" />
          <stop offset="1" stopColor="#FF3D5A" />
        </linearGradient>
      </defs>
      <rect x="32" y="32" width="960" height="960" rx="224" fill="url(#cw-bg)" />
      <path
        d="M 727.6 349.5 A 270 270 0 1 0 727.6 674.5"
        fill="none"
        stroke="url(#cw-mark)"
        strokeWidth="124"
        strokeLinecap="round"
      />
      <path d="M 470 404 L 646 512 L 470 620 Z" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="40" strokeLinejoin="round" />
    </svg>
  );
}
