// Draws one frame: adds up the prerendered lamp layers in their current colours, puts the moving
// parts in place, and ray traces the chrome ball against the result.
#include <metal_stdlib>
using namespace metal;

constant int W = 1280, H = 1680, GROUPS = 8, LAMPS = 30, CASTERS = 7, PROBE_W = 256, PROBE_H = 128;
constant int NEON = 1, INSERTS = 6;
constant float REACH = 0.85, FIELD_Z = 0.03, LANE_X = 2.15;
constant int RAYS = 4;                       // rays per ball pixel are this squared
constant float3 CHROME = float3(0.86, 0.87, 0.9);

// Must match Frame in stage.blood.
struct Frame {
    float4 eye, right, up, back;             // w holds focal, cx, cy
    float4 ball;                             // centre and radius
    float4 parts;                            // left flipper, right flipper, plunger; w is the flippers' split column
    float4 flip_box, pull_box;               // x, y, w, h in pixels
    float4 frames;                           // positions rendered for the flippers and the plunger
    float4 gain[8];
    float4 neon_right;                       // gain[NEON] is the left end of the tube
    float4 lamp[30];                         // colour; w is the lamp group, 0 or 1
    float4 lamp_at[30];
    float4 caster[7];                        // where each light shines from; w is its group
    float4 probe[5];
};

struct Scene {
    constant Frame &f;
    texture2d_array<half> layers;
    device const half *place;
    device const half *probes;
    device const half *flip;
    device const half *flip_place;
    device const half *pull;
    device const half *pull_place;
    device const uchar4 *near;               // per pixel and lamp group: the two nearest lamps and their shares
};

static float3 planar(device const half *b, long at, int w) { return float3(b[at], b[at + w], b[at + 2 * w]); }

struct Patch { bool hit; int w, h; int2 at; float pos; };

static Patch flipper_patch(constant Frame &f, int2 p) {
    int2 at = p - int2(f.flip_box.xy), size = int2(f.flip_box.zw);
    return {all(at >= 0) && all(at < size), size.x, size.y, at, p.x < int(f.parts.w) ? f.parts.x : f.parts.y};
}
static Patch plunger_patch(constant Frame &f, int2 p) {
    int2 at = p - int2(f.pull_box.xy), size = int2(f.pull_box.zw);
    return {all(at >= 0) && all(at < size), size.x, size.y, at, f.parts.z};
}

// How a moving part changes light layer g here, between its two nearest rendered positions.
static float3 change(device const half *d, Patch p, int g) {
    int k = int(p.pos);
    float t = p.pos - k;
    long size = long(p.w) * p.h * 3, row = long(p.at.y) * p.w * 3 + p.at.x;
    float3 c = k > 0 ? planar(d, (k * GROUPS + g) * size + row, p.w) * (1 - t) : float3(0);
    return t > 0 ? c + planar(d, ((k + 1) * GROUPS + g) * size + row, p.w) * t : c;
}

// The world position a pixel shows.
static float3 place_of(thread const Scene &s, int2 p) {
    Patch a = flipper_patch(s.f, p);
    device const half *d = s.flip_place;
    if (!a.hit) { a = plunger_patch(s.f, p); d = s.pull_place; }
    if (a.hit && a.pos > 0) return planar(d, (long(a.pos + 0.5) * a.h + a.at.y) * a.w * 3 + a.at.x, a.w);
    return planar(s.place, long(p.y) * W * 3 + p.x, W);
}

static float3 neon_at(constant Frame &f, float x) { return mix(f.gain[NEON].rgb, f.neon_right.rgb, smoothstep(-1.7, 1.7, x)); }

// Playfield lamps are rendered together, but each one's light stays close to it. So whichever
// lamps are nearest decide the colour.
static float3 lamps_at(constant Frame &f, float2 p, int group) {
    float3 sum = 0;
    float total = 0;
    for (int i = 0; i < LAMPS; i++) {
        if (int(f.lamp[i].w) != group) continue;
        float2 d = p - f.lamp_at[i].xy;
        float w = 1 / (dot(d, d) + 0.002);
        w *= w;
        sum += f.lamp[i].rgb * w;
        total += w;
    }
    return sum / total;
}

// The same from the table worked out by table_near.
static float3 near_lamps(thread const Scene &s, int2 p, int group) {
    float4 n = float4(s.near[(p.y * W + p.x) * 2 + group]);
    return s.f.lamp[int(n.x)].rgb * (n.z / 255) + s.f.lamp[int(n.y)].rgb * (n.w / 255);
}

