#!/usr/bin/env python3
"""Plugin nativo XShare: abre la app de X con el VIDEO en una tarea PROPIA (FLAG_ACTIVITY_NEW_TASK).

Por qué: con el menú de compartir de Capacitor, X se abre DENTRO de la tarea de PublicaYa. Al pulsar
«Postear», Android devuelve a PublicaYa y X pierde el video antes de subirlo. Aquí X se abre como app
independiente (como al compartir desde otra app) y se le concede permiso de lectura explícito sobre el
archivo. NO copia nada a la galería: usa el archivo temporal de la app (se borra en el siguiente envío).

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
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.ArrayList;
import java.util.List;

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
        try {
            String p = src.startsWith("file://") ? Uri.parse(src).getPath() : src;
            File f = new File(p);
            if (!f.exists() || f.length() == 0) {
                call.reject("El archivo no existe", "no_file");
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);

            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("video/mp4");
            i.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
            i.setClipData(ClipData.newRawUri("", uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            boolean direct = false;
            try {
                getContext().grantUriPermission(X_PKG, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent d = new Intent(i);
                d.setPackage(X_PKG);
                getContext().startActivity(d);
                direct = true;
            } catch (Exception e) {
                direct = false;
            }
            if (!direct) {
                Intent c = Intent.createChooser(i, call.getString("dialogTitle", "Compartir en X"));
                c.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(c);
            }
            JSObject r = new JSObject();
            r.put("direct", direct);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Error al compartir el video" : e.getMessage(), "share");
        }
    }

    private static String mimeOf(String name) {
        String n = name == null ? "" : name.toLowerCase();
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".gif")) return "image/gif";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".mov")) return "video/quicktime";
        if (n.endsWith(".mp4") || n.endsWith(".m4v")) return "video/mp4";
        return "application/octet-stream";
    }

    /* 1 a 4 archivos (imagenes): X se abre en su propia tarea, con ClipData y permiso de lectura sobre CADA URI.
       Los archivos NO se borran aqui: la app los limpia mas tarde (cleanup diferido). */
    @PluginMethod
    public void shareFiles(PluginCall call) {
        try {
            if (call.getArray("paths") == null) {
                call.reject("Faltan los archivos", "no_file");
                return;
            }
            List<Object> paths = call.getArray("paths").toList();
            if (paths == null || paths.isEmpty()) {
                call.reject("Faltan los archivos", "no_file");
                return;
            }
            if (paths.size() > 4) paths = paths.subList(0, 4);
            String text = call.getString("text");
            ArrayList<Uri> uris = new ArrayList<>();
            ClipData clip = null;
            String mime = null;
            for (Object o : paths) {
                String src = String.valueOf(o);
                String p = src.startsWith("file://") ? Uri.parse(src).getPath() : src;
                File f = new File(p);
                if (!f.exists() || f.length() == 0) {
                    call.reject("Un archivo no existe: " + f.getName(), "no_file");
                    return;
                }
                Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
                uris.add(u);
                String m = mimeOf(f.getName());
                if (mime == null) mime = m;
                else if (!mime.equals(m)) mime = (m.startsWith("image/") && mime.startsWith("image/")) ? "image/*" : "*/*";
                if (clip == null) clip = ClipData.newRawUri("", u);
                else clip.addItem(new ClipData.Item(u));
            }
            Intent i;
            if (uris.size() == 1) {
                i = new Intent(Intent.ACTION_SEND);
                i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            } else {
                i = new Intent(Intent.ACTION_SEND_MULTIPLE);
                i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            }
            i.setType(mime);
            if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
            i.setClipData(clip);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            boolean direct = false;
            try {
                for (Uri u : uris) getContext().grantUriPermission(X_PKG, u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent d = new Intent(i);
                d.setPackage(X_PKG);
                getContext().startActivity(d);
                direct = true;
            } catch (Exception e) {
                direct = false;
            }
            if (!direct) {
                Intent c = Intent.createChooser(i, call.getString("dialogTitle", "Compartir en X"));
                c.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(c);
            }
            JSObject r = new JSObject();
            r.put("direct", direct);
            r.put("count", uris.size());
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Error al compartir los archivos" : e.getMessage(), "share");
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
