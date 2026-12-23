"""
Generate a high-detail, smooth-shaded stealth fighter jet GLB (glTF 2.0 binary)
using pure Python stdlib (no Blender or extra packages required).

Coordinate convention (glTF 2.0 standard):
  +Z = Nose / Forward
  +Y = Up
  +X = Right wing (port = -X red nav light, starboard = +X green nav light)

Features:
  - Smooth averaged vertex normals for curved fuselage & bubble canopy
  - High-resolution lofted chined stealth fuselage & dark radome nose
  - Leading-edge root extensions (LERX) blending into swept diamond wings
  - Twin canted vertical stabilizers + horizontal tailplanes
  - Twin detailed exhaust nozzles with glowing core rings
  - Wingtip red/green navigation beacons + dorsal spine accents
"""

import json
import math
import struct
from pathlib import Path

OUT_PATH = Path(__file__).resolve().parent.parent / "frontend" / "assets" / "jet.glb"


class SmoothMeshBuilder:
    def __init__(
        self,
        name,
        base_color,
        metallic=0.65,
        roughness=0.28,
        emissive=(0.0, 0.0, 0.0),
        smooth=True,
    ):
        self.name = name
        self.base_color = base_color
        self.metallic = metallic
        self.roughness = roughness
        self.emissive = emissive
        self.smooth = smooth
        self.positions = []
        self.normals = []
        self.indices = []

    def _add_vertex(self, p):
        idx = len(self.positions)
        self.positions.append((float(p[0]), float(p[1]), float(p[2])))
        return idx

    def _tri_normal(self, p0, p1, p2):
        ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        vx, vy, vz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        ln = math.sqrt(nx * nx + ny * ny + nz * nz)
        if ln < 1e-9:
            return (0.0, 1.0, 0.0)
        return (nx / ln, ny / ln, nz / ln)

    def add_tri(self, p0, p1, p2):
        n = self._tri_normal(p0, p1, p2)
        base = len(self.positions)
        self.positions.extend([p0, p1, p2])
        self.normals.extend([n, n, n])
        self.indices.extend([base, base + 1, base + 2])

    def add_quad(self, p0, p1, p2, p3):
        self.add_tri(p0, p1, p2)
        self.add_tri(p0, p2, p3)

    def add_smooth_loft(self, rings, cap_start=True, cap_end=True):
        """Loft closed rings with shared vertices and smooth averaged normals."""
        m = len(rings)
        n = len(rings[0])
        grid = []
        for r in rings:
            row = [self._add_vertex(p) for p in r]
            grid.append(row)

        faces = []
        for r in range(m - 1):
            for i in range(n):
                j = (i + 1) % n
                a, b, c, d = grid[r][i], grid[r][j], grid[r + 1][j], grid[r + 1][i]
                faces.append((a, b, c))
                faces.append((a, c, d))

        if cap_start:
            c_pt = tuple(sum(p[k] for p in rings[0]) / n for k in range(3))
            c_idx = self._add_vertex(c_pt)
            for i in range(n):
                j = (i + 1) % n
                faces.append((c_idx, grid[0][j], grid[0][i]))

        if cap_end:
            c_pt = tuple(sum(p[k] for p in rings[-1]) / n for k in range(3))
            c_idx = self._add_vertex(c_pt)
            for i in range(n):
                j = (i + 1) % n
                faces.append((c_idx, grid[-1][i], grid[-1][j]))

        # Reserve normals for newly added vertices
        start_norm = len(self.normals)
        accum = [[0.0, 0.0, 0.0] for _ in range(len(self.positions) - start_norm)]
        for a, b, c in faces:
            pa, pb, pc = self.positions[a], self.positions[b], self.positions[c]
            fn = self._tri_normal(pa, pb, pc)
            for idx in (a, b, c):
                local = idx - start_norm
                if local >= 0:
                    accum[local][0] += fn[0]
                    accum[local][1] += fn[1]
                    accum[local][2] += fn[2]

        for acc in accum:
            ln = math.sqrt(acc[0] * acc[0] + acc[1] * acc[1] + acc[2] * acc[2])
            if ln > 1e-9:
                self.normals.append((acc[0] / ln, acc[1] / ln, acc[2] / ln))
            else:
                self.normals.append((0.0, 1.0, 0.0))

        for a, b, c in faces:
            self.indices.extend([a, b, c])

    def add_wing_airfoil(self, root_pts, tip_pts, root_t=0.34, tip_t=0.09, mirror_x=True):
        """Sleek supersonic diamond airfoil wing with clean faceted control surfaces."""
        def make_side(r_lead, r_mid, r_trail, t_lead, t_mid, t_trail, flip=False):
            r_top = (r_mid[0], r_mid[1] + root_t * 0.58, r_mid[2])
            r_bot = (r_mid[0], r_mid[1] - root_t * 0.42, r_mid[2])
            t_top = (t_mid[0], t_mid[1] + tip_t * 0.58, t_mid[2])
            t_bot = (t_mid[0], t_mid[1] - tip_t * 0.42, t_mid[2])
            if not flip:
                self.add_quad(r_lead, t_lead, t_top, r_top)
                self.add_quad(r_top, t_top, t_trail, r_trail)
                self.add_quad(r_lead, r_bot, t_bot, t_lead)
                self.add_quad(r_bot, r_trail, t_trail, t_bot)
                self.add_tri(t_lead, t_bot, t_top)
                self.add_tri(t_trail, t_top, t_bot)
            else:
                self.add_quad(r_lead, r_top, t_top, t_lead)
                self.add_quad(r_top, r_trail, t_trail, t_top)
                self.add_quad(r_lead, t_lead, t_bot, r_bot)
                self.add_quad(r_bot, t_bot, t_trail, r_trail)
                self.add_tri(t_lead, t_top, t_bot)
                self.add_tri(t_trail, t_bot, t_top)

        make_side(*root_pts, *tip_pts, flip=False)
        if mirror_x:
            mr = [(-p[0], p[1], p[2]) for p in root_pts]
            mt = [(-p[0], p[1], p[2]) for p in tip_pts]
            make_side(*mr, *mt, flip=True)

    def add_cylinder_z(self, cx, cy, z0, z1, r0, r1, segs=24):
        ring0, ring1 = [], []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            ring0.append((cx + ca * r0, cy + sa * r0, z0))
            ring1.append((cx + ca * r1, cy + sa * r1, z1))
        self.add_smooth_loft([ring0, ring1], cap_start=True, cap_end=True)

    def add_sphere(self, cx, cy, cz, rx, ry, rz, lat_segs=8, lon_segs=12):
        rings = []
        for i in range(1, lat_segs):
            theta = math.pi * i / lat_segs
            st, ct = math.sin(theta), math.cos(theta)
            ring = []
            for j in range(lon_segs):
                phi = 2.0 * math.pi * j / lon_segs
                ring.append((cx + rx * st * math.cos(phi), cy + ry * ct, cz + rz * st * math.sin(phi)))
            rings.append(ring)
        self.add_smooth_loft(rings, cap_start=True, cap_end=True)


