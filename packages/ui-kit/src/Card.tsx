import { SuitIcon, type SuitTheme } from './SuitIcon';

export const SUIT_CLASS: Record<string, string> = { kreuz: 'black', pik: 'black', herz: 'red', karo: 'red' };
export const SUIT_NAME: Record<string, string> = { kreuz: 'Kreuz', pik: 'Pik', herz: 'Herz', karo: 'Karo' };
export const RANK_LABEL: Record<string, string> = { ass: 'A', zehn: '10', koenig: 'K', dame: 'D', bube: 'B', neun: '9', acht: '8', sieben: '7' };

export function rankLabel(r: string, overrides?: Record<string, string>): string {
  return overrides?.[r] ?? RANK_LABEL[r] ?? '?';
}

export interface CardLike {
  suit: string;
  rank: string;
  copy?: number;
}

export function CardView({ card, playable, onClick, small, winner, mini, isTrump, selected, theme, rankLabels }: {
  card: CardLike;
  playable?: boolean;
  onClick?: () => void;
  small?: boolean;
  winner?: boolean;
  mini?: boolean;
  isTrump?: boolean;
  /** Hervorhebung (z.B. zum Drücken ausgewählt). */
  selected?: boolean;
  /** Blatt-Design (französisch/bayerisch). */
  theme?: SuitTheme;
  /** Rang-Beschriftung je Spiel (z.B. S/U/O statt A/B/D). */
  rankLabels?: Record<string, string>;
}) {
  const joker = card.rank === 'joker';
  const label = joker
    ? `Joker${playable ? ' – spielbar' : ''}`
    : `${rankLabel(card.rank, rankLabels)} ${SUIT_NAME[card.suit] ?? ''}${playable ? ' – spielbar' : ''}`;
  return (
    <div
      className={`card ${joker ? 'joker' : SUIT_CLASS[card.suit]} ${playable ? 'playable' : ''} ${small ? 'small' : ''} ${winner ? 'winner' : ''} ${mini ? 'mini' : ''} ${isTrump ? 'is-trump' : ''} ${selected ? 'selected' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? label : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <span className="corner">
        <span className="r">{joker ? '★' : rankLabel(card.rank, rankLabels)}</span>
        {!joker && <SuitIcon suit={card.suit} className="s" theme={theme} />}
      </span>
      {joker ? <span className="center-suit">★</span> : <SuitIcon suit={card.suit} className="center-suit" theme={theme} />}
    </div>
  );
}
