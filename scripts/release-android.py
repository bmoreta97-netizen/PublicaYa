#!/usr/bin/env python3
"""Prepara el proyecto Android generado (`npx cap add android`) para Google Play.
Uso (desde la raíz del repo, después de `cap add android`):
  python3 scripts/release-android.py patch   # parchea manifiesto y gradle (se puede repetir)
  python3 scripts/release-android.py check   # imprime SDK + manifiesto fusionado y FALLA si algo no cumple
Variables de entorno opcionales: VERSION_CODE (entero), VERSION_NAME (texto), TARGET_SDK (por defecto 36)."""
import os, pathlib, re, sys, glob

TARGET = int(os.environ.get('TARGET_SDK', '36'))
A = pathlib.Path('android')
MANIFEST = A / 'app/src/main/AndroidManifest.xml'
VARS = A / 'variables.gradle'
APPGRADLE = A / 'app/build.gradle'
GPROPS = A / 'gradle.properties'

# Permisos que NO deben acabar en la app (Play pide declaración especial o no los permite)
EXACT_ALARM = ['android.permission.USE_EXACT_ALARM', 'android.permission.SCHEDULE_EXACT_ALARM']
FORBIDDEN = ['android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_IMAGES',
             'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.CAMERA']


def die(msg):
    sys.exit('::error::' + msg)


def need(p):
    if not p.exists():
        die('No existe %s. Ejecuta primero: npx cap add android' % p)
    return p.read_text(encoding='utf-8')


def patch():
    # ---------- AndroidManifest ----------
    x = need(MANIFEST)
    # 1) namespace tools (para poder quitar permisos que traen los plugins)
    if 'xmlns:tools=' not in x:
        x = re.sub(r'<manifest\b', '<manifest xmlns:tools="http://schemas.android.com/tools"', x, count=1)
    # 2) quitar las alarmas exactas que añadía el workflow antiguo
    for p in EXACT_ALARM:
        x = re.sub(r'[ \t]*<uses-permission\b[^>]*android:name="%s"[^>]*?/>[ \t]*\n?' % re.escape(p), '', x)
    # 3) pedir a Gradle que las quite también si algún plugin las trae (manifest merger)
    rm = ''.join('    <uses-permission android:name="%s" tools:node="remove" />\n' % p for p in EXACT_ALARM
                 if 'android:name="%s" tools:node="remove"' % p not in x)
    # 4) POST_NOTIFICATIONS explícito (Android 13+)
    if 'android.permission.POST_NOTIFICATIONS' not in x:
        rm += '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n'
    if rm:
        i = x.find('<application')
        if i < 0:
            die('No encontré <application> en AndroidManifest.xml')
        x = x[:i] + rm.lstrip(' ') + '    ' + x[i:]
    # 5) sin copias de seguridad automáticas (la sesión vive en el WebView)
    if 'android:allowBackup=' in x:
        x = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', x, count=1)
    else:
        x = x.replace('<application', '<application android:allowBackup="false"', 1)
    MANIFEST.write_text(x, encoding='utf-8')
    print('Manifiesto: alarmas exactas fuera, POST_NOTIFICATIONS dentro, allowBackup=false.')

    # ---------- compileSdk / targetSdk ----------
    v = need(VARS)
    for key in ('compileSdkVersion', 'targetSdkVersion'):
        if re.search(r'\b%s\s*=\s*\d+' % key, v):
            v = re.sub(r'\b(%s\s*=\s*)\d+' % key, r'\g<1>%d' % TARGET, v)
        else:
            die('variables.gradle no tiene %s (¿cambió la plantilla de Capacitor?)' % key)
    VARS.write_text(v, encoding='utf-8')
    print('variables.gradle: compileSdkVersion y targetSdkVersion = %d' % TARGET)

    # AGP 8.7 (Capacitor 7) no está "probado" con 36: se silencia el aviso para intentar compilar
    gp = GPROPS.read_text(encoding='utf-8') if GPROPS.exists() else ''
    if 'android.suppressUnsupportedCompileSdk' not in gp:
        gp = gp.rstrip('\n') + '\n\n# compileSdk 36 con el AGP de Capacitor 7\nandroid.suppressUnsupportedCompileSdk=%d\n' % TARGET
        GPROPS.write_text(gp, encoding='utf-8')
        print('gradle.properties: android.suppressUnsupportedCompileSdk=%d' % TARGET)

    # ---------- versionCode / versionName ----------
    g = need(APPGRADLE)
    vc, vn = os.environ.get('VERSION_CODE', '').strip(), os.environ.get('VERSION_NAME', '').strip()
    if vc:
        if not vc.isdigit() or int(vc) < 1:
            die('VERSION_CODE debe ser un entero positivo (recibí "%s")' % vc)
        g, n = re.subn(r'versionCode\s+\d+', 'versionCode %s' % vc, g, count=1)
        if not n:
            die('No encontré versionCode en android/app/build.gradle')
    if vn:
        g, n = re.subn(r'versionName\s+"[^"]*"', 'versionName "%s"' % vn.replace('"', ''), g, count=1)
        if not n:
            die('No encontré versionName en android/app/build.gradle')
    APPGRADLE.write_text(g, encoding='utf-8')
    print('build.gradle: versionCode=%s versionName=%s' % (vc or '(sin cambio)', vn or '(sin cambio)'))