def smooth_chine_ring(z, half_w, top_y, bot_y, chine_y=0.0, pinch=0.72, segs=24):
    """Smooth elliptical cross-section with subtle stealth chine flattening."""
    pts = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        sx = math.sin(a)  # +1 right, -1 left
        cy = math.cos(a)  # +1 top, -1 bottom
        x = half_w * math.copysign(abs(sx) ** pinch, sx)
        if cy >= 0:
            y = chine_y + (top_y - chine_y) * (cy ** 0.82)
        else:
            y = chine_y + (bot_y - chine_y) * (abs(cy) ** 0.72)
        pts.append((x, y, z))
    return pts


def build_jet():
    meshes = []

    # 1. Sleek smooth stealth fuselage (tactical blue-gray metallic paint)
    body = SmoothMeshBuilder("Fuselage", (0.31, 0.36, 0.42, 1.0), metallic=0.72, roughness=0.28)
    body_stations = [
        (-8.2, 1.62, 0.56, -0.46, 0.00, 0.68),
        (-7.0, 1.92, 0.72, -0.52, 0.01, 0.68),
        (-5.2, 2.18, 0.84, -0.56, 0.02, 0.70),
        (-3.0, 2.28, 0.94, -0.60, 0.03, 0.72),
        (-0.8, 2.20, 0.98, -0.58, 0.04, 0.74),
        (1.4, 1.96, 0.96, -0.54, 0.05, 0.76),
        (3.4, 1.62, 0.84, -0.46, 0.04, 0.78),
        (5.2, 1.24, 0.66, -0.36, 0.02, 0.82),
        (6.8, 0.82, 0.42, -0.24, 0.01, 0.88),
        (7.5, 0.64, 0.32, -0.20, 0.00, 0.92),
    ]
    body.add_smooth_loft([smooth_chine_ring(*s) for s in body_stations], cap_start=True, cap_end=False)

    # 2. Dark graphite radar nose cone (smoothly lofted)
    radome = SmoothMeshBuilder("Radome", (0.11, 0.14, 0.18, 1.0), metallic=0.45, roughness=0.36)
    nose_stations = [
        (7.5, 0.64, 0.32, -0.20, 0.00, 0.92),
        (8.4, 0.42, 0.21, -0.14, 0.00, 0.95),
        (9.3, 0.20, 0.10, -0.07, 0.00, 0.98),
        (10.2, 0.03, 0.02, -0.02, 0.00, 1.00),
    ]
    radome.add_smooth_loft([smooth_chine_ring(*s) for s in nose_stations], cap_start=False, cap_end=True)

    # 3. Dorsal spine ridge (smooth stealth hump running behind cockpit)
    spine = SmoothMeshBuilder("Spine", (0.24, 0.28, 0.34, 1.0), metallic=0.75, roughness=0.26)
    spine_stations = [
        (-7.6, 0.42, 0.72, 0.48, 0.56, 0.85),
        (-5.0, 0.62, 1.02, 0.68, 0.82, 0.82),
        (-2.2, 0.72, 1.18, 0.76, 0.94, 0.82),
        (0.2, 0.66, 1.18, 0.76, 0.96, 0.85),
        (1.2, 0.52, 1.04, 0.74, 0.88, 0.90),
    ]
    spine.add_smooth_loft([smooth_chine_ring(*s, segs=16) for s in spine_stations])

    # 4. Glossy gold-cyan stealth bubble canopy (ultra-smooth glass!)
    canopy = SmoothMeshBuilder("Canopy", (0.16, 0.66, 0.92, 0.82), metallic=0.92, roughness=0.07)
    def canopy_ring(z, w, base_y, peak_y, segs=20):
        pts = []
        for i in range(segs):
            a = math.pi * i / (segs - 1)  # 0..PI across top dome
            x = w * math.cos(a)
            y = base_y + (peak_y - base_y) * math.sin(a)
            pts.append((x, y, z))
        # Flat base bottom chord
        pts.append((-w * 0.85, base_y - 0.08, z))
        pts.append((w * 0.85, base_y - 0.08, z))
        return pts

    canopy.add_smooth_loft([
        canopy_ring(0.5, 0.62, 0.90, 1.08),
        canopy_ring(1.6, 0.74, 0.88, 1.56),
        canopy_ring(2.9, 0.78, 0.82, 1.72),
        canopy_ring(4.1, 0.66, 0.70, 1.52),
        canopy_ring(5.2, 0.46, 0.56, 1.14),
        canopy_ring(6.1, 0.22, 0.44, 0.72),
    ])

    # 5. Swept twin air intakes with subtle dark lip
    intakes = SmoothMeshBuilder("Intakes", (0.20, 0.24, 0.29, 1.0), metallic=0.70, roughness=0.30)
    for sign in (1.0, -1.0):
        def iring(z, x0, x1, yt, yb):
            pts = [
                (sign * x0, yt, z),
                (sign * x1, yt * 0.82, z),
                (sign * (x1 + 0.14), (yt + yb) * 0.45, z),
                (sign * x1, yb, z),
                (sign * x0, yb * 0.92, z),
            ]
            return pts if sign > 0 else list(reversed(pts))

        intakes.add_smooth_loft([
            iring(-5.4, 1.38, 2.38, 0.42, -0.44),
            iring(-2.2, 1.32, 2.55, 0.48, -0.50),
            iring(1.2, 1.24, 2.40, 0.44, -0.44),
            iring(3.0, 1.08, 2.12, 0.34, -0.34),
        ])

    # 6. Main swept diamond wings + leading-edge root extensions (LERX)
    wings = SmoothMeshBuilder("Wings", (0.36, 0.41, 0.48, 1.0), metallic=0.68, roughness=0.30)
    wings.add_wing_airfoil(
        root_pts=[(1.62, 0.04, 2.9), (1.62, 0.04, -0.8), (1.62, 0.04, -4.8)],
        tip_pts=[(7.25, -0.02, -2.6), (7.25, -0.02, -3.65), (7.25, -0.02, -4.65)],
        root_t=0.40,
        tip_t=0.09,
        mirror_x=True,
    )

    # Dark leading-edge stealth trim along wing tips
    trim = SmoothMeshBuilder("WingTrim", (0.14, 0.17, 0.21, 1.0), metallic=0.65, roughness=0.32)
    trim.add_wing_airfoil(
        root_pts=[(7.15, -0.02, -2.6), (7.15, -0.02, -3.6), (7.15, -0.02, -4.6)],
        tip_pts=[(7.65, -0.02, -2.85), (7.65, -0.02, -3.65), (7.65, -0.02, -4.45)],
        root_t=0.10,
        tip_t=0.05,
        mirror_x=True,
    )

    # 7. Horizontal stabilizers (elevators)
    hstab = SmoothMeshBuilder("HorizontalTails", (0.29, 0.34, 0.40, 1.0), metallic=0.70, roughness=0.30)
    hstab.add_wing_airfoil(
        root_pts=[(1.52, 0.04, -5.2), (1.52, 0.04, -6.8), (1.52, 0.04, -8.5)],
        tip_pts=[(4.75, -0.04, -7.25), (4.75, -0.04, -7.95), (4.75, -0.04, -8.65)],
        root_t=0.22,
        tip_t=0.06,
        mirror_x=True,
    )

    # 8. Twin canted vertical tail stabilizers (sleek stealth angle)
    vtail = SmoothMeshBuilder("VerticalTails", (0.25, 0.30, 0.36, 1.0), metallic=0.72, roughness=0.28)
    for sign in (1.0, -1.0):
        r0 = (sign * 1.18, 0.50, -4.2)
        r1 = (sign * 1.18, 0.50, -6.2)
        r2 = (sign * 1.18, 0.50, -8.0)
        t0 = (sign * 2.58, 3.45, -6.75)
        t1 = (sign * 2.58, 3.45, -7.65)
        t2 = (sign * 2.58, 3.45, -8.45)
        rt = 0.16 * sign
        tt = 0.05 * sign
        r_out = (r1[0] + rt, r1[1], r1[2])
        r_in = (r1[0] - rt, r1[1], r1[2])
        t_out = (t1[0] + tt, t1[1], t1[2])
        t_in = (t1[0] - tt, t1[1], t1[2])
        if sign > 0:
            vtail.add_quad(r0, r_out, t_out, t0)
            vtail.add_quad(r_out, r2, t2, t_out)
            vtail.add_quad(r0, t0, t_in, r_in)
            vtail.add_quad(r_in, t_in, t2, r2)
            vtail.add_tri(t0, t_out, t_in)
            vtail.add_tri(t2, t_in, t_out)
        else:
            vtail.add_quad(r0, t0, t_out, r_out)
            vtail.add_quad(r_out, t_out, t2, r2)
            vtail.add_quad(r0, r_in, t_in, t0)
            vtail.add_quad(r_in, r2, t2, t_in)
            vtail.add_tri(t0, t_in, t_out)
            vtail.add_tri(t2, t_out, t_in)

    # Subtle Indian Air Force tricolor flash accent stripes on vertical fins (saffron/white/green)
    saffron = SmoothMeshBuilder("FinSaffron", (0.98, 0.56, 0.12, 1.0), metallic=0.3, roughness=0.4)
    green = SmoothMeshBuilder("FinGreen", (0.08, 0.62, 0.24, 1.0), metallic=0.3, roughness=0.4)
    for sign in (1.0, -1.0):
        # Upper fin stripe (saffron)
        saffron.add_quad(
            (sign * 2.22, 2.55, -6.55),
            (sign * 2.22, 2.55, -7.85),
            (sign * 2.40, 2.95, -7.95),
            (sign * 2.40, 2.95, -6.75),
        )
        # Lower fin stripe (green)
        green.add_quad(
            (sign * 2.02, 2.12, -6.40),
            (sign * 2.02, 2.12, -7.70),
            (sign * 2.22, 2.55, -7.85),
            (sign * 2.22, 2.55, -6.55),
        )

    # 9. Twin smooth titanium exhaust nozzles
    nozzles = SmoothMeshBuilder("Nozzles", (0.10, 0.11, 0.13, 1.0), metallic=0.94, roughness=0.22)
    nozzles.add_cylinder_z(0.68, -0.02, -9.25, -7.9, 0.46, 0.59, segs=24)
    nozzles.add_cylinder_z(-0.68, -0.02, -9.25, -7.9, 0.46, 0.59, segs=24)

    # 10. Glowing twin turbine cores (amber-orange inner ring + hot blue center)
    glow = SmoothMeshBuilder("EngineGlow", (1.0, 0.56, 0.14, 1.0), metallic=0.0, roughness=0.1, emissive=(1.0, 0.48, 0.08))
    glow.add_cylinder_z(0.68, -0.02, -9.32, -9.16, 0.36, 0.40, segs=20)
    glow.add_cylinder_z(-0.68, -0.02, -9.32, -9.16, 0.36, 0.40, segs=20)

    # 11. Wingtip navigation lights (port = red, starboard = green)
    nav_red = SmoothMeshBuilder("NavRed", (1.0, 0.16, 0.12, 1.0), metallic=0.1, roughness=0.2, emissive=(1.0, 0.1, 0.05))
    nav_red.add_sphere(-7.62, 0.0, -3.65, 0.16, 0.10, 0.24)
    nav_green = SmoothMeshBuilder("NavGreen", (0.14, 1.0, 0.38, 1.0), metallic=0.1, roughness=0.2, emissive=(0.1, 1.0, 0.25))
    nav_green.add_sphere(7.62, 0.0, -3.65, 0.16, 0.10, 0.24)

    meshes.extend([
        body, radome, spine, canopy, intakes, wings, trim,
        hstab, vtail, saffron, green, nozzles, glow, nav_red, nav_green
    ])
    return meshes


