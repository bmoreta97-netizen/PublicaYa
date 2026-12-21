#!/usr/bin/env python3
"""Icono pequeño de las notificaciones de Android (barra de estado) con la marca de PublicaYa.

Android pinta el icono pequeño SOLO con su forma (silueta): lo que sea opaco se ve del color de marca y lo
transparente queda vacio. Por eso se genera una silueta blanca de la marca (logo-mark.png) en cada densidad
y se declara en capacitor.config.json para @capacitor/local-notifications:
    smallIcon = ic_stat_publicaya   iconColor = #6A85FF
Se ejecuta en el workflow despues de `cap add android` y ANTES de `cap sync`. Se puede ejecutar mas de una vez."""
import json, pathlib, sys
try:
    from PIL import Image
except ImportError:
    sys.exit('Falta Pillow: pip install pillow')

NAME, COLOR = 'ic_stat_publicaya', '#6A85FF'
res = pathlib.Path('android/app/src/main/res')
src = pathlib.Path('public/icons/logo-mark.png')
if not res.exists():
    sys.exit('No existe android/. Ejecuta primero: npx cap add android')
if not src.exists():
    sys.exit('Falta public/icons/logo-mark.png (la marca de PublicaYa)')

im = Image.open(src).convert('RGBA')
alpha = im.getchannel('A')
if alpha.getextrema()[0] > 250:                      # sin transparencia: la forma sale del brillo
    alpha = im.convert('L')
box = alpha.point(lambda v: 255 if v > 24 else 0).getbbox()
if not box:
    sys.exit('El logo no tiene forma visible')
alpha = alpha.crop(box)

SIZES = {'mdpi': 24, 'hdpi': 36, 'xhdpi': 48, 'xxhdpi': 72, 'xxxhdpi': 96}
for d, px in SIZES.items():
    inner = round(px * 0.80)                         # margen para que no toque los bordes
    w, h = alpha.size
    k = inner / max(w, h)
    m = alpha.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    out = Image.new('RGBA', (px, px), (255, 255, 255, 0))
    white = Image.new('RGBA', m.size, (255, 255, 255, 255))
    white.putalpha(m)
    out.paste(white, ((px - m.size[0]) // 2, (px - m.size[1]) // 2), white)
    folder = res / f'drawable-{d}'
    folder.mkdir(parents=True, exist_ok=True)
    out.save(folder / f'{NAME}.png')
print(f'Icono {NAME} creado en {len(SIZES)} densidades')

cfg_path = pathlib.Path('capacitor.config.json')
cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
ln = cfg.setdefault('plugins', {}).setdefault('LocalNotifications', {})
ln['smallIcon'] = NAME
ln['iconColor'] = COLOR
cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print('capacitor.config.json: LocalNotifications.smallIcon =', NAME, '· iconColor =', COLOR)
