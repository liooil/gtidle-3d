"""Rebuild the supplemental atlas inputs from GT5U 5.09.54.279 and MC 1.7.10.
Usage: python scripts/extract-animation-layers.py GT5-Unofficial-dev.jar client.jar
Only reads zip members. No image conversion or runtime archive access.
"""
import base64
import json
import re
import sys
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parent.parent
assets = root / 'public/assets/gt5u'
gt, mc = map(ZipFile, sys.argv[1:])
blocks = 'assets/gregtech/textures/blocks/'
basic = blocks + 'basicmachines/'
existing = {p.read_bytes(): p.name for p in sorted(assets.glob('*.png'))}
manifest = json.loads((assets / 'manifest.json').read_text('utf8'))
inputs = dict(images={}, aliases={}, machines={}, timing={}, fields={})


def texture(jar, name):
    if name not in jar.namelist():
        return None
    data = jar.read(name)
    key = existing.get(data)
    if not key:
        key = name.split('textures/blocks/')[1]
        inputs['images'][key] = base64.b64encode(data).decode('ascii')
        existing[data] = key
    if name + '.mcmeta' in jar.namelist():
        # Identical pixels can run at different speeds (miner vs rock breaker).
        source = name.split('textures/blocks/')[1]
        if key != source:
            inputs['aliases'][source] = key
        key = source
        inputs['timing'][source] = json.loads(jar.read(name + '.mcmeta'))['animation']
    return key


# Keep the casing and overlay mappings of the original extraction.
sources = dict(re.findall(r"^  (\w+): \['(\w+)', '\w+'\],",
                          (root / 'scripts/extract-assets.mjs').read_text('utf8').split('const MACHINES = {')[1].split('};')[0], re.M))
sources.update({'gt_' + name + '_lv': name for name in [
    'arc_furnace', 'chemical_bath', 'extruder', 'electromagnetic_separator',
    'thermal_centrifuge', 'electric_oven', 'fluid_heater', 'recycler', 'printer',
    'amplifab', 'unboxinator', 'fermenter']})
for machine, directory in sources.items():
    if machine == 'steam_furnace':
        continue  # uses the dedicated steam overlay
    faces = {}
    for face in ('front', 'top', 'side'):
        for active in (False, True):
            key = face + ('Active' if active else '')
            prefix = basic + directory + '/OVERLAY_' + face.upper() + ('_ACTIVE' if active else '')
            for suffix, prop in [('', key), ('_GLOW', key + 'Glow')]:
                file = texture(gt, prefix + suffix + '.png')
                if file:
                    faces[prop] = file
    if not faces:
        raise ValueError(directory)
    inputs['machines'][machine] = faces

icons = {gt.read(k): k for k in gt.namelist() if k.startswith(blocks + 'iconsets/') and k.endswith('_ACTIVE.png')}
for machine, desc in manifest['machines'].items():
    if machine in inputs['machines']:
        continue
    for face in ('frontActive', 'topActive'):
        if not desc.get(face):
            continue
        name = icons.get((assets / desc[face]).read_bytes())
        if name:
            faces = inputs['machines'].setdefault(machine, {})
            faces[face] = texture(gt, name)
            glow = texture(gt, name[:-4] + '_GLOW.png')
            if glow:
                faces[face + 'Glow'] = glow

for machine, icon in [('gt_rock_breaker_lv', 'OVERLAY_FRONT_ROCK_BREAKER'),
                      ('gt_scanner_lv', 'OVERLAY_FRONT_SCANNER'),
                      ('gt_gas_turbine_lv', 'GAS_TURBINE_SIDE')]:
    inputs['machines'][machine] = {
        prop: file for prop, suffix in [('front', ''), ('frontActive', '_ACTIVE'),
                                        ('frontGlow', '_GLOW'), ('frontActiveGlow', '_ACTIVE_GLOW')]
        if (file := texture(gt, blocks + 'iconsets/' + icon + suffix + '.png'))
    }
# GT5-Unofficial 5.09.54.279 (LGPL-3.0-or-later), MTEWirelessCharger
# and MTEMicrowaveEnergyTransmitter. The GT++ overlays are opaque on
# all visible faces, so the nine charger tiers share one set of tiles.
def required(name):
    file = texture(gt, name + '.png')
    if not file:
        raise ValueError(name)
    return file


screens = 'assets/miscutils/textures/blocks/TileEntities/'
bottom = required(screens + 'machine_bottom')
inputs['machines']['gt_wireless_charger'] = dict(
    side=bottom, top=bottom, front=required(screens + 'adv_machine_screen_inactive'),
    frontActive=required(screens + 'adv_machine_screen_random2'))
inputs['machines']['gt_microtransmitter_hv'] = {
    'casing': 'hv',
    **{face + prop: required(blocks + 'iconsets/OVERLAY_TELEPORTER' + suffix)
       for face in ('front', 'side', 'top')
       for prop, suffix in [('', ''), ('Glow', '_GLOW'), ('Active', '_ACTIVE'), ('ActiveGlow', '_ACTIVE_GLOW')]},
}
inputs['controllers'] = {
    'gt_ebf': {'glow': texture(gt, blocks + 'iconsets/OVERLAY_FRONT_ELECTRIC_BLAST_FURNACE_ACTIVE_GLOW.png')},
    'coke_oven': {'glow': texture(gt, blocks + 'iconsets/COKE_OVEN_OVERLAY_ACTIVE_GLOW.png')},
    'gt_cleanroom': {'active': texture(gt, blocks + 'iconsets/OVERLAY_TOP_CLEANROOM_ACTIVE.png')},
}
for name in ('portal', 'water_still', 'lava_still', 'fire_layer_0'):
    inputs['fields'][name] = texture(mc, 'assets/minecraft/textures/blocks/' + name + '.png')
(assets / 'animation-layers.json').write_text(json.dumps(inputs, indent=2, sort_keys=True) + '\n', encoding='utf8')
