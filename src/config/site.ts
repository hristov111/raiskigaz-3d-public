// Single source for business facts, the four bottles and the colour of each room.

export const site = {
  brand: 'N2O София',
  short: 'N2O',
  url: 'https://raiskigazsofia.com/',
  phoneDisplay: '088 419 6237',
  phoneHref: 'tel:+359884196237',
  /** Telegram contact for the buttons under each bottle. Empty hides the Telegram button. */
  /** Empty keeps the Telegram buttons visible but inert until there is a real handle. */
  telegram: '',
  /** Sold by a private individual. No ЕИК, no register entry: keep that true everywhere. */
  legalForm: 'физическо лице',
  eik: '',
  registeredAddress: 'гр. София, България',
  deliveryFees: { sofia: 0, freeFrom: 0, bansko: 0, note: 'Доставката е с включена цена до адрес в София.' },
  hours: { open: '10:00', close: '22:00', days: 'всеки ден' }
};

/** A room: the colours the whole page takes while one chapter is on stage. */
export interface PriceTier {
  qty: number;
  /** EUR per bottle at this quantity, or null when the tier is negotiated. */
  eur: number | null;
}

export interface Room {
  /** Ground. */
  room: string;
  /** Text on it. */
  fg: string;
  /** Quiet text on it (at least 4.5:1). */
  muted: string;
  /** The light that breathes behind the bottle. */
  glow: string;
  /** The plate in headings. */
  plateBg: string;
  plateFg: string;
  /** Primary button. */
  btnBg: string;
  btnFg: string;
  dark: boolean;
}

const INK = '#121212';
const PAPER = '#F1EFEA';
const LAMP = '#F7C948';

/** The first chapter's ground. On the way out, the first screen is sprayed over in this colour and becomes that room. */
const MARIGOLD = '#F4B92A';

export const rooms = {
  /** First screen: a near-black wall with spray and marker on it. Keep in step with .hero in global.css. */
  hero: { room: '#0B0B0D', fg: '#F4F1EA', muted: '#B9B6AE', glow: '#FF2E93', plateBg: LAMP, plateFg: INK, btnBg: LAMP, btnFg: INK, dark: true },
  night: { room: '#0E1015', fg: PAPER, muted: '#A9A6A0', glow: '#F0A848', plateBg: LAMP, plateFg: INK, btnBg: LAMP, btnFg: INK, dark: true },
  wholesale: { room: '#2540F0', fg: PAPER, muted: '#D5DAFF', glow: '#FF2E93', plateBg: LAMP, plateFg: INK, btnBg: LAMP, btnFg: INK, dark: true },
  paper: { room: PAPER, fg: INK, muted: '#5E5B55', glow: LAMP, plateBg: INK, plateFg: PAPER, btnBg: INK, btnFg: PAPER, dark: false }
} satisfies Record<string, Room>;

export interface Product {
  /** Also the key in tools/cylinders.json, the label (public/labels/<id>.webp) and the frame folder (public/img/travel/<id>/). */
  id: string;
  name: string;
  /** Net fill, as printed in the product name. */
  net: string;
  /** Vessel volume, only where the owner's current site states it. */
  volume?: string;
  /** EUR per bottle by quantity; `eur: null` means that tier is negotiated. */
  prices: PriceTier[];
  /** The big number behind the bottle. */
  ghost: string;
  /** Chapter heading: plain part, then the part on the plate. */
  claim: [string, string];
  text: string;
  img: string;
  imgW: number;
  imgH: number;
  /** Radius and overall height of the 3D model in decimetres (keep in step with tools/cylinders.json). */
  r: number;
  h: number;
  room: Room;
  /** Shapes that drift around the bottle, taken from its label. */
  props: { kind: 'leaves' | 'shards' | 'doodles'; colors: string[] };
}

// Largest first: the hero bottle opens the travel.
export const products: Product[] = [
  {
    id: 'ew2000', name: 'Exotic Whip 2000G', net: '2000 g', volume: '3,3 L', ghost: '2000',
    claim: ['Най-голямата.', '2000 грама.'],
    text: 'Съд 3,3 L с дръжка за носене. За големи обороти и купони, които не свършват.',
    img: 'ew2000.webp', imgW: 700, imgH: 980, r: 0.6, h: 3.46,
    room: { room: MARIGOLD, fg: INK, muted: '#5A4708', glow: '#12A65A', plateBg: INK, plateFg: MARIGOLD, btnBg: INK, btnFg: PAPER, dark: false },
    props: { kind: 'leaves', colors: ['#12A65A', '#187A46', '#1C3AA0', '#EC961C', '#D0345A', '#129696'] },
  prices: [{ qty: 1, eur: 70 }, { qty: 2, eur: 130 }, { qty: 3, eur: 200 }]
  },
  {
    id: 'carbon1400', name: 'Carbon Whip 1400G', net: '1400 g', ghost: '1400',
    claim: ['Златната среда.', '1400 грама.'],
    text: 'Златната среда. Не тежи в ръката и не свършва на втория сифон.',
    img: 'carbon1400.webp', imgW: 700, imgH: 980, r: 0.48, h: 3.57,
    room: { room: '#E3E0D9', fg: INK, muted: '#5E5B55', glow: '#F26A1B', plateBg: '#F26A1B', plateFg: INK, btnBg: INK, btnFg: PAPER, dark: false },
    props: { kind: 'shards', colors: ['#1B1B1E', '#2C2C31', '#F26A1B', '#3A3A40', '#F0A020'] },
  prices: [{ qty: 1, eur: 45 }, { qty: 2, eur: 85 }, { qty: 3, eur: 120 }, { qty: 4, eur: null }]
  },
  {
    id: 'ew670', name: 'Exotic Whip 670G', net: '670 g', ghost: '670',
    claim: ['Компактната.', '670 грама.'],
    text: 'Побира се на всеки плот. За вкъщи и за малки компании.',
    img: 'ew670.webp', imgW: 700, imgH: 980, r: 0.4, h: 2.67,
    room: { room: '#F2789A', fg: INK, muted: '#5B1830', glow: '#6C3BD6', plateBg: INK, plateFg: '#F2789A', btnBg: INK, btnFg: PAPER, dark: false },
    props: { kind: 'leaves', colors: ['#6C3BD6', '#54309A', '#F0C42C', '#129696', '#1C3AA0', '#26A862'] },
  prices: [{ qty: 1, eur: 30 }, { qty: 2, eur: 50 }, { qty: 3, eur: 75 }, { qty: 4, eur: 90 }, { qty: 5, eur: 110 }, { qty: 6, eur: 125 }]
  },
  {
    id: 'hyper640', name: 'Hyper Whip 640G', net: '640 g', volume: '1 L', ghost: '640',
    claim: ['Най-малката.', '640 грама.'],
    text: 'Съд 1 L. За из път и за всеки джоб.',
    img: 'hyper640.webp', imgW: 700, imgH: 980, r: 0.385, h: 2.84,
    room: { room: '#BDEDE6', fg: INK, muted: '#2F5A55', glow: '#C6E820', plateBg: INK, plateFg: '#D6F03A', btnBg: INK, btnFg: PAPER, dark: false },
    props: { kind: 'doodles', colors: ['#14A8D8', '#0E7FA6', '#8DB312', '#121212'] },
  prices: [{ qty: 1, eur: null }]
  }
];

/** Frames per bottle in public/img/travel/<id>/NN.webp (tools/build_cylinders.py -- frames). */
export const TRAVEL_FRAMES = 36;
