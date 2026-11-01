"""Set up a Blender scene for an Oratostudio character (spec 07, 9.1; WP 2.4).

Run once in the character's .blend, and again whenever you like (it updates what it made):

    blender art/nikki/nikki.blend --python scripts/blender/setup_scene.py -- --actions art/nikki/actions.yaml

Run it from the command line as above: pasted into Blender's Text Editor it cannot find its
helper module (actions_file.py) next to it.
It sets:

- 30 fps, a square 2160 px frame, transparent film, AgX view transform, 8-bit RGBA PNG output,
  EEVEE, motion blur off; render dither left on (soft gradients band under VP9 otherwise).
- One fixed camera, `ORATO_camera`, 85 mm on a 36 mm sensor, framing a character of
  `--height` metres full body with the feet on a ground line 4% above the bottom edge and
  headroom for a hop and a raised arm. The ground line in pixels is printed (2074 at 2160);
  it is the `groundY` of actions.yaml.
- `ORATO_root`, an empty at the origin turned 35 degrees toward screen right: parent the rig to
  it so the character faces 3/4 right (made for character-left; the right slot mirrors her).
- `ORATO_ground`, a guide line at the feet, not rendered.
- Three area lights: a soft key from the front left, a fill from the front right, a warm rim
  from behind on the right.
- Collections `Character` and `Tint`: put the recolourable part (Nikki's jacket) in `Tint`.
  export_character.py renders it white over a held-out character for the mask.
- With --actions: the frame range and a timeline marker at each action's start, loop start,
  loop end and end, so the animator sees where each action lives.

`--plan` prints the camera numbers without Blender (used by the tests).
"""

from __future__ import annotations

import json
import math
import os
import sys

try:
    import bpy  # type: ignore
    from mathutils import Vector  # type: ignore
except ImportError:  # outside Blender: --plan only
    bpy = None
    Vector = None

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from actions_file import check, read_actions  # noqa: E402

LENS_MM = 85.0
SENSOR_MM = 36.0
GROUND_FROM_BOTTOM = 0.04
# Share of the frame height the standing character fills: 4% below the feet, the rest above
# the head for a hop and a raised arm.
FILL = 0.80
ROOT_TURN_DEG = 35.0


def camera_plan(size: int, height_m: float) -> dict:
    """Where the camera goes so a character `height_m` tall stands on the ground line."""
    fov = 2 * math.atan((SENSOR_MM / 2) / LENS_MM)
    frame_h = height_m / FILL
    distance = (frame_h / 2) / math.tan(fov / 2)
    centre_z = frame_h * (0.5 - GROUND_FROM_BOTTOM)
    ground_y = round(size * (1 - GROUND_FROM_BOTTOM))
    return {
        "lens": LENS_MM,
        "sensor": SENSOR_MM,
        "fovDeg": math.degrees(fov),
        "frameHeight": frame_h,
        "distance": distance,
        "cameraZ": centre_z,
        "groundY": ground_y,
        "size": size,
    }


def project_row(plan: dict, z: float) -> float:
    """Pixel row (from the top) of a point at height z on the character's plane."""
    rel = (z - plan["cameraZ"]) / plan["frameHeight"]
    return plan["size"] * (0.5 - rel)


