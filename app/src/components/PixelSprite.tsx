import React from 'react';
import {
  normalizeAvatarKey,
  type AvatarKey,
  type CardCode,
} from '@/lib/mock/data';

export function PixelSprite({
  rows,
  palette,
  size = 32,
  className = '',
  title,
}: {
  rows: string[];
  palette: Record<string, string>;
  size?: number;
  className?: string;
  title?: string;
}) {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={size}
      height={Math.round((size * h) / w)}
      className={`pixelated shrink-0 ${className}`}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {rows.flatMap((row, y) =>
        Array.from(row).map((ch, x) => {
          if (ch === '.' || ch === ' ') return null;
          const fill = palette[ch];
          if (!fill) return null;
          return <rect key={`${x}-${y}`} x={x} y={y} width={1.05} height={1.05} fill={fill} />;
        }),
      )}
    </svg>
  );
}

export const ANT_COLORS: Record<string, string> = {
  a: '#4E2A14',
  b: '#A85B2E',
  h: '#C97B45',
  c: '#2A2318',
  w: '#FFF9E8',
  r: '#E53935',
  g: '#F5C542',
  G: '#B8860B',
  n: '#1B243B',
  N: '#2B3858',
  s: '#FFF9E8',
  d: '#3A2C18',
  y: '#F5C542',
  e: '#5FE3FF',
  p: '#7E57C2',
  o: '#F57C00',
  k: '#2A2318',
  i: '#E8FAFF',
};

export const ANT_AVATAR = [
  '..a......a..',
  '..a......a..',
  '.aaa....aaa.',
  '..bbbbbbbb..',
  '.bbbbbbbbbb.',
  '.bbwwbbwwbb.',
  '.bbwcbbwcbb.',
  '.bbbbbbbbbb.',
  '..bbccccbb..',
  '...bbrrbb...',
  '..abbbbbba..',
  '..aabbbbaa..',
];

export const ROBOT_AVATAR = [
  '.....yy.....',
  '.....yy.....',
  '...ssssss...',
  '..ssssssss..',
  '..sccccsss..',
  '..sceeeecs..',
  '..sccccccs..',
  '..ssssssss..',
  '...ssrrss...',
  '..ssssssss..',
  '.ssssssssss.',
  '.ds..ds..sd.',
];

export const ANT_MASCOT = [
  '..a..........a..',
  '..a..........a..',
  '.aaa........aaa.',
  '..bbbbbbbbbbbb..',
  '.bbbbbbbbbbbbbb.',
  '.bbwwbbbbbbwwbb.',
  '.bbwcbbbbbbwcbb.',
  '.bbbbbbbbbbbbbb.',
  '..bbbbccccbbbb..',
  '..bbbbbrrbbbbb..',
  '...aabbbbbbaa...',
  '..nNNnssssnNNn..',
  '.nNNNNnssnNNNNn.',
  '.nNNNNnrrnNNNNn.',
  '.nNNNNnrrnNNNNn.',
  '.nNNNNnnnnNNNNn.',
  '.nNNNNnggnNNNNn.',
  '.nnnn......nnnn.',
];

