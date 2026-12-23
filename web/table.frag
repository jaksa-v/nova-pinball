#version 300 es
// Draws one frame, as native/table.metal does on the Mac: adds up the lamp layers in their current colours,
// puts the moving parts in place, and ray traces the chrome ball against the result. Keep the two in step.
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;

const int W = 1280, H = 1680, GROUPS = 8, LAMPS = 30, CASTERS = 7;
const float PROBE_H = 128., PI = 3.14159265;
const int NEON = 1, INSERTS = 6;
const float REACH = 0.85, FIELD_Z = 0.03, LANE_X = 2.15;
const vec3 CHROME = vec3(0.86, 0.87, 0.9);

uniform vec4 F[90];                          // Picture.describe's frame
#define EYE F[0]
#define RIGHT F[1]
#define UP F[2]
#define BACK F[3]
#define BALL F[4]
#define PARTS F[5]
#define GAIN(g) F[9 + (g)].rgb
#define NEON_RIGHT F[17].rgb
#define LAMP(i) F[18 + (i)]
#define LAMP_AT(i) F[48 + (i)].xy
#define CASTER(i) F[78 + (i)]
#define PROBE(i) F[85 + (i)].xy

uniform int RAYS;                            // rays per ball pixel are this squared
uniform float SCALE;                         // canvas pixels per picture pixel, at most 1
uniform vec2 DEPTH;                          // a height's lowest value and its range
uniform float BASE;                          // art.json's a
uniform float TOP[GROUPS];                   // each layer's scale: log(1 + its brightest / a)
uniform float PROBE_TOP, PART_TOP;
uniform sampler2DArray layers, probes;
uniform sampler2D height, flip, flip_mask, flip_height, pull, pull_mask, pull_height;
uniform usampler2D near_a, near_b;           // per lamp group: the two nearest lamps and their shares

#ifdef NEAR
layout(location = 0) out uvec4 out_a;
layout(location = 1) out uvec4 out_b;
#else
out vec4 color;
#endif

vec3 stretch(vec3 c, float top) { return BASE * (exp(c * top) - 1.); }
float height_of(vec2 t) { return DEPTH.x + DEPTH.y * dot(t, vec2(65280, 255)) / 65535.; }

vec3 ray_to(vec2 p) { return normalize(RIGHT.xyz * ((p.x - RIGHT.w) / EYE.w) + UP.xyz * ((UP.w - p.y) / EYE.w) - BACK.xyz); }
vec2 project(vec3 q) {
    vec3 v = q - EYE.xyz;
    float z = -dot(v, BACK.xyz);
    return vec2(RIGHT.w + dot(v, RIGHT.xyz) / z * EYE.w, UP.w - dot(v, UP.xyz) / z * EYE.w);
}

// The moving part drawn at a pixel: 0 for none, 1 for the flippers, 2 for the plunger.
struct Part { int kind, k; float t; ivec2 at, size; };
Part part_at(ivec2 p) {
    for (int i = 0; i < 2; i++) {
        vec4 box = F[6 + i];
        ivec2 at = p - ivec2(box.xy), size = ivec2(box.zw);
        if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, size))) continue;
        float pos = i == 1 ? PARTS.z : p.x < int(PARTS.w) ? PARTS.x : PARTS.y;
        if (pos > 0.) return Part(i + 1, int(pos), fract(pos), at, size);
    }
    return Part(0, 0, 0., ivec2(0), ivec2(0));
}
ivec2 cell(Part a, int tile, int cols) { return ivec2(tile % cols, tile / cols) * a.size + a.at; }

// Light layer g with a part at its rendered position k, which starts at 1.
vec3 part_light(Part a, int k, int g) {
    int tile = (k - 1) * GROUPS + g;
    return stretch(a.kind == 1 ? texelFetch(flip, cell(a, tile, 4), 0).rgb : texelFetch(pull, cell(a, tile, 8), 0).rgb, PART_TOP);
}
bool part_moved(Part a, int k) {
    ivec2 at = a.at + ivec2(0, (k - 1) * a.size.y);
    return k > 0 && (a.kind == 1 ? texelFetch(flip_mask, at, 0).r : texelFetch(pull_mask, at, 0).r) > 0.5;
}

// The world position a pixel shows.
vec3 place_of(ivec2 p) {
    Part a = part_at(p);
    float z;
    int k = int(float(a.k) + a.t + 0.5);
    if (a.kind != 0 && k > 0) {
        ivec2 at = a.at + ivec2(0, (k - 1) * a.size.y);
        z = height_of(a.kind == 1 ? texelFetch(flip_height, at, 0).rg : texelFetch(pull_height, at, 0).rg);
    } else z = height_of(texelFetch(height, p, 0).rg);
    vec3 d = ray_to(vec2(p) + 0.5);
    return EYE.xyz + d * ((z - EYE.z) / d.z);
}

