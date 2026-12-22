// Builds the whole table. Every lamp is white: the game colours them.
import * as L from './layout.js';
const {XC} = L;
await ba.session.reset({width: 1280, height: 1680, fps: 60});
for (const o of Array.from(D.objects)) D.objects.remove(o);
const scene = C.scene, root = scene.collection;

// ---- materials
const hex = h => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).concat(1);
const mats = {};
function mat(name, color, o = {}) {
  if (mats[name]) return mats[name];
  const m = D.materials.new(name); m.use_nodes = true;
  const b = m.node_tree.nodes.get('Principled BSDF');
  const set = (k, v) => { b.inputs.get(k).default_value = v; };
  set('Base Color', typeof color === 'string' ? hex(color) : color);
  set('Roughness', o.rough ?? 0.4); set('Metallic', o.metal ?? 0);
  set('Coat Weight', o.coat ?? 0); set('Coat Roughness', o.coatRough ?? 0.03);
  set('Transmission Weight', o.trans ?? 0); set('IOR', o.ior ?? 1.5);
  set('Subsurface Weight', o.sss ?? 0);
  if (o.sss) { set('Subsurface Radius', [1, 1, 1]); set('Subsurface Scale', 0.1); }
  if (o.group) { set('Emission Color', [1, 1, 1, 1]); set('Emission Strength', o.power); m['lamp'] = o.group; m['power'] = o.power + 0.0001; }
  return mats[name] = m;
}
const ART = {navy: '#0a1030', indigo: '#16245c', teal: '#0c6a74', aqua: '#3bb3ac', coral: '#d8432f', mustard: '#eaa22c', cream: '#f3e4c4', plum: '#4a1746'};
const art = k => mat('art_' + k, ART[k], {rough: 0.45, coat: 1, coatRough: 0.035});
const chrome = mat('chrome', '#dfe3ea', {metal: 1, rough: 0.05});
const steel = mat('steel', '#a9afb8', {metal: 1, rough: 0.24});
const lacquer = mat('lacquer', '#08080b', {rough: 0.25, coat: 1});
const cream = mat('cream_plastic', '#f1e2c6', {rough: 0.3, coat: 0.6});
const rubber = mat('rubber', '#e9e2d2', {rough: 0.6});
const redRubber = mat('red_rubber', '#c9301f', {rough: 0.5});
const acrylic = mat('acrylic', '#f2eee6', {rough: 0.12, trans: 0.75, coat: 0.5});

// ---- geometry helpers
function add(name, data, m) { const o = D.objects.new(name, data); if (m) data.materials.append(m); root.objects.link(o); return o; }
function mesh(name, verts, faces, m, smooth) {
  const me = D.meshes.new(name); me.from_pydata(verts, [], faces); me.update();
  if (smooth) me.shade_smooth(); return add(name, me, m);
}
function lathe(name, x, y, profile, m, n = 64) {
  const v = [], f = [];
  for (const [r, z] of profile) for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; v.push([x + r * Math.cos(a), y + r * Math.sin(a), z]); }
  for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push([k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i]); }
  const o = mesh(name, v, f, m, true);
  const md = o.modifiers.new('split', 'EDGE_SPLIT'); md.split_angle = 0.7; return o;
}
function spline(cu, pts, z, closed) {
  const s = cu.splines.new('POLY'); s.points.add(pts.length - 1);
  pts.forEach((p, i) => { s.points[i].co = [p[0], p[1], p[2] ?? z, 1]; }); s.use_cyclic_u = !!closed; return s;
}
function tube(name, pts, z, r, m, closed) {
  const cu = D.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 6; cu.use_fill_caps = true;
  spline(cu, pts, z, closed); return add(name, cu, m);
}
// A flat shape (with holes) standing from z0 to z1 with softened edges.
function slab(name, loops, z0, z1, m, bevel = 0.012) {
  const cu = D.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH';
  for (const l of loops) spline(cu, l, 0, true);
  cu.bevel_depth = bevel; cu.bevel_resolution = 3; cu.offset = -bevel; cu.extrude = (z1 - z0) / 2 - bevel;
  const o = add(name, cu, m); o.location = [0, 0, (z0 + z1) / 2]; return o;
}
// The outline of a fat line from a to b, with its own radius at each end.
function capsule([a, b], ra, rb = ra, n = 14) {
  const t = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
  return [...L.arc(b[0], b[1], rb, t - 90, t + 90, n), ...L.arc(a[0], a[1], ra, t + 90, t + 270, n)];
}
const circle = (x, y, r, n = 72) => L.arc(x, y, r, 0, 360 - 360 / n, n - 1);
// Flat artwork, layered by tiny height steps.
let level = 0;
function paint(k, pts, m) {
  level += 1; const z = 0.0004 * level;
  return mesh('art' + level, pts.map(([x, y]) => [x, y, z]), [pts.map((_, i) => i)], m ?? art(k));
}
function ring(k, x, y, r0, r1, a0 = 0, a1 = 360, m) {
  level += 1; const z = 0.0004 * level, n = 96;
  const v = [...L.arc(x, y, r1, a0, a1, n), ...L.arc(x, y, r0, a0, a1, n)].map(([p, q]) => [p, q, z]);
  return mesh('art' + level, v, Array.from({length: n}, (_, i) => [i, i + 1, n + 2 + i, n + 1 + i]), m ?? art(k));
}
function clip(pts, x0, x1, y0, y1) {
  for (const [ax, lim, s] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length], dp = s * (p[ax] - lim), dq = s * (q[ax] - lim);
      if (dp >= 0) out.push(p);
      if (dp * dq < 0) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    pts = out;
  }
  return pts;
}
const font = D.fonts.load('/System/Library/Fonts/Supplemental/Futura.ttc');
function text(s, x, y, size, m, z, rot = 0) {
  const cu = D.curves.new('text_' + s, 'FONT'); cu.body = s; cu.font = font; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER';
  const o = add('text_' + s, cu, m); level += 1; o.location = [x, y, z ?? 0.0004 * level]; o.rotation_euler = [0, 0, rot]; return o;
}
const star = (x, y, r, n = 4, k = 0.28, rot = 90) => Array.from({length: n * 2}, (_, i) => {
  const a = (rot + 180 * i / n) * Math.PI / 180, q = i % 2 ? r * k : r; return [x + q * Math.cos(a), y + q * Math.sin(a)]; });

