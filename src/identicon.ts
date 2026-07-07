import { normalizeInput, type IdenticonInput, type IdenticonType } from "./bytes.js";
import { makeRng, xmur3 } from "./prng.js";

/** Colour scheme for the rendered SVG. */
export type IdenticonTheme = "light" | "dark" | "auto";

export interface IdenticonOptions {
  /** Rendered width/height in pixels. The SVG scales freely; this sets the attributes. Default: 64. */
  size?: number;
  /**
   * Entity kind for the glyph at the core. Auto-detected from the bech32
   * prefix (`addr`, `stake`, `pool`, `drep`, …); pass it explicitly for
   * hex or byte inputs. Takes precedence over detection. Unknown kinds render
   * a plain dot.
   */
  type?: IdenticonType;
  /**
   * Colour scheme. `"light"` (default) and `"dark"` bake their palette into
   * plain attributes. `"auto"` embeds both palettes and follows the viewer's
   * `prefers-color-scheme` — browsers honour it even through `<img>` and data
   * URIs, while non-browser rasterizers typically render the light palette.
   * Default: "light".
   */
  theme?: IdenticonTheme;
  /**
   * Corner rounding of the tile, in viewBox units — a percentage of the
   * icon's width. `0` renders a square tile, `50` a circle; values outside
   * that range are clamped. Default: 18.
   */
  borderRadius?: number;
}

// Arcs design: concentric arc strokes with endpoint dots over a tinted ground.
// Structure and colour are purely seed-driven; the entity kind only selects
// the white glyph on the core medallion. Themes fix only saturation and
// lightness — hue always comes from the seed, so an entity keeps its hues
// (and thus its identity) across light and dark.

const TAU = Math.PI * 2;
const RING_RADII = [14, 22, 30, 38];
const HUE_STEPS = [18, -18, 26];

/** Saturation/lightness per element role; hue is always seed-driven. */
interface Palette {
  ground: readonly [number, number];
  arc: readonly [number, number];
  dotEnd: readonly [number, number];
  dotStart: readonly [number, number];
  core: readonly [number, number];
}

// The arc's end dot carries more weight than the arc itself: darker than the
// arc on the light ground, lighter on the dark one — same intent, mirrored.
const PALETTES: Record<"light" | "dark", Palette> = {
  light: { ground: [40, 96], arc: [52, 66], dotEnd: [52, 58], dotStart: [52, 64], core: [30, 29] },
  dark: { ground: [30, 16], arc: [56, 66], dotEnd: [56, 74], dotStart: [56, 68], core: [34, 40] },
};

/** Round to 2 decimals for compact, stable coordinates. */
const f2 = (n: number): number => Math.round(n * 100) / 100;

const hsl = (h: number, s: number, l: number): string =>
  `hsl(${((Math.round(h) % 360) + 360) % 360},${s}%,${l}%)`;

/** Point on a circle of radius `r` around the tile centre (50,50). */
const polar = (r: number, a: number): [number, number] => [
  50 + r * Math.cos(a),
  50 + r * Math.sin(a),
];

/** `paint` is the ready-made attribute string, e.g. `fill="..."` or `class="..."`. */
const circle = (cx: number, cy: number, r: number, paint: string): string =>
  `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(r)}" ${paint}/>`;

const arcPath = (r: number, a0: number, a1: number): string => {
  const [x0, y0] = polar(r, a0);
  const [x1, y1] = polar(r, a1);
  const largeArc = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  const sweep = a1 > a0 ? 1 : 0;
  return `M${f2(x0)},${f2(y0)} A${f2(r)},${f2(r)} 0 ${largeArc} ${sweep} ${f2(x1)},${f2(y1)}`;
};

/**
 * Resolves element colours for a theme. Fixed themes emit plain `fill`/
 * `stroke` attributes. `"auto"` hands out class names instead and collects a
 * stylesheet holding the light palette plus a `prefers-color-scheme: dark`
 * override; classes are scoped by the seed hash so several identicons inlined
 * into one document don't fight over the same rules.
 */
