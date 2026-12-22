// Renders the moving parts at every position, in the light of every lamp group: just the patch of the
// picture each one can change. params: {samples, out, groups, only}
import * as L from './layout.js';
const samples = params.samples ?? 256, out = params.out ?? 'blender/out/parts', dir = '/Users/jaksa/Code/pinball/' + out;
const scene = C.scene, cy = scene.cycles, r = scene.render, W = 1280, H = 1680;
const GROUPS = params.groups ?? ['room', 'neon', 'bumper_0', 'bumper_1', 'bumper_2', 'slings', 'inserts_a', 'inserts_b'];
fs.write(out + '/.keep', '');
function light(group) {
  for (const m of D.materials) if (m['lamp']) m.node_tree.nodes.get('Principled BSDF').inputs.get('Emission Strength').default_value = m['lamp'] === group ? m['power'] : 0;
  for (const o of D.objects) if (o['lamp']) o.hide_render = o['lamp'] !== group;
  scene.world.node_tree.nodes.get('Background').inputs.get('Strength').default_value = group === 'room' ? 0.03 : 0;
}
const is = r.image_settings;
is.file_format = 'OPEN_EXR'; is.color_mode = 'RGB'; is.color_depth = '16'; is.exr_codec = 'NONE';
cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; cy.adaptive_threshold = 0.004; cy.seed = 7;

function flippers(t) {
  for (const [side, f, s] of [['L', L.flipperL, 1], ['R', L.flipperR, -1]]) for (const n of ['', '_rubber']) {
    const o = D.objects.get('flipper_' + side + n), a = s * t * L.FLIP, [x, y] = f[0];
    o.rotation_euler = [0, 0, a];
    o.location = [x - x * Math.cos(a) + y * Math.sin(a), y - x * Math.sin(a) - y * Math.cos(a), o.location.z];
  }
}
function plunger(t) {
  for (const n of ['plunger', 'plunger_tip']) D.objects.get(n).location = [0, -t * L.PULL, 0];
  const s = D.objects.get('spring').data.splines[0]; L.spring(t * L.PULL).forEach((p, i) => { s.points[i].co = [...p, 1]; });
}
const PARTS = [
  {name: 'flippers', move: flippers, frames: 9, box: [320, 1176, 856, 1424]},
  {name: 'plunger', move: plunger, frames: 6, box: [1088, 1344, 1208, 1600]},
];
const position = D.materials.new('position'); position.use_nodes = true;
{ const t = position.node_tree; t.nodes.clear();
  const geo = t.nodes.new('ShaderNodeNewGeometry'), em = t.nodes.new('ShaderNodeEmission'), mo = t.nodes.new('ShaderNodeOutputMaterial');
  t.links.new(geo.outputs.get('Position'), em.inputs.get('Color')); t.links.new(em.outputs.get('Emission'), mo.inputs.get('Surface')); }
const times = {};
r.use_border = true; r.use_crop_to_border = true;
for (const p of PARTS) {
  const [x0, y0, x1, y1] = p.box;
  r.border_min_x = x0 / W; r.border_max_x = x1 / W; r.border_min_y = 1 - y1 / H; r.border_max_y = 1 - y0 / H;
  let ms = 0;
  for (let k = 0; k < p.frames; k++) {
    if (params.only && !params.only.includes(k)) continue;
    p.move(k / (p.frames - 1)); C.view_layer.update();
    for (const g of GROUPS) { light(g); ms += (await ba.render.frame({path: `${dir}/${p.name}_${k}_${g}.exr`, attach: 'none', percentage: 100, samples, bloom: false})).render_ms; }
    light('none'); scene.view_layers[0].material_override = position; cy.use_denoising = false; cy.pixel_filter_type = 'BOX'; cy.filter_width = 0.01; const c = cy.sample_clamp_indirect; cy.sample_clamp_indirect = 0;
    await ba.render.frame({path: `${dir}/${p.name}_${k}_position.exr`, attach: 'none', percentage: 100, samples: 1, bloom: false});
    scene.view_layers[0].material_override = null; cy.use_denoising = true; cy.pixel_filter_type = 'BLACKMAN_HARRIS'; cy.filter_width = 1.5; cy.sample_clamp_indirect = c;
  }
  p.move(0); times[p.name] = Math.round(ms);
}
r.use_border = false; r.use_crop_to_border = false;
fs.write(out + '/parts.json', JSON.stringify(PARTS.map(({name, frames, box}) => ({name, frames, x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1]}))));
return {times};
