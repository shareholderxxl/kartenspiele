/** Scharfe Suiten-Symbole als Inline-SVG (offline, konsistent über alle Geräte). */
const PATHS: Record<string, string> = {
  herz:
    'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  karo: 'M12 1.8L22.2 12 12 22.2 1.8 12z',
  pik:
    'M12 2C9.4 5.6 4.8 8.6 4.8 12.6c0 2.5 1.7 4.1 3.9 4.1.9 0 1.8-.3 2.4-.8-.2 1.6-.8 3-1.8 4.3h5.4c-1-1.3-1.6-2.7-1.8-4.3.6.5 1.5.8 2.4.8 2.2 0 3.9-1.6 3.9-4.1C19.2 8.6 14.6 5.6 12 2z',
  kreuz:
    'M12 1.9a3.1 3.1 0 0 0-3.1 3.1c0 .5.1 1 .3 1.4A3.1 3.1 0 0 0 5.4 12a3.1 3.1 0 0 0 3.2 3.2c.6 0 1.2-.2 1.6-.5-.2 1.8-.9 3.3-2 4.7h5.6c-1.1-1.4-1.8-2.9-2-4.7.5.3 1 .5 1.6.5A3.1 3.1 0 0 0 16.6 12a3.1 3.1 0 0 0-3.8-5.6c.2-.4.3-.9.3-1.4A3.1 3.1 0 0 0 12 1.9z',
};

/** Bayerisches Blatt: Eichel, Gras, Herz, Schellen (auf die Suit-Slots gemappt). */
const BAYERISCH: Record<string, string> = {
  // Eichel (Eichel = Eichelrübe mit Hut)
  kreuz:
    'M7.2 8.2h9.6c0-2.1-2.1-3.7-4.8-3.7S7.2 6.1 7.2 8.2zM8.6 9.6h6.8c0 4-2.1 8-3.4 10-1.3-2-3.4-6-3.4-10zM11.1 2.2h1.8v1.9h-1.8z',
  // Gras (Blatt)
  pik: 'M12 2.2C7.2 7.1 4.2 11 4.2 14.7c0 4 3.5 7.1 7.8 7.1s7.8-3.1 7.8-7.1c0-3.7-3-7.6-7.8-12.5zM11.1 21.4h1.8v1.9h-1.8z',
  // Herz
  herz:
    'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  // Schellen (Glocke)
  karo:
    'M12 2.4a2 2 0 0 1 2 2v.7c2.6.9 4.2 3.1 4.2 5.7v3.9l1.9 2.9H5.9l1.9-2.9v-3.9c0-2.6 1.6-4.8 4.2-5.7v-.7a2 2 0 0 1 2-2zM9.9 19.6a2.1 2.1 0 0 0 4.2 0z',
};

export type SuitTheme = 'franzoesisch' | 'bayerisch';

export function SuitIcon({ suit, className, theme }: { suit: string; className?: string; theme?: SuitTheme }) {
  const paths = theme === 'bayerisch' ? BAYERISCH : PATHS;
  return (
    <svg className={`suit-icon ${className ?? ''}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[suit] ?? paths.karo} fill="currentColor" />
    </svg>
  );
}
