import { SHOP_CODE } from '../world/groundFloors';
import { FLOOR } from '../world/houses';
import { PREMISES } from './shopUnit';

/** Facades drawn in the shader: windows that are truly recessed depending on the view angle, blinds at different heights, shops, doorways,
 *  garages, bay windows, brick, sheet metal and stone. Everything comes from each house's seed, with no new textures or third-party photos. */
export const VERTEX: [string, string] = [
  'attribute vec4 aHouse, aFacade; flat varying vec4 vHouse, vFacade; flat varying vec3 vNor; varying vec2 vSiding;',
  'vHouse = aHouse; vFacade = aFacade; vNor = normal; vSiding = uv;',
];
export const FUNCTIONS = /* glsl */ `
uniform sampler2D tPlaster, tRoofTile, tWall; flat varying vec4 vHouse, vFacade; flat varying vec3 vNor; varying vec2 vSiding;
float rngF(vec2 p, float s) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + s * 7.13); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float rectMask(vec2 p, vec2 m, vec2 aa) { vec2 d = smoothstep(-aa, aa, m - abs(p)); return d.x * d.y; }
float stripe(float x, float every, float middle, float aa) { float d = abs(fract(x / every + 0.5) - 0.5) * every; return (1.0 - smoothstep(middle - aa, middle + aa, d)) * (1.0 - smoothstep(0.25, 0.7, aa / every)); }
vec3 pane2(vec2 id, float s, vec3 V, vec3 N, float y) {
  vec3 r = reflect(V, N); float f = 0.10 + 0.75 * pow(1.0 - max(-dot(V, N), 0.0), 3.0);
  vec3 sky = mix(vec3(0.10, 0.13, 0.09), vec3(0.62, 0.74, 0.88), smoothstep(0.02, 0.35, r.y));
  vec3 inside = mix(vec3(0.022, 0.026, 0.030), vec3(0.34, 0.32, 0.28), step(0.62, rngF(id, s + 2.0)) * 0.7);
  return mix(inside, sky, f);
}
vec3 shutter(vec3 col, float y, float aa) { return col * (1.0 - 0.35 * stripe(y, 0.055, 0.008, aa)); }
vec3 brick(vec3 t, vec2 p, vec2 aa) {
  float f = p.y / 0.075, row = floor(f), x = p.x / 0.25 + 0.5 * mod(row, 2.0), near = 1.0 - smoothstep(0.2, 0.6, aa.y / 0.075);
  float joint = max(stripe(p.y, 0.075, 0.007, aa.y), stripe(p.x + 0.125 * mod(row, 2.0), 0.25, 0.006, aa.x) * near);
  return mix(t * (1.0 + (rngF(vec2(floor(x), row), 0.3) - 0.5) * 0.5 * near), vec3(0.42, 0.38, 0.33), joint * 0.55);
}
${PREMISES}
vec3 facade() {
  vec2 p = vSiding, aa = max(fwidth(p) * 0.7, vec2(1e-4)); vec3 t = vHouse.rgb, N = normalize(vNor); float wall = vHouse.a, lowPart = floor(vFacade.w), s = fract(vFacade.w);
  vec4 r1 = texture2D(uNoise, p / 9.0 + s * 3.0), r2 = texture2D(uNoise, vec2(p.x / 4.1, p.y / 17.0) + s * 5.0);
  if (wall > 9.5) {
    float g = texture2D(uNoise, vWorld.xz / 7.0).r, l = dot(texture2D(tRoofTile, p / 2.4).rgb, vec3(0.3, 0.6, 0.1)) / 0.148;
    if (wall > 10.5) return t * (0.8 + 0.4 * g) * (1.0 - 0.28 * stripe(p.x, 0.30, 0.05, aa.x));
    vec3 c = t * mix(1.0, l, 0.85); return mix(c, vec3(0.10, 0.11, 0.05), smoothstep(0.62, 0.85, g) * 0.35) * (0.75 + 0.5 * g);
  }
  if (wall > 4.5 && wall < 5.5) return mix(t, vec3(0.62, 0.60, 0.54), step(0.5, fract(p.x / 0.44)) * step(0.45, fract(t.r * 37.0))) * (0.8 + 0.3 * r1.r); // awning
  if (wall > 5.5) return t * (0.82 + 0.3 * r1.r);
  vec3 rev = texture2D(tPlaster, p / 5.0).rgb; float lengthRender = dot(rev, vec3(0.3, 0.5, 0.2)) / 0.243; vec3 col;
  if (wall < 0.5) {
    float old = step(0.72, s); col = t * mix(1.0, lengthRender, 0.10 + 0.22 * old) * (1.02 + 0.14 * r1.g);
    col = mix(col, rev * vec3(1.15, 1.1, 1.05), smoothstep(0.66, 0.76, r1.g + (s - 0.72) * 0.22) * old * 0.62); // loose patches of flaking, not half a wall
  } else if (wall < 1.5) col = brick(t, p, aa) * (0.85 + 0.3 * r1.r);
  else if (wall < 2.5) col = t * (0.9 + 0.2 * r1.r) * (1.0 - 0.32 * stripe(p.x, 0.25, 0.05, aa.x));
  else { vec3 q = texture2D(tWall, p / 2.4).rgb; col = t * mix(1.0, clamp(dot(q, vec3(0.3, 0.6, 0.1)) / 0.071, 0.35, 1.7), 0.5) * (0.82 + 0.3 * r1.r); }
  col *= 1.0 - (0.05 + 0.15 * step(0.72, s)) * smoothstep(0.5, 0.85, r2.g) * (1.0 - step(1.5, wall)); // rain streaks

  float cw = vFacade.x, H = vFacade.y;
  if (lowPart > 4.5 && lowPart < 5.5) { // bay window: sill wall, glazing and slab edge
    float y = mod(p.y - H, ${FLOOR.toFixed(2)}), level = floor((p.y - H) / ${FLOOR.toFixed(2)}); vec3 V = normalize(vWorld - cameraPosition), frame = s < 0.6 ? vec3(0.72) : vec3(0.16, 0.08, 0.04);
    float gap = rectMask(vec2(0.0, y - 1.72), vec2(9.0, 0.76), aa), sheet = floor(p.x / 0.7);
    vec3 v = pane2(vec2(sheet, level), s, V, N, y); v = mix(v, shutter(vec3(0.66, 0.64, 0.58), y, aa.y), step(2.48 - 1.5 * step(0.55, rngF(vec2(level, floor(cw * 9.0)), s)) * rngF(vec2(level, 3.0), s), y));
    v = mix(v, frame, max(stripe(p.x, 0.7, 0.035, aa.x), smoothstep(0.69, 0.70, abs(y - 1.72))));
    col = mix(col, v, gap); return mix(col, vec3(0.58, 0.56, 0.51), 1.0 - smoothstep(0.16, 0.16 + aa.y, y));
  }
  if (lowPart > ${SHOP_CODE - 0.5}) return local(p, aa, cw, H, vFacade.z, lowPart - ${SHOP_CODE.toFixed(1)}, s, col, normalize(vWorld - cameraPosition), N, r1);
  float zoc = 1.0 - smoothstep(0.75 - aa.y, 0.75 + aa.y, p.y); vec3 stone = vec3(0.30, 0.285, 0.26) * (0.75 + 0.5 * lengthRender * 0.5 + 0.2 * r1.b);
  if (wall < 1.5) col = mix(col, stone, zoc * (lowPart > 3.5 ? 0.5 : 0.9)); else if (wall < 2.5) col = mix(col, vec3(0.42, 0.41, 0.38) * (0.8 + 0.4 * r1.r), 1.0 - smoothstep(1.1 - aa.y, 1.1 + aa.y, p.y));
  if (wall > 0.5 && wall < 1.5 && s > 0.4 && cw > 0.0) col = mix(col, vec3(0.60, 0.57, 0.50) * (0.85 + 0.3 * r1.r), stripe(p.y - H, ${FLOOR.toFixed(2)}, 0.11, aa.y) * step(H - 0.2, p.y) * 0.9);
  if (cw > 0.0 && p.y > 0.0 && p.y < vFacade.z) {
    vec3 V = normalize(vWorld - cameraPosition), T = vec3(-N.z, 0.0, N.x); vec2 pair = clamp(vec2(dot(V, T), V.y) / max(-dot(V, N), 0.12), -5.0, 5.0);
    bool below = p.y < H; float row = below ? 0.0 : 1.0 + floor((p.y - H) / ${FLOOR.toFixed(2)}), y = below ? p.y : mod(p.y - H, ${FLOOR.toFixed(2)}), cl = floor(p.x / cw), x = p.x - (cl + 0.5) * cw;
    float rc = rngF(vec2(cl, 5.0), s), rv = rngF(vec2(cl, row), s + 1.0); vec2 id = vec2(cl, row), c = vec2(0.0, 1.56), m = vec2(rc > 0.62 ? 0.82 : 0.55, 0.64); float kind = 0.0, deep = 0.17;
    vec3 per = s < 0.45 ? vec3(0.72, 0.71, 0.67) : s < 0.7 ? vec3(0.55, 0.46, 0.32) : vec3(0.17, 0.085, 0.05), frame = s < 0.5 ? vec3(0.74) : vec3(0.20, 0.10, 0.05);
    if (!below && rc < 0.16) { m = vec2(0.50, 1.05); c.y = 1.12; }
    if (below && lowPart == 1.0) {
      col = mix(vec3(0.44, 0.40, 0.33), vec3(0.27, 0.26, 0.25), step(0.5, rngF(vec2(3.0, 1.0), s))) * (0.85 + 0.3 * r1.r) * (1.0 - 0.3 * max(stripe(p.x, 0.9, 0.006, aa.x), stripe(p.y, 0.6, 0.006, aa.y)));
      if (rc < 0.24) { kind = 2.0; m = vec2(0.72, 1.18); c.y = 1.2; deep = 0.45; } else { kind = 1.0; m = vec2(cw * 0.5 - 0.2, 1.17); c.y = 1.45; deep = 0.22; }
      float signboard = rectMask(vec2(x, y - 2.93), vec2(cw * 0.5 - 0.16, 0.22), aa) * step(0.24, rc) * step(0.35, rv); vec3 cc = 0.5 + 0.5 * cos(6.283 * (rngF(vec2(floor(cl / 2.0), 9.0), s) + vec3(0.0, 0.33, 0.67)));
      col = mix(col, mix(vec3(dot(cc, vec3(0.33))), cc, 0.55) * 0.42, signboard);
    } else if (below && lowPart == 2.0) {
      if (cl == 0.0) { kind = 2.0; m = vec2(0.48, 1.05); c.y = 1.06; } else if (cl == 1.0 && s > 0.35) { kind = 3.0; m = vec2(min(1.25, cw * 0.5 - 0.2), 1.12); c.y = 1.12; }
    } else if (below && lowPart == 3.0) {
      if (rc < 0.42) { kind = 3.0; m = vec2(1.7, 1.95); c.y = 1.95; } else { m = vec2(cw * 0.5 - 0.35, 0.45); c.y = H - 1.5; }
    }
    m.x = min(m.x, cw * 0.5 - 0.22); if (m.x > 0.2) {
      vec2 q = vec2(x, y) - c; float surround = rectMask(q, m + 0.14, aa), inside = rectMask(q, m, aa);
      if (wall < 0.5 && kind != 1.0) col = mix(col, s < 0.62 ? min(t * 1.3 + 0.10, vec3(0.80)) : vec3(0.40, 0.36, 0.30), surround * (lowPart == 3.0 ? 0.0 : 0.85));
      if (kind == 0.0) { col = mix(col, vec3(0.56, 0.54, 0.49), rectMask(q + vec2(0.0, m.y + 0.05), vec2(m.x + 0.12, 0.05), aa)); col *= 1.0 - 0.35 * rectMask(q + vec2(0.0, m.y + 0.17), vec2(m.x + 0.12, 0.07), aa); }
      vec2 h = q + pair * deep; float background = rectMask(h, m, aa); vec3 v = pane2(id, s, V, N, y), jamb = col * (h.y > m.y ? 0.30 : 0.55);
      if (kind == 0.0) {
        float falls = rngF(id, s + 4.0); falls = falls < 0.25 ? 0.08 : falls > 0.86 ? 1.0 : (falls - 0.2) * 0.95;
        v = mix(v, frame, max(1.0 - rectMask(h, m - 0.055, aa), 1.0 - smoothstep(0.035 - aa.x, 0.035 + aa.x, abs(h.x))));
        v = mix(v, shutter(per * 0.92, h.y, aa.y), smoothstep(-aa.y, aa.y, h.y - (m.y - 2.0 * m.y * falls)));
      } else if (kind == 1.0) {
        v = mix(v, vec3(0.20, 0.21, 0.22), max(stripe(h.x + m.x, m.x * 0.67, 0.04, aa.x), 1.0 - rectMask(h, m - 0.05, aa))); v = mix(v, vec3(0.16, 0.13, 0.10) + 0.30 * texture2D(uNoise, h * vec2(0.21, 0.17) + s).r * texture2D(uNoise, h * vec2(0.07, 0.11) + s * 2.0).g * 1.6, 0.45 * (1.0 - smoothstep(-0.2, 0.1, h.y)));
        if (rv < 0.16) v = shutter(vec3(0.40, 0.41, 0.41), h.y * 0.6, aa.y);
      } else if (kind == 2.0) { vec3 woodMask = lowPart == 1.0 ? vec3(0.24, 0.25, 0.25) : s < 0.5 ? vec3(0.17, 0.08, 0.04) : vec3(0.60, 0.59, 0.56); v = mix(v * 0.8, woodMask, lowPart == 1.0 ? max(1.0 - rectMask(h, m - 0.09, aa), stripe(h.x, m.x, 0.04, aa.x)) : 1.0); if (lowPart != 1.0) v *= 1.0 - 0.38 * (rectMask(h - vec2(0.0, 0.45), vec2(m.x * 0.66, 0.42), aa) - rectMask(h - vec2(0.0, 0.45), vec2(m.x * 0.58, 0.38), aa) + rectMask(h + vec2(0.0, 0.55), vec2(m.x * 0.66, 0.34), aa) - rectMask(h + vec2(0.0, 0.55), vec2(m.x * 0.58, 0.30), aa)); }
      else v = (lowPart == 3.0 ? vec3(0.45, 0.47, 0.48) : s < 0.6 ? vec3(0.55, 0.54, 0.50) : vec3(0.15, 0.12, 0.10)) * (1.0 - 0.4 * stripe(h.y, 0.42, 0.012, aa.y));
      v *= 0.55 + 0.45 * smoothstep(0.0, 0.35, m.y - h.y); // the lintel casts shade
      col = mix(col, mix(jamb, v, background), inside);
    }
  }
  col *= 0.62 + 0.38 * smoothstep(0.0, 0.9, vFacade.z + 0.35 - p.y + step(vFacade.z, 0.01) * 9.0); // eaves shadow
  return col * (0.68 + 0.32 * smoothstep(-0.2, 1.6, p.y));
}`;
