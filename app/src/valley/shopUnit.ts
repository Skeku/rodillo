import { command } from './backgrounds.json';

/** Business premises seen from the street: shop window with goods, a room with depth, counter and lights, and the street reflected in the glass.
 *  The room doesn't exist: it is computed from where the view ray enters and which wall, shelf or floor it ends on. No photos or brands. The codes are those of `world/groundFloors.ts`. */
/** Rows of the backgrounds texture, assembled by `app/tools/backgrounds.py` in the order of `backgrounds.json`. */
const ROWS = Math.ceil(command.length / 2);
export const PREMISES = /* glsl */ `
uniform sampler2D tBackgrounds;
/** A 5.4 m wide backdrop that goes around the room. Each shop starts it at another point, forwards or mirrored, and in another tone. */
vec3 background(float first, float howMany, float h, float v, float s, float grain) {
  float n = first + floor(fract(s * 11.3) * howMany * 0.999), x = fract((fract(s * 5.1) < 0.5 ? h : -h) / 5.4 + s * 3.7);
  vec2 uv = vec2((mod(n, 2.0) + clamp(x, 0.004, 0.996)) * 0.5, 1.0 - (floor(n * 0.5) + 1.0 - clamp(v, 0.01, 0.99)) / ${ROWS.toFixed(1)});
  return textureLod(tBackgrounds, uv, clamp(log2(grain * 142.0), 0.0, 4.5)).rgb * mix(vec3(1.05, 0.98, 0.90), vec3(0.95, 1.0, 1.04), fract(s * 41.0)) * 1.25;
}
vec3 vEmissive = vec3(0.0);
void specular(float k) {}
/** Colors of real merchandise: more creams, browns and greys than loud ones. */
vec3 swatch(float h) { vec3 c = 0.5 + 0.5 * cos(6.283 * (h + vec3(0.0, 0.33, 0.67))); float l = dot(c, vec3(0.33)), f = fract(h * 5.77); return f < 0.30 ? mix(vec3(0.70, 0.66, 0.57), vec3(0.85), f * 3.0) : f < 0.45 ? vec3(0.10, 0.10, 0.12) : mix(vec3(l), c, 0.62) * mix(vec3(1.0, 0.85, 0.65), vec3(0.8, 0.95, 1.1), step(0.75, f)) * 0.8; }
/** What is seen at the back. o: point on the glass; d: view inwards, with positive z; bounds: width, height and depth. */
vec3 room(vec3 o, vec3 d, vec3 bounds, float g, float s, float far, float grain, float which) {
  d = vec3(abs(d.x) < 1e-3 ? 1e-3 : d.x, abs(d.y) < 1e-3 ? 1e-3 : d.y, max(d.z, 0.08)); vec3 t = (step(vec3(0.0), d) * bounds - o) / d; float k = min(t.x, min(t.y, t.z)); vec3 q = o + d * k;
  bool sideways = t.x < t.y && t.x < t.z, ground = t.y <= t.x && t.y < t.z && d.y < 0.0, sky = t.y <= t.x && t.y < t.z && d.y > 0.0; float h = sideways ? q.z : q.x, y = q.y, lum = 1.35 / (1.0 + 0.10 * q.z * q.z);
  vec3 siding = g == 1.0 ? vec3(0.34, 0.20, 0.11) : g == 2.0 ? vec3(0.80, 0.86, 0.80) : g == 3.0 ? vec3(0.55, 0.60, 0.66) : g == 5.0 ? vec3(0.72, 0.60, 0.42) : g == 6.0 ? vec3(0.74, 0.70, 0.72) : vec3(0.70, 0.67, 0.61), c = siding;
  if (sky) { c = vec3(0.62, 0.60, 0.56); float tape = step(abs(fract(q.x / 1.5) - 0.5), 0.09) * step(abs(fract(q.z / 1.3) - 0.5), 0.36); c = mix(c, g == 1.0 ? vec3(3.2, 2.3, 1.3) : vec3(3.0, 3.0, 2.8), mix(tape, 0.13, far)); return c; }
  if (ground) { vec2 a = floor(q.xz / 0.4); c = (g == 1.0 ? vec3(0.26, 0.15, 0.09) : vec3(0.46, 0.44, 0.41)) * (0.86 + 0.22 * mod(a.x + a.y, 2.0) * (1.0 - far)); return c * lum; }
  if (which > 0.0) { float n = floor(which / 32.0); c = background(which - 32.0 * n, n, sideways ? (d.x > 0.0 ? bounds.x + bounds.z - q.z : q.z - bounds.z) : q.x, y / bounds.y, s, grain * (1.0 + 0.25 * q.z)) * lum; }
  else {
  float cell = g == 1.0 ? 0.32 : 0.42, row = floor(y / cell), cel = g == 1.0 ? 0.085 : g == 4.0 ? 0.075 : g == 2.0 ? 0.14 : 0.19, col = floor(h / cel), a = rngF(vec2(col, row), s + (sideways ? 3.0 : 9.0)), yy = fract(y / cell) * cell; vec3 tone = swatch(a * 3.0 + s);
  if (g == 1.0) { // bottles on wood
    if (y > 1.15 && y < 2.15 && !sideways) c = mix(siding * 0.6, mix(vec3(0.10, 0.16, 0.05), vec3(0.50, 0.24, 0.05), a) * 1.3, step(yy, 0.18 + 0.09 * a) * step(abs(fract(h / cel) - 0.5), 0.36) * (1.0 - far) + 0.35 * far);
    else if (sideways) c = mix(siding, vec3(0.62, 0.56, 0.44), step(1.1, y));
  } else if (g == 4.0) { float clothesMask = step(0.75, y) * step(y, 1.75 - 0.25 * rngF(vec2(floor(h / 1.1), 1.0), s)) * step(abs(fract(h / 1.1) - 0.5), 0.42); c = mix(siding, mix(vec3(dot(tone, vec3(0.33))), tone, 0.45) * 0.6, clothesMask); }
  else if (g == 6.0) { float mirrorMask = step(abs(fract(h / 1.3) - 0.5), 0.3) * step(0.85, y) * step(y, 2.0); c = mix(siding, vec3(0.95, 0.97, 1.0), mirrorMask * 0.85); }
  else if (g == 3.0 || g == 7.0) { float signMask = step(abs(fract(h / 1.6) - 0.5), 0.27) * step(1.05, y) * step(y, 2.0); c = mix(siding, mix(vec3(0.85), swatch(floor(h / 1.6) * 0.37 + s) * 0.8, step(1.4, y)), signMask); }
  else if (y < 2.15 && y > 0.12) { // shelves with goods
    vec3 thing = g == 5.0 ? mix(vec3(0.52, 0.28, 0.10) * (0.7 + 0.8 * fract(a * 9.0)), tone * 0.8, step(0.72, a)) : g == 2.0 ? mix(vec3(0.85), tone, 0.35) : mix(vec3(dot(tone, vec3(0.33))), tone, 0.55) * 0.75;
    float exists = step(yy, cell * (0.42 + 0.42 * a)) * step(abs(fract(h / cel) - 0.5), 0.43) * step(0.1, a); c = mix(siding * 0.55, thing, mix(exists, 0.5, far)); c = mix(c, siding * 0.95, step(cell - 0.03, yy) * (1.0 - far));
  }
  c *= lum * (0.75 + 0.35 * smoothstep(0.0, 1.4, y));
  }
  // Counter halfway into the room.
  float km = (bounds.z * 0.55 - o.z) / d.z; vec3 b = o + d * km; if (km < k && (g == 1.0 || g == 2.0 || g == 3.0 || g == 5.0) && b.y < 1.08 && b.y > 0.0 && b.x > bounds.x * 0.18) c = b.y > 1.02 ? vec3(0.62, 0.58, 0.52) : g == 1.0 ? vec3(0.22, 0.11, 0.055) * (0.8 + 0.3 * step(0.06, abs(fract(b.x / 0.6) - 0.5))) : vec3(0.60, 0.61, 0.60);
  return c;
}
/** What is right behind the glass: merchandise, mannequins, tables. Alpha: how much it covers. */
vec4 shopWindow(vec3 o, vec3 d, float W, float g, float s, float far) {
  if (g == 1.0 || g == 3.0 || g == 5.0 || far > 0.95) return vec4(0.0); vec3 q = o + d * (0.38 / max(d.z, 0.15)); if (q.x < 0.1 || q.x > W - 0.1) return vec4(0.0);
  float width = g == 4.0 ? 0.85 : 0.42, c = floor(q.x / width), x = (fract(q.x / width) - 0.5) * width, a = rngF(vec2(c, 21.0), s), y = q.y - 0.5; vec3 tone = swatch(a * 2.0 + s * 3.0); tone = mix(vec3(dot(tone, vec3(0.33))), tone, 0.5);
  if (g == 4.0) { // mannequin: head, body and skirt
    float r = y < 0.75 ? 0.13 + 0.05 * step(0.5, a) * (0.75 - y) : y < 1.22 ? 0.15 + 0.05 * sin((y - 0.75) * 6.0) : 0.055; float yes = step(abs(x), r) * step(0.12, y) * step(y, 1.32) + step(length(vec2(x, y - 1.42)), 0.10); return vec4(mix(tone * 0.55, vec3(0.75, 0.70, 0.64), step(1.24, y)), clamp(yes, 0.0, 1.0) * step(0.25, a) * (1.0 - far));
  }
  float high = (g == 5.0 ? 0.22 : 0.16) + 0.42 * a; vec3 bounds = g == 5.0 ? mix(vec3(0.55, 0.32, 0.13), tone * 0.7, step(0.8, a)) : tone * 0.65; if (g == 7.0 || g == 6.0) { float signMask = step(abs(x), 0.15) * step(0.35, y) * step(y, 0.85) * step(0.45, a); return vec4(mix(vec3(0.85), tone, step(0.55, y)), signMask * (1.0 - far)); }
  return vec4(bounds * (0.8 + 0.4 * step(0.0, x)), step(abs(x), width * 0.40) * step(0.0, y) * step(y, high) * step(0.12, a) * (1.0 - far));
}
vec3 local(vec2 p, vec2 aa, float W, float H, float which, float g, float s, vec3 siding, vec3 V, vec3 N, vec4 r1) {
  vec3 T = vec3(-N.z, 0.0, N.x); vec3 d = vec3(dot(V, T), V.y, max(-dot(V, N), 0.02)); vec2 pair = clamp(d.xy / max(d.z, 0.12), -5.0, 5.0); float far = smoothstep(0.012, 0.05, max(aa.x, aa.y)), s2 = fract(s * 7.31), s3 = fract(s * 23.7), top = H - 0.74, dirty = 0.86 + 0.26 * r1.r;
  vec3 slab = mix(vec3(0.44, 0.41, 0.35), mix(vec3(0.24, 0.235, 0.23), vec3(0.50, 0.49, 0.47), step(0.6, s2)), step(0.38, s2)) * dirty * (1.0 - 0.28 * max(stripe(p.x, 0.9, 0.006, aa.x), stripe(p.y, 0.6, 0.006, aa.y))), col = slab; if (p.y < -0.02) return slab * 0.8;
  if (g == 11.0) return mix(siding, slab, 1.0 - smoothstep(0.95 - aa.y, 0.95 + aa.y, p.y)); // wall
  if (g == 9.0) { // doorway: door leaf with glass, frame, mailbox and intercom
    vec2 c = vec2(W * 0.5, 1.22), m = vec2(0.62, 1.1), q = p - c; vec3 marble = mix(vec3(0.58, 0.55, 0.49), vec3(0.30, 0.22, 0.18), step(0.55, s3)) * dirty; col = mix(siding, slab, 1.0 - smoothstep(0.95 - aa.y, 0.95 + aa.y, p.y)); col = mix(col, marble, rectMask(q - vec2(0.0, 0.06), m + vec2(0.2, 0.2), aa));
    vec2 h = q + pair * 0.28; float inside = rectMask(q, m, aa), f = rectMask(h, m, aa); vec3 woodMask = s2 < 0.5 ? vec3(0.15, 0.07, 0.035) : s2 < 0.8 ? vec3(0.33, 0.34, 0.34) : vec3(0.10, 0.13, 0.11), v = woodMask * (0.9 + 0.2 * r1.g); float vine = rectMask(h - vec2(-0.02, 0.18), vec2(0.42, 0.72), aa) * (1.0 - stripe(h.x + 0.02, 0.28, 0.018, aa.x));
    vec3 cr = pane2(vec2(1.0, 2.0), s, V, N, p.y); specular(vine * inside * f); vEmissive += vec3(0.055, 0.042, 0.026) * vine * inside * f * (0.25 + 0.9 * smoothstep(-0.5, 0.9, h.y) * (0.7 + 0.5 * step(0.4, fract(h.x * 1.1 + pair.x * 0.8 + s3)))); v += (cr - v) * vine; v = mix(v, vec3(0.62, 0.56, 0.36), rectMask(h - vec2(0.5, -0.1), vec2(0.022, 0.16), aa)); col = mix(col, mix(marble * (h.y > m.y ? 0.35 : 0.6), v, f), inside);
    col = mix(col, vec3(0.50, 0.51, 0.50), rectMask(p - vec2(W * 0.5 + 0.735, 1.42), vec2(0.065, 0.13), aa)); return col * (0.75 + 0.25 * smoothstep(0.0, 0.7, p.y));
  }
  // Front: pillars at the sides, sign band above and plinth.
  vec3 facadeRand = g == 1.0 ? (s2 < 0.4 ? vec3(0.13, 0.055, 0.025) : s2 < 0.6 ? vec3(0.035, 0.10, 0.06) : s2 < 0.8 ? vec3(0.20, 0.03, 0.03) : vec3(0.42, 0.36, 0.26)) : g == 2.0 ? vec3(0.66, 0.70, 0.66) : g == 3.0 ? vec3(0.13, 0.15, 0.18) : g > 7.5 ? slab : s2 < 0.3 ? vec3(0.055, 0.058, 0.062) : s2 < 0.55 ? vec3(0.60, 0.59, 0.56) : s2 < 0.75 ? vec3(0.10, 0.16, 0.20) : slab;
  facadeRand *= dirty; float pillarW = 0.17; if (g < 7.5) { col = facadeRand; if (g == 1.0) col *= 1.0 - 0.22 * stripe(p.x, 0.12, 0.006, aa.x) * step(p.y, top + 0.05); col = mix(col, facadeRand * 0.55, smoothstep(0.03, 0.0, abs(p.y - top - 0.05)) + smoothstep(0.02, 0.0, abs(p.y - H + 0.03))); }
  float zoc = g == 1.0 ? 0.72 : g == 3.0 ? 0.22 : 0.42, left = step(0.5, s3), xp = left > 0.5 ? pillarW : W - pillarW - 0.95; bool withDoor = g < 7.5 && W > 2.4, atDoor = withDoor && p.x > xp && p.x < xp + 0.95;
  vec2 lo = vec2(pillarW, g == 8.0 ? 0.04 : atDoor ? 0.05 : zoc), hi = vec2(W - pillarW, g > 7.5 ? H - 0.42 : top); vec2 c = (lo + hi) * 0.5, m = (hi - lo) * 0.5, q = p - c; float inside = rectMask(q, m, aa); vec2 h = q + pair * (atDoor ? 0.22 : 0.10); float f = rectMask(h, m, aa); vec3 v;
  if (g == 8.0) { // shutter down, with rust and old graffiti
    v = mix(vec3(0.37, 0.38, 0.38), vec3(0.26, 0.29, 0.27), step(0.5, s2)) * (1.0 - 0.42 * stripe(h.y, 0.085, 0.012, aa.y)) * (0.75 + 0.45 * r1.g); v = mix(v, vec3(0.20, 0.10, 0.05), smoothstep(0.62, 0.8, r1.b) * (1.0 - smoothstep(0.0, 0.7, h.y + m.y)) * 0.6); specular(0.0);
    return mix(col, mix(col * 0.45, v, f), inside) * (0.72 + 0.28 * smoothstep(0.0, 0.8, p.y));
  }
  vec3 cr = pane2(vec2(floor((p.x - lo.x) / 1.3), g), s, V, N, p.y), o = vec3(p.x, p.y, 0.0); float refl = 0.08 + 0.75 * pow(1.0 - d.z, 4.0), frame = max(1.0 - rectMask(h, m - 0.045, aa), g > 9.5 || !atDoor ? stripe(h.x + m.x, max(1.3, (2.0 * m.x) / max(1.0, floor(m.x / 0.75))), 0.024, aa.x) : 0.0);
  if (atDoor) { float xh = p.x - xp - 0.475 + pair.x * 0.22; frame = max(frame, max(smoothstep(0.40, 0.41, abs(xh)), smoothstep(0.035, 0.03, abs(p.y - 2.12)))); frame = max(frame, 1.0 - smoothstep(0.18, 0.19, p.y)); } else if (withDoor) frame = max(frame, 1.0 - smoothstep(0.03, 0.035, abs(p.x - (left > 0.5 ? xp + 0.98 : xp - 0.03))));
  vec3 tintM = g == 1.0 ? facadeRand * 0.8 : s2 < 0.55 ? vec3(0.07, 0.072, 0.075) : vec3(0.52, 0.53, 0.53);
  if (g == 10.0) { v = mix(vec3(0.40, 0.37, 0.31) * (0.7 + 0.5 * r1.g), cr, 0.35 + 0.3 * step(0.55, r1.b)); specular((1.0 - frame) * f * inside * 0.7); } // empty: paper on the inside
  else {
    vec3 col2 = room(o, d, vec3(W, H - 0.35, 4.2), g, s, far, max(aa.x, aa.y), which); vec4 e = shopWindow(o, d, W, g, s, far); if (!atDoor && which < 0.5) col2 = mix(col2, e.rgb * 1.2, e.a); float ve = (1.0 - frame) * f * inside; vEmissive += min(col2, vec3(3.2)) * vec3(1.0, 0.93, 0.82) * 0.19 * (1.0 - refl) * ve; v = cr * 0.55; specular(ve);
    if (g == 2.0 || g == 3.0 || g == 7.0) { float vinylBand = rectMask(p - vec2(W * 0.5, 0.95), vec2(9.0, 0.11), aa) * ve; v = mix(v, g == 2.0 ? vec3(0.05, 0.34, 0.14) : (s2 < 0.35 ? vec3(0.03, 0.09, 0.20) : s2 < 0.65 ? vec3(0.05, 0.15, 0.13) : vec3(0.26, 0.06, 0.05)), vinylBand); vEmissive *= 1.0 - vinylBand * 0.85; }
  }
  v = mix(v, tintM, frame); v = mix(v, vec3(0.55, 0.55, 0.52), atDoor ? rectMask(vec2(p.x - xp - (left > 0.5 ? 0.80 : 0.15), p.y - 1.05), vec2(0.016, 0.2), aa) : 0.0); v *= 0.6 + 0.4 * smoothstep(0.0, 0.4, m.y - h.y);
  col = mix(col, mix(facadeRand * 0.4, v, f), inside); return col * (0.78 + 0.22 * smoothstep(0.0, 0.7, p.y));
}`;