export const CARD_ICON_ROWS: Record<CardCode, string[]> = {
  order_block: [
    '............',
    '..rrrrrrrr..',
    '..rwwrrwwr..',
    '..rrrrrrrr..',
    '..rwwrrwwr..',
    '....dddd....',
    '...d....d...',
    '...d....d...',
    '..dd....dd..',
    '.dd......dd.',
    '............',
    '............',
  ],
  stock_lock: [
    '....dddd....',
    '...dd..dd...',
    '...d....d...',
    '...d....d...',
    '.gggggggggg.',
    '.gGGGGGGGGg.',
    '.gggggggggg.',
    '.gggGkkGggg.',
    '.gggGkkGggg.',
    '.ggggGGgggg.',
    '.gGGGGGGGGg.',
    '............',
  ],
  cash_freeze: [
    '.....cc.....',
    '....cwwc....',
    '....cwwc....',
    '...bwccwb...',
    '..bwccccwb..',
    '..bwccccwb..',
    '.bwccccccwb.',
    '..bwccccwb..',
    '...bwccwb...',
    '....cwwc....',
    '.....cc.....',
    '............',
  ],
  fee_bomb: [
    '........y...',
    '.......y.o..',
    '......y..o..',
    '.....dd.....',
    '....dkkd....',
    '...dkkkkd...',
    '..dkkkkkkd..',
    '..dkkhhkkd..',
    '..dkkkkkkd..',
    '...dddddd...',
    '............',
    '............',
  ],
  shield: [
    '.dddddddddd.',
    '.dggggggggd.',
    '.dgGwwwwGgd.',
    '.dgGwwwwGgd.',
    '.dggGGGGggd.',
    '.dggGGGGggd.',
    '..dgGGGGgd..',
    '...dgGGgd...',
    '....dGGd....',
    '.....dd.....',
    '............',
    '............',
  ],
  peek: [
    '............',
    '............',
    '..pppppppp..',
    '.ppwwwwwwpp.',
    'ppwwccwwwwpp',
    'ppwwccwwwwpp',
    '.ppwwwwwwpp.',
    '..pppppppp..',
    '.....pp.....',
    '....pp......',
    '...pp.......',
    '............',
  ],
};

export const SPEAKER_ROWS = [
  '.....k......',
  '....kk..k...',
  '...kkk...k..',
  'kkkkkk.k..k.',
  'kkkkkk.k..k.',
  'kkkkkk.k..k.',
  '...kkk...k..',
  '....kk..k...',
  '.....k......',
];

export const MUTE_ROWS = [
  '.....k......',
  '....kk......',
  '...kkk.k..k.',
  'kkkkkk..kk..',
  'kkkkkk...k..',
  'kkkkkk..kk..',
  '...kkk.k..k.',
  '....kk......',
  '.....k......',
];

const CARD_ICON_PALETTE: Record<string, string> = {
  ...ANT_COLORS,
  r: '#E53935',
  w: '#FFF9E8',
  d: '#3A2C18',
  g: '#F5C542',
  G: '#B8860B',
  c: '#5FE3FF',
  b: '#1E88E5',
  k: '#2A2318',
  h: '#4A5878',
  o: '#F57C00',
  y: '#F5C542',
  p: '#7E57C2',
};

export function AntAvatar({ size = 36, className = '' }: { size?: number; className?: string }) {
  return <PixelSprite rows={ANT_AVATAR} palette={ANT_COLORS} size={size} className={className} />;
}

/* ------------------------------------------------------------------ */
/* D-107: 선택 가능한 16비트 도트 캐릭터 6종 (12x12, ANT_AVATAR와 동일 톤) */
/* ------------------------------------------------------------------ */

const BEAR_PALETTE: Record<string, string> = {
  e: '#5A3A1E',
  b: '#8B5A2B',
  m: '#C99A6B',
  w: '#FFF9E8',
  k: '#2A2318',
  s: '#FFF9E8',
  n: '#1B243B',
  N: '#2B3858',
  r: '#E53935',
};

const CAT_PALETTE: Record<string, string> = {
  o: '#F2B455',
  d: '#C97B2E',
  p: '#F7A8B8',
  m: '#FFF1C9',
  w: '#FFF9E8',
  k: '#2A2318',
  n: '#1B243B',
  N: '#2B3858',
  r: '#E53935',
};

const DOG_PALETTE: Record<string, string> = {
  g: '#E0A030',
  d: '#A86B1F',
  m: '#FFF1C9',
  w: '#FFF9E8',
  k: '#2A2318',
  n: '#1B243B',
  N: '#2B3858',
  r: '#E53935',
};

const RABBIT_PALETTE: Record<string, string> = {
  w: '#FFF9E8',
  c: '#E8DCC8',
  p: '#F7A8B8',
  k: '#2A2318',
  n: '#1B243B',
  N: '#2B3858',
  r: '#E53935',
};