// ---- playfield artwork
paint('navy', [[-2.75, -5.1], [2.75, -5.1], [2.75, 4.95], [-2.75, 4.95]]);
for (let i = 0; i < 26; i++) {
  const a = i * 360 / 52 * 2, p = [XC, -3.2], q = L.arc(p[0], p[1], 11, a, a + 360 / 52, 1);
  const c = clip([p, ...q], -2.62, 2.12, -5, 4.9); if (c.length > 2) paint(i % 2 ? 'indigo' : 'teal', c);
}
const PX = XC, PY = 1.5;                         // the planet behind the bumpers
paint('cream', circle(PX, PY, 1.74, 128)); paint('coral', circle(PX, PY, 1.68, 128));
for (let i = 0; i < 6; i++) {                     // bands across it
  const y = -1.3 + i * 0.46, w = Math.sqrt(1.68 ** 2 - y * y), h = 0.05 + 0.03 * i, w2 = Math.sqrt(1.68 ** 2 - (y + h) ** 2);
  paint('mustard', [[PX - w, PY + y], [PX + w, PY + y], [PX + w2, PY + y + h], [PX - w2, PY + y + h]]);
}
for (const [x, y] of L.bumpers) { paint('cream', circle(x, y, 0.6)); paint('navy', circle(x, y, 0.565)); }
ring('cream', 0, L.ARCH_Y, 2.2, 2.23, 12, 168); ring('mustard', 0, L.ARCH_Y, 2.1, 2.15, 18, 162);
const S = [[-2.2, 1.0, .1], [-2.3, 1.75, .06], [1.85, 1.0, .09], [1.75, 2.9, .07], [-2.05, 2.7, .1], [-1.7, -.75, .08], [1.2, -.85, .1], [-2.05, -1.0, .05], [1.6, -1.05, .06], [-.25, 4.45, .09], [.8, 4.2, .06], [-1.3, 4.15, .06], [1.75, .75, .04], [-2.0, .55, .05]];
for (const [x, y, r] of S) paint('cream', star(x, y, r * 1.5));
for (const s of [-1, 1]) {                        // lower lanes and a frame round the slingshots
  const X = v => XC + s * v;
  paint('plum', [[X(2.33), -1.3], [X(1.98), -1.3], [X(1.98), -3.3], [X(2.33), -3.3]]);
  paint('coral', [[X(1.88), -1.3], [X(1.55), -1.3], [X(1.55), -2.6], [X(1.88), -2.6]]);
  for (let i = 0; i < 3; i++) {                   // the kickback's arrows
    const y = -2.75 + i * .24, x = X(2.17), w = .11;
    paint(i % 2 ? 'cream' : 'mustard', [[x - w, y - .1], [x, y], [x + w, y - .1], [x + w, y - .03], [x, y + .07], [x - w, y - .03]]);
  }
  paint('mustard', [[X(1.5), -1.2], [X(1.5), -2.58], [X(.55), -3.2], [X(.95), -2.3]]);
  paint('navy', [[X(1.46), -1.42], [X(1.46), -2.54], [X(.66), -3.06], [X(1.02), -2.24]]);
}
text('NOVA', XC, -0.62, 0.92, art('cream')); text('NOVA', XC + 0.025, -0.6, 0.92, art('coral'));
paint('teal', [[2.22, -5], [2.6, -5], [2.6, 2.1], [2.22, 2.1]]);
for (let i = 0; i < 9; i++) paint(i % 2 ? 'cream' : 'mustard', [[2.27, -3.2 + i * .5], [2.4, -3.0 + i * .5], [2.53, -3.2 + i * .5], [2.53, -3.1 + i * .5], [2.4, -2.9 + i * .5], [2.27, -3.1 + i * .5]]);

