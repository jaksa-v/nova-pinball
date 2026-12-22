// Renders the app icon: the ball inside the neon, on the table's sunburst. Writes mac/AppIcon.icon.
await ba.session.reset({width: 1024, height: 1024, fps: 60});
for (const o of Array.from(D.objects)) D.objects.remove(o);
const scene = C.scene, root = scene.collection;
const hex = h => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).concat(1);
function mat(name, color, o = {}) {
  const m = D.materials.new(name); m.use_nodes = true;
  const set = (k, v) => { m.node_tree.nodes.get('Principled BSDF').inputs.get(k).default_value = v; };
  set('Base Color', hex(color)); set('Roughness', o.rough ?? .4); set('Metallic', o.metal ?? 0); set('Coat Weight', o.coat ?? 0); set('Coat Roughness', .04);
  if (o.glow) { set('Emission Color', hex(color)); set('Emission Strength', o.glow); }
  return m;
}
const link = (name, data, m) => { const o = D.objects.new(name, data); data.materials.append(m); root.objects.link(o); return o; };
function flat(pts, z, m) { const me = D.meshes.new('art'); me.from_pydata(pts.map(([x, y]) => [x, y, z]), [], [pts.map((_, i) => i)]); me.update(); return link('art', me, m); }
const arc = (r, a0, a1, n) => Array.from({length: n + 1}, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [r * Math.cos(a), r * Math.sin(a)]; });

flat([[-3, -3], [3, -3], [3, 3], [-3, 3]], 0, mat('navy', '#0a1030', {rough: .7}));
const teal = mat('teal', '#0f7f8a', {rough: .7}), indigo = mat('indigo', '#26389a', {rough: .7});
for (let i = 0; i < 12; i++) flat([[0, 0], ...arc(3, i * 30 + 7.5, i * 30 + 22.5, 1)], .001, i % 2 ? indigo : teal);
flat(arc(.6, 0, 360, 96).slice(1), .002, mat('coral', '#d8432f', {rough: .7}));

// The neon: pink on the left, blue on the right, standing off the table.
const STEPS = 180, tubeAt = (a0, a1, m) => {
  const cu = D.curves.new('neon', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .045; cu.bevel_resolution = 8;
  const pts = arc(.8, a0, a1, 4), s = cu.splines.new('POLY'); s.points.add(pts.length - 1);
  pts.forEach(([x, y], i) => { s.points[i].co = [x, y, .12, 1]; }); link('neon', cu, m);
};
const pink = [1, .07, .36], blue = [.07, .62, 1];
for (let i = 0; i < STEPS; i++) {
  const mid = (i + .5) * 360 / STEPS * Math.PI / 180, u = Math.min(1, Math.max(0, .5 + Math.cos(mid) * .8)), t = u * u * (3 - 2 * u);
  const m = mat('neon' + i, '#000000', {}), b = m.node_tree.nodes.get('Principled BSDF').inputs;
  b.get('Emission Color').default_value = [...pink.map((p, k) => p + (blue[k] - p) * t), 1]; b.get('Emission Strength').default_value = 1.7;
  tubeAt(i * 360 / STEPS - .15, (i + 1) * 360 / STEPS + .15, m);
}

// The ball.
{
  const n = 128, k = 64, r = .5, v = [], f = [];
  for (let j = 0; j <= k; j++) for (let i = 0; i < n; i++) { const p = Math.PI * j / k, a = 2 * Math.PI * i / n; v.push([r * Math.sin(p) * Math.cos(a), r * Math.sin(p) * Math.sin(a), r + r * Math.cos(p)]); }
  for (let j = 0; j < k; j++) for (let i = 0; i < n; i++) { const q = (i + 1) % n; f.push([j * n + i, (j + 1) * n + i, (j + 1) * n + q, j * n + q]); }
  const me = D.meshes.new('ball'); me.from_pydata(v, [], f); me.update(); me.shade_smooth(); link('ball', me, mat('chrome', '#eef1f6', {metal: 1, rough: .03}));
}
function soft(loc, sx, sy, power, color) {
  const l = D.lights.new('soft', 'AREA'); l.shape = 'RECTANGLE'; l.size = sx; l.size_y = sy; l.energy = power; l.color = color;
  const o = D.objects.new('soft', l); root.objects.link(o); o.location = loc; o.rotation_euler = Vector([0, 0, 0]).sub(Vector(loc)).to_track_quat('-Z', 'Y').to_euler();
}
soft([-2.2, 3, 4.5], 1.5, 1.5, 95, [1, .97, .93]);
// What the chrome reflects: a sky that is brightest at the top left. Only reflections see it.
const w = scene.world ?? D.worlds.new('World'); scene.world = w; w.use_nodes = true;
{
  const t = w.node_tree, node = k => t.nodes.new('ShaderNode' + k), bg = t.nodes.get('Background');
  const tc = node('TexCoord'), dot = node('VectorMath'), range = node('MapRange'), ramp = node('ValToRGB'), lp = node('LightPath'), power = node('MapRange');
  dot.operation = 'DOT_PRODUCT'; dot.inputs.get(1).default_value = [-.33, .5, .8];
  range.inputs.get('From Min').default_value = -1; range.inputs.get('From Max').default_value = 1;
  const e = ramp.color_ramp.elements; ramp.color_ramp.interpolation = 'EASE';
  e[0].position = .3; e[0].color = [.004, .006, .04, 1]; e[1].position = 1; e[1].color = [1, 1, 1, 1];
  for (const [at, c] of [[.52, [.025, .025, .09, 1]], [.66, [.13, .14, .3, 1]], [.8, [.36, .39, .54, 1]], [.93, [.72, .77, .9, 1]]]) e.new(at).color = c;
  power.inputs.get('To Min').default_value = .07; power.inputs.get('To Max').default_value = 1.15;
  const wire = (x, i, y, j) => t.links.new(x.outputs.get(i), y.inputs.get(j));
  wire(tc, 'Generated', dot, 0); wire(dot, 'Value', range, 'Value'); wire(range, 'Result', ramp, 'Fac'); wire(ramp, 'Color', bg, 'Color');
  wire(lp, 'Is Glossy Ray', power, 'Value'); wire(power, 'Result', bg, 'Strength');
}
const cam = D.objects.new('cam', D.cameras.new('cam')); root.objects.link(cam); scene.camera = cam;
cam.location = [0, -1.1, 6]; cam.rotation_euler = Vector([0, .02, .1]).sub(cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 36 / 2.12 * 6; 
scene.render.engine = 'CYCLES'; const cy = scene.cycles; cy.device = 'GPU'; cy.use_denoising = true; cy.sample_clamp_indirect = 8;
scene.view_settings.view_transform = 'Standard';
const path = '/Users/jaksa/Code/pinball/' + (params.out ?? 'mac/AppIcon.icon/Assets/ball.png');
return (await ba.render.frame({path, attach: 'none', percentage: 100, samples: params.samples ?? 512, bloom: {threshold: 1, strength: .4, size: 7}})).render_ms;