const FROG_PALETTE: Record<string, string> = {
  g: '#5CBF4A',
  d: '#2E7D32',
  m: '#C7EE9E',
  w: '#FFF9E8',
  k: '#2A2318',
  n: '#1B243B',
  N: '#2B3858',
  r: '#E53935',
};

export const AVATAR_ART: Record<AvatarKey, { rows: string[]; palette: Record<string, string> }> = {
  bull: { rows: ANT_AVATAR, palette: ANT_COLORS },
  bear: {
    palette: BEAR_PALETTE,
    rows: [
      '.ee......ee.',
      '.eee....eee.',
      '.eeeeeeeeee.',
      '.ebbbbbbbbe.',
      '.bbbbbbbbbb.',
      '.bbwwbbwwbb.',
      '.bbwkbbwkbb.',
      '.bbbmmmmbbb.',
      '..bbmkkmmb..',
      '...ssrrss...',
      '..nnnrrnnn..',
      '..nNnrrnNn..',
    ],
  },
  cat: {
    palette: CAT_PALETTE,
    rows: [
      '.o........o.',
      '.oo......oo.',
      '.opo....opo.',
      '.oooooooooo.',
      '.ommmmmmmmo.',
      '.omwwmmwwmo.',
      '.omwkmmwkmo.',
      '.mmmmkmmmmm.',
      '..mmkkkkmm..',
      '...nrrrrn...',
      '..nnnrrnnn..',
      '..nNnrrnNn..',
    ],
  },
  dog: {
    palette: DOG_PALETTE,
    rows: [
      '.g........g.',
      '.gg......gg.',
      '.gdg....gdg.',
      '.gggggggggg.',
      '.ggmmmmmmgg.',
      '.gmwwmmwwmg.',
      '.gmwkmmwkmg.',
      '.gmmmmmmmmg.',
      '..gmmkkmmg..',
      '...nrrrrn...',
      '..nnnrrnnn..',
      '..nNnrrnNn..',
    ],
  },
  rabbit: {
    palette: RABBIT_PALETTE,
    rows: [
      '..ww....ww..',
      '..wp....pw..',
      '..wp....pw..',
      '..ww....ww..',
      '.wwwwwwwwww.',
      '.wwwwwwwwww.',
      '.wwkkwwkkww.',
      '.wwwwwwwwww.',
      '..wwwppwww..',
      '...nrrrrn...',
      '..nnnrrnnn..',
      '..nNnrrnNn..',
    ],
  },
  frog: {
    palette: FROG_PALETTE,
    rows: [
      '.gg......gg.',
      '.ggg....ggg.',
      '.gggggggggg.',
      '.gggggggggg.',
      '.ggwwggwwgg.',
      '.ggwkggwkgg.',
      '.gggggggggg.',
      '.ggmmmmmmgg.',
      '..ggddddgg..',
      '...nrrrrn...',
      '..nnnrrnnn..',
      '..nNnrrnNn..',
    ],
  },
};

/** 설정된 avatarKey에 맞는 캐릭터를 그린다. 값이 없거나 알 수 없으면 기본 bull. */
export function UserAvatar({
  avatarKey,
  size = 36,
  className = '',
  title,
}: {
  avatarKey?: string | null;
  size?: number;
  className?: string;
  title?: string;
}) {
  const key = normalizeAvatarKey(avatarKey);
  const art = AVATAR_ART[key];
  return (
    <PixelSprite
      rows={art.rows}
      palette={art.palette}
      size={size}
      className={className}
      title={title}
    />
  );
}

export function RobotAvatar({
  size = 36,
  className = '',
  blink = true,
}: {
  size?: number;
  className?: string;
  blink?: boolean;
}) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <PixelSprite
        rows={ROBOT_AVATAR}
        palette={{
          ...ANT_COLORS,
          s: '#AEB9CE',
          c: '#1B243B',
          e: '#5FE3FF',
          r: '#E53935',
          y: '#F5C542',
          d: '#5A6785',
        }}
        size={size}
      />
      {blink && (
        <svg
          viewBox="0 0 12 12"
          width={size}
          height={size}
          className="pixelated pointer-events-none absolute inset-0 h-full w-full"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          <rect className="bot-eyelid" x="4" y="5" width="1.4" height="1" fill="#1B243B" />
          <rect className="bot-eyelid" x="6.6" y="5" width="1.4" height="1" fill="#1B243B" />
        </svg>
      )}
    </span>
  );
}

