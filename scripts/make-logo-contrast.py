#!/usr/bin/env python3
"""PublicaYa - logo de ALTO CONTRASTE (fondo #FFFFFF, figura "P" #000000).
Genera los iconos PNG en el CI (no hay que subir binarios). Interruptor: assets/logo-theme.txt
  contrast -> se generan los iconos nuevos      classic -> no hace nada (queda el logo anterior)
Uso:  python3 scripts/make-logo-contrast.py --web public/icons
      python3 scripts/make-logo-contrast.py --android android/app/src/main/res
      python3 scripts/make-logo-contrast.py --play out/play-store-icon-512.png
Respaldo del logo anterior: assets/logo-backup-v1/ (ver RESTAURAR.md)."""
import sys, os, re, glob
from PIL import Image, ImageDraw

ASPECT = 1.0076335877862594
# Figura "P" trazada del logo original; coordenadas normalizadas 0..1 (x sobre ancho, y sobre alto)
POLYS = [[[0.2443,0.7233],[0.2336,0.7284],[0.084,0.8162],[0.0833,0.9968],[0.0846,0.9981],[0.2443,0.9975]],[[0.0354,0.2475],[0.0208,0.2525],[0.0107,0.2615],[0.0051,0.2704],[0.0019,0.2831],[0.0019,0.7144],[0.0025,0.7214],[0.0051,0.729],[0.0095,0.736],[0.0158,0.7424],[0.0221,0.7468],[0.0297,0.75],[0.0448,0.7513],[0.0518,0.75],[0.0638,0.7443],[0.0903,0.7277],[0.233,0.6457],[0.2443,0.638],[0.2677,0.6253],[0.3832,0.5566],[0.4242,0.5337],[0.4343,0.5254],[0.4413,0.5146],[0.4438,0.5045],[0.4438,0.4924],[0.4413,0.4841],[0.4362,0.4758],[0.4274,0.4676],[0.2487,0.3639],[0.0587,0.2519],[0.0455,0.2475]],[[0.5713,0.084],[0.5006,0.1266],[0.4318,0.166],[0.4287,0.1692],[0.5518,0.2411],[0.5606,0.2475],[0.6692,0.4364],[0.6768,0.4517],[0.7014,0.4936],[0.7039,0.5006],[0.6559,0.5859],[0.637,0.617],[0.6155,0.6565],[0.6061,0.6711],[0.5802,0.7182],[0.5606,0.7506],[0.5543,0.7557],[0.5215,0.7742],[0.5158,0.7786],[0.4962,0.7888],[0.4729,0.8034],[0.4293,0.8282],[0.4287,0.8302],[0.5701,0.9141],[0.5732,0.9148],[0.6282,0.8181],[0.6427,0.7945],[0.6585,0.7653],[0.666,0.7538],[0.7342,0.6336],[0.7367,0.6272],[0.7513,0.6037],[0.81,0.4994],[0.5953,0.1209],[0.5808,0.0973],[0.5751,0.0859],[0.5732,0.084]],[[0.084,0.0522],[0.0833,0.1819],[0.0852,0.1838],[0.4621,0.4039],[0.4792,0.4167],[0.4905,0.4288],[0.5025,0.4466],[0.5101,0.4637],[0.5152,0.4854],[0.5152,0.5121],[0.5126,0.5261],[0.5076,0.542],[0.4994,0.5579],[0.4905,0.57],[0.4766,0.5846],[0.4659,0.5929],[0.3201,0.6775],[0.2468,0.7214],[0.2475,0.7233],[0.3542,0.7863],[0.3573,0.7863],[0.4463,0.7347],[0.4653,0.7226],[0.4899,0.7093],[0.4968,0.7042],[0.5057,0.6997],[0.5101,0.6953],[0.5347,0.6508],[0.5543,0.6183],[0.5726,0.584],[0.6098,0.5204],[0.6206,0.5006],[0.6206,0.4981],[0.572,0.4116],[0.5398,0.3569],[0.5372,0.3505],[0.5114,0.3047],[0.5076,0.3003],[0.3529,0.2087],[0.2948,0.1756],[0.2835,0.1679]],[[0.7121,0.0],[0.7102,0.0025],[0.6376,0.0452],[0.6364,0.0477],[0.8933,0.4994],[0.7885,0.6832],[0.7822,0.6959],[0.7096,0.8212],[0.6843,0.8677],[0.6364,0.9497],[0.6364,0.9523],[0.714,0.9981],[0.7184,0.9924],[0.815,0.8212],[0.8883,0.6947],[0.9009,0.6705],[0.9154,0.6469],[0.9615,0.5642],[0.9994,0.4994],[0.8302,0.2036],[0.8251,0.1927],[0.7923,0.1374],[0.7771,0.1088],[0.7292,0.0261],[0.7153,0.0]]]
FG, BG = (0, 0, 0, 255), (255, 255, 255, 255)
SS = 4  # supersampling

