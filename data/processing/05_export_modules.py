"""Export the Option C parts (the six cell parts and the InsideCorner post) from the Rhino model to one .glb.

Reads data/original/3d/20261218_modules.3dm with rhino3dm (read only: the file can stay open in
Rhino) and uses the render meshes Rhino saved with each block's brep. Writes
data/production/models/optionC.glb: one mesh per part, named like the block without its prefix
(Corner, StraightEdge, Edge, Cap, Straight, Base, InsideCorner).

Units and axes: feet, y up (glTF). A block point (x, y, z) in inches becomes
(x / 12, z / 12, -y / 12), the same mapping the app uses from site feet to three.js.
The block origin is kept, so the app places parts with the same rotation and offset as
place() in data/temp/lap_optionC.py.

Run from the repo root:  .venv/bin/python data/processing/05_export_modules.py [model.3dm]
The optional path reads another copy of the model instead (e.g. one written from the open Rhino
session when the saved file lacks render meshes for blocks the generator just rebuilt).
"""

import json
import sys
import struct
from pathlib import Path

import rhino3dm as r

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("data/original/3d/20261218_modules.3dm")
OUT = Path("data/production/models/optionC.glb")
PREFIX = "3'x3'-OptionC-"
PARTS = ["Corner", "StraightEdge", "Edge", "Cap", "Straight", "Base", "InsideCorner"]  # InsideCorner: 12-21, L/S/T planters


def part_mesh(brep):
    """Positions and triangle indices of a brep's saved render meshes, in feet, y up."""
    pos, idx = [], []
    for face in brep.Faces:
        m = face.GetMesh(r.MeshType.Any)
        if m is None:
            raise SystemExit("a face has no saved render mesh; open the file in Rhino, shade it, and save")
        base = len(pos) // 3
        for i in range(len(m.Vertices)):
            v = m.Vertices[i]
            pos += [v.X / 12, v.Z / 12, -v.Y / 12]
        for i in range(len(m.Faces)):
            f = m.Faces[i]
            a, b, c, d = f[0], f[1], f[2], f[3]
            idx += [base + a, base + b, base + c]
            if c != d:  # quad
                idx += [base + a, base + c, base + d]
    return pos, idx


def main():
    model = r.File3dm.Read(str(SRC))
    if model.Settings.ModelUnitSystem != r.UnitSystem.Inches:
        raise SystemExit("expected a model in inches")
    objs = {str(o.Attributes.ObjectId): o for o in model.Objects}
    defs = {d.Name: d for d in model.InstanceDefinitions}

    blob = bytearray()
    views, accessors, meshes, nodes = [], [], [], []
    for name in PARTS:
        ids = defs[PREFIX + name].GetObjectIds()
        pos, idx = [], []
        for i in ids:
            p, q = part_mesh(objs[str(i)].Geometry)
            off = len(pos) // 3
            pos += p
            idx += [off + k for k in q]
        xs, ys, zs = pos[0::3], pos[1::3], pos[2::3]
        # positions
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": 4 * len(pos), "target": 34962})
        blob += struct.pack("<%df" % len(pos), *pos)
        accessors.append({"bufferView": len(views) - 1, "componentType": 5126, "count": len(pos) // 3, "type": "VEC3",
                          "min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]})
        # indices
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": 4 * len(idx), "target": 34963})
        blob += struct.pack("<%dI" % len(idx), *idx)
        accessors.append({"bufferView": len(views) - 1, "componentType": 5125, "count": len(idx), "type": "SCALAR"})
        meshes.append({"name": name, "primitives": [{"attributes": {"POSITION": len(accessors) - 2}, "indices": len(accessors) - 1}]})
        nodes.append({"name": name, "mesh": len(meshes) - 1})
        print("%-13s %6d vertices %6d triangles" % (name, len(pos) // 3, len(idx) // 3))

    gltf = {
        "asset": {"version": "2.0", "generator": "data/processing/05_export_modules.py"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    blob += b"\0" * (-len(blob) % 4)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    print("wrote %s (%.0f KB)" % (OUT, OUT.stat().st_size / 1024))


if __name__ == "__main__":
    main()
