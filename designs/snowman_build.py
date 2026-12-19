# Builds the snowman family decoration in Blender. 1 unit = 1 mm, Z = depth, flat back at z=0.
# Run inside Blender:  exec(open(r"...\designs\snowman_build.py").read()); build()
# then union_layers(), cut_layers(), finish()  (separate calls: each takes a while).
import bpy, bmesh, math, json
from mathutils.bvhtree import BVHTree

NAMES = ["Phil", "Tracy", "Ben", "Rhys"]
FAMILY, YEAR = "The Boorman Family", "2026"
# highest priority first: each layer gives way to the ones before it
ORDER = ["shine", "black", "face", "brim", "hat", "loop", "heads", "year", "cloud"]
COLOURS = {"White": ["cloud", "heads", "brim", "loop", "shine"], "Green": ["year"], "Red": ["hat", "face"], "Black": ["black"]}
RGB = {"White": (0.9, 0.9, 0.9), "Green": (0.02, 0.35, 0.08), "Red": (0.7, 0.02, 0.03), "Black": (0.01, 0.01, 0.01)}
R, HY, SZ = 11, 60, 0.6
XS = [(i - 1.5) * 23 for i in range(len(NAMES))]


def tag(layer, ob):
    ob["layer"] = layer
    return ob


def sphere(layer, c, r, sz=1.0, seg=40):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r, location=c)
    o = bpy.context.object
    o.scale = (1, 1, sz)
    return tag(layer, o)


def box(layer, c, size, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=c)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        m = o.modifiers.new("b", "BEVEL")
        m.width = bevel
        m.segments = 5
    return tag(layer, o)


def text(layer, s, font, c, width, height, z0, z1, inset=0.0):
    cu = bpy.data.curves.new("t", "FONT")
    cu.body = s
    cu.font = bpy.data.fonts.load("C:/Windows/Fonts/" + font, check_existing=True)
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.size = 10
    cu.resolution_u = 6
    cu.extrude = (z1 - z0) / 2
    o = bpy.data.objects.new("text_" + s, cu)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    d = o.dimensions
    k = min(width / d.x, height / d.y)
    cu.offset = -inset / k
    o.scale = (k, k, 1)
    o.location = (c[0], c[1], (z0 + z1) / 2)
    return tag(layer, o)


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def hat(x):
    bm = bmesh.new()
    for (c, r) in [((x - 9, HY + 7.5), 3), ((x + 9, HY + 7.5), 3), ((x, HY + 12), 6), ((x + 6, HY + 24), 1.5)]:
        for i in range(24):
            for j in range(13):
                th, ph = 2 * math.pi * i / 24, math.pi * j / 12
                bm.verts.new((c[0] + r * math.sin(ph) * math.cos(th), c[1] + r * math.sin(ph) * math.sin(th), r * math.cos(ph) * 1.35))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    return tag("hat", mesh_obj("hat", bm))


