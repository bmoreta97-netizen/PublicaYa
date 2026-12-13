# PublicaYa · Publicador de video en 1 clic

Panel para publicar y programar videos e imágenes en TikTok, Instagram, YouTube, Facebook y X.
Instalable como app (PWA). **Versión de vista previa**: las redes y la programación están simuladas.

## Estructura
- `public/` → la app (index.html, manifest.webmanifest, sw.js, icons/)
- `.github/workflows/pages.yml` → publica `public/` en GitHub Pages en cada `git push` a `main`

## Publicar
1. Sube este repo a GitHub (rama `main`).
2. En el repo: **Settings → Pages → Source: GitHub Actions**.
3. Espera a que termine la pestaña **Actions**. La app queda en `https://TU_USUARIO.github.io/NOMBRE_DEL_REPO/`.

## Instalar como app
- Android/PC (Chrome/Edge): menú ⋮ → **Instalar app**.
- iPhone (Safari): Compartir → **Añadir a pantalla de inicio**.

## App Android (APK)
1. En GitHub: pestaña **Actions → Construir app Android (APK) → Run workflow**.
2. Al terminar (unos minutos), abre esa ejecución y descarga **PublicaYa-APK** en *Artifacts* (viene en un .zip con `app-debug.apk`).
3. Pásalo al celular e instálalo (hay que permitir "instalar apps de orígenes desconocidos").
Es un APK de pruebas (debug). Para Google Play hace falta firmarlo (release) y una cuenta de desarrollador.

## Actualizar
Si agregas clases de Tailwind nuevas en `index.html`, ejecuta `npm install` y `npm run build:css` para regenerar `public/tailwind.css` (la app ya no usa el CDN, así funciona sin internet).
Edita `public/index.html`, sube el número de `CACHE` (por ejemplo `publicaya-v3`) en `public/sw.js` y haz `git push`.

## Seguridad (importante)
- **Nunca** subas a GitHub la `service_role key` de Supabase, tokens OAuth ni claves de las redes. Van como *secrets* en Supabase/GitHub.
- La `anon key` de Supabase sí puede ir en el front-end si activas RLS en todas las tablas.

## Nube (Supabase)
Ya conectada: registro, inicio de sesión, plan y datos por cliente. Guía en `supabase/README.md` (sección 0). Configuración en `public/config.js`.

## Pendiente (de simulado a real)
Pago (Lemon Squeezy/Stripe), subida de videos a Storage, cola de publicación con pg_cron + Edge Functions y las APIs oficiales de cada red.

## Conectar las redes de los clientes
Ver `docs/GUIA-CONEXION-REDES.md` (camino gratis, orden, pasos y textos para los formularios).
