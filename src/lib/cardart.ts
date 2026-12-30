/** Playing cards drawn as SVG: the same art for the cards in hand (image) and on the 3D table (texture). 100 x 142. */

/** Rank letters as outlines (Rubik, OFL), so a card looks the same on every device: [advance, path], 70 high. */
const GLYPH: Record<string, [number, string]> = {
  A: [70, 'M3 0Q2 0 2 -1Q1 -1 1 -2Q1 -3 1 -3L25 -67Q25 -68 26 -69Q27 -70 29 -70H42Q43 -70 44 -69Q45 -68 45 -67L69 -3Q69 -3 69 -2Q69 -1 69 -1Q68 0 67 0H57Q55 0 55 -1Q54 -1 54 -2L49 -13H21L17 -2Q17 -1 16 -1Q15 0 14 0ZM25 -26H46L35 -55Z'],
  K: [65, 'M10 0Q9 0 8 -1Q7 -1 7 -2V-67Q7 -69 8 -69Q9 -70 10 -70H21Q22 -70 22 -69Q23 -69 23 -67V-45L44 -68Q44 -69 45 -69Q46 -70 47 -70H60Q60 -70 61 -69Q62 -69 62 -68Q62 -67 61 -67L36 -36L63 -3Q64 -3 64 -2Q64 -1 63 -1Q62 0 62 0H49Q47 0 46 -1Q45 -2 45 -2L23 -28V-2Q23 -1 22 -1Q22 0 21 0Z'],
  Q: [70, 'M52 6Q51 6 50 6Q49 5 48 4L45 -1Q41 1 35 1Q26 1 19 -2Q13 -5 9 -11Q5 -17 5 -26Q5 -31 5 -35Q5 -39 5 -44Q5 -53 9 -59Q13 -65 20 -68Q26 -71 35 -71Q44 -71 51 -68Q57 -65 61 -59Q65 -53 65 -44Q65 -39 65 -35Q65 -31 65 -26Q65 -14 58 -7L65 3Q65 4 65 4Q65 4 65 4Q65 5 65 6Q64 6 63 6ZM35 -12Q41 -12 45 -15Q48 -19 49 -27Q49 -31 49 -35Q49 -39 49 -43Q49 -48 47 -52Q45 -55 42 -57Q39 -58 35 -58Q31 -58 28 -57Q25 -55 23 -52Q22 -48 22 -43Q21 -39 21 -35Q21 -31 22 -27Q22 -19 26 -15Q29 -12 35 -12Z'],
  J: [66, 'M31 1Q25 1 20 0Q15 -2 11 -5Q7 -7 5 -12Q3 -16 3 -22Q3 -22 3 -23Q4 -24 5 -24H16Q18 -24 18 -23Q19 -22 19 -21Q20 -18 22 -16Q23 -14 26 -13Q28 -12 31 -12Q37 -12 40 -16Q43 -19 43 -26V-57H10Q9 -57 8 -57Q7 -58 7 -59V-68Q7 -69 8 -69Q9 -70 10 -70H57Q58 -70 59 -69Q59 -69 59 -67V-26Q59 -17 56 -11Q52 -5 46 -2Q39 1 31 1Z'],
  1: [48, 'M28 0Q27 0 26 -1Q25 -1 25 -2V-52L11 -41Q10 -40 9 -41Q8 -41 7 -42L2 -48Q2 -49 2 -50Q2 -51 3 -52L26 -69Q26 -70 27 -70Q27 -70 28 -70H39Q40 -70 40 -69Q41 -69 41 -68V-2Q41 -1 40 -1Q40 0 39 0Z'],
  0: [67, 'M33 1Q26 1 21 -1Q16 -3 13 -7Q9 -10 8 -15Q6 -20 6 -26Q5 -28 5 -32Q5 -35 5 -38Q5 -42 6 -45Q6 -50 8 -55Q9 -60 13 -63Q16 -67 21 -69Q26 -71 33 -71Q40 -71 45 -69Q51 -67 54 -63Q57 -60 59 -55Q61 -50 61 -45Q61 -42 61 -38Q61 -35 61 -32Q61 -28 61 -26Q61 -20 59 -15Q57 -10 54 -7Q51 -3 46 -1Q41 1 33 1ZM33 -12Q39 -12 42 -16Q45 -20 45 -26Q45 -29 45 -32Q45 -35 45 -38Q45 -41 45 -44Q45 -50 42 -54Q39 -58 33 -58Q28 -58 25 -54Q22 -50 22 -44Q22 -41 22 -38Q22 -35 22 -32Q22 -29 22 -26Q22 -20 25 -16Q28 -12 33 -12Z'],
  2: [63, 'M7 0Q6 0 5 -1Q4 -1 4 -2V-9Q4 -9 5 -11Q5 -12 7 -13L20 -26Q27 -32 32 -36Q36 -40 39 -43Q41 -46 41 -49Q41 -53 39 -56Q37 -58 32 -58Q29 -58 26 -57Q24 -55 23 -53Q22 -51 21 -49Q21 -47 20 -47Q19 -46 18 -46H8Q7 -46 6 -47Q5 -47 5 -48Q6 -53 7 -57Q9 -61 13 -64Q16 -68 21 -69Q26 -71 32 -71Q40 -71 46 -68Q51 -66 54 -61Q57 -56 57 -50Q57 -45 55 -41Q53 -37 50 -33Q46 -29 41 -25L29 -13H56Q57 -13 58 -13Q59 -12 59 -11V-2Q59 -1 58 -1Q57 0 56 0Z'],
  3: [64, 'M32 1Q24 1 19 -1Q14 -3 10 -5Q7 -8 5 -12Q4 -15 3 -18Q3 -19 4 -19Q5 -20 6 -20H17Q18 -20 18 -20Q19 -19 20 -18Q21 -16 22 -14Q24 -13 27 -12Q29 -12 32 -12Q37 -12 41 -14Q44 -17 44 -22Q44 -27 41 -29Q38 -31 32 -31H22Q21 -31 20 -31Q19 -32 19 -33V-38Q19 -39 20 -40Q20 -41 21 -41L38 -57H10Q9 -57 8 -58Q7 -58 7 -60V-67Q7 -69 8 -69Q9 -70 10 -70H54Q55 -70 56 -69Q57 -69 57 -67V-60Q57 -59 56 -58Q56 -58 55 -57L39 -41L40 -41Q46 -40 50 -38Q55 -36 58 -32Q60 -27 60 -21Q60 -14 56 -9Q53 -4 46 -2Q40 1 32 1Z'],
  4: [67, 'M39 0Q38 0 37 -1Q37 -1 37 -2V-15H5Q4 -15 4 -15Q3 -16 3 -17V-25Q3 -26 3 -27Q3 -27 4 -28L33 -68Q35 -70 37 -70H50Q51 -70 51 -69Q52 -69 52 -68V-28H61Q62 -28 63 -27Q64 -26 64 -25V-17Q64 -16 63 -15Q62 -15 61 -15H52V-2Q52 -1 51 -1Q51 0 50 0ZM18 -27H37V-54Z'],
  5: [63, 'M31 1Q22 1 16 -2Q10 -5 7 -9Q4 -14 4 -19Q4 -20 4 -21Q5 -21 6 -21H17Q18 -21 19 -21Q20 -20 20 -20Q21 -17 23 -15Q24 -13 27 -13Q29 -12 31 -12Q35 -12 37 -13Q40 -14 42 -17Q43 -20 43 -23Q43 -27 42 -29Q40 -32 37 -33Q35 -35 31 -35Q29 -35 27 -34Q25 -33 24 -33Q23 -32 22 -31Q21 -30 20 -30H9Q8 -30 8 -31Q7 -32 7 -33L11 -67Q11 -69 12 -69Q12 -70 14 -70H52Q53 -70 54 -69Q55 -69 55 -68V-60Q55 -58 54 -58Q53 -57 52 -57H23L22 -42Q24 -44 27 -45Q30 -46 35 -46Q40 -46 44 -44Q49 -43 52 -40Q56 -37 57 -33Q59 -28 59 -23Q59 -16 56 -10Q53 -5 46 -2Q40 1 31 1Z'],
  6: [64, 'M32 1Q24 1 17 -2Q11 -5 7 -11Q4 -17 4 -24Q4 -27 5 -30Q5 -33 7 -35Q8 -38 9 -40Q11 -42 12 -44L30 -68Q30 -68 31 -69Q32 -70 33 -70H44Q45 -70 46 -69Q47 -69 47 -68Q47 -67 46 -67Q46 -67 46 -66L32 -48Q33 -48 34 -48Q35 -48 36 -48Q41 -48 45 -46Q50 -44 53 -41Q57 -38 59 -34Q61 -29 61 -24Q61 -17 57 -12Q54 -6 48 -2Q41 1 32 1ZM32 -12Q36 -12 38 -13Q41 -15 43 -17Q45 -20 45 -24Q45 -28 43 -30Q41 -33 38 -34Q36 -36 32 -36Q29 -36 26 -34Q23 -33 22 -30Q20 -28 20 -24Q20 -20 22 -17Q23 -15 26 -13Q29 -12 32 -12Z'],
  7: [56, 'M14 0Q13 0 13 -1Q12 -1 12 -2Q12 -3 12 -3L36 -57H5Q4 -57 4 -57Q3 -58 3 -59V-67Q3 -69 4 -69Q4 -70 5 -70H51Q52 -70 52 -69Q53 -69 53 -67V-60Q53 -59 53 -58Q53 -57 52 -56L29 -2Q28 -2 28 -1Q27 0 25 0Z'],
  8: [67, 'M33 1Q26 1 21 -1Q16 -2 12 -5Q8 -8 7 -12Q5 -16 5 -21Q5 -26 8 -31Q10 -35 15 -37Q11 -39 9 -43Q7 -47 7 -51Q7 -57 10 -61Q13 -66 19 -68Q25 -71 33 -71Q42 -71 48 -68Q53 -66 56 -61Q59 -57 59 -51Q59 -47 57 -43Q55 -40 52 -37Q56 -35 59 -31Q62 -26 62 -21Q62 -15 59 -10Q55 -5 49 -2Q43 1 33 1ZM33 -11Q37 -11 40 -12Q43 -13 44 -15Q46 -18 46 -21Q46 -24 44 -26Q43 -28 40 -30Q37 -31 33 -31Q30 -31 27 -30Q24 -28 22 -26Q21 -24 21 -21Q21 -18 22 -15Q24 -13 27 -12Q30 -11 33 -11ZM33 -42Q36 -42 39 -43Q41 -44 43 -46Q44 -48 44 -51Q44 -53 43 -55Q42 -57 39 -58Q36 -59 33 -59Q30 -59 28 -58Q25 -57 24 -55Q22 -53 22 -51Q22 -48 24 -46Q25 -44 28 -43Q30 -42 33 -42Z'],
  9: [63, 'M18 0Q17 0 16 -1Q16 -1 16 -2Q16 -3 16 -3Q16 -3 16 -4L31 -23Q29 -23 27 -23Q22 -23 18 -25Q14 -27 10 -30Q7 -33 5 -37Q3 -41 3 -46Q3 -51 5 -55Q7 -60 10 -63Q14 -67 19 -69Q24 -71 31 -71Q38 -71 43 -69Q48 -67 52 -64Q56 -61 57 -56Q59 -52 59 -47Q59 -42 58 -39Q56 -35 54 -32Q52 -28 49 -25L33 -2Q32 -2 32 -1Q31 0 29 0ZM31 -35Q34 -35 37 -36Q40 -38 41 -40Q43 -43 43 -46Q43 -50 41 -53Q40 -55 37 -57Q34 -58 31 -58Q28 -58 25 -57Q22 -55 21 -53Q19 -50 19 -46Q19 -43 21 -40Q22 -38 25 -36Q28 -35 31 -35Z'],
}
/** Suits, centred, 100 high. */
export const SUIT_PATH: Record<string, string> = {
  S: 'M0 -48C10 -32 46 -12 46 14C46 30 34 38 24 38C15 38 8 34 4 27C5 36 9 43 16 48H-16C-9 43 -5 36 -4 27C-8 34 -15 38 -24 38C-34 38 -46 30 -46 14C-46 -12 -10 -32 0 -48Z',
  H: 'M0 46C-10 30 -48 8 -48 -18C-48 -36 -34 -45 -23 -45C-12 -45 -3 -38 0 -27C3 -38 12 -45 23 -45C34 -45 48 -36 48 -18C48 8 10 30 0 46Z',
  D: 'M0 -50C8 -34 22 -15 37 0C22 15 8 34 0 50C-8 34 -22 15 -37 0C-22 -15 -8 -34 0 -50Z',
  C: 'M-22 -25a22 22 0 1 1 44 0a22 22 0 1 1 -44 0ZM-47 11a22 22 0 1 1 44 0a22 22 0 1 1 -44 0ZM3 11a22 22 0 1 1 44 0a22 22 0 1 1 -44 0ZM-6 -6H6C5 28 9 41 17 48H-17C-9 41 -5 28 -6 -6Z',
}
const INK: Record<string, string> = { S: '#1a1f2c', C: '#1a1f2c', H: '#d3202f', D: '#d3202f' }

