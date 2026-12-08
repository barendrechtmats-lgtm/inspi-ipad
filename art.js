// Spot illustrations for library widgets — flat colour fields with hand-drawn ink lines,
// in the spirit of the illustrations on the Claude Console dashboard.
const INK = '#141413';
const IVORY = '#faf9f5';
const PAPER = '#f0eee6';

const wrap = (bg, body, extra = '') => `
<svg viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" ${extra}>
  <rect width="400" height="225" fill="${bg}"/>
  <g fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${body}</g>
</svg>`;

export const ART = {
  // Film frame + a ball bouncing along a dotted arc (bounces on hover)
  animations: () => wrap('#d97757', `
    <g class="art-frame" transform="rotate(-6 200 112)">
      <path d="M96 58 C150 55 248 54 300 57 C304 92 305 135 302 170 C246 173 152 174 98 171 C94 133 93 92 96 58Z" fill="${IVORY}"/>
      <path d="M96 76 C160 74 240 74 301 76 M97 153 C160 155 240 155 302 152"/>
      ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${110 + i * 27}" y="62" width="12" height="8" rx="2.5" fill="${INK}" stroke="none"/><rect x="${110 + i * 27}" y="159" width="12" height="8" rx="2.5" fill="${INK}" stroke="none"/>`).join('')}
    </g>
    <path d="M112 138 C140 70 176 70 200 136 C222 84 252 86 272 134" stroke-dasharray="2 9" stroke-width="3"/>
    <ellipse cx="112" cy="134" rx="13" ry="10" fill="${PAPER}" opacity=".55" stroke-opacity=".5"/>
    <ellipse cx="200" cy="131" rx="14" ry="10.5" fill="${PAPER}" opacity=".75" stroke-opacity=".7"/>
    <g class="art-ball"><circle cx="272" cy="118" r="15" fill="${INK}"/><path d="M265 112 C268 109 272 108 276 109" stroke="${IVORY}" stroke-width="2.4"/></g>
    <path d="M318 44 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4z" fill="${IVORY}" stroke-width="2.6"/>
    <path d="M74 166 l2.5 6 l6 2.5 l-6 2.5 l-2.5 6 l-2.5 -6 l-6 -2.5 l6 -2.5z" fill="${INK}" stroke-width="2"/>
  `),
  // Fanned skill files with a spark
  skills: () => wrap('#6a9bcc', `
    <g class="art-card c1" transform="rotate(-13 170 130)">
      <path d="M118 62 L196 60 L214 78 L216 176 L120 178 Z" fill="${PAPER}"/>
      <path d="M196 60 L196 78 L214 78"/>
    </g>
    <g class="art-card c2" transform="rotate(4 210 120)">
      <path d="M160 52 L240 50 L258 68 L260 170 L162 172 Z" fill="${IVORY}"/>
      <path d="M240 50 L240 68 L258 68"/>
      <path d="M178 92 L236 91 M178 110 L242 109 M178 128 L226 127 M178 146 L238 145" stroke-width="2.6"/>
    </g>
    <g class="art-card c3" transform="rotate(15 260 135)">
      <path d="M222 78 L292 76 L308 92 L310 182 L224 184 Z" fill="#d97757"/>
      <path d="M292 76 L292 92 L308 92"/>
      <path d="M266 118 l5 13 l13 5 l-13 5 l-5 13 l-5 -13 l-13 -5 l13 -5z" fill="${IVORY}" stroke-width="2.6"/>
    </g>
    <path d="M86 70 C92 64 98 64 104 70 M80 92 C90 86 100 88 108 96" stroke-width="2.6"/>
    <circle cx="332" cy="58" r="6" fill="${IVORY}" stroke-width="2.6"/>
  `),
  // Eye + lightbulb rays for inspiration
  inspiration: () => wrap('#788c5d', `
    <path d="M110 112 C150 60 250 60 290 112 C250 164 150 164 110 112Z" fill="${IVORY}"/>
    <circle cx="200" cy="112" r="30" fill="${INK}"/>
    <circle cx="190" cy="102" r="8" fill="${IVORY}" stroke="none"/>
    <path d="M200 44 L200 28 M150 54 L140 40 M250 54 L260 40 M200 180 L200 196 M150 170 L140 184 M250 170 L260 184" stroke-width="3"/>
  `),
  // Megaphone with sound lines and a spark, for Marketing
  marketing: () => wrap('#c46686', `
    <g transform="rotate(-10 200 118)">
      <path d="M128 98 L232 62 L232 170 L128 134 Z" fill="${IVORY}"/>
      <path d="M104 96 L128 98 L128 134 L104 136 C96 126 96 106 104 96Z" fill="${INK}"/>
      <path d="M140 136 L150 174 C152 182 166 182 168 174 L162 141" fill="${PAPER}"/>
      <path d="M150 104 L210 86 M150 116 L214 104" stroke-width="2.6"/>
    </g>
    <path d="M262 92 C276 100 276 128 262 138 M282 76 C306 94 306 138 282 156" stroke-width="3"/>
    <path d="M318 48 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4z" fill="${IVORY}" stroke-width="2.6"/>
    <circle cx="86" cy="60" r="6" fill="${IVORY}" stroke-width="2.6"/>
  `),
  ideas: () => wrap('#cbcadb', `
    <path d="M200 46 C232 46 254 70 252 98 C250 120 236 130 230 146 L170 146 C164 130 150 120 148 98 C146 70 168 46 200 46Z" fill="${IVORY}"/>
    <path d="M172 160 L228 160 M178 174 L222 174" />
    <path d="M186 116 L200 96 L214 116" stroke-width="2.6"/>
  `),
  default: () => `
