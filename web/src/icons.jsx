// Ícones de traço e o mascote "Moedinha" — desenhados para o Fluxo.
const base = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

export const I = {
  list: (p) => <svg {...base} {...p}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9.5 8h5M9.5 12h5" /></svg>,
  chart: (p) => <svg {...base} {...p}><path d="M5 20v-8M12 20V5M19 20v-5" /></svg>,
  target: (p) => <svg {...base} {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></svg>,
  wallet: (p) => <svg {...base} {...p}><path d="M4 7a2 2 0 0 1 2-2h11v3" /><path d="M4 7v10a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H6a2 2 0 0 1-2-1z" /><circle cx="16" cy="14" r="1.2" fill="currentColor" /></svg>,
  sliders: (p) => <svg {...base} {...p}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>,
  plus: (p) => <svg {...base} strokeWidth={2.6} {...p}><path d="M12 5v14M5 12h14" /></svg>,
  search: (p) => <svg {...base} {...p}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>,
  star: (p) => <svg {...base} {...p}><path d="m12 3.5 2.5 5.2 5.6.7-4.1 3.9 1 5.6L12 16.2 7 18.9l1-5.6-4.1-3.9 5.6-.7z" /></svg>,
  left: (p) => <svg {...base} strokeWidth={2.4} {...p}><path d="m14.5 6-6 6 6 6" /></svg>,
  right: (p) => <svg {...base} strokeWidth={2.4} {...p}><path d="m9.5 6 6 6-6 6" /></svg>,
  calendar: (p) => <svg {...base} {...p}><rect x="4" y="5.5" width="16" height="14" rx="3" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>,
  close: (p) => <svg {...base} strokeWidth={2.4} {...p}><path d="m7 7 10 10M17 7 7 17" /></svg>,
  swap: (p) => <svg {...base} {...p}><path d="M5 9h13l-3-3M19 15H6l3 3" /></svg>,
  repeat: (p) => <svg {...base} {...p}><path d="M17 3.5 20 7l-3 3.5" /><path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H20M7 20.5 4 17l3-3.5" /><path d="M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H4" /></svg>,
};

/** Moedinha: mascote do Fluxo. mood: happy | sleepy | wow */
export function Mascot({ mood = 'happy', size = 120 }) {
  const ink = '#3b2a14';
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" style={{ display: 'block' }}>
      <ellipse cx="60" cy="111" rx="30" ry="4.5" fill="currentColor" opacity="0.1" />
      <ellipse cx="46" cy="104" rx="9" ry="5" fill="#e59d12" />
      <ellipse cx="74" cy="104" rx="9" ry="5" fill="#e59d12" />
      <circle cx="60" cy="56" r="46" fill="#ffc83d" />
      <circle cx="60" cy="56" r="46" fill="none" stroke="#e59d12" strokeWidth="5" />
      <circle cx="60" cy="56" r="35" fill="none" stroke="#f2b127" strokeWidth="2.5" strokeDasharray="2 6" strokeLinecap="round" />
      <path d="M30 38a34 34 0 0 1 22-15" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.55" />
      <circle cx="37" cy="66" r="6" fill="#ff8f98" opacity="0.55" />
      <circle cx="83" cy="66" r="6" fill="#ff8f98" opacity="0.55" />
      {mood === 'sleepy' ? (
        <>
          <path d="M40 55q6 6 12 0M68 55q6 6 12 0" fill="none" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M53 70q7 5 14 0" fill="none" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
          <text x="92" y="26" fontSize="15" fontWeight="800" fill="#14866f" fontFamily="inherit">z</text>
          <text x="101" y="16" fontSize="11" fontWeight="800" fill="#14866f" fontFamily="inherit">z</text>
        </>
      ) : mood === 'wow' ? (
        <>
          <circle cx="47" cy="52" r="5" fill={ink} /><circle cx="73" cy="52" r="5" fill={ink} />
          <circle cx="45.5" cy="50.5" r="1.7" fill="#fff" /><circle cx="71.5" cy="50.5" r="1.7" fill="#fff" />
          <ellipse cx="60" cy="71" rx="5.5" ry="7" fill={ink} />
        </>
      ) : (
        <>
          <circle cx="47" cy="52" r="5" fill={ink} /><circle cx="73" cy="52" r="5" fill={ink} />
          <circle cx="45.5" cy="50.5" r="1.7" fill="#fff" /><circle cx="71.5" cy="50.5" r="1.7" fill="#fff" />
          <path d="M48 65q12 15 24 0" fill={ink} stroke={ink} strokeWidth="3" strokeLinejoin="round" />
          <path d="M96 22l2.2 5.6 5.6 2.2-5.6 2.2L96 37.6l-2.2-5.6-5.6-2.2 5.6-2.2z" fill="#14b88f" />
        </>
      )}
    </svg>
  );
}