// ---- lamps set into the playfield, in two alternating groups
const insert = g => mat('insert_' + g, '#efe6d2', {rough: 0.3, coat: 1, coatRough: 0.03, group: g, power: 5});
const G = ['inserts_a', 'inserts_b'];
const lamp = (pts, frame, g) => { paint('cream', frame); paint(null, pts, insert(g)); };
const STAR = [XC, -1.75];
paint('cream', star(...STAR, .42, 5, .42)); paint(null, star(...STAR, .36, 5, .42), insert(G[0]));
for (const {kind, x, y, group: g} of L.lamps) {
  if (kind === 'ring') lamp(circle(x, y, .085, 32), circle(x, y, .11, 32), G[g]);
  if (kind === 'lane') lamp(circle(x, y, .12, 32), circle(x, y, .15, 32), G[g]);
  if (kind === 'side') lamp(circle(x, y, .09, 32), circle(x, y, .115, 32), G[g]);
  if (kind === 'arrow') { const s = x < XC ? -1 : 1, t = (d, k) => [[x + s * d, y], [x - s * k, y - k], [x - s * k, y + k]]; lamp(t(.13, .09), t(.19, .125), G[g]); }
  if (kind === 'chevron') { const w = .2; paint(null, [[XC - w, y - .09], [XC, y], [XC + w, y - .09], [XC + w, y - .04], [XC, y + .07], [XC - w, y - .04]], insert(G[g])); }
}

// ---- cabinet, walls and rails
const H = 0.52;
const box = [[-2.86, -5.16], [2.86, -5.16], [2.86, 5.06], [-2.86, 5.06]];
slab('cabinet_rail', [box, L.outer], 0, H, lacquer, 0.03);
slab('cabinet_body', [box], -1.2, -0.01, lacquer, 0.03);
tube('trim_inner', L.outer, H + 0.01, 0.028, chrome); tube('trim_outer', box, H - 0.02, 0.035, chrome, true);
{ // steel ball guide around the inside
  const pts = L.outer.map(([x, y]) => { const dx = x, dy = Math.max(y - L.ARCH_Y, 0), d = Math.hypot(dx, dy); return [x - dx / d * 0.004, y - dy / d * 0.004]; });
  const n = pts.length, v = [...pts.map(p => [...p, 0]), ...pts.map(p => [...p, 0.3])];
  mesh('steel_guide', v, Array.from({length: n - 1}, (_, i) => [i, i + 1, n + i + 1, n + i]), steel, true);
}
slab('divider', [capsule(L.divider, 0.05)], 0, 0.4, lacquer); tube('divider_trim', L.divider, 0.41, 0.03, chrome);

// ---- neon round the top and sides
const neon = mat('neon', '#ffffff', {group: 'neon', power: 16});
const inset = 0.085, NR = L.WALL_X - inset;
tube('neon_tube', [[-NR, -1.2], ...L.arc(0, L.ARCH_Y, NR, 180, 0, 96), [NR, -1.2]], 0.43, 0.03, neon);
for (const a of [8, 40, 72, 108, 140, 172]) { const [p, q] = L.arc(0, L.ARCH_Y, NR - .04, a, a + 1, 1), o = L.arc(0, L.ARCH_Y, L.WALL_X, a, a + 1, 1)[0]; tube('clip', [p, o], 0.43, 0.045, chrome); }

