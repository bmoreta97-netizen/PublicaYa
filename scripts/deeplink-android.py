#!/usr/bin/env python3
"""Hace que el enlace del correo de confirmación (publicaya://auth) abra la app Android.
Se ejecuta en el workflow después de `cap add android`. Se puede ejecutar más de una vez."""
import pathlib, sys
m = pathlib.Path('android/app/src/main/AndroidManifest.xml')
if not m.exists():
    sys.exit('No existe android/. Ejecuta primero: npx cap add android')
x = m.read_text()
if 'android:scheme="publicaya"' in x:
    print('El enlace publicaya:// ya estaba configurado.'); sys.exit(0)
flt = '''
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="publicaya" android:host="auth" />
            </intent-filter>
'''
i = x.find('</activity>')
if i < 0:
    sys.exit('No encontré <activity> en AndroidManifest.xml')
x = x[:i].rstrip() + '\n' + flt + '        ' + x[i:]
m.write_text(x)
print('Enlace publicaya://auth añadido al AndroidManifest.')