const pip = (suit: string, x: number, y: number, size: number, turn = false) =>
  `<path d="${SUIT_PATH[suit]}" transform="translate(${x} ${y})${turn ? ' rotate(180)' : ''} scale(${size / 100})"/>`

function index(suit: string, r: string) {
  const text = r === 'T' ? '10' : r
  const width = [...text].reduce((n, c) => n + GLYPH[c][0], 0)
  const sy = 0.36
  const sx = Math.min(sy, 26 / width)
  let x = 15.5 - (width * sx) / 2
  const letters = [...text].map((c) => {
    const at = x
    x += GLYPH[c][0] * sx
    return `<path d="${GLYPH[c][1]}" transform="translate(${at.toFixed(1)} 33) scale(${sx.toFixed(3)} ${sy})"/>`
  })
  return letters.join('') + pip(suit, 15.5, 48, 21)
}

const L = 38
const R = 62
const rows = (ys: number[]): [number, number][] => ys.flatMap((y): [number, number][] => [[L, y], [R, y]])
const FOUR = [24, 55.3, 86.7, 118]
const PIPS: Record<string, [number, number][]> = {
  2: [[50, 24], [50, 118]],
  3: [[50, 24], [50, 71], [50, 118]],
  4: rows([24, 118]),
  5: [...rows([24, 118]), [50, 71]],
  6: rows([24, 71, 118]),
  7: [...rows([24, 71, 118]), [50, 47.5]],
  8: [...rows([24, 71, 118]), [50, 47.5], [50, 94.5]],
  9: [...rows(FOUR), [50, 71]],
  T: [...rows(FOUR), [50, 39.7], [50, 102.3]],
}