// Lamps never move, so which ones light each pixel is worked out once.
kernel void table_near(constant Frame &f [[buffer(0)]], device const half *place [[buffer(2)]], device uchar4 *out [[buffer(8)]], uint2 at [[thread_position_in_grid]]) {
    float2 p = planar(place, long(at.y) * W * 3 + at.x, W).xy;
    for (int group = 0; group < 2; group++) {
        int a = 0, b = 0;
        float wa = 0, wb = 0;
        for (int i = 0; i < LAMPS; i++) {
            if (int(f.lamp[i].w) != group) continue;
            float2 d = p - f.lamp_at[i].xy;
            float w = 1 / (dot(d, d) + 0.002);
            w *= w;
            if (w > wa) { b = a; wb = wa; a = i; wa = w; } else if (w > wb) { b = i; wb = w; }
        }
        out[(at.y * W + at.x) * 2 + group] = uchar4(a, b, uchar(255 * wa / (wa + wb) + 0.5), uchar(255 * wb / (wa + wb) + 0.5));
    }
}

// How much of light g still reaches playfield point q past the ball.
static float unshadowed(constant Frame &f, int g, float3 q) {
    float r = f.ball.w;
    float3 to = f.ball.xyz - q;
    float d2 = max(dot(to, to), r * r);
    float sky = r * r * r / (d2 * sqrt(d2)); // the share of the sky the ball hides
    float blocked = 0, count = 0, fade = 1 - smoothstep(REACH * 0.6, REACH, length(to.xy));
    for (int i = 0; i < CASTERS; i++) {
        if (int(f.caster[i].w) != g) continue;
        count += 1;
        float3 ray = f.caster[i].xyz - q;
        float len = length(ray), t = dot(to, ray / len);
        if (t <= 0 || t >= len) continue;
        float blur = 0.015 + 0.2 * t / len;  // a shadow softens away from the ball
        blocked += 1 - smoothstep(r - blur, r + blur, length(to - ray / len * t));
    }
    if (count == 0) return 1 - sky * 0.9;
    return (1 - fade * blocked / count * 0.9) * (1 - sky * 0.6);
}

// The table's own light at a pixel, less what the ball blocks when it shows the playfield near it.
static float3 lit(thread const Scene &s, int2 p, float3 q, bool shaded) {
    Patch a = flipper_patch(s.f, p), b = plunger_patch(s.f, p);
    float3 c = 0;
    for (int g = 0; g < GROUPS; g++) {
        float3 v = float3(s.layers.read(uint2(p), g).rgb);
        if (a.hit && a.pos > 0) v += change(s.flip, a, g);
        if (b.hit && b.pos > 0) v += change(s.pull, b, g);
        float3 k = g == NEON ? neon_at(s.f, q.x) : g >= INSERTS ? near_lamps(s, p, g - INSERTS) : s.f.gain[g].rgb;
        c += max(v, 0) * k * (shaded ? unshadowed(s.f, g, q) : 1);
    }
    return c;
}

static float3 ray_to(constant Frame &f, float2 p) {
    return normalize(f.right.xyz * ((p.x - f.right.w) / f.eye.w) + f.up.xyz * ((f.up.w - p.y) / f.eye.w) - f.back.xyz);
}
static float2 project(constant Frame &f, float3 q) {
    float3 v = q - f.eye.xyz;
    float z = -dot(v, f.back.xyz);
    return float2(f.right.w + dot(v, f.right.xyz) / z * f.eye.w, f.up.w - dot(v, f.up.xyz) / z * f.eye.w);
}
static float fresnel(float c, float f0) { return f0 + (1 - f0) * pow(1 - saturate(c), 5); }

// Distance along d to the ball, or -1.
static float sphere(constant Frame &f, float3 from, float3 d) {
    float3 to = f.ball.xyz - from;
    float along = dot(to, d), h = f.ball.w * f.ball.w - length_squared(to - d * along);
    return along <= 0 || h <= 0 ? -1 : along - sqrt(h);
}

static float exit_at(float at, float dir, float lo, float hi) {
    return abs(dir) < 1e-4 ? 1e5 : max(((dir > 0 ? hi : lo) - at) / dir, 0.0);
}

// One surround view. Rays that meet a side wall are bent toward where they land, so the walls slide
// past in the chrome as the ball rolls.
static float3 probe(thread const Scene &s, int i, float2 walls, float3 hit, float3 r) {
    float3 from = float3(s.f.probe[i].xy, 0.16);
    float3 land = hit + r * min(exit_at(hit.x, r.x, walls.x, walls.y), exit_at(hit.y, r.y, -4.3, 4.7));
    float3 d = normalize(mix(normalize(land - from), r, smoothstep(0.4, 1.4, land.z)));
    float fx = (atan2(d.x, d.y) / (2 * M_PI_F) + 0.5) * PROBE_W + PROBE_W - 0.5;
    float fy = clamp((0.5 - asin(clamp(d.z, -1.0, 1.0)) / M_PI_F) * PROBE_H - 0.5, 0.0, PROBE_H - 1.001);
    int xa = int(fx) % PROBE_W, xb = (xa + 1) % PROBE_W, ya = int(fy);
    float tx = fract(fx), ty = fract(fy);
    float3 c = 0;
    for (int g = 0; g < GROUPS; g++) {
        long base = (long(g) * 5 + i) * PROBE_W * PROBE_H * 3 + ya * PROBE_W * 3, next = base + PROBE_W * 3;
        float3 v = mix(mix(planar(s.probes, base + xa, PROBE_W), planar(s.probes, base + xb, PROBE_W), tx),
                       mix(planar(s.probes, next + xa, PROBE_W), planar(s.probes, next + xb, PROBE_W), tx), ty);
        c += v * (g == NEON ? neon_at(s.f, land.x) : g >= INSERTS ? lamps_at(s.f, land.xy, g - INSERTS) : s.f.gain[g].rgb);
    }
    return c;
}
static float3 between(thread const Scene &s, int first, int last, float2 walls, float3 hit, float3 r) {
    int i = first;
    while (i + 1 < last && s.f.ball.y < s.f.probe[i + 1].y) i++;
    float top = s.f.probe[i].y, low = s.f.probe[i + 1].y;
    return mix(probe(s, i, walls, hit, r), probe(s, i + 1, walls, hit, r), saturate((top - s.f.ball.y) / (top - low)));
}

