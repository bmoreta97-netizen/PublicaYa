#!/usr/bin/env python3
"""Plugin nativo XShare: entrega el VIDEO a la app de X como lo hace la galería.

Por qué existe: @capacitor/share entrega el video con un permiso temporal (FileProvider) y la app de X
lo sube DESPUÉS de cerrar el compositor, cuando ese permiso ya no existe -> "no pudimos enviar tu post".
Las fotos funcionan porque X las copia al instante. Este plugin copia el video a la galería del teléfono
(MediaStore, carpeta Movies/PublicaYa), igual que cuando compartes desde la galería, y abre X directo.

Se ejecuta en el workflow después de `cap add android`. Se puede ejecutar más de una vez."""
import pathlib, re, sys

root = pathlib.Path('android/app/src/main/java')
if not root.exists():
    sys.exit('No existe android/. Ejecuta primero: npx cap add android')
mains = list(root.rglob('MainActivity.java'))
if not mains:
    sys.exit('No encontré MainActivity.java')
main = mains[0]
txt = main.read_text()
pkg = re.search(r'^\s*package\s+([\w.]+)\s*;', txt, re.M)
if not pkg:
    sys.exit('No encontré el package en MainActivity.java')
pkg = pkg.group(1)

JAVA = '''package %PKG%;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "XShare")
public class XSharePlugin extends Plugin {
    private static final String X_PKG = "com.twitter.android";

    @PluginMethod
    public void shareVideo(PluginCall call) {
        String src = call.getString("path");
        String text = call.getString("text");
        if (src == null || src.isEmpty()) {
            call.reject("Falta el archivo", "no_file");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Android antiguo", "unsupported");
            return;
        }
        Uri uri = null;
        try {
            String p = src.startsWith("file://") ? Uri.parse(src).getPath() : src;
            File f = new File(p);
            if (!f.exists() || f.length() == 0) {
                call.reject("El archivo no existe", "no_file");
                return;
            }
            ContentResolver cr = getContext().getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
            v.put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Movies/PublicaYa");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri coll = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            uri = cr.insert(coll, v);
            if (uri == null) {
                call.reject("No se pudo crear el video en la galería", "insert");
                return;
            }
            try (InputStream in = new FileInputStream(f); OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new Exception("No se pudo abrir la galería para escribir");
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, done, null, null);

            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("video/mp4");
            i.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
            i.setClipData(ClipData.newRawUri("", uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                getContext().grantUriPermission(X_PKG, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignore) {
            }
            boolean direct = false;
            try {
                Intent d = new Intent(i);
                d.setPackage(X_PKG);
                getActivity().startActivity(d);
                direct = true;
            } catch (Exception e) {
                direct = false;
            }
            if (!direct) {
                Intent c = Intent.createChooser(i, call.getString("dialogTitle", "Compartir en X"));
                getActivity().startActivity(c);
            }
            JSObject r = new JSObject();
            r.put("uri", uri.toString());
            r.put("direct", direct);
            call.resolve(r);
        } catch (Exception e) {
            try {
                if (uri != null) getContext().getContentResolver().delete(uri, null, null);
            } catch (Exception ignore) {
            }
            call.reject(e.getMessage() == null ? "Error al compartir el video" : e.getMessage(), "share");
        }
    }
}
'''.replace('%PKG%', pkg)

(main.parent / 'XSharePlugin.java').write_text(JAVA)
print('XSharePlugin.java creado en', main.parent)

if 'XSharePlugin' in txt:
    print('MainActivity ya registraba XSharePlugin.'); sys.exit(0)
if 'import android.os.Bundle;' not in txt:
    txt = re.sub(r'(package\s+[\w.]+\s*;)', r'\1\n\nimport android.os.Bundle;', txt, count=1)
new_body = '''extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(XSharePlugin.class);
        super.onCreate(savedInstanceState);
    }
}'''
txt2, n = re.subn(r'extends\s+BridgeActivity\s*\{\s*\}', new_body, txt, count=1)
if n != 1:
    sys.exit('MainActivity.java tiene otro contenido: registra XSharePlugin a mano (registerPlugin(XSharePlugin.class) antes de super.onCreate).')
main.write_text(txt2)
print('XSharePlugin registrado en MainActivity.')