#ifdef NEAR
// Lamps never move, so which ones light each pixel is worked out once.
uvec4 nearest(vec2 p, int group) {
    int a = 0, b = 0;
    float wa = 0., wb = 0.;
    for (int i = 0; i < LAMPS; i++) {
        if (int(LAMP(i).w) != group) continue;
        vec2 d = p - LAMP_AT(i);
        float w = 1. / (dot(d, d) + 0.002);
        w *= w;
        if (w > wa) { b = a; wb = wa; a = i; wa = w; } else if (w > wb) { b = i; wb = w; }
    }
    return uvec4(a, b, uint(255. * wa / (wa + wb) + 0.5), uint(255. * wb / (wa + wb) + 0.5));
}
void main() {
    vec3 d = ray_to(vec2(ivec2(gl_FragCoord.xy)) + 0.5);
    vec2 p = (EYE.xyz + d * ((height_of(texelFetch(height, ivec2(gl_FragCoord.xy), 0).rg) - EYE.z) / d.z)).xy;
    out_a = nearest(p, 0);
    out_b = nearest(p, 1);
}
#else

vec3 neon_at(float x) { return mix(GAIN(NEON), NEON_RIGHT, smoothstep(-1.7, 1.7, x)); }

// Playfield lamps are rendered together, but each one's light stays close to it. So whichever
// lamps are nearest decide the colour.
void lamps_at(vec2 p, out vec3 a, out vec3 b) {
    vec4 sa = vec4(0), sb = vec4(0);
    for (int i = 0; i < LAMPS; i++) {
        vec2 d = p - LAMP_AT(i);
        float w = 1. / (dot(d, d) + 0.002);
        vec4 c = vec4(LAMP(i).rgb, 1) * w * w;
        if (LAMP(i).w < 0.5) sa += c; else sb += c;
    }
    a = sa.rgb / sa.w;
    b = sb.rgb / sb.w;
}

// The same from the table worked out by the NEAR pass.
vec3 near_lamps(ivec2 p, int group) {
    uvec4 n = group == 0 ? texelFetch(near_a, p, 0) : texelFetch(near_b, p, 0);
    return LAMP(int(n.x)).rgb * (float(n.z) / 255.) + LAMP(int(n.y)).rgb * (float(n.w) / 255.);
}

// How much of light g still reaches playfield point q past the ball.
float unshadowed(int g, vec3 q) {
    float r = BALL.w;
    vec3 to = BALL.xyz - q;
    float d2 = max(dot(to, to), r * r);
    float sky = r * r * r / (d2 * sqrt(d2)); // the share of the sky the ball hides
    float blocked = 0., count = 0., fade = 1. - smoothstep(REACH * 0.6, REACH, length(to.xy));
    for (int i = 0; i < CASTERS; i++) {
        if (int(CASTER(i).w) != g) continue;
        count += 1.;
        vec3 ray = CASTER(i).xyz - q;
        float len = length(ray), t = dot(to, ray / len);
        if (t <= 0. || t >= len) continue;
        float blur = 0.015 + 0.2 * t / len;  // a shadow softens away from the ball
        blocked += 1. - smoothstep(r - blur, r + blur, length(to - ray / len * t));
    }
    if (count == 0.) return 1. - sky * 0.9;
    return (1. - fade * blocked / count * 0.9) * (1. - sky * 0.6);
}

// The table's own light at a pixel, less what the ball blocks when it shows the playfield near it.
// `grain` hides the steps of the 8-bit layers.
vec3 lit(vec2 at, vec3 q, bool shaded, float grain) {
    ivec2 p = ivec2(at);
    Part a = part_at(p);
    bool lo = a.kind != 0 && part_moved(a, a.k), hi = a.kind != 0 && a.t > 0. && part_moved(a, a.k + 1);
    vec3 c = vec3(0);
    for (int g = 0; g < GROUPS; g++) {
        vec3 v = stretch(textureLod(layers, vec3(at / vec2(W, H), g), 0.).rgb + grain, TOP[g]);
        if (lo || hi) v = mix(lo ? part_light(a, a.k, g) : v, hi ? part_light(a, a.k + 1, g) : v, a.t);
        vec3 k = g == NEON ? neon_at(q.x) : g >= INSERTS ? near_lamps(p, g - INSERTS) : GAIN(g);
        c += max(v, 0.) * k * (shaded ? unshadowed(g, q) : 1.);
    }
    return c;
}

float fresnel(float c, float f0) { return f0 + (1. - f0) * pow(1. - clamp(c, 0., 1.), 5.); }

// Distance along d to the ball, or -1.
float sphere(vec3 from, vec3 d) {
    vec3 to = BALL.xyz - from;
    float along = dot(to, d);
    vec3 off = to - d * along;
    float h = BALL.w * BALL.w - dot(off, off);
    return along <= 0. || h <= 0. ? -1. : along - sqrt(h);
}

float exit_at(float at, float dir, float lo, float hi) { return abs(dir) < 1e-4 ? 1e5 : max(((dir > 0. ? hi : lo) - at) / dir, 0.); }

