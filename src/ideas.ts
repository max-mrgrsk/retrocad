// Small, local concept drawings. They never enter the project's model or files.
// The three drawing planes share one oblique projection and ground origin.
function point(x: number, y: number, z: number) {
  return `${320 + 0.94 * x + 0.56 * y} ${327 + 0.24 * x - 0.4 * y - z}`
}

function front(x: number, y: number, z: number, lines: string) {
  return `<g transform="matrix(.94 .24 0 1 ${point(x, y, z)})">${lines}</g>`
}

function top(x: number, y: number, z: number, lines: string) {
  return `<g transform="matrix(.94 .24 -.56 .4 ${point(x, y, z)})">${lines}</g>`
}

function block(x: number, y: number, z: number, w: number, d: number, h: number) {
  const a = point(x, y, z + h)
  const b = point(x + w, y, z + h)
  const c = point(x + w, y + d, z + h)
  return `<path class="lid" d="M${a}L${b} ${c} ${point(x, y + d, z + h)}Z"/>
    <path class="side" d="M${b}L${c} ${point(x + w, y + d, z)} ${point(x + w, y, z)}Z"/>
    ${front(x, y, z + h, `<rect class="panel" width="${w}" height="${h}"/>`)}`
}

function repeat(count: number, draw: (n: number) => string) {
  return Array.from({ length: count }, (_, n) => draw(n)).join('')
}

function dimension(x: number, y: number, width: number, mm: number) {
  return front(
    x,
    y,
    0,
    `<g class="measure">
    <path d="M0 5V55 M${width} 5V55 M0 42 H${width / 2 - 36} M${width / 2 + 36} 42H${width}"/>
    <path d="M-5 47l10 -10 M${width - 5} 47l10 -10"/>
    <text x="${width / 2}" y="47">${mm} mm</text>
  </g>`,
  )
}

function kitty() {
  const ear = (x: number) => `
    <path class="side" d="M${point(x, -49, 246)}l14 -10 23.5 50 -14 10Z"/>
    ${front(
      x,
      -49,
      246,
      `<path class="panel" d="M-25 44L0 0 25 44Z"/>
      <path class="detail" d="M-14 38L0 13 14 38Z"/>`,
    )}`
  return `
    <path class="lead" d="M427 295C546 364 559 237 508 235S465 177 506 178"/>
    <path class="lid" d="M506 173l18 -5v20l-18 -5Z"/>
    <path d="M524 172h12M524 184h12"/>
    ${block(-81, -61, 0, 40, 101, 22)}
    ${block(41, -61, 0, 40, 101, 22)}
    ${block(-96, -72, 22, 192, 144, 180)}
    ${top(
      -96,
      72,
      202,
      `<path class="detail" d="M0 126H192"/>
      ${repeat(10, (i) => `<path class="vent" d="M${53 + 9 * i} 22v40"/>`)}`,
    )}
    ${ear(-66)}${ear(66)}
    <g transform="matrix(.56 -.4 0 1 ${point(96, -72, 202)})">
      <path class="detail" d="M18 0v180M134 0v180M18 154h116"/>
      ${repeat(11, (i) => `<path class="vent" d="M${45 + 7 * i} 25v47"/>`)}
      <g class="detail"><circle cx="32" cy="138" r="3"/><circle cx="120" cy="138" r="3"/></g>
    </g>
    ${front(
      -96,
      -72,
      202,
      `
      <rect x="10" y="10" width="172" height="122" rx="14" class="detail"/>
      <rect x="16" y="16" width="160" height="110" rx="11" class="display"/>
      <g class="face">
        <path d="M51 67q11 -14 22 0"/>
        <path class="wink" d="M137 52v19"/>
        <path d="M90 73h12m-6 0v12m-17 -5q6 13 17 5 11 8 17 -5"/>
      </g>
      <path class="detail" d="M0 142h192M12 149h23M69 161h61"/>
      <path class="vent" d="M14 157h31M14 168h31M146 168h31M150 154v5M161 154v5M172 154v5"/>
      <rect x="63" y="156" width="72" height="10" rx="3"/>
      <circle cx="49" cy="149" r="2" class="lamp"/>
    `,
    )}
    ${dimension(-96, -72, 192, 64)}
    <g class="measure">
      <path d="M182 131H122M182 311H122M134 131v74m0 32v74M129 136l10 -10M129 316l10 -10"/>
      <text x="134" y="226">60</text>
    </g>`
}

