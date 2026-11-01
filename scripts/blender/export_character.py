"""Render every action of actions.yaml to the PNG sequences pack-character.ts reads (WP 2.4).

    blender -b art/nikki/nikki.blend --python scripts/blender/export_character.py -- \\
        --actions art/nikki/actions.yaml --out art/nikki [--only idle,talk] [--size 540]

writes, for each action, two straight-alpha RGBA PNG sequences named by Blender frame:

    <out>/render/beauty/<action>/0201.png ...   the character as lit (AgX, dither on)
    <out>/render/mask/<action>/0201.png ...     the Tint collection in plain white, with every
                                                 other object held out (only with a tint)

and copies actions.yaml to <out>/actions.yaml (with `size:` changed when --size is given, for a
quick low-resolution try). Then:

    node scripts/pack-character.ts art/nikki --out packages/assets/characters/nikki

The mask pass swaps materials for the length of the render (white emission on Tint objects, a
holdout on all others, Standard view transform, no dither) and puts every one back afterwards,
also when the render fails. A part in front of the jacket (an arm) is held out, so the mask
follows what the camera sees. Grease Pencil objects are not swapped.

`--plan` prints the render jobs as JSON without Blender (used by the tests).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys

try:
    import bpy  # type: ignore
except ImportError:
    bpy = None

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from actions_file import check, read_actions  # noqa: E402

TINT_COLLECTION = "Tint"
SWAPPABLE = {"MESH", "CURVE", "CURVES", "SURFACE", "META", "FONT"}


def parse_args(argv: list[str]) -> dict:
    args = {"actions": None, "out": None, "only": None, "size": None, "plan": False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--plan":
            args["plan"] = True
        elif a in ("--actions", "--out", "--only"):
            args[a[2:]] = argv[i + 1]
            i += 1
        elif a == "--size":
            args["size"] = int(argv[i + 1])
            i += 1
        else:
            raise SystemExit(f"export_character.py: unknown argument {a}")
        i += 1
    if not args["actions"] or not args["out"]:
        raise SystemExit("export_character.py: --actions <actions.yaml> and --out <folder> are needed")
    return args


def plan_jobs(actions: dict, out: str, only: list[str] | None = None) -> list[dict]:
    """One job per action and layer: the frame range and the output path pattern."""
    names = list(actions["actions"].keys())
    if only:
        unknown = [n for n in only if n not in names]
        if unknown:
            raise SystemExit(f"--only: {', '.join(unknown)} not in actions.yaml ({', '.join(names)})")
        names = [n for n in names if n in only]
    layers = ["beauty", "mask"] if actions.get("tint") else ["beauty"]
    jobs = []
    for name in names:
        fr = actions["actions"][name]["frames"]
        for layer in layers:
            jobs.append(
                {
                    "action": name,
                    "layer": layer,
                    "start": fr[0],
                    "end": fr[1],
                    "frames": fr[1] - fr[0] + 1,
                    "path": os.path.join(out, "render", layer, name, "####"),
                }
            )
    return jobs


def copy_actions(src: str, out: str, size: int | None) -> str:
    """Copy actions.yaml beside the renders; with --size, scale size, groundY and seatY to it."""
    os.makedirs(out, exist_ok=True)
    dest = os.path.join(out, "actions.yaml")
    if os.path.abspath(dest) == os.path.abspath(src):
        # Rendering into the character's own folder (art/<name>): the file is already there.
        if size is not None:
            raise SystemExit(
                "--size would overwrite your actions.yaml: give a separate --out for a "
                "low-resolution try, e.g. art/nikki/try-540"
            )
        return dest
    with open(src, encoding="utf-8") as f:
        text = f.read()
    if size is not None:
        original = read_actions(src).get("size")
        k = size / original if isinstance(original, (int, float)) and original else 1.0
        text = re.sub(r"(?m)^size:.*$", f"size: {size} # overridden by export_character.py --size", text)
        for key in ("groundY", "seatY"):
            text = re.sub(
                rf"(?m)^{key}:\s*([\d.]+).*$",
                lambda m, key=key: f"{key}: {round(float(m.group(1)) * k)} # scaled to --size {size}",
                text,
            )
    with open(dest, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return dest


# ---- Blender


def _tint_objects() -> set:
    col = bpy.data.collections.get(TINT_COLLECTION)
    if col is None:
        return set()
    return {o.name for o in col.all_objects}


def _materials() -> tuple:
    white = bpy.data.materials.get("ORATO_mask_white") or bpy.data.materials.new("ORATO_mask_white")
    if bpy.app.version < (5, 0, 0):  # always on from Blender 5; the flag goes in 6
        white.use_nodes = True
    nt = white.node_tree
    nt.nodes.clear()
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    em.inputs["Strength"].default_value = 1.0
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])

    hold = bpy.data.materials.get("ORATO_holdout") or bpy.data.materials.new("ORATO_holdout")
    if bpy.app.version < (5, 0, 0):
        hold.use_nodes = True
    nt = hold.node_tree
    nt.nodes.clear()
    h = nt.nodes.new("ShaderNodeHoldout")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(h.outputs["Holdout"], out.inputs["Surface"])
    return white, hold


class MaskPass:
    """Swap materials and view settings for the mask render; put everything back on exit."""

    def __init__(self, scene):
        self.scene = scene
        self.saved_slots = []
        self.added_slots = []
        self.saved_view = None

    def __enter__(self):
        scene = self.scene
        white, hold = _materials()
        tint = _tint_objects()
        if not tint:
            raise SystemExit(f"actions.yaml has a tint but the {TINT_COLLECTION} collection is empty")
        for obj in scene.objects:
            if obj.type not in SWAPPABLE:
                continue
            mat = white if obj.name in tint else hold
            if len(obj.material_slots) == 0:
                obj.data.materials.append(None)
                self.added_slots.append(obj)
            for i, slot in enumerate(obj.material_slots):
                self.saved_slots.append((obj, i, slot.link, slot.material))
                slot.link = "OBJECT"
                slot.material = mat
        vs = scene.view_settings
        self.saved_view = (vs.view_transform, vs.look, scene.render.dither_intensity)
        vs.view_transform = "Standard"
        try:
            vs.look = "None"
        except TypeError:
            pass
        scene.render.dither_intensity = 0.0
        return self

    def __exit__(self, *exc):
        for obj, i, link, mat in reversed(self.saved_slots):
            slot = obj.material_slots[i]
            slot.material = None
            slot.link = link
            if link == "OBJECT":
                slot.material = mat
        for obj in self.added_slots:
            obj.data.materials.pop()
        vt, look, dither = self.saved_view
        self.scene.view_settings.view_transform = vt
        try:
            self.scene.view_settings.look = look
        except TypeError:
            pass
        self.scene.render.dither_intensity = dither
        return False


def render(jobs: list[dict], size: int, fps: int) -> None:
    scene = bpy.context.scene
    r = scene.render
    saved = (scene.frame_start, scene.frame_end, r.filepath, r.resolution_x, r.resolution_y, r.resolution_percentage)
    r.resolution_x = size
    r.resolution_y = size
    r.resolution_percentage = 100
    r.fps = fps
    r.film_transparent = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.image_settings.color_depth = "8"
    try:
        for job in jobs:
            os.makedirs(os.path.dirname(job["path"]), exist_ok=True)
            scene.frame_start = job["start"]
            scene.frame_end = job["end"]
            r.filepath = job["path"]
            print(f"export_character: {job['action']} {job['layer']} frames {job['start']}-{job['end']}")
            if job["layer"] == "mask":
                with MaskPass(scene):
                    bpy.ops.render.render(animation=True)
            else:
                bpy.ops.render.render(animation=True)
    finally:
        scene.frame_start, scene.frame_end, r.filepath, r.resolution_x, r.resolution_y, r.resolution_percentage = saved


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    actions = read_actions(args["actions"])
    problems = check(actions)
    if problems:
        raise SystemExit("actions.yaml:\n  " + "\n  ".join(problems))
    only = args["only"].split(",") if args["only"] else None
    jobs = plan_jobs(actions, args["out"], only)
    size = args["size"] or actions["size"]
    if args["plan"]:
        print(json.dumps({"size": size, "fps": actions["fps"], "jobs": jobs}, indent=2))
        return 0
    if bpy is None:
        print("export_character.py: bpy not found; run it inside Blender (or pass --plan).")
        return 1
    copy_actions(args["actions"], args["out"], args["size"])
    lic = os.path.join(os.path.dirname(os.path.abspath(args["actions"])), "LICENSE")
    lic_out = os.path.join(args["out"], "LICENSE")
    if os.path.exists(lic) and os.path.abspath(lic) != os.path.abspath(lic_out):
        shutil.copyfile(lic, lic_out)
    render(jobs, size, actions["fps"])
    print(
        f"export_character: {len(jobs)} sequences in {os.path.join(args['out'], 'render')}. Next: "
        f"node scripts/pack-character.ts {args['out']}"
    )
    return 0


def _argv() -> list[str]:
    return sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


if __name__ == "__main__":
    code = main(_argv() if bpy is not None else sys.argv[1:])
    if bpy is None:
        sys.exit(code)
