"""Extract original GTNH 2.9.3 workshop textures. Pass client jar and mods directory."""
import hashlib
import json
from pathlib import Path
import sys
from zipfile import ZipFile

client, mods = map(Path, sys.argv[1:])
dest = Path(__file__).resolve().parents[1] / "public/assets/gt5u"
(dest / "workshop").mkdir(exist_ok=True)
manifest = {}


def extract(jar, root, mapping):
    with ZipFile(jar) as archive:
        for key, name in mapping.items():
            path = f"assets/{root}/{name}.png"
            data = archive.read(path)
            file = f"workshop/{name}.png"
            (dest / file).write_bytes(data)
            manifest[key] = dict(file=file, jar=jar.name, path=path, sha256=hashlib.sha256(data).hexdigest())


extract(client, "minecraft/textures/entity/chest", {"chest": "normal", "largeChest": "normal_double"})
extract(client, "minecraft/textures/blocks", {
    f"{key}:{face}": f"{asset}_{face}"
    for key, asset, faces in [
        ("mc_bench", "crafting_table", ["top", "front", "side"]),
        ("mc_cauldron", "cauldron", ["top", "side", "inner", "bottom"]),
    ] for face in faces
})
# GTIdle front_steelChest is pixel-identical to IronChest silverchest.
extract(mods / "IronChest-6.1.13.jar", "ironchest/textures/model", {
    f"{key}Chest": {"steel": "silver", "darkSteel": "darksteel"}.get(key, key) + "chest"
    for key in ["copper", "iron", "steel", "gold", "diamond", "crystal", "obsidian", "darkSteel", "dirt"]
})
extract(mods / "TConstruct-1.14.126-GTNH.jar", "tinker/textures/blocks", {
    f"mc_{key}:{face}": f"{asset}_{face}"
    for key, asset in [("tool_station", "toolstation"), ("part_builder", "partbuilder_oak"),
                       ("stencil_table", "stenciltable_oak"), ("pattern_chest", "patternchest")]
    for face in ["top", "side", "bottom"]
})
extract(mods / "Forestry-4.11.42.jar", "forestry/textures/blocks", {
    # Forestry PluginApiculture.setFaces: down=0, up=1, N/S=2, E/W=4.
    "mc_beehouse:top": "beehouse.1", "mc_beehouse:bottom": "beehouse.0",
    "mc_beehouse:side": "beehouse.4", "mc_beehouse:front": "beehouse.2"
})
extract(mods / "buildcraft-7.1.66.jar", "buildcraftfactory/textures/blocks/tankBlock", {
    "mc_glass_tank:side": "side", "mc_glass_tank:top": "topbottom"
})
(dest / "workshop.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