// What the chrome shows at surface point hit, seen along d.
static float3 mirror(thread const Scene &s, float3 hit, float3 d) {
    float3 n = (hit - s.f.ball.xyz) / s.f.ball.w, r = reflect(d, n);
    float3 tint = mix(CHROME, float3(1), fresnel(-dot(d, n), 0));
    if (r.z < -0.02) {
        float3 q = hit - r * (hit.z / r.z);
        float2 p = project(s.f, q);
        if (abs(q.x) < 2.55 && q.y > -3.95 && q.y < 4.5 && all(p >= 0) && p.x < W && p.y < H) return lit(s, int2(p), q, true) * tint;
    }
    float lane = s.f.ball.x > LANE_X ? 1 - smoothstep(1.3, 2.1, s.f.ball.y) : 0;
    float3 c = 0;
    if (lane < 1) c += between(s, 0, 2, float2(-2.55, 2.55), hit, r) * (1 - lane);
    if (lane > 0) c += between(s, 3, 4, float2(2.17, 2.6), hit, r) * lane;
    // A soft lamp overhead that only the ball sees, so it never gets lost in a dark theme.
    c += 0.05 * (0.4 + r.z) + 0.75 * smoothstep(0.88, 0.95, dot(r, normalize(float3(-0.35, -0.1, 0.93))));
    return c * tint;
}

// Stops one very bright sample turning a whole pixel white.
static float calm(float3 c) { return 1 / (1 + max(c.x, max(c.y, c.z))); }

static float3 shade(thread const Scene &s, int2 p) {
    float3 place = place_of(s, p);
    float near = length(place.xy - s.f.ball.xy);
    bool field = place.z < FIELD_Z && place.z > -0.05;
    float3 light = lit(s, p, place, field && near < REACH);
    if (near > REACH) return light;
    float3 eye = s.f.eye.xyz, d = ray_to(s.f, float2(p) + 0.5);
    float along = dot(s.f.ball.xyz - eye, d);
    bool ball = length(eye + d * along - s.f.ball.xyz) < s.f.ball.w + along / s.f.eye.w && dot(place - eye, d) > along - s.f.ball.w * 0.5;
    if (!ball && !field) return light;
    float3 sum = 0;
    float weight = 0, cover = 0;
    for (int k = 0; k < RAYS * RAYS; k++) {
        float3 e = ray_to(s.f, float2(p) + (float2(k % RAYS, k / RAYS) + 0.5) / RAYS), from = eye;
        if (!ball) { from = eye + e * ((place.z - eye.z) / e.z); e.z = -e.z; } // the ball, seen in the clear coat
        float t = sphere(s.f, from, e);
        if (t < 0) continue;
        float3 c = mirror(s, from + e * t, e);
        float m = calm(c);
        sum += c * m;
        weight += m;
        cover += ball ? 1 : fresnel(e.z, 0.04);
    }
    if (weight <= 0) return light;
    cover /= RAYS * RAYS;
    return light * (1 - cover) + sum / weight * cover;
}

struct Corner { float4 at [[position]]; };
vertex Corner table_corner(uint i [[vertex_id]]) { return {float4(i == 1 ? 3 : -1, i == 2 ? 3 : -1, 0, 1)}; }

fragment float4 table_pixel(Corner in [[stage_in]], constant Frame &f [[buffer(0)]],
    texture2d_array<half> layers [[texture(0)]], device const half *place [[buffer(2)]], device const half *probes [[buffer(3)]],
    device const half *flip [[buffer(4)]], device const half *flip_place [[buffer(5)]],
    device const half *pull [[buffer(6)]], device const half *pull_place [[buffer(7)]], device const uchar4 *near [[buffer(8)]]) {
    Scene s = {f, layers, place, probes, flip, flip_place, pull, pull_place, near};
    float3 x = shade(s, int2(in.at.xy));
    float3 t = saturate(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14)); // filmic curve
    float noise = fract(52.9829189 * fract(dot(in.at.xy, float2(0.06711056, 0.00583715)))) - 0.5;
    return float4(t + noise / 255 * 2.2 * pow(t + 1e-4, 0.55), 1);           // hides banding in dark glows
}