def parse_args(argv: list[str]) -> dict:
    args = {"size": None, "fps": None, "height": 1.6, "actions": None, "plan": False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--plan":
            args["plan"] = True
        elif a in ("--size", "--fps"):
            args[a[2:]] = int(argv[i + 1])
            i += 1
        elif a == "--height":
            args["height"] = float(argv[i + 1])
            i += 1
        elif a == "--actions":
            args["actions"] = argv[i + 1]
            i += 1
        else:
            raise SystemExit(f"setup_scene.py: unknown argument {a}")
        i += 1
    return args


# ---- Blender


def _collection(name: str, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
    parent = parent or bpy.context.scene.collection
    if col.name not in [c.name for c in parent.children]:
        parent.children.link(col)
    return col


def _object(name: str, data, collection):
    obj = bpy.data.objects.get(name)
    if obj is None:
        obj = bpy.data.objects.new(name, data)
    if obj.name not in collection.objects:
        collection.objects.link(obj)
    return obj


def _look_at(obj, target) -> None:
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _area_light(name: str, collection, location, target, energy: float, size: float, color):
    data = bpy.data.lights.get(name) or bpy.data.lights.new(name, type="AREA")
    data.energy = energy
    data.size = size
    data.color = color
    obj = _object(name, data, collection)
    obj.location = location
    _look_at(obj, target)
    return obj


def _set_engine(scene) -> str:
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            scene.render.engine = engine
            return engine
        except TypeError:
            continue
    return scene.render.engine


def setup(size: int, fps: int, height_m: float, actions: dict | None) -> dict:
    scene = bpy.context.scene
    plan = camera_plan(size, height_m)

    r = scene.render
    engine = _set_engine(scene)
    r.fps = fps
    r.fps_base = 1.0
    r.resolution_x = size
    r.resolution_y = size
    r.resolution_percentage = 100
    r.film_transparent = True
    r.use_motion_blur = False
    r.dither_intensity = 1.0
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.image_settings.color_depth = "8"
    vs = scene.view_settings
    vs.view_transform = "AgX"
    try:
        vs.look = "None"
    except TypeError:
        pass

    guides = _collection("ORATO guides")
    guides.hide_render = True
    character = _collection("Character")
    _collection("Tint", character)

    cam_data = bpy.data.cameras.get("ORATO_camera") or bpy.data.cameras.new("ORATO_camera")
    cam_data.lens = plan["lens"]
    cam_data.sensor_width = plan["sensor"]
    cam_data.sensor_fit = "AUTO"
    cam = _object("ORATO_camera", cam_data, guides)
    cam.location = (0.0, -plan["distance"], plan["cameraZ"])
    cam.rotation_euler = (math.radians(90), 0.0, 0.0)
    scene.camera = cam

    root = _object("ORATO_root", None, character)
    root.empty_display_type = "ARROWS"
    root.location = (0.0, 0.0, 0.0)
    root.rotation_euler = (0.0, 0.0, math.radians(ROOT_TURN_DEG))

    width = plan["frameHeight"]
    curve = bpy.data.curves.get("ORATO_ground") or bpy.data.curves.new("ORATO_ground", "CURVE")
    curve.splines.clear()
    spline = curve.splines.new("POLY")
    spline.points.add(1)
    spline.points[0].co = (-width / 2, 0.0, 0.0, 1.0)
    spline.points[1].co = (width / 2, 0.0, 0.0, 1.0)
    ground = _object("ORATO_ground", curve, guides)
    ground.hide_render = True

    centre = (0.0, 0.0, height_m * 0.55)
    h = height_m
    _area_light("ORATO_key", guides, (-1.6 * h, -2.2 * h, 1.6 * h), centre, 400.0, 1.5 * h, (1.0, 0.97, 0.92))
    _area_light("ORATO_fill", guides, (1.8 * h, -2.0 * h, 0.8 * h), centre, 120.0, 2.0 * h, (0.92, 0.95, 1.0))
    _area_light("ORATO_rim", guides, (1.2 * h, 1.8 * h, 1.4 * h), centre, 300.0, 0.8 * h, (1.0, 0.85, 0.65))
    # Lights live in the guides collection for tidiness but must render.
    for name in ("ORATO_key", "ORATO_fill", "ORATO_rim"):
        light = bpy.data.objects[name]
        if light.name in guides.objects:
            guides.objects.unlink(light)
        if light.name not in character.objects:
            character.objects.link(light)

    if actions:
        first = min(a["frames"][0] for a in actions["actions"].values())
        last = max(a["frames"][1] for a in actions["actions"].values())
        scene.frame_start = first
        scene.frame_end = last
        for m in [m for m in scene.timeline_markers if m.name.startswith("ORATO ")]:
            scene.timeline_markers.remove(m)
        for name, a in actions["actions"].items():
            loop = a.get("loop") or a["frames"]
            scene.timeline_markers.new(f"ORATO {name}", frame=a["frames"][0])
            if loop[0] != a["frames"][0]:
                scene.timeline_markers.new(f"ORATO {name} loop", frame=loop[0])
            scene.timeline_markers.new(f"ORATO {name} loop end", frame=loop[1])
            if loop[1] != a["frames"][1]:
                scene.timeline_markers.new(f"ORATO {name} end", frame=a["frames"][1])

    plan["engine"] = engine
    return plan


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    actions = None
    if args["actions"]:
        actions = read_actions(args["actions"])
        problems = check(actions)
        if problems:
            raise SystemExit("actions.yaml:\n  " + "\n  ".join(problems))
    size = args["size"] or (actions or {}).get("size") or 2160
    fps = args["fps"] or (actions or {}).get("fps") or 30
    if args["plan"] or bpy is None:
        if not args["plan"]:
            print("setup_scene.py: bpy not found; run it inside Blender (or pass --plan).")
            return 1
        print(json.dumps(camera_plan(size, args["height"]), indent=2))
        return 0
    plan = setup(size, fps, args["height"], actions)
    print(
        f"Oratostudio scene ready: {size}x{size} at {fps} fps, {plan['engine']}, camera "
        f"{plan['distance']:.2f} m away at {plan['cameraZ']:.2f} m; ground line at row "
        f"{plan['groundY']} (groundY in actions.yaml). Parent the rig to ORATO_root and put the "
        f"recolourable part in the Tint collection."
    )
    return 0


def _argv() -> list[str]:
    return sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


if __name__ == "__main__":
    code = main(_argv() if bpy is not None else sys.argv[1:])
    if bpy is None:
        sys.exit(code)
