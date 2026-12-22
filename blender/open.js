// Reopens the built table, so layers.js can run without rebuilding it.
await ba.session.open({path: '/Users/jaksa/Code/pinball/blender/table.blend'});
return {device: C.scene.cycles.device, objects: D.objects.length};