/** Robe, trim and hair of each court family. */
const COURT: Record<string, [string, string, string]> = {
  S: ['#27407e', '#c93a3f', '#3a2a22'],
  H: ['#c42f3b', '#27407e', '#c98a3c'],
  D: ['#d9662b', '#1f6b5c', '#8a4b2a'],
  C: ['#1f6b5c', '#c93a3f', '#2b2220'],
}
const GOLD = '#e6b547'
const SKIN = '#f3cba6'

/** Half a court figure; the card shows it twice, turned. */
function half(suit: string, r: string) {
  const [robe, trim, hair] = COURT[suit]
  const line = 'stroke="#2a2018" stroke-width=".7" stroke-linejoin="round"'
  const back =
    r === 'Q'
      ? `<path d="M40 38C38 24 62 24 60 38C61 47 65 52 64 60H36C35 52 39 47 40 38Z" fill="${hair}" ${line}/>`
      : r === 'J'
        ? `<path d="M41 35C40 27 60 27 59 35C60 42 62 46 60 50H40C38 46 40 42 41 35Z" fill="${hair}" ${line}/>`
        : `<path d="M40.5 36C40 28 60 28 59.5 36L61 47H39Z" fill="${hair}" ${line}/>`
  const body = `<path d="M30 71V67C31 58 40 55 50 55C60 55 69 58 70 67V71Z" fill="${robe}" ${line}/>
<path d="M43 55.5H57L54 71H46Z" fill="${trim}" ${line}/><path d="M50 57l2.6 3.5-2.6 3.5-2.6-3.5ZM50 65l2.6 3.5-2 2.5h-1.2l-2-2.5Z" fill="${GOLD}"/>
<path d="M33 71V68C34 62 38 59 42 57.5M67 71V68C66 62 62 59 58 57.5" fill="none" stroke="${GOLD}" stroke-width="1.7"/>
<path d="M46.5 45h7v9c0 3-7 3-7 0Z" fill="${SKIN}" ${line}/>`
  const collar =
    r === 'K'
      ? `<path d="M36.5 58C40 53 45 53 50 57C55 53 60 53 63.5 58C59 59 54 59 50 62C46 59 41 59 36.5 58Z" fill="#fff" ${line}/><path d="M42 56v1.5M46 57v1.5M54 57v1.5M58 56v1.5" stroke="#2a2018" stroke-width=".9"/>`
      : `<path d="M42 56C45 53 48 55 50 58C52 55 55 53 58 56C55 58 53 59 50 61C47 59 45 58 42 56Z" fill="${r === 'Q' ? '#fff' : GOLD}" ${line}/>`
  const face = `<path d="M42.8 36C42.8 30 57.2 30 57.2 36C57.2 43 54.5 48.5 50 48.5C45.5 48.5 42.8 43 42.8 36Z" fill="${SKIN}" ${line}/>
<path d="M45 37.2q1.6-1.2 3 0M52 37.2q1.6-1.2 3 0" fill="none" stroke="#2a2018" stroke-width=".7"/><circle cx="46.6" cy="38.5" r=".85" fill="#2a2018"/><circle cx="53.4" cy="38.5" r=".85" fill="#2a2018"/>
<path d="M50 38.5l-.9 3h1.5" fill="none" stroke="#a8683f" stroke-width=".6"/><path d="M48 44.3q2 ${r === 'K' ? '.6' : '1.3'} 4 0" fill="none" stroke="#b8323a" stroke-width="1"/>`
  if (r === 'K')
    return `${back}${body}${collar}${face}<path d="M42.5 39C43 44 45.5 43 47 42.3C49 41.5 51 41.5 53 42.3C54.5 43 57 44 57.5 39C59 48 55 55 50 57C45 55 41 48 42.5 39ZM48 44.3q2 1.8 4 0q-2-1-4 0Z" fill="${hair}" fill-rule="evenodd" ${line}/>
<path d="M40 32L38 20.5L44.5 26L50 18L55.5 26L62 20.5L60 32Z" fill="${GOLD}" ${line}/><path d="M40 32q10-3 20 0v-3q-10-3-20 0Z" fill="${trim}" ${line}/><circle cx="38" cy="20" r="1.5" fill="${trim}"/><circle cx="50" cy="17.5" r="1.7" fill="${trim}"/><circle cx="62" cy="20" r="1.5" fill="${trim}"/>
<path d="M66 71V35l1.5-4 1.5 4V71Z" fill="#dfe6ee" ${line}/><path d="M63 58h9v2.4h-9Z" fill="${GOLD}" ${line}/>`
  if (r === 'Q')
    return `${back}${body}${collar}${face}<path d="M42.5 36C43 29.5 48 30 50 31.5C52 30 57 29.5 57.5 36C60 28 55 26 50 26C45 26 40 28 42.5 36Z" fill="${hair}"/>
<path d="M41.5 29L41 22L46 25L50 19.5L54 25L59 22L58.5 29Q50 26 41.5 29Z" fill="${GOLD}" ${line}/><circle cx="50" cy="19" r="1.5" fill="#fff" ${line}/><circle cx="41" cy="21.5" r="1.1" fill="#fff"/><circle cx="59" cy="21.5" r="1.1" fill="#fff"/><circle cx="50" cy="25.5" r="1.2" fill="${trim}"/>
<circle cx="42.3" cy="43" r="1" fill="${GOLD}"/><circle cx="57.7" cy="43" r="1" fill="${GOLD}"/>
<path d="M34 71C34 62 33.5 58 34 53" fill="none" stroke="#2f7a4c" stroke-width="1.3"/><g fill="${trim}" ${line}><circle cx="34" cy="47.5" r="2.5"/><circle cx="37.3" cy="50.5" r="2.5"/><circle cx="35.8" cy="54" r="2.5"/><circle cx="32" cy="54" r="2.5"/><circle cx="31" cy="50.3" r="2.5"/></g><circle cx="34.2" cy="51.2" r="1.8" fill="${GOLD}"/>`
  return `${back}${body}${collar}${face}<path d="M42.8 36C43 32 47 31.5 57.2 34.5C58 31 57 29 56 28H44C42.5 30 42.3 33 42.8 36Z" fill="${hair}"/>
<path d="M39 30C38 22 47 19.5 52 21C58 21 62 25 61 30Q50 26.5 39 30Z" fill="${trim}" ${line}/><path d="M39 30.5Q50 27 61 30.5V28Q50 24.5 39 28Z" fill="${GOLD}" ${line}/>
<path d="M57 24C60 17 66 16 69 18.5C67 24 62 26 57 26Z" fill="#fff" ${line}/><path d="M58 25C62 22 65 20 68 19" fill="none" stroke="#2a2018" stroke-width=".5"/>`
}

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 142" width="300" height="426">${body}</svg>`
const url = (s: string) => 'data:image/svg+xml,' + encodeURIComponent(s.replace(/\n/g, ''))

