"""Prepares a downloaded car (glb) for the app: removes what cannot be seen from the street, puts it in meters facing north,
bakes color, occlusion and paint mask into a single texture and produces three levels of detail.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P app/tools/coches.py -- <model> <glb folder> <output>

Afterwards, `app/tools/coches_juntar.py` packs them into `app/public/cars/`. Authors and licenses, in `docs/activos.md`.
"""

import math, re, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

MATTE, GLOSS, GLASS, METAL = range(4)
SIDE = 1024
# real length in meters · rotation so the nose faces +Y · factory paint color (sRGB) and how much it may vary
# rules: (expression over «object/material», class or None to remove it). The first match wins.
MODELS = {
    "supermini": dict(
        glb="055ff8a2",
        plates=(0.46, 0.77),
        extent=4.04,
        spin=0,
        tint=(214, 208, 206),
        margin=60,
        rules=[(r"INTERIOR", None), (r"/GLASS", GLASS), (r"wheel", METAL), (r"headlights", METAL), (r"", GLOSS)],
    ),
    "three_door": dict(
        glb="f57b9138",
        plates=(0.41, 0.32),
        middle=3600,
        extent=3.84,
        spin=0,
        paintwork=r"/T188S_body",
        rules=[
            (r"ucb_interior|brakes", None),
            (r"headlight_glass", None),
            (r"/T188S_glass$", GLASS),
            (r"glassrim", GLOSS),
            (r"T188S_body", GLOSS),
            (r"rim_colour|chrome|lights", METAL),
            (r"", MATTE),
        ],
        colors={"T188S_rim_colour": (0.2, 0.205, 0.215)},
    ),
    "small": dict(
        glb="7b23a6f6",
        plates=(0.49, 0.73),
        out=0.05,
        extent=3.72,
        spin=180,
        paintwork=r"/Material\.001$",
        rules=[
            (r"Material\.002$", GLASS),
            (r"Material\.(001|008)$", GLOSS),
            (r"Material\.(004|005|006|009|011|013|016|019)$", METAL),
            (r"", MATTE),
        ],
    ),
    "hatchback": dict(
        glb="d4ac03f0",
        plates=(0.47, 0.79),
        extent=3.99,
        spin=180,
        tint=(98, 113, 128),
        margin=74,
        rules=[
            (r"/road|interior|glasslight|lightglass|antenna", None),
            (r"^glass", GLASS),
            (r"wheel|rim|bulb|light|mirr", METAL),
            (r"tire|tyre|bottom", MATTE),
            (r"", GLOSS),
        ],
    ),
    "sedan": dict(
        glb="7fd6e157",
        plates=(0.44, 0.68),
        extent=4.45,
        spin=180,
        tone={"^wheels_solar_bottom": 0.35},
        paintwork=r"/solar_body",
        rules=[
            (r"interior", None),
            (r"wheels_solar_bottom", METAL),
            (r"(light|stop)\w*solar_glass", None),
            (r"solar_glass$|glass_solar_glass", GLASS),
            (r"solar_body|glass_rim", GLOSS),
            (r"headlights|Default", METAL),
            (r"", MATTE),
        ],
    ),
    "suv": dict(
        glb="2866efdf",
        plates=(0.42, 0.82),
        middle=3600,
        extent=4.34,
        spin=0,
        tone={"^wheels_dust_bottom": 0.4},
        paintwork=r"/dust_body",
        rules=[
            (r"interior", None),
            (r"wheels_dust_bottom", METAL),
            (r"dust_glass$", GLASS),
            (r"dust_body|glass_rim", GLOSS),
            (r"headlights", METAL),
            (r"", MATTE),
        ],
    ),
    "wagon": dict(
        glb="2f6aea14",
        plates=(0.45, 0.77),
        middle=4800,
        tone={"/Car_Rim": 0.45},
        extent=4.54,
        spin=180,
        tint=(12, 21, 46),
        margin=26,
        rules=[(r"/Interior", None), (r"/Glass", GLASS), (r"/(Car_Rim|Car_extra)", METAL), (r"/wheel", MATTE), (r"", GLOSS)],
    ),
    "minivan": dict(
        glb="20f9af9b",
        plates=(0.44, 0.8),
        extent=4.61,
        spin=180,
        only=r"minivan|Wheel_D",
        tint=(74, 0, 0),
        margin=50,
        rules=[(r"Glass", GLASS), (r"Optics", METAL), (r"Wheel", METAL), (r"", GLOSS)],
    ),
    "van": dict(
        glb="f69de131",
        plates=(0.39, 0.61),
        detour=-0.35,
        extent=5.9,
        spin=180,
        paintwork=r"/(Carrosserie|Porte)",
        rules=[(r"Interrieur", None), (r"Vitre", GLASS), (r"Carrosserie|Porte", GLOSS), (r"Phare", METAL), (r"", MATTE)],
    ),
}
LEVELS = (7000, 2600)
FAR = 256  # texture size of the far level