// One surround view. Rays that meet a side wall are bent toward where they land, so the walls slide
// past in the chrome as the ball rolls.
vec3 surround(int i, vec2 walls, vec3 hit, vec3 r) {
    vec3 from = vec3(PROBE(i), 0.16);
    vec3 land = hit + r * min(exit_at(hit.x, r.x, walls.x, walls.y), exit_at(hit.y, r.y, -4.3, 4.7));
    vec3 d = normalize(mix(normalize(land - from), r, smoothstep(0.4, 1.4, land.z)));
    vec2 uv = vec2(atan(d.x, d.y) / (2. * PI) + 0.5, clamp(0.5 - asin(clamp(d.z, -1., 1.)) / PI, 0.5 / PROBE_H, 1. - 0.5 / PROBE_H));
    vec3 a, b, c = vec3(0);
    lamps_at(land.xy, a, b);
    for (int g = 0; g < GROUPS; g++) {
        vec3 v = stretch(textureLod(probes, vec3(uv, g * 5 + i), 0.).rgb, PROBE_TOP);
        c += v * (g == NEON ? neon_at(land.x) : g == INSERTS ? a : g > INSERTS ? b : GAIN(g));
    }
    return c;
}
vec3 between(int first, int last, vec2 walls, vec3 hit, vec3 r) {
    int i = first;
    if (i + 1 < last && BALL.y < PROBE(i + 1).y) i++;
    float top = PROBE(i).y, low = PROBE(i + 1).y;
    return mix(surround(i, walls, hit, r), surround(i + 1, walls, hit, r), clamp((top - BALL.y) / (top - low), 0., 1.));
}

// What the chrome shows at surface point hit, seen along d.
vec3 mirror(vec3 hit, vec3 d) {
    vec3 n = (hit - BALL.xyz) / BALL.w, r = reflect(d, n);
    vec3 tint = mix(CHROME, vec3(1), fresnel(-dot(d, n), 0.));
    if (r.z < -0.02) {
        vec3 q = hit - r * (hit.z / r.z);
        vec2 p = project(q);
        if (abs(q.x) < 2.55 && q.y > -3.95 && q.y < 4.5 && all(greaterThanEqual(p, vec2(0))) && p.x < float(W) && p.y < float(H)) return lit(floor(p) + 0.5, q, true, 0.) * tint;
    }
    float lane = BALL.x > LANE_X ? 1. - smoothstep(1.3, 2.1, BALL.y) : 0.;
    vec3 c = vec3(0);
    if (lane < 1.) c += between(0, 2, vec2(-2.55, 2.55), hit, r) * (1. - lane);
    if (lane > 0.) c += between(3, 4, vec2(2.17, 2.6), hit, r) * lane;
    // A soft lamp overhead that only the ball sees, so it never gets lost in a dark theme.
    c += 0.05 * (0.4 + r.z) + 0.75 * smoothstep(0.88, 0.95, dot(r, normalize(vec3(-0.35, -0.1, 0.93))));
    return c * tint;
}

vec3 shade(vec2 at, float grain) {
    ivec2 p = ivec2(at);
    vec3 place = place_of(p);
    float gap = length(place.xy - BALL.xy);
    bool field = place.z < FIELD_Z && place.z > -0.05;
    vec3 light = lit(at, place, field && gap < REACH, grain);
    if (gap > REACH) return light;
    vec3 eye = EYE.xyz, d = ray_to(at);
    float along = dot(BALL.xyz - eye, d);
    bool ball = length(eye + d * along - BALL.xyz) < BALL.w + along / EYE.w && dot(place - eye, d) > along - BALL.w * 0.5;
    if (!ball && !field) return light;
    vec3 sum = vec3(0);
    float weight = 0., cover = 0.;
    for (int k = 0; k < RAYS * RAYS; k++) {
        vec3 e = ray_to(at + ((vec2(k % RAYS, k / RAYS) + 0.5) / float(RAYS) - 0.5) / SCALE), from = eye;
        if (!ball) { from = eye + e * ((place.z - eye.z) / e.z); e.z = -e.z; } // the ball, seen in the clear coat
        float t = sphere(from, e);
        if (t < 0.) continue;
        vec3 c = mirror(from + e * t, e);
        float m = 1. / (1. + max(c.x, max(c.y, c.z))); // stops one very bright sample turning a whole pixel white
        sum += c * m;
        weight += m;
        cover += ball ? 1. : fresnel(e.z, 0.04);
    }
    if (weight <= 0.) return light;
    cover /= float(RAYS * RAYS);
    return light * (1. - cover) + sum / weight * cover;
}

void main() {
    vec2 spot = gl_FragCoord.xy, at = vec2(spot.x / SCALE, float(H) - spot.y / SCALE);
    float noise = fract(52.9829189 * fract(dot(at * SCALE, vec2(0.06711056, 0.00583715)))) - 0.5;
    vec3 x = shade(at, noise / 255.);
    vec3 t = clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0., 1.); // filmic curve
    vec3 s = mix(t * 12.92, 1.055 * pow(max(t, 1e-5), vec3(1. / 2.4)) - 0.055, step(0.0031308, t));
    color = vec4(s + noise / 255., 1);       // hides banding in dark glows
}
#endif