// ---- bumpers
L.bumpers.forEach(([x, y], i) => {
  const g = 'bumper_' + i;
  const glow = mat('bumper_body_' + i, '#f4f0e8', {rough: 0.4, group: g, power: 9});
  const cap = mat('bumper_cap_' + i, '#f0ece4', {rough: 0.25, coat: 1, group: g, power: 2.2});
  lathe('skirt', x, y, [[0, .09], [.3, .1], [.41, .05], [.42, .03], [.4, .02], [0, .02]], cream);
  lathe('body', x, y, [[.25, .08], [.25, .4]], glow);
  lathe('ring', x, y, L.arc(.375, .27, .035, 0, 360, 16), chrome);
  for (const a of [45, 135, 225, 315]) { const [px, py] = L.arc(x, y, .34, a, a + 1, 1)[0]; tube('rod', [[px, py, .05], [px, py, .42]], 0, .018, chrome); }
  lathe('cap', x, y, [[0, .4], [.46, .4], [.5, .42], [.5, .45], [.47, .49], [.36, .54], [.2, .575], [0, .585]], cap);
  lathe('cap_trim', x, y, L.arc(.495, .43, .02, 0, 360, 12), chrome);
  const o = mesh('cap_star', star(x, y, .3, 8, .5).map(p => [...p, .60]), [[...Array(16).keys()]], mat('cap_star', ART.coral, {rough: .3, coat: 1}));
  const s = o.modifiers.new('t', 'SOLIDIFY'); s.thickness = 0.03; s.offset = -1;
  lathe('cap_nut', x, y, [[0, .66], [.05, .655], [.07, .63], [.075, .6]], chrome, 32);
});

// ---- posts, rubbers, slingshots
const post = (x, y, h = .4) => lathe('post', x, y, [[.0, h + .05], [.045, h + .045], [.06, h + .02], [.06, h], [.04, h - .01], [.04, .24], [.075, .22], [.075, .02], [.09, 0]], chrome, 32);
const slingGlow = mat('sling_bulb', '#ffffff', {group: 'slings', power: 26});
for (const tri of [L.slingL, L.slingR]) {
  for (const [x, y] of tri) post(x, y);
  tube('sling_rubber', tri, .17, .055, rubber, true);
  const c = [0, 1].map(k => tri.reduce((s, p) => s + p[k], 0) / 3), grow = q => tri.map(p => [c[0] + (p[0] - c[0]) * q, c[1] + (p[1] - c[1]) * q]);
  slab('sling_plastic', [grow(1.18)], .4, .43, acrylic, .008);
  const a = mesh('sling_art', grow(.82).map(p => [...p, .432]), [[0, 1, 2]], mat('sling_art', ART.coral, {rough: .35, coat: 1}));
  const b = mesh('sling_art2', grow(.45).map(p => [...p, .4335]), [[0, 1, 2]], mat('sling_art2', ART.cream, {rough: .35, coat: 1}));
  for (const t of [.25, .5, .75]) { const x = tri[0][0] + (tri[2][0] - tri[0][0]) * t, y = tri[0][1] + (tri[2][1] - tri[0][1]) * t; lathe('bulb', c[0] + (x - c[0]) * .55, c[1] + (y - c[1]) * .55, [[0, .27], [.04, .255], [.055, .2], [.04, .12], [.03, 0]], slingGlow, 24); }
}
for (const g of [L.guideL, L.guideR]) { const a = g[0], b = g[g.length - 1]; tube('guide', [[...a, 0], [...a, .17], [...g[1], .17], [...b, .17], [...b, 0]], 0, .045, chrome); }
for (const g of L.lanes) { slab('lane', [capsule(g, .05)], 0, .3, cream, .01); tube('lane_trim', g, .305, .035, chrome); }
L.targets.forEach(([a, b], i) => {
  const s = a[0] < 0 ? 1 : -1, x = a[0], y = (a[1] + b[1]) / 2;
  slab('target', [[[x - .04, a[1]], [x + .04, a[1]], [x + .04, b[1]], [x - .04, b[1]]]], .04, .36, mat(i % 2 ? 'target_b' : 'target_a', i % 2 ? ART.mustard : ART.coral, {rough: .3, coat: 1}), .015);
  const v = L.arc(y, .2, .08, 0, 345, 23).map(([p, q]) => [x + s * .042, p, q]); mesh('bullseye', v, [[...v.keys()]], cream);
});
for (const [side, f] of [['L', L.flipperL], ['R', L.flipperR]]) {
  slab('flipper_' + side, [capsule(f, .1, .06)], .06, .3, cream, .02); slab('flipper_' + side + '_rubber', [capsule(f, .12, .078)], .11, .24, redRubber, .02);
  lathe('flipper_cap', f[0][0], f[0][1], [[0, .34], [.05, .335], [.065, .31], [.065, .29]], chrome, 32);
}