def ring(c, ro, ri, z0, z1, n=48):
    bm = bmesh.new()
    v = [[bm.verts.new((c[0] + r * math.cos(2 * math.pi * i / n), c[1] + r * math.sin(2 * math.pi * i / n), z))
          for i in range(n)] for r, z in ((ro, z0), (ro, z1), (ri, z1), (ri, z0))]
    for a in range(4):
        for i in range(n):
            bm.faces.new((v[a][i], v[a][(i + 1) % n], v[(a + 1) % 4][(i + 1) % n], v[(a + 1) % 4][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return tag("loop", mesh_obj("ring", bm))


def surf(dx, dy):
    return SZ * math.sqrt(max(R * R - dx * dx - dy * dy, 0))


def rounded_year():
    # a base slab plus thinner and thinner layers on a 2 mm quarter circle, then merged by voxel remesh
    base, rad, obs = 5.5, 2.0, []
    for i in range(9):
        a = math.radians(i * 10.5)
        obs.append(text("year", YEAR, "ariblk.ttf", (0, 39), 94, 30, -1.0 - 0.03 * i, base + rad * math.sin(a), inset=rad * (1 - math.cos(a))))
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    o = bpy.context.object
    for kind, settings in (('REMESH', {"mode": 'VOXEL', "voxel_size": 0.2}), ('DECIMATE', {"ratio": 0.12, "use_collapse_triangulate": True})):
        m = o.modifiers.new("m", kind)
        for key, value in settings.items():
            setattr(m, key, value)
        bpy.ops.object.modifier_apply(modifier=m.name)
    return tag("year", o)


def build():
    for o in list(bpy.data.objects):
        if o.type != "LIGHT":
            bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.curves):
        for d in list(coll):
            coll.remove(d)
    for i, x in enumerate([-44, -30, -15, 0, 15, 30, 44]):
        sphere("cloud", (x, 9 + (i % 2) * 2, 0), 10 if i % 2 else 9, sz=0.62)
    for i, x in enumerate([-37, -22, -7, 8, 23, 38]):
        sphere("cloud", (x, 15 + (i % 2), 0), 8, sz=0.6)
    for x in [-40, -26, -12, 2, 16, 30, 42]:
        sphere("cloud", (x, 19.5, 0), 7, sz=0.6)
    box("cloud", (0, 7, 1.25), (86, 12, 4.5), bevel=1.5)
    text("black", FAMILY, "segoescb.ttf", (0, 9.5), 80, 9, -1.3, 6.2)
    rounded_year()
    for x, nm in zip(XS, NAMES):
        sphere("heads", (x, HY, 0), R, sz=SZ, seg=56)
        for s in (-1, 1):
            ex, ey = x + s * 3.8, HY + 1.5
            sphere("black", (ex, ey, surf(s * 3.8, 1.5) - 0.6), 1.7, sz=0.75, seg=24)
            sphere("shine", (ex - 0.6, ey + 0.6, surf(s * 3.8, 1.5) + 0.45), 0.55, sz=0.8, seg=12)
            sphere("face", (x + s * 6.3, HY - 3.5, surf(6.3, -3.5) - 0.7), 2.1, sz=0.5, seg=24)
        bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=1.9, radius2=0.35, depth=6, location=(x + 1.2, HY - 1.8, surf(0, -1.5) + 2.2))
        o = bpy.context.object
        o.rotation_euler = (math.radians(10), math.radians(25), 0)
        tag("face", o)
        for k in range(5):
            a = math.radians(-60 + 30 * k)
            px, py = 4.2 * math.sin(a), -4.6 - 1.6 * math.cos(a)
            sphere("black", (x + px, HY + py, surf(px, py) - 0.4), 0.85, sz=0.8, seg=12)
        hat(x)
        sphere("brim", (x + 6.5, HY + 25, 0), 3.6, sz=0.9, seg=24)
        # tall brim with a small round-over, so the name sits wholly on its flat top
        box("brim", (x, HY + 8, 2.9), (25, 8.5, 8.2), bevel=1.4)
        text("black", nm, "segoescb.ttf", (x, HY + 8), 19.5, 5.0, -1.5, 7.7)
    # hanging loop, centred, joined down to the two middle hats
    ring((0, 89), 5.0, 2.75, -0.8, 3.5)
    box("loop", (0, 77.5, 1.38), (4.6, 15, 4.14))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 100, 50.013))
    clip = bpy.context.object
    clip.scale = (300, 220, 100)
    clip.name = "clip"
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    clip.hide_set(True)
    clip.hide_render = True
    src = [o for o in bpy.data.objects if o.get("layer")]
    bpy.ops.object.select_all(action='DESELECT')
    for o in src:
        o.select_set(True)
    bpy.context.view_layer.objects.active = src[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for name in ORDER:
        obs = [o for o in bpy.data.objects if o.get("layer") == name]
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        bpy.context.object.name = "L_" + name
    print({n: len(bpy.data.objects["L_" + n].data.polygons) for n in ORDER})


def bad(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    n = sum(1 for e in bm.edges if not e.is_manifold)
    bm.free()
    return n


def boolean(o, op, other, use_self=False):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    m = o.modifiers.new("b", "BOOLEAN")
    m.solver = 'EXACT'
    m.operation = op
    m.object = other
    m.use_self = use_self
    bpy.ops.object.modifier_apply(modifier=m.name)


def union_layers(names=ORDER):
    # merge each layer's overlapping pieces; nothing is cut at z=0 yet, so no coplanar faces
    big = bpy.data.objects.get("big")
    if not big:
        bpy.ops.mesh.primitive_cube_add(size=400, location=(0, 0, 0))
        big = bpy.context.object
        big.name = "big"
        big.hide_set(True)
        big.hide_render = True
    for n in names:
        o = bpy.data.objects["L_" + n]
        if n != "year":
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
            bm.to_mesh(o.data)
            bm.free()
            boolean(o, 'INTERSECT', big, True)
        print(n, len(o.data.polygons), "bad", bad(o), flush=True)


def cut_layers(names=ORDER):
    # cut with untouched copies of the higher layers: cutting with already-cut ones breaks meshes
    for n in ORDER:
        if "R_" + n not in bpy.data.objects:
            c = bpy.data.objects.new("R_" + n, bpy.data.objects["L_" + n].data.copy())
            bpy.context.collection.objects.link(c)
            c.hide_set(True)
            c.hide_render = True
    for n in names:
        o = bpy.data.objects["L_" + n]
        for higher in ORDER[:ORDER.index(n)]:
            boolean(o, 'DIFFERENCE', bpy.data.objects["R_" + higher])
        print(n, len(o.data.polygons), "bad", bad(o), flush=True)


def finish(out_json):
    # clip the back flat (lowest priority last, after all cutting), colour, check, export
    for n in ORDER:
        o = bpy.data.objects["L_" + n]
        boolean(o, 'INTERSECT', bpy.data.objects["clip"])
        for v in o.data.vertices:
            v.co.z = max(v.co.z - 0.013, 0.0)
    for n in ["big", "clip"] + ["R_" + x for x in ORDER]:
        bpy.data.objects.remove(bpy.data.objects[n])
    for colour, layers in COLOURS.items():
        m = bpy.data.materials.get("PB " + colour.lower()) or bpy.data.materials.new("PB " + colour.lower())
        m.use_nodes = True
        b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        b.inputs[0].default_value = (*RGB[colour], 1)
        for n in layers:
            o = bpy.data.objects["L_" + n]
            o.data.materials.clear()
            o.data.materials.append(m)
            for p in o.data.polygons:
                p.material_index = 0
    connectivity()
    out = []
    for colour, layers in COLOURS.items():
        verts, tris = [], []
        for n in layers:
            me = bpy.data.objects["L_" + n].data
            me.calc_loop_triangles()
            base = len(verts) // 3
            for v in me.vertices:
                verts += [round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)]
            for t in me.loop_triangles:
                tris += [base + i for i in t.vertices]
        out.append({"name": colour, "verts": verts, "tris": tris})
    with open(out_json, "w") as f:
        json.dump(out, f)
    print([(p["name"], len(p["tris"]) // 3) for p in out], "bad", {n: bad(bpy.data.objects["L_" + n]) for n in ORDER})


def connectivity():
    # every loose piece must touch the rest, or it falls off the print
    pieces = []
    for n in ORDER:
        bm = bmesh.new()
        bm.from_mesh(bpy.data.objects["L_" + n].data)
        seen = set()
        for f in bm.faces:
            if f in seen:
                continue
            stack, island = [f], []
            seen.add(f)
            while stack:
                g = stack.pop()
                island.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h not in seen:
                            seen.add(h)
                            stack.append(h)
            vs = {v: v.co.copy() for g in island for v in g.verts}
            idx = {v: i for i, v in enumerate(vs)}
            tree = BVHTree.FromPolygons(list(vs.values()), [[idx[v] for v in g.verts] for g in island], epsilon=0.03)
            pieces.append((n, tree, len(island), tuple(round(c, 1) for c in island[0].calc_center_median())))
        bm.free()
    parent = list(range(len(pieces)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for i in range(len(pieces)):
        for j in range(i + 1, len(pieces)):
            if find(i) != find(j) and pieces[i][1].overlap(pieces[j][1]):
                parent[find(i)] = find(j)
    groups = {}
    for i in range(len(pieces)):
        groups.setdefault(find(i), []).append(pieces[i])
    main = max(groups.values(), key=len)
    loose = [[(p[0], p[2], p[3]) for p in g][:4] for g in groups.values() if g is not main]
    print("pieces", len(pieces), "loose groups", len(loose), loose[:20])