def export_glb(meshes, out_path):
    buffer_data = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    gltf_meshes = []
    nodes = []

    def append_bytes(raw, target=None):
        while len(buffer_data) % 4 != 0:
            buffer_data.append(0)
        offset = len(buffer_data)
        buffer_data.extend(raw)
        bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        idx = len(buffer_views)
        buffer_views.append(bv)
        return idx

    for m_idx, m in enumerate(meshes):
        pos_raw = b"".join(struct.pack("<3f", *p) for p in m.positions)
        norm_raw = b"".join(struct.pack("<3f", *n) for n in m.normals)
        idx_raw = b"".join(struct.pack("<I", i) for i in m.indices)

        pos_bv = append_bytes(pos_raw, 34962)
        norm_bv = append_bytes(norm_raw, 34962)
        idx_bv = append_bytes(idx_raw, 34963)

        xs = [p[0] for p in m.positions]
        ys = [p[1] for p in m.positions]
        zs = [p[2] for p in m.positions]

        pos_acc = len(accessors)
        accessors.append({
            "bufferView": pos_bv,
            "componentType": 5126,
            "count": len(m.positions),
            "type": "VEC3",
            "min": [min(xs), min(ys), min(zs)],
            "max": [max(xs), max(ys), max(zs)],
        })

        norm_acc = len(accessors)
        accessors.append({
            "bufferView": norm_bv,
            "componentType": 5126,
            "count": len(m.normals),
            "type": "VEC3",
        })

        idx_acc = len(accessors)
        accessors.append({
            "bufferView": idx_bv,
            "componentType": 5125,
            "count": len(m.indices),
            "type": "SCALAR",
        })

        mat = {
            "name": f"{m.name}_Mat",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": list(m.base_color),
                "metallicFactor": m.metallic,
                "roughnessFactor": m.roughness,
            },
        }
        if m.base_color[3] < 0.99:
            mat["alphaMode"] = "BLEND"
        if any(c > 0 for c in m.emissive):
            mat["emissiveFactor"] = list(m.emissive)
        mat_idx = len(materials)
        materials.append(mat)

        gltf_meshes.append({
            "name": m.name,
            "primitives": [{
                "attributes": {"POSITION": pos_acc, "NORMAL": norm_acc},
                "indices": idx_acc,
                "material": mat_idx,
            }],
        })
        nodes.append({"name": m.name, "mesh": m_idx})

    root_idx = len(nodes)
    nodes.append({"name": "SkyStrikeJet", "children": list(range(len(meshes)))})

    gltf = {
        "asset": {"version": "2.0", "generator": "SkyStrike High-Detail GLB Builder"},
        "scene": 0,
        "scenes": [{"nodes": [root_idx]}],
        "nodes": nodes,
        "meshes": gltf_meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(buffer_data)}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "
    while len(buffer_data) % 4 != 0:
        buffer_data.append(0)

    total_len = 12 + 8 + len(json_bytes) + 8 + len(buffer_data)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(buffer_data), 0x004E4942))
        f.write(buffer_data)

    print(f"Generated HIGH-DETAIL {out_path} ({total_len:,} bytes, {len(meshes)} parts)")


if __name__ == "__main__":
    export_glb(build_jet(), OUT_PATH)
