// Renders one linear picture per lamp group, a position map, and the surround views the ball reflects.
// params: {percentage, samples, out, only: 'probes' to redo just the surround views}
const pct = params.percentage ?? 100, samples = params.samples ?? 384, out = params.out ?? 'blender/out/full';
const scene = C.scene, cy = scene.cycles, cam = scene.camera, dir = '/Users/jaksa/Code/pinball/' + out;
const GROUPS = ['room', 'neon', 'bumper_0', 'bumper_1', 'bumper_2', 'slings', 'inserts_a', 'inserts_b'];
const PROBES = [[-0.25, 2.4], [-0.25, -0.9], [-0.25, -3.25], [2.38, 0.6], [2.38, -3.6]]; // the last two stand in the plunger lane
const all = params.only !== 'probes';
fs.write(out + '/.keep', '');
function light(group) {
  for (const m of D.materials) if (m['lamp']) m.node_tree.nodes.get('Principled BSDF').inputs.get('Emission Strength').default_value = m['lamp'] === group ? m['power'] : 0;
  for (const o of D.objects) if (o['lamp']) o.hide_render = o['lamp'] !== group;
  scene.world.node_tree.nodes.get('Background').inputs.get('Strength').default_value = group === 'room' ? 0.03 : 0;
}
const is = scene.render.image_settings;
is.file_format = 'OPEN_EXR'; is.color_mode = 'RGB'; is.color_depth = '16'; is.exr_codec = 'NONE';
scene.view_layers[0].cycles.denoising_store_passes = false;
cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; cy.adaptive_threshold = 0.004;
const shot = (name, o) => ba.render.frame({path: `${dir}/${name}.exr`, attach: 'none', ...o});
const times = {};
if (all) for (const g of GROUPS) { light(g); times[g] = Math.round((await shot(g, {percentage: pct, samples, bloom: g === 'room' ? false : {threshold: 0.9, strength: 0.3, size: 8}})).render_ms); }

const pc = D.cameras.new('probe'); pc.type = 'PANO'; pc.panorama_type = 'EQUIRECTANGULAR'; pc.clip_start = 0.02;
const po = D.objects.new('probe', pc); scene.collection.objects.link(po); po.rotation_euler = [Math.PI / 2, 0, 0];
for (const [i, [x, y]] of PROBES.entries()) {
  po.location = [x, y, 0.16];
  for (const g of GROUPS) { light(g); await shot(`probe${i}_${g}`, {camera: 'probe', width: 256, height: 128, percentage: 100, samples: 512}); }
}
D.objects.remove(po);

// Where in the table each pixel looks: its colour is a world position.
const m = D.materials.new('position'); m.use_nodes = true; const t = m.node_tree; t.nodes.clear();
const geo = t.nodes.new('ShaderNodeNewGeometry'), em = t.nodes.new('ShaderNodeEmission'), mo = t.nodes.new('ShaderNodeOutputMaterial');
t.links.new(geo.outputs.get('Position'), em.inputs.get('Color')); t.links.new(em.outputs.get('Emission'), mo.inputs.get('Surface'));
light('none'); scene.view_layers[0].material_override = m; cy.use_denoising = false; cy.pixel_filter_type = 'BOX'; cy.filter_width = 0.01; cy.sample_clamp_indirect = 0;
if (all) await shot('position', {percentage: pct, samples: 1});
scene.view_layers[0].material_override = null; cy.use_denoising = true; cy.pixel_filter_type = 'BLACKMAN_HARRIS'; cy.filter_width = 1.5;

const M = cam.matrix_world, col = c => [0, 1, 2].map(r => M[r][c]), W = Math.round(1280 * pct / 100), H = Math.round(1680 * pct / 100);
const focal = cam.data.lens / cam.data.sensor_height * H;
fs.write(out + '/view.json', JSON.stringify({w: W, h: H, eye: col(3), right: col(0), up: col(1), back: col(2), focal, cx: W / 2 - cam.data.shift_x * H, cy: H / 2 + cam.data.shift_y * H, groups: GROUPS, probes: PROBES}));
return {times, focal};