def merged_manifest():
    pats = ['android/app/build/intermediates/merged_manifests/release*/**/AndroidManifest.xml',
            'android/app/build/intermediates/merged_manifests/debug*/**/AndroidManifest.xml',
            'android/app/build/intermediates/merged_manifest/**/AndroidManifest.xml']
    for pat in pats:
        f = sorted(glob.glob(pat, recursive=True))
        if f:
            return pathlib.Path(f[0])
    return None


def check():
    bad = []
    v = need(VARS)
    comp = re.search(r'\bcompileSdkVersion\s*=\s*(\d+)', v)
    targ = re.search(r'\btargetSdkVersion\s*=\s*(\d+)', v)
    print('variables.gradle -> compileSdk=%s targetSdk=%s' % (comp and comp.group(1), targ and targ.group(1)))
    if not targ or int(targ.group(1)) < TARGET:
        bad.append('targetSdk < %d en variables.gradle' % TARGET)

    mf = merged_manifest()
    if not mf:
        die('No hay manifiesto fusionado: ejecuta este paso DESPUÉS de compilar (assembleDebug).')
    m = mf.read_text(encoding='utf-8')
    print('\n===== Manifiesto fusionado: %s =====' % mf)
    print(m)
    print('===== fin del manifiesto =====\n')
    t = re.search(r'android:targetSdkVersion="(\d+)"', m)
    c = re.search(r'android:compileSdkVersion="(\d+)"', m)
    print('Manifiesto fusionado -> compileSdk=%s targetSdk=%s' % (c and c.group(1), t and t.group(1)))
    if not t or int(t.group(1)) < TARGET:
        bad.append('targetSdk del manifiesto fusionado = %s (mínimo %d)' % (t and t.group(1), TARGET))
    perms = sorted(set(re.findall(r'<uses-permission[^>]*android:name="([^"]+)"', m)))
    print('Permisos finales:'); [print('  -', p) for p in perms]
    for p in FORBIDDEN + EXACT_ALARM:
        if p in perms:
            bad.append('aparece el permiso %s' % p)
    if 'android.permission.POST_NOTIFICATIONS' not in perms:
        bad.append('falta POST_NOTIFICATIONS')
    if re.search(r'android:allowBackup="true"', m):
        bad.append('allowBackup sigue en true')
    if bad:
        die('Revisión para Google Play fallida: ' + '; '.join(bad))
    print('OK: targetSdk>=%d, sin permisos de medios/cámara/alarmas exactas, con POST_NOTIFICATIONS.' % TARGET)


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'patch':
        patch()
    elif cmd == 'check':
        check()
    else:
        sys.exit(__doc__)