<svg viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect width="400" height="225" fill="#232322"/>
  <g fill="none" stroke="rgba(255,255,255,.28)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="6 8">
    <rect x="120" y="52" width="160" height="120" rx="16"/>
  </g>
  <g stroke="#d97757" stroke-width="3.4" stroke-linecap="round"><path d="M200 92 L200 132 M180 112 L220 112"/></g>
</svg>`,
};

export function art(name) {
  return (ART[name] || ART.default)();
}

// Origin colours shared by the skills library
export const ORIGINS = {
  mine: { label: 'Mine', color: 'var(--mine)', hint: 'Made by you (or by Claude for you)' },
  anthropic: { label: 'Claude', color: 'var(--claude)', hint: 'Made by Anthropic — ships with Claude or Claude Code' },
  community: { label: 'Community', color: 'var(--community)', hint: 'From GitHub or the internet' },
};

// A document glyph tinted by origin (used for skill "files")
export function docIcon(origin, size = 40, dashed = false) {
  const c = (ORIGINS[origin] || ORIGINS.community).color;
  // installed: a solid file in the origin colour · not installed: the same file, outlined and dashed
  if (dashed) return `<svg class="doc-ico" width="${size}" height="${Math.round(size * 1.2)}" viewBox="0 0 40 48" aria-hidden="true">
    <path d="M6.5 4h18.5l9.5 9.5V43a1.5 1.5 0 0 1-1.5 1.5h-26A1.5 1.5 0 0 1 5.5 43V5.5A1.5 1.5 0 0 1 6.5 4z" fill="color-mix(in oklab, ${c} 10%, transparent)" stroke="${c}" stroke-width="1.8" stroke-dasharray="3.2 2.6"/>
    <path d="M25 4v8.5a1 1 0 0 0 1 1h8.5" fill="none" stroke="${c}" stroke-width="1.8"/>
    <path d="M11.5 23h15M11.5 29h17M11.5 35h11" stroke="${c}" stroke-opacity=".7" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`;
  return `<svg class="doc-ico" width="${size}" height="${Math.round(size * 1.2)}" viewBox="0 0 40 48" aria-hidden="true">
    <path d="M6.5 4h18.5l9.5 9.5V43a1.5 1.5 0 0 1-1.5 1.5h-26A1.5 1.5 0 0 1 5.5 43V5.5A1.5 1.5 0 0 1 6.5 4z" fill="${c}"/>
    <path d="M25 4v8.5a1 1 0 0 0 1 1h8.5z" fill="rgba(0,0,0,.28)"/>
    <path d="M11.5 23h15M11.5 29h17M11.5 35h11" stroke="rgba(20,20,19,.55)" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}
export function folderIcon(size = 22, tint = 'var(--text-3)') {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h3.6l2 2.2h8A2.2 2.2 0 0 1 21 9.4v7.4a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 16.8z" fill="color-mix(in oklab, ${tint} 18%, transparent)" stroke="${tint}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}