def theme():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "logo-theme.txt")
    try:
        return open(p).read().strip().lower() or "contrast"
    except OSError:
        return "contrast"

def figure(size, frac, bg, circle=False):
    """Lienzo size x size; la figura mide frac*size de ancho, centrada. bg=None -> transparente."""
    big = size * SS
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    if bg:
        if circle: dr.ellipse([0, 0, big - 1, big - 1], fill=bg)
        else: dr.rectangle([0, 0, big, big], fill=bg)
    w = frac * big
    h = w / ASPECT
    x0, y0 = (big - w) / 2, (big - h) / 2
    for pts in POLYS:
        dr.polygon([(x0 + x * w, y0 + y * h) for x, y in pts], fill=FG)
    return im.resize((size, size), Image.LANCZOS)

def save(im, path, flat=False):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    if flat:
        im = im.convert("RGB")
    im.save(path, optimize=True)
    print("  +", path, im.size)

def web(d):
    # Margen generoso: 'any' 62% del ancho; 'maskable' 50% (dentro de la zona segura del 80%)
    save(figure(192, 0.62, BG), os.path.join(d, "icon-192.png"), True)
    save(figure(512, 0.62, BG), os.path.join(d, "icon-512.png"), True)
    save(figure(512, 0.50, BG), os.path.join(d, "icon-maskable-512.png"), True)
    save(figure(180, 0.58, BG), os.path.join(d, "apple-touch-icon.png"), True)
    save(figure(32, 0.74, BG), os.path.join(d, "favicon-32.png"), True)

def android(res):
    dens = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
    for n, k in dens.items():
        d = os.path.join(res, "mipmap-" + n)
        save(figure(int(48 * k), 0.62, BG), os.path.join(d, "ic_launcher.png"), True)
        save(figure(int(48 * k), 0.56, BG, circle=True), os.path.join(d, "ic_launcher_round.png"))
        # Adaptativo (108dp): la figura cabe en el circulo seguro de 66dp (el recorte nunca corta las puntas)
        save(figure(int(108 * k), 0.44, None), os.path.join(d, "ic_launcher_foreground.png"))
    # Fondo del icono adaptativo = blanco puro (se reemplaza donde lo defina brand-android.py / capacitor)
    done = 0
    for f in glob.glob(os.path.join(res, "values*", "*.xml")):
        t = open(f, encoding="utf-8").read()
        n = re.sub(r'(<color\s+name="ic_launcher_background"\s*>)[^<]*(</color>)', r"\g<1>#FFFFFF\g<2>", t)
        if n != t:
            open(f, "w", encoding="utf-8").write(n); done += 1; print("  fondo blanco en", f)
    if not done:
        p = os.path.join(res, "values", "ic_launcher_background.xml")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "w").write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n')
        print("  creado", p)

def play(path):
    save(figure(512, 0.62, BG), path, True)

if __name__ == "__main__":
    a = sys.argv[1:]
    if theme() == "classic":
        print("assets/logo-theme.txt = classic: se conserva el logo anterior (no se genera nada).")
        sys.exit(0)
    print("Logo de alto contraste (blanco #FFFFFF / negro #000000)")
    i = 0
    while i < len(a):
        if a[i] == "--web": web(a[i + 1])
        elif a[i] == "--android": android(a[i + 1])
        elif a[i] == "--play": play(a[i + 1])
        else: sys.exit("argumento desconocido: " + a[i])
        i += 2
