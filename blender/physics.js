// Rewrites only the collision shapes, without rebuilding the models.
import * as L from './layout.js';
fs.write('assets/layout.json', JSON.stringify(L.physics()));
return L.physics().walls.length;
