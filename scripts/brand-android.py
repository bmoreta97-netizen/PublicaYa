#!/usr/bin/env python3
"""Aplica la marca de PublicaYa al proyecto Android generado por Capacitor.
Se ejecuta en el workflow después de `cap add android` y de copiar android-res.

Portada nativa de Android: SOLO color sólido (#6A6CFC, morado/azul de la marca), sin logo. Así no se ve ningún logo estirado/pixelado
y pasa directo a la portada nítida de public/index.html (que tiene el mismo fondo)."""
import pathlib, re, struct, sys, zlib

FONDO = (0x6A, 0x6C, 0xFC)          # #6A6CFC = color medio del degradado morado/azul de la portada HTML
res = pathlib.Path('android/app/src/main/res')
if not res.exists():
    sys.exit('No existe android/. Ejecuta primero: npx cap add android')

def png_solido(path, w=16, h=16, rgb=FONDO):
    fila = b'\x00' + bytes(rgb) * w
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    path.write_bytes(b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
        + chunk(b'IDAT', zlib.compress(fila * h, 9)) + chunk(b'IEND', b''))

# 1) Fondo del icono adaptable (la plantilla lo deja en blanco)
(res/'values/ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0C1222</color>\n</resources>\n')

# 2) Portada nativa = color sólido: todas las imágenes "splash.png" (normal, noche, vertical, horizontal)
n = 0
for f in res.glob('drawable*/splash.png'):
    png_solido(f); n += 1

# 3) El icono central de la portada (Android 12+ y androidx SplashScreen) = vacío, y fondo sólido
vacio = res/'drawable/splash_empty.xml'
vacio.parent.mkdir(parents=True, exist_ok=True)
vacio.write_text('<?xml version="1.0" encoding="utf-8"?>\n'
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
    '    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24" />\n')

st = res/'values/styles.xml'
x = st.read_text()
# quita lo que haya de intentos anteriores y vuelve a poner lo correcto
x = re.sub(r'\n?\s*<item name="windowSplashScreen(Background|AnimatedIcon|IconBackgroundColor|AnimationDuration)">[^<]*</item>', '', x)
x = x.replace('<item name="android:background">@drawable/splash</item>',
    '<item name="android:background">@drawable/splash</item>\n'
    '        <item name="windowSplashScreenBackground">#6A6CFC</item>\n'
    '        <item name="windowSplashScreenAnimatedIcon">@drawable/splash_empty</item>')
if 'splash_empty' not in x:
    sys.exit('No pude ajustar styles.xml: la plantilla de Capacitor cambió.')
st.write_text(x)

# 4) Barra de estado / navegación con el color de la app
col = res/'values/colors.xml'
c = col.read_text() if col.exists() else '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n'
for name, val in (('colorPrimary', '#6A6CFC'), ('colorPrimaryDark', '#6A6CFC'), ('colorAccent', '#6A85FF')):
    if f'name="{name}"' in c:
        c = re.sub(rf'(<color name="{name}">)[^<]*(</color>)', rf'\g<1>{val}\g<2>', c)
    else:
        c = c.replace('</resources>', f'    <color name="{name}">{val}</color>\n</resources>')
col.write_text(c)
print(f'Marca de PublicaYa aplicada. Portada nativa: color sólido ({n} imágenes), sin logo.')