function keypad() {
  const icons = [
    'M-6 -9l14 9 -14 9Z',
    'M-6 -8v16M6 -8v16',
    'M-8 -8h16v16h-16Z',
    'M-10 0h20',
    'M-10 0h20M0 -10v20',
    'M0 -10a10 10 0 1 1 0 20a10 10 0 1 1 0 -20',
  ]
  return `<path class="lead" d="M255 274C391 180 335 101 254 143S89 170 146 117"/>
    <g transform="translate(146 117) rotate(-43)">
      <rect class="panel" y="-9" width="25" height="18" rx="3"/>
      <path class="lid" d="M25 -7h14V7H25Z"/>
      <path class="detail" d="M6 -5v10M10 -5v10M32 -3h3M32 3h3"/>
    </g>
    ${block(-156, -91, 0, 312, 182, 38)}
    ${front(-156, -91, 38, '<path class="detail" d="M0 11H312M17 25h42"/>')}
    ${top(-156, 91, 38, '<rect class="display" x="13" y="12" width="204" height="158" rx="10"/>')}
    ${repeat(6, (i) => {
      const x = -103 + (i % 3) * 63
      const y = i < 3 ? 36 : -36
      return (
        block(x - 28, y - 28, 38, 56, 56, 34) +
        top(
          x,
          y,
          72,
          `<rect class="detail" x="-22" y="-22" width="44" height="44" rx="6"/><path d="${icons[i]}"/>`,
        )
      )
    })}
    ${top(
      109,
      31,
      38,
      repeat(13, (i) => `<path transform="rotate(${i * 22.5 - 135})" d="M0 -42v-6"/>`),
    )}
    <g transform="translate(${point(109, 31, 38)})">
      <path class="side" d="M-37 0a37 16 0 0 0 74 0v-44h-74Z"/>
      ${repeat(15, (i) => {
        const a = ((i + 1) * Math.PI) / 16
        return `<path class="detail" d="M${37 * Math.cos(a)} ${16 * Math.sin(a) - 5}v-34"/>`
      })}
      <ellipse class="lid" cy="-44" rx="37" ry="16"/>
      <path d="M8 -49l15 -6"/>
    </g>
    ${top(109, -43, 38, '<rect class="display" x="-28" y="-13" width="56" height="26" rx="6"/><path d="M-18 0h10m6 0h10m6 0h4"/>')}
    ${dimension(-156, -91, 312, 120)}`
}

function rocket() {
  return `<g transform="translate(320 349)">
    <path class="side" d="M-47 -37L-30 -89H30L47 -37A47 18 0 0 1 -47 -37Z"/>
    <ellipse class="display" cy="-37" rx="47" ry="18"/>
    <path class="panel" d="M-46 -84Q-112 -246 0 -316Q112 -246 46 -84Q0 -49 -46 -84Z"/>
    <path class="detail" d="M0 -316Q68 -240 26 -74 M-58 -251C-40 -212 40 -212 58 -251"/>
    <path d="M-63 -236C-40 -197 40 -197 63 -236 M-52 -100Q0 -61 52 -100"/>
    <path class="side" d="M-65 -145Q-142 -99 -124 1Q-102 -41 -45 -76Z M66 -144Q154 -93 116 5Q108 -48 43 -77Z"/>
    <path class="panel" d="M-22 -109Q-48 -65 -41 39L-28 43Q-16 -32 -7 -97Z"/>
    <path class="detail" d="M-22 -109Q-33 -52 -28 43M-66 -131Q-111 -98 -123 -17M67 -130Q119 -94 119 -27"/>
    <g transform="translate(-18 -163) skewY(10)">
      <ellipse class="lid" rx="38" ry="40"/>
      <ellipse class="display" rx="30" ry="32"/>
      ${repeat(8, (i) => `<circle class="lamp" transform="rotate(${45 * i})" cy="35" r="1.5"/>`)}
      <path d="M-18 -1l14 -16M-14 8l15 -17"/>
    </g>
    <path class="detail" d="M0 -316v-13"/>
    <circle class="lamp" cy="-331" r="3"/>
  </g>
  <g class="measure">
    <path d="M309 33H133M256 391H133M148 33v140m0 78v140M143 38l10 -10M143 396l10 -10"/>
    <text x="148" y="217">150 mm</text>
  </g>`
}

export const ideas = [
  {
    name: 'Pocket terminal',
    draw: kitty,
    prompt:
      'Model a tiny retro computer with a 64 × 48 × 60 mm case, cat ears, a smiling face on a recessed screen, side vents, a floppy drive, two little feet and a curled power cord for a tail.',
  },
  {
    name: 'Six-key macropad',
    draw: keypad,
    prompt:
      'Design a 120 × 70 mm desktop macropad with six raised keycaps in two rows of three, a knurled dial on the right and a small LED strip below it.',
  },
  {
    name: 'Desktop rocket',
    draw: rocket,
    prompt:
      'Make a 150 mm tall retro rocket with a curved body, a round porthole with eight rivets, three swept landing fins and a flared nozzle.',
  },
]

export function ideaDrawing(index: number) {
  const grid = repeat(23, (i) => {
    const k = (i - 11) * 24
    return `M${point(k, -264, 0)}L${point(k, 264, 0)} M${point(-264, k, 0)}L${point(264, k, 0)}`
  })
  return `<svg viewBox="0 0 640 470" aria-hidden="true">
    <defs>
      <radialGradient id="gridFade"><stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
      <mask id="floor"><ellipse cx="320" cy="327" rx="311" ry="138" fill="url(#gridFade)" stroke="none"/></mask>
      <linearGradient id="casing" x2="0.35" y2="1"><stop stop-color="var(--case-start)"/><stop offset="1" stop-color="var(--case-end)"/></linearGradient>
    </defs>
    <path d="${grid}" mask="url(#floor)" class="grid"/>
    <g class="sketch">${ideas[index].draw()}</g>
  </svg>`
}
