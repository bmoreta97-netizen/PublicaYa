#!/usr/bin/env python3
"""Aplica la marca de PublicaYa al proyecto Android generado por Capacitor.
Se ejecuta en el workflow después de `cap add android` y `capacitor-assets generate`."""
import pathlib, re, sys
res = pathlib.Path('android/app/src/main/res')
if not res.exists():
    sys.exit('No existe android/. Ejecuta primero: npx cap add android')

# 1) Fondo del icono adaptable (la plantilla lo deja en blanco)
bg = res/'values/ic_launcher_background.xml'
bg.write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0C1222</color>\n</resources>\n')

# 2) Portada de Android 12+: fondo de marca + logo
st = res/'values/styles.xml'
x = st.read_text()
if 'windowSplashScreenBackground' not in x:
    x = x.replace('<item name="android:background">@drawable/splash</item>',
      '<item name="android:background">@drawable/splash</item>\n'
      '        <item name="windowSplashScreenBackground">#080C18</item>\n'
      '        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>')
    st.write_text(x)

# 3) Barra de estado / navegación con el color de la app
col = res/'values/colors.xml'
c = col.read_text() if col.exists() else '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n'
for name, val in (('colorPrimary', '#080C18'), ('colorPrimaryDark', '#080C18'), ('colorAccent', '#6A85FF')):
    if f'name="{name}"' in c:
        c = re.sub(rf'(<color name="{name}">)[^<]*(</color>)', rf'\g<1>{val}\g<2>', c)
    else:
        c = c.replace('</resources>', f'    <color name="{name}">{val}</color>\n</resources>')
col.write_text(c)
print('Marca de PublicaYa aplicada al proyecto Android.')