interface Painter {
  paint(prop: "fill" | "stroke", role: keyof Palette, hue: number): string;
  stylesheet(): string;
}

function makePainter(theme: IdenticonTheme, scope: string): Painter {
  if (theme !== "auto") {
    const palette = PALETTES[theme];
    return {
      paint: (prop, role, hue) => `${prop}="${hsl(hue, ...palette[role])}"`,
      stylesheet: () => "",
    };
  }
  const light: string[] = [];
  const dark: string[] = [];
  return {
    paint(prop, role, hue) {
      const cls = `i${scope}-${light.length}`;
      light.push(`.${cls}{${prop}:${hsl(hue, ...PALETTES.light[role])}}`);
      dark.push(`.${cls}{${prop}:${hsl(hue, ...PALETTES.dark[role])}}`);
      return `class="${cls}"`;
    },
    stylesheet: () =>
      `<style>${light.join("")}@media(prefers-color-scheme:dark){${dark.join("")}}</style>`,
  };
}

/** White core glyphs: pool = ring, DRep = triangle, address = hexagon, stake = diamond. */
const GLYPHS: Record<IdenticonType, string> = {
  pool: '<circle cx="50" cy="50" r="4.3" fill="none" stroke="#fff" stroke-width="1.9"/>',
  drep: '<path d="M50 44.6 L55 53.4 L45 53.4 Z" fill="#fff"/>',
  address: '<path d="M56.2 50 L53.1 55.37 L46.9 55.37 L43.8 50 L46.9 44.63 L53.1 44.63 Z" fill="#fff"/>',
  stake: '<path d="M50 44.2 L55.8 50 L50 55.8 L44.2 50 Z" fill="#fff"/>',
};

/** Generate a deterministic SVG identicon for the given address, pool ID, or DRep ID. */
export function identicon(input: IdenticonInput, options: IdenticonOptions = {}): string {
  const { size = 64, theme = "light", borderRadius = 18 } = options;
  const { bytes, type: detected } = normalizeInput(input);
  const type = options.type ?? detected;
  const rx = f2(Math.min(Math.max(borderRadius, 0), 50));

  const rng = makeRng(bytes);
  const rings = 3 + rng.int(2);
  const baseHue = rng.range(0, 360);
  const hueStep = rng.pick(HUE_STEPS);
  const direction = rng.next() < 0.5 ? 1 : -1;
  const painter = makePainter(theme, xmur3(bytes).toString(36));

  const parts: string[] = [
    `<rect width="100" height="100" rx="${rx}" ry="${rx}" ${painter.paint("fill", "ground", baseHue)}/>`,
  ];
  RING_RADII.slice(0, rings).forEach((r, k) => {
    const hue = baseHue + hueStep * k;
    const a0 = rng.range(0, TAU);
    const a1 = a0 + rng.range(0.9, 1.7) * Math.PI * (k % 2 ? direction : -direction);
    parts.push(
      `<path d="${arcPath(r, a0, a1)}" fill="none" ${painter.paint("stroke", "arc", hue)} stroke-width="3.7" stroke-linecap="round"/>`,
    );
    const [ex, ey] = polar(r, a1);
    const [sx, sy] = polar(r, a0);
    parts.push(circle(ex, ey, 3.4, painter.paint("fill", "dotEnd", hue)));
    parts.push(circle(sx, sy, 2, painter.paint("fill", "dotStart", hue)));
  });
  parts.push(circle(50, 50, 9.8, painter.paint("fill", "core", baseHue)));
  parts.push((type && GLYPHS[type]) || circle(50, 50, 3, 'fill="#fff"'));

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">` +
    painter.stylesheet() +
    parts.join("") +
    `</svg>`
  );
}

/** Same as {@link identicon}, encoded as a data URI usable in `<img src>` or CSS. */
export function identiconDataUri(input: IdenticonInput, options?: IdenticonOptions): string {
  return `data:image/svg+xml,${encodeURIComponent(identicon(input, options))}`;
}