function draw(c: string) {
  const [suit, r] = c
  const corner = index(suit, r)
  let middle: string
  if (r === 'A') middle = pip(suit, 50, 71, suit === 'S' ? 50 : 44)
  else if (PIPS[r]) middle = PIPS[r].map(([x, y]) => pip(suit, x, y, 15.5, y > 71)).join('')
  else {
    const fig = half(suit, r)
    middle = `<rect x="29.5" y="12" width="41" height="118" rx="3" fill="#fff8e4" stroke="${GOLD}" stroke-width="1"/><g>${fig}</g><g transform="rotate(180 50 71)">${fig}</g><path d="M30 71H70" stroke="${GOLD}" stroke-width="1.8"/>${pip(suit, 35, 20, 8.5)}${pip(suit, 65, 122, 8.5, true)}`
  }
  return svg(`<defs><linearGradient id="p" x2="1" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#f7f2e6"/></linearGradient></defs><rect x=".5" y=".5" width="99" height="141" rx="8.5" fill="url(#p)" stroke="#c9c0ab"/><g fill="${INK[suit]}">${corner}<g transform="rotate(180 50 71)">${corner}</g>${middle}</g>`)
}

const cache = new Map<string, string>()
/** The picture of a card ('SA', 'DT'…) or of the back ('back'), as an image address. */
export function cardUrl(c: string): string {
  let u = cache.get(c)
  if (!u) cache.set(c, (u = url(c === 'back' ? back() : draw(c))))
  return u
}

function back() {
  return svg(`<defs><pattern id="l" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45 50 71)"><rect width="10" height="10" fill="#8c2336"/><path d="M0 0H10M0 0V10" stroke="#d8a24a" stroke-width="1.1"/><circle cx="5" cy="5" r="1.3" fill="#d8a24a"/></pattern></defs>
<rect x=".5" y=".5" width="99" height="141" rx="8.5" fill="#fffaf0" stroke="#c9c0ab"/><rect x="7" y="7" width="86" height="128" rx="5" fill="url(#l)" stroke="#8c2336" stroke-width="1.5"/>
<circle cx="50" cy="71" r="21" fill="#8c2336" stroke="#d8a24a" stroke-width="2"/><circle cx="50" cy="71" r="17.5" fill="none" stroke="#d8a24a" stroke-width=".7"/><g fill="#f0c871">${pip('S', 50, 71, 22)}</g>`)
}