// ---- apron, plunger, floor
const ap = [[-2.58, -5], [-2.58, -3.8], [XC - .75, -4.3], [XC + .75, -4.3], [2.08, -3.8], [2.08, -5]];
slab('apron', [ap], .4, .45, mat('apron', ART.plum, {rough: .3, coat: 1}), .012);
tube('apron_trim', ap.slice(1, 5), .45, .022, chrome);
text('NOVA', XC, -4.66, .42, mat('apron_text', ART.cream, {rough: .4, coat: 1}), .452);
for (const s of [-1, 1]) { const x = XC + s * 1.55, y = -4.55; mesh('card', [[x - .45, y - .28, .4515], [x + .45, y - .28, .4515], [x + .45, y + .28, .4515], [x - .45, y + .28, .4515]], [[0, 1, 2, 3]], mat('card', ART.cream, {rough: .6}));
  const ink = mat('ink', ART.navy, {rough: .6}); for (let i = 0; i < 4; i++) { const w = [.3, .36, .34, .22][i], yy = y + .15 - i * .1; mesh('line', [[x - w, yy, .4522], [x + w, yy, .4522], [x + w, yy + .025, .4522], [x - w, yy + .025, .4522]], [[0, 1, 2, 3]], ink); } }
tube('plunger', [[2.4, -5.0], [2.4, -4.28]], .16, .05, chrome); tube('plunger_tip', [[2.4, -4.36], [2.4, -4.27]], .16, .1, rubber);
tube('spring', L.spring(0), 0, .014, steel);
mesh('floor', [[-30, -30, -3], [30, -30, -3], [30, 30, -3], [-30, 30, -3]], [[0, 1, 2, 3]], mat('floor', '#15131a', {rough: .5}));

// ---- room light: two big soft boxes at the sides
function soft(name, loc, target, sx, sy, power) {
  const l = D.lights.new(name, 'AREA'); l.shape = 'RECTANGLE'; l.size = sx; l.size_y = sy; l.energy = power;
  const o = D.objects.new(name, l); root.objects.link(o); o.location = loc;
  o.rotation_euler = Vector(target).sub(Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); o['lamp'] = 'room'; o.visible_camera = true;
}
soft('key', [-7, -2, 8], [0, 0, 0], 3, 7, 520); soft('fill', [7.5, 2, 7], [0, 0, 0], 1.6, 8, 260); soft('back', [0, 11, 4.5], [0, 3, 0], 7, .8, 120);
const w = scene.world ?? D.worlds.new('World'); scene.world = w; w.use_nodes = true;
w.node_tree.nodes.get('Background').inputs.get('Color').default_value = [.5, .6, 1, 1]; w['power'] = 0.0301;
w.node_tree.nodes.get('Background').inputs.get('Strength').default_value = .03;

// ---- camera: aim, then choose lens and shift so the cabinet fills the frame
const cam = D.objects.new('cam', D.cameras.new('cam')); root.objects.link(cam); scene.camera = cam;
cam.location = [0, -10.2, 14.5]; cam.rotation_euler = Vector([0, -0.2, 0]).sub(cam.location).to_track_quat('-Z', 'Y').to_euler();
C.view_layer.update();
{
  const inv = cam.matrix_world.inverted(); let x = 0, lo = 9, hi = -9;
  for (const [px, py] of box) for (const pz of [-0.25, H]) { const p = inv.matmul(Vector([px, py, pz])), u = p.x / -p.z, v = p.y / -p.z; x = Math.max(x, Math.abs(u)); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const aspect = 1280 / 1680, tall = Math.max(hi - lo, 2 * x / aspect) * 1.015;   // frame height at distance 1
  cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 24; cam.data.lens = 24 / tall; cam.data.shift_y = (hi + lo) / 2 / tall;
}
C.view_layer.update();

// ---- render settings: raw linear light out
scene.render.engine = 'CYCLES'; const cy = scene.cycles;
cy.device = 'GPU'; cy.samples = 96; cy.use_denoising = true; cy.use_adaptive_sampling = true; cy.adaptive_threshold = .01;
cy.max_bounces = 10; cy.transmission_bounces = 8; cy.sample_clamp_indirect = 8; cy.caustics_reflective = false; cy.caustics_refractive = false; cy.blur_glossy = .3;
scene.view_settings.view_transform = 'Filmic'; 
fs.write('assets/layout.json', JSON.stringify(L.physics()));
await ba.session.save({path: '/Users/jaksa/Code/pinball/blender/table.blend'});
return {objects: Array.from(D.objects).length, lens: cam.data.lens, shift: cam.data.shift_y};
