# YouTube real (Shorts) — qué está listo y qué falta

Esta integración sube videos a YouTube con la **API oficial** usando funciones de Supabase.
**Los secretos de Google NO van en la app ni en GitHub**: solo en Supabase → Edge Functions → Secrets.
El diseño, `config.js` y las demás redes (TikTok, Instagram, Facebook, X) no cambian.

## Cómo funciona
1. En **Cuentas → YouTube → Conectar**, la app pide a Supabase (`youtube-connect`) la dirección de Google y la abre en el **navegador** (Google no permite iniciar sesión dentro de la app).
2. Autorizas. Google vuelve a Supabase (`oauth-callback`), que guarda tus permisos **cifrados** y te devuelve a la app (`publicaya://auth`).
3. Al publicar, el video se guarda en Supabase Storage y `youtube-upload` lo envía a YouTube en streaming. Se publica como **Short** (se añade `#Shorts`).
4. La cuenta aparece como tu correo de Google. Desconectar revoca el permiso en Google y borra los tokens.

## Lo que FALTA (credenciales y configuración) — en este orden
| # | Dónde | Qué poner |
|---|-------|-----------|
| 1 | Supabase → SQL Editor | Ejecutar `supabase/03-youtube.sql` (agrega una columna). |
| 2 | Google Cloud → APIs y servicios → Credenciales → tu *ID de cliente OAuth (Aplicación web)* | En **URI de redireccionamiento autorizados** debe estar EXACTAMENTE: `https://bvpddjyzjjirpgwyeuxw.supabase.co/functions/v1/oauth-callback`. En la **pantalla de consentimiento**: permisos `youtube.upload`, `youtube.readonly` (para leer visualizaciones y me gustas reales), `openid`, `email`, `profile`; y tu correo como **usuario de prueba**. |
| 3 | Supabase → Edge Functions → **Secrets** | `YT_CLIENT_ID` (ID de cliente de Google), `YT_CLIENT_SECRET` (secreto de Google), `PY_SECRET_KEY` (una frase larga y aleatoria de 32+ caracteres que inventas tú; cifra los tokens; guárdala, si la cambias hay que reconectar). Opcional: `ALLOWED_RETURNS` = la dirección web de tu app (ej. `https://TU_USUARIO.github.io/TU_REPO/`) si quieres conectar también desde la versión web. |
| 4 | GitHub → Settings → Secrets and variables → Actions | Crear `SUPABASE_ACCESS_TOKEN` (se genera en supabase.com/dashboard/account/tokens). **No uses la service_role.** |
| 5 | GitHub → Actions → **Desplegar funciones de Supabase** → Run workflow | Despliega las 6 funciones (incluye `youtube-stats`). Debe quedar en verde. (Alternativa con CLI: `supabase functions deploy <nombre> --no-verify-jwt` para cada una.) |
| 6 | `public/index.html` | Una línea: antes de `<script>if('serviceWorker' in navigator` agrega `<script src="youtube.js"></script>`. |
| 7 | Compilar el APK | Desinstala la app vieja e instala la nueva. |

Ediciones **opcionales** (mejoran, no son obligatorias):
- `public/index.html`, función `runJob`: cambia `attempt+a)` por `attempt+a,j.h)`; y en `runSched`: cambia `()=>{},a)` por `()=>{},a,t.h)`. Sirve cuando tienes **varias cuentas de YouTube** (para saber a cuál subir).
- `package.json`: agrega `"@capacitor/browser": "^7.0.0",` en dependencias (abre Google en el navegador del teléfono de forma más fiable). Sin él se usa `window.open`.
- `public/sw.js`: agrega `'./youtube.js'` (y `'./xlsx-export.js'`) a la lista `SHELL` para que funcionen sin conexión.
- `public/config.js`: agrega `YT_PRIVACY:'public'` si quieres que los videos salgan públicos (por defecto salen **privados**, más seguro para probar).

## Visualizaciones y me gustas reales (Historial)
Para YouTube Shorts, el Historial muestra el `viewCount` y el `likeCount` **reales** (API `videos.list`, `part=statistics`), los guarda en el historial y los incluye en el Excel. Las demás redes siguen con cifras simuladas.
- Usa la función `youtube-stats` y el permiso de **solo lectura** `youtube.readonly` (agrégalo en la pantalla de consentimiento, paso 2).
- Las cuentas conectadas **antes** de este cambio no tienen ese permiso: desconéctalas y vuélvelas a conectar (la app te lo avisa en Historial).
- Si el canal oculta los «me gustas», YouTube no envía `likeCount` y la app muestra «Oculto». Un video recién subido puede tardar unos minutos en mostrar cifras.
- Cuesta 1 unidad de cupo por consulta (la subida cuesta 1600), así que no pesa en el cupo diario.

## Qué verás si algo falta
| Mensaje en la app | Causa |
|---|---|
| «YouTube aún no está configurado en el servidor (faltan secretos…)» | Falta algún secreto del paso 3 (el mensaje del servidor dice cuál). |
| «Las funciones de YouTube no están desplegadas…» | Paso 5 sin hacer. |
| «Falta preparar la base de datos…» | Paso 1 sin hacer. |
| Google dice `redirect_uri_mismatch` | El URI del paso 2 no coincide letra por letra. |
| Google dice «acceso bloqueado / app no verificada» | Tu correo no está como usuario de prueba (paso 2). |
| «Para ver las visualizaciones y me gustas reales de YouTube…» | La cuenta se conectó antes de pedir `youtube.readonly`: desconéctala y reconéctala. |
| «Esta cuenta de YouTube es de prueba…» | Es una cuenta simulada de antes: desconéctala y conéctala con Google. |
| «Google cerró el acceso…» | En modo *Testing* el permiso caduca a los 7 días (o lo revocaste): reconecta. |
| «Se agotó el cupo diario…» / «límite de subidas…» | Cupo de la API o del canal; se renueva al día siguiente. |
| «El video pesa X MB y el máximo es 50 MB» | Límite del plan gratis de Supabase Storage. |

## Cosas que debes saber
- Si el proyecto de Google **no está verificado/auditado**, YouTube deja los videos **privados** aunque pidas público; la app te avisa.
- Las publicaciones **programadas** se suben solas solo mientras la app esté abierta (el archivo vive en memoria). Al cerrar la app hay que reprogramar.
- Solo videos (no imágenes). Un video de más de 3 min se publica como video normal, no como Short.
- El plan Free permite 1 cuenta de YouTube; Pro, varias.
- Esto **no ha sido probado contra YouTube**: pruébalo primero con un video corto en privado.
