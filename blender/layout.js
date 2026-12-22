// The table's shape, shared by the Blender models and the game's physics.
// Units are decimetres-ish: the ball's radius is 0.16. x is right, y is up the table, z is off it.
export const BALL = 0.16;
export const XC = -0.25;            // centre of the main field, left of the plunger lane
export const WALL_X = 2.6, ARCH_Y = 2.2, BOTTOM = -5.0;

export const arc = (cx, cy, r, a0, a1, n) =>
  Array.from({length: n + 1}, (_, i) => {
    const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
const mirror = pts => pts.map(([x, y]) => [2 * XC - x, y]);
const off = pts => pts.map(([x, y]) => [XC + x, y]);

export const outer = [[-WALL_X, BOTTOM], ...arc(0, ARCH_Y, WALL_X, 180, 0, 64), [WALL_X, BOTTOM]];
export const divider = [[2.15, BOTTOM], [2.15, 1.85]];
export const guideL = off([[-1.96, -1.45], [-1.96, -2.72], [-1.02, -3.4]]);
export const guideR = mirror(guideL);
export const slingL = off([[-1.45, -1.5], [-1.45, -2.5], [-0.72, -2.98]]);
export const slingR = mirror(slingL);
export const lanes = [-0.9, -0.3, 0.3, 0.9].map(x => off([[x, 3.0], [x, 3.55]]));
export const bumpers = off([[-0.85, 1.95], [0.85, 1.95], [0, 0.75]]);
export const BUMPER_R = 0.42;
export const targets = [
  ...[-0.5, -0.1, 0.3].map(y => [[-2.5, y - 0.14], [-2.5, y + 0.14]]),
  ...[-0.5, -0.1, 0.3].map(y => [[2.0, y - 0.14], [2.0, y + 0.14]]),
];
// Lamps set into the playfield. Blender renders each group (0 or 1) in one go; the game lights them singly.
const at = (kind, x, y, group) => ({kind, x: XC + x, y, group});
export const lamps = [
  ...Array.from({length: 12}, (_, i) => { const a = (i * 30 + 90) * Math.PI / 180; return at('ring', 0.62 * Math.cos(a), -1.75 + 0.62 * Math.sin(a), i % 2); }),
  at('star', 0, -1.75, 0),
  ...[-0.6, 0, 0.6].map((x, i) => at('lane', x, 3.28, i % 2)),
  ...[-1, 1].flatMap(s => [0, 1, 2].map(i => at('arrow', s * 1.93, -0.5 + i * 0.4, i % 2))),
  at('side', -1.715, -1.75, 0), at('side', 1.715, -1.75, 0), at('side', -2.155, -1.75, 1), at('side', 2.155, -1.75, 1),
  ...[0, 1, 2, 3].map(i => at('chevron', 0, -3.16 + i * 0.13, i % 2)),
];
// How far the flippers swing up from rest, and how far the plunger pulls back.
export const FLIP = 52 * Math.PI / 180, PULL = 0.4;
export const spring = pull => Array.from({length: 241}, (_, i) => { const a = i / 20 * 2 * Math.PI; return [2.4 + .085 * Math.cos(a), -4.95 + i / 240 * (.58 - pull), .16 + .085 * Math.sin(a)]; });
const fa = 27 * Math.PI / 180, FL = 0.79;
export const flipperL = off([[-1.0, -3.5], [-1.0 + FL * Math.cos(fa), -3.5 - FL * Math.sin(fa)]]);
export const flipperR = mirror(flipperL);
export const gate = [[2.15, 1.9], [2.6, 2.3]];

export function physics() {
  const wall = (kind, r, pts, bounce) => ({kind, r, bounce, pts});
  return {
    ball: BALL,
    walls: [
      wall('steel', 0, outer, 0.45),
      wall('steel', 0.05, divider, 0.45),
      wall('steel', 0.045, guideL, 0.3), wall('steel', 0.045, guideR, 0.3),
      wall('sling', 0.06, [...slingL, slingL[0]], 0.6), wall('sling', 0.06, [...slingR, slingR[0]], 0.6),
      ...lanes.map(p => wall('steel', 0.05, p, 0.4)),
      ...targets.map(p => wall('target', 0.05, p, 0.6)),
      wall('gate', 0.02, gate, 0.3),
    ],
    bumpers: bumpers.map(([x, y]) => ({x, y, r: BUMPER_R})),
    flippers: [flipperL, flipperR].map(([p, q], i) => ({x: p[0], y: p[1], len: FL, r0: 0.12, r1: 0.078, rest: i ? Math.PI + fa : -fa, swing: i ? -FLIP : FLIP})),
    plunger: {x: 2.4, y: -4.27, pull: PULL},
    lamps: lamps.map(({x, y, group}) => ({x, y, group})),
  };
}