def fetch_it(m, folder):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f"{folder}/{m['glb']}.glb")
    obs = [o for o in bpy.data.objects if o.type == "MESH"]
    category = {}
    alive_ones = []
    for o in obs:
        if "only" in m and not re.search(m["only"], o.name):
            continue
        mat = o.data.materials[0]
        c = next(c for r, c in m["rules"] if re.search(r, f"{o.name}/{mat.name}"))
        if c is None:
            continue
        is_new = mat.copy()
        o.data.materials[0] = is_new
        category[is_new.name] = (c, f"{o.name}/{mat.name}")
        o.data.transform(o.matrix_world)
        alive_ones.append(o)
        if o.matrix_world.determinant() < 0:
            o.data.flip_normals()
    for o in alive_ones:
        o.parent = None
        o.matrix_world = Matrix()
    for o in [o for o in bpy.data.objects if o not in alive_ones]:
        bpy.data.objects.remove(o)
    for o in alive_ones:
        bpy.context.scene.collection.objects.link(o) if o.name not in bpy.context.scene.collection.objects else None
        while len(o.data.uv_layers) > 1:
            o.data.uv_layers.remove(o.data.uv_layers[-1])
        if o.data.uv_layers:
            o.data.uv_layers[0].name = "orig"
        else:
            o.data.uv_layers.new(name="orig")
    bpy.ops.object.select_all(action="DESELECT")
    for o in alive_ones:
        o.select_set(True)
    bpy.context.view_layer.objects.active = alive_ones[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = "car"
    fit_in(o, m)
    return o, category


def fit_in(o, m):
    """Long axis on Y, nose forward, in meters and with the wheels on the ground."""
    v = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", v)
    v = v.reshape(-1, 3)
    # The sides are the largest, flattest part: find the rotation that leaves them facing sideways.
    n = np.array([p.normal[:] for p in o.data.polygons])
    area = np.array([p.area for p in o.data.polygons])
    q = np.abs(n[:, 2]) < 0.45
    ang = np.arctan2(n[q, 1], n[q, 0])
    area = area[q]
    best = -max(np.linspace(0, math.pi / 2, 1801), key=lambda a: (area * np.abs(np.cos(2 * (ang - a))) ** 40).sum())
    width = lambda a: np.ptp(v[:, 0] * math.cos(a) - v[:, 1] * math.sin(a))
    if width(best) > width(best + math.pi / 2):
        best += math.pi / 2
    R = Matrix.Rotation(best + math.radians(m["spin"]), 4, "Z")
    o.data.transform(R)
    w = np.array([p.co for p in o.data.vertices])
    lo, hi = w.min(0), w.max(0)
    s = m["extent"] / (hi[1] - lo[1])
    o.data.transform(Matrix.Scale(s, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    print("MEASUREMENTS", np.round((hi - lo) * s, 2))


def license_plates(o, m, category, folder, name):
    """Made-up Spanish license plate front and rear, resting on whatever is at that height."""
    kdtree = BVHTree.FromPolygons([v.co for v in o.data.vertices], [p.vertices for p in o.data.polygons])
    vs, cs = [], []
    for side, (z, x0) in ((1, (m["plates"][0], 0)), (-1, (m["plates"][1], m.get("detour", 0)))):
        touches = lambda dz: max(
            (
                side * h.y
                for x in (-0.24, -0.12, 0, 0.12, 0.24)
                if (h := kdtree.ray_cast(Vector((x0 + x, side * 9, z + dz)), Vector((0, -side, 0)))[0])
            ),
            default=0,
        )
        a, b = touches(-0.05), touches(0.05)
        a, b = (max(a, b - 0.04), max(b, a - 0.04))
        n = len(vs)
        for x, h, y in ((-1, -1, a), (1, -1, a), (1, 1, b), (-1, 1, b)):
            vs.append((x0 - side * x * 0.26, side * (y + (m.get("out", 0.012) if side > 0 else 0.012)), z + h * 0.055))
        cs.append(range(n, n + 4))
    me = bpy.data.meshes.new("plates")
    me.from_pydata(vs, [], [list(c) for c in cs])
    u = me.uv_layers.new(name="orig")
    u.data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1] * 2)
    mat = bpy.data.materials.new("plate")
    mat.use_nodes = True
    t = mat.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(f"{folder}/placa_{name}.png")
    t.extension = "EXTEND"
    mat.node_tree.links.new(t.outputs[0], next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    me.materials.append(mat)
    category[mat.name] = (MATTE, "plate")
    q = bpy.data.objects.new("plates", me)
    bpy.context.scene.collection.objects.link(q)
    bpy.ops.object.select_all(action="DESELECT")
    q.select_set(True)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.join()


def clean_up(o):
    """Remove the faces not visible from anywhere in the street; those only visible from behind are flipped."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    kdtree = BVHTree.FromBMesh(bm)
    n = 90
    dirs = []
    for i in range(n):  # Fibonacci spiral, only above street level
        z = -0.06 + 1.06 * (i + 0.5) / n
        r = math.sqrt(max(0, 1 - z * z))
        a = i * 2.39996
        dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    outside, turn_to = [], []
    for f in bm.faces:
        c = f.calc_center_median()
        pts = [c] + [c.lerp(v.co, 0.8) for v in f.verts]
        ahead = after = False
        for d in dirs:
            k = d.dot(f.normal)
            if abs(k) < 0.03 or (k > 0 and ahead) or (k < 0 and after):
                continue
            for p in pts:
                if kdtree.ray_cast(p + d * 0.002, d)[0] is None:
                    if k > 0:
                        ahead = True
                    else:
                        after = True
                    break
            if ahead:
                break
        if ahead:
            continue
        (turn_to if after else outside).append(f)
    print("FACES", len(bm.faces), "hidden", len(outside), "flipped", len(turn_to))
    bmesh.ops.reverse_faces(bm, faces=turn_to)
    bmesh.ops.delete(bm, geom=outside, context="FACES")
    bm.to_mesh(o.data)
    bm.free()


def image(name):
    i = bpy.data.images.new(name, SIDE, SIDE, float_buffer=True, is_data=True)
    return i


def emit(o, value):
    """Each material now emits `value(material)`: a color, or the socket that already provided its color."""
    for mat in o.data.materials:
        nt = mat.node_tree
        e = nt.nodes.get("emissive") or nt.nodes.new("ShaderNodeEmission")
        e.name = "emissive"
        for l in list(e.inputs[0].links):
            nt.links.remove(l)
        v = value(mat)
        if hasattr(v, "links") or hasattr(v, "node"):
            nt.links.new(v, e.inputs[0])
        else:
            e.inputs[0].default_value = (*v, 1)
        sal_val = next(x for x in nt.nodes if x.type == "OUTPUT_MATERIAL")
        nt.links.new(e.outputs[0], sal_val.inputs[0])


def bake_map(o, kind, name, samples=1):
    s = bpy.context.scene
    s.cycles.samples = samples
    im = image(name)
    for mat in o.data.materials:
        nt = mat.node_tree
        t = nt.nodes.get("destination") or nt.nodes.new("ShaderNodeTexImage")
        t.name = "destination"
        t.image = im
        nt.nodes.active = t
    bpy.ops.object.bake(type=kind, margin=6, use_clear=True)
    a = np.empty(SIDE * SIDE * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(SIDE, SIDE, 4)[..., :3]


def texture_map(o, m, category, ride):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.world = bpy.data.worlds.new("w")
    s.render.bake.margin_type = "EXTEND"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = True
    s.cycles.device = "GPU"
    uv = o.data.uv_layers.new(name="atlas")
    o.data.uv_layers.active = uv
    uv.active_render = False
    o.data.uv_layers["orig"].active_render = True
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.003, area_weight=0.3)
    bpy.ops.object.mode_set(mode="OBJECT")
    base = lambda mat: next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    colors = m.get("colors", {})
    source_color = {mat.name: category[mat.name][1] for mat in o.data.materials}

    def color(mat):
        fixed = next((c for k, c in colors.items() if k in source_color[mat.name]), None)
        if fixed:
            return fixed
        q = base(mat).inputs["Base Color"]
        return q.links[0].from_socket if q.links else tuple(q.default_value)[:3]

    emit(o, color)
    for mat in o.data.materials:
        mat.node_tree.nodes["emissive"].inputs[1].default_value = next(
            (k for q, k in m.get("tone", {}).items() if re.search(q, source_color[mat.name])), 1
        )
    col = bake_map(o, "EMIT", "color", 16)
    for mat in o.data.materials:
        mat.node_tree.nodes["emissive"].inputs[1].default_value = 1
    tint_weight = lambda mat: (
        1.0
        if ("tint" in m and category[mat.name][0] == GLOSS) or ("paintwork" in m and re.search(m["paintwork"], source_color[mat.name]))
        else 0.0
    )
    emit(o, lambda mat: (tint_weight(mat), 1.0 if category[mat.name][0] == GLASS else 0.0, 0))
    ids = bake_map(o, "EMIT", "ids")

    def bumps(mat):  # the door seams, if they only exist in the normal map
        n = next((x for x in mat.node_tree.nodes if x.type == "NORMAL_MAP"), None)
        return n.inputs["Color"].links[0].from_socket if n and n.inputs["Color"].links else (0.5, 0.5, 1.0)

    emit(o, bumps)
    nor = bake_map(o, "EMIT", "bumps")
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    ground = bpy.context.object
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    s.world.light_settings.distance = 1.2
    ao = bake_map(o, "AO", "ao", 64)[..., 0]
    bpy.data.objects.remove(ground)
    srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.maximum(col, 1e-9) ** (1 / 2.4) - 0.055) * 255
    paint_mask = ids[..., 0].clip(0, 1)
    if "tint" in m:
        ref = np.array(m["tint"], float)
        lum = lambda c: c @ np.array([0.3, 0.59, 0.11])
        # Compared ignoring dirt and shadow: hue is what counts.
        d = np.abs(srgb - ref).max(-1)
        paint_mask = paint_mask * (1 - ((d - m["margin"]) / 14).clip(0, 1))
        k = (lum(srgb) + 8) / (lum(ref) + 8)
    else:
        k = np.ones((SIDE, SIDE))
    joint = np.hypot(nor[..., 0] - 0.5, nor[..., 1] - 0.5) * 2
    joint = 1 - 0.75 * ((joint - 0.12) / 0.5).clip(0, 1)
    grey = np.repeat((k.clip(0.35, 1.25) * 0.8 * 255)[..., None], 3, -1)  # the paint is gray: each car supplies the color
    rgb = srgb * (1 - paint_mask[..., None]) + grey * paint_mask[..., None]
    vine = ids[..., 1:2].clip(0, 1)
    rgb = rgb * (1 - vine) + np.array([26.0, 31, 34]) * vine
    light = (0.18 + 0.82 * (ao / max(1e-3, np.percentile(ao, 97))).clip(0, 1)) * joint
    rgb = rgb * np.where(vine[..., 0] > 0.5, 1, light ** (1 / 1.6))[..., None]
    finale = np.concatenate([rgb, 127.5 + 127.5 * paint_mask[..., None]], -1).clip(0, 255).astype(np.uint8)
    np.save(f"{ride}.tex.npy", finale[::-1])
    return finale


def take_out(o, m, category, finale, ride):
    d = o.data
    while len(d.uv_layers) > 1:
        d.uv_layers.remove(d.uv_layers["orig"])
    source_code = np.array([category[mat.name][0] for mat in d.materials])
    part_data = {}
    for n, cap in enumerate((LEVELS[0], m.get("middle", LEVELS[1]))):
        q = o.copy()
        q.data = d.copy()
        bpy.context.scene.collection.objects.link(q)
        bpy.ops.object.select_all(action="DESELECT")
        q.select_set(True)
        bpy.context.view_layer.objects.active = q
        if len(q.data.polygons) > cap:
            if q.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            # Weld first: the glb comes with split vertices and simplifying would open cracks.
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.remove_doubles(threshold=0.006)
            bpy.ops.object.mode_set(mode="OBJECT")
            k = q.modifiers.new("d", "DECIMATE")
            k.ratio = min(1, cap / len(q.data.polygons))
            k.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier="d")
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
        part_data |= points(q.data, n, source_code)
    part_data |= points(far_away(o, finale, ride), 2, np.array([GLOSS]))
    np.savez(f"{ride}.npz", **part_data)


def points(t, n, source_code):
    t.calc_loop_triangles()
    L = np.array([x.loops for x in t.loop_triangles]).reshape(-1)
    face = np.repeat([x.material_index for x in t.loop_triangles], 3)
    co = np.array([v.co for v in t.vertices])
    vi = np.array([l.vertex_index for l in t.loops])
    no = np.array([x.vector for x in t.corner_normals])
    u = np.array([x.uv for x in t.uv_layers[0].data])
    v = np.column_stack([co[vi[L]], no[L], u[L], source_code[face]]).astype(np.float32)
    r, i = np.unique(np.round(v, 4), axis=0, return_inverse=True)
    print("LEVEL", n, len(i) // 3, "triangles", len(r), "points")
    return {f"v{n}": r, f"i{n}": i.reshape(-1)}


def far_away(o, finale, ride):
    """From afar the silhouette is enough: a skin made of slices along the car, with the whole car painted on top."""
    d = o.data
    kdtree = BVHTree.FromPolygons([v.co for v in d.vertices], [p.vertices for p in d.polygons])
    w = np.array([v.co for v in d.vertices])
    sheet_metal = w[w[:, 2] > 0.6, 1]
    A, L = sheet_metal.min(), sheet_metal.max()
    W, N = np.abs(w[:, 0]).max(), 14  # not counting side steps or bumpers
    ys = np.concatenate([[A + 0.01, A + 0.06, A + 0.2], np.linspace(A + 0.42, L - 0.42, 13), [L - 0.2, L - 0.06, L - 0.01]])
    vs, cs = [], []
    for y in ys:
        ring = []
        for k in range(N):
            a = -math.pi / 2 + (k + 0.5) / N * 2 * math.pi
            dr = Vector((math.cos(a) * 0.95, 0, math.sin(a) * 0.72))
            c = Vector((0, y, 0.72))
            h = kdtree.ray_cast(c + dr * 3, -dr, 3 * dr.length)[0]
            ring.append(h)
        exists = [h for h in ring if h]
        open_slot = Vector((0, y, sum(h.z for h in exists) / len(exists))) if exists else Vector((0, y, 0.55))
        for k in range(N):
            a = -math.pi / 2 + (k + 0.5) / N * 2 * math.pi
            h = ring[k]
            if h is None and exists and math.sin(a) < 0:  # there is no underside: it is closed from the lowest point of that side
                b = min((q for q in exists if q.x * math.cos(a) > 0), key=lambda q: q.z, default=open_slot)
                h = Vector((b.x * 0.92, y, b.z))
            h = h or open_slot
            if abs(h.x) > W * 0.9:
                h = Vector((math.copysign(W * 0.9, h.x), y, h.z))  # the side mirrors do not count
            vs.append(h)
    n = len(ys)
    for i in range(n - 1):
        for k in range(N):
            j = (k + 1) % N
            cs.append((i * N + k, i * N + j, (i + 1) * N + j, (i + 1) * N + k))
    cs += [tuple(range(N)), tuple((n - 1) * N + k for k in range(N))]
    me = bpy.data.meshes.new("far")
    me.from_pydata(vs, [], cs)
    q = bpy.data.objects.new("far", me)
    bpy.context.scene.collection.objects.link(q)
    bpy.ops.object.select_all(action="DESELECT")
    q.select_set(True)
    bpy.context.view_layer.objects.active = q
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
    # The near car, already textured, is baked onto the skin.
    s = bpy.context.scene
    b = s.render.bake
    b.use_selected_to_active = True
    b.cage_extrusion = 0.12
    b.max_ray_distance = 0.9
    caps = []
    for which in (finale[..., :3] / 255.0, np.repeat(finale[..., 3:] / 127.5 - 1, 3, -1)):
        im = image("finale")
        im.pixels.foreach_set(np.concatenate([which, np.ones((SIDE, SIDE, 1))], -1).astype(np.float32).ravel())
        im.update()
        im.pack()
        for mat in o.data.materials:
            nt = mat.node_tree
            x = nt.nodes.new("ShaderNodeTexImage")
            x.image = im
            e = nt.nodes["emissive"]
            nt.links.new(x.outputs[0], e.inputs[0])
        mat = bpy.data.materials.new("skin")
        mat.use_nodes = True
        me.materials.clear()
        me.materials.append(mat)
        t = mat.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.new("l", FAR, FAR, float_buffer=True, is_data=True)
        mat.node_tree.nodes.active = t
        for z in bpy.context.scene.objects:
            z.hide_render = z not in (o, q)
        o.select_set(True)
        q.select_set(True)
        bpy.context.view_layer.objects.active = q
        s.cycles.samples = 16
        bpy.ops.object.bake(type="EMIT", margin=6)
        a = np.empty(FAR * FAR * 4, np.float32)
        t.image.pixels.foreach_get(a)
        caps.append(a.reshape(FAR, FAR, 4))
    np.save(
        f"{ride}.far.npy",
        np.concatenate([caps[0][..., :3] * 255, 127.5 + 127.5 * caps[1][..., :1]], -1).clip(0, 255).astype(np.uint8)[::-1],
    )
    return me


if __name__ == "__main__":
    name, folder, where = sys.argv[sys.argv.index("--") + 1 :][:3]
    m = MODELS[name]
    o, category = fetch_it(m, folder)
    license_plates(o, m, category, where, name)
    clean_up(o)
    finale = texture_map(o, m, category, f"{where}/{name}")
    take_out(o, m, category, finale, f"{where}/{name}")