export function PackageAntLogo({ size = 56 }: { size?: number }) {
  return (
    <PixelSprite
      rows={ANT_MASCOT}
      palette={ANT_COLORS}
      size={size}
      title="개미대전 마스코트"
      className="drop-shadow-[0_2px_0_rgba(0,0,0,0.35)]"
    />
  );
}

export function CardIcon({
  code,
  size = 48,
  className = '',
}: {
  code: CardCode;
  size?: number;
  className?: string;
}) {
  const palettes: Record<CardCode, Record<string, string>> = {
    order_block: CARD_ICON_PALETTE,
    stock_lock: CARD_ICON_PALETTE,
    cash_freeze: CARD_ICON_PALETTE,
    fee_bomb: CARD_ICON_PALETTE,
    shield: CARD_ICON_PALETTE,
    peek: CARD_ICON_PALETTE,
  };
  return (
    <PixelSprite
      rows={CARD_ICON_ROWS[code]}
      palette={palettes[code]}
      size={size}
      className={className}
    />
  );
}

export function SpeakerIcon({ muted, size = 22 }: { muted: boolean; size?: number }) {
  return (
    <PixelSprite
      rows={muted ? MUTE_ROWS : SPEAKER_ROWS}
      palette={{ k: '#FFF9E8' }}
      size={size}
    />
  );
}

export function CardBackArt({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 28"
      className={`pixelated h-full w-full ${className}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="0" y="0" width="20" height="28" fill="#1B2A52" />
      {/* outer pixel border */}
      <rect x="1" y="1" width="18" height="26" fill="none" stroke="#F5C542" strokeWidth="1" />
      <rect x="2.5" y="2.5" width="15" height="23" fill="none" stroke="#B8860B" strokeWidth="0.6" />
      {/* corner studs */}
      {[
        [3, 3],
        [16, 3],
        [3, 24],
        [16, 24],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#FFE79A" />
      ))}
      {/* pixel star/sunburst */}
      <g fill="#F5C542">
        <rect x="9" y="5" width="2" height="2" />
        <rect x="9.5" y="3.5" width="1" height="1" />
        <rect x="9.5" y="7.5" width="1" height="1" />
        <rect x="9.5" y="10.2" width="1" height="5.2" />
        <rect x="7.4" y="11.5" width="5.2" height="1" />
        <rect x="7.8" y="8.5" width="0.8" height="0.8" />
        <rect x="11.4" y="8.5" width="0.8" height="0.8" />
        <rect x="7.8" y="15" width="0.8" height="0.8" />
        <rect x="11.4" y="15" width="0.8" height="0.8" />
        <rect x="8.4" y="12" width="3.2" height="3.2" fill="#FFE79A" />
        <rect x="9.2" y="12.8" width="1.6" height="1.6" fill="#B8860B" />
        <rect x="9.5" y="17" width="1" height="1.2" />
        <rect x="5.5" y="18.5" width="1" height="1" />
        <rect x="13.5" y="18.5" width="1" height="1" />
        <rect x="8" y="21" width="1" height="1.5" />
        <rect x="11" y="21" width="1" height="1.5" />
        <rect x="9.5" y="23" width="1" height="1.5" />
      </g>
      <g fill="#5FE3FF" opacity="0.8">
        <rect x="4.5" y="8" width="1" height="1" />
        <rect x="14.5" y="8" width="1" height="1" />
        <rect x="4.5" y="19" width="1" height="1" />
        <rect x="14.5" y="19" width="1" height="1" />
      </g>
      {/* small shields at corners */}
      <g fill="#F5C542">
        <rect x="4" y="12" width="2" height="2.5" />
        <rect x="14" y="12" width="2" height="2.5" />
      </g>
    </svg>
  );
}
