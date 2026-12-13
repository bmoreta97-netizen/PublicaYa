# Cómo conectar las redes de tus clientes — camino gratis

**Regla:** usamos las conexiones **oficiales** de cada red. No cobran por publicar (solo X cobra por uso).
El costo no es dinero: es **tiempo y aprobaciones**. Por eso conviene empezar ya, en este orden.

## Orden recomendado
| # | Red | Qué hay que aprobar | Costo | Estado de dificultad |
|---|-----|--------------------|-------|----------------------|
| 1 | **YouTube** | Pantalla de consentimiento de Google (verificación gratis para uso público) | $0 | Fácil. Límite inicial: 100 subidas/día en total |
| 2 | **Facebook + Instagram** | Meta App Review (Advanced Access) | $0 | Media. Instagram solo cuentas profesionales; Facebook necesita una Página |
| 3 | **TikTok** | Auditoría de TikTok (sin ella todo queda **privado**) | $0 | Lenta (semanas, según un proveedor) |
| 4 | **X** | Créditos de pago por uso (~$0.015 por publicación) | Necesita saldo | Déjala para el final |

Mientras una red no esté aprobada, funciona **solo con las cuentas que tú autorices como probador** (tu cuenta y las de tu equipo). Sirve para probar y para grabar el video que piden.

## Lo que ya está listo
- Páginas públicas que piden todas las redes: `privacidad.html`, `terminos.html`, `eliminar-datos.html` (ES/EN).
  Después de subir el proyecto a GitHub quedan en: `https://TU_USUARIO.github.io/TU_REPO/privacidad.html` (igual para las otras dos).
- **Antes de enviar nada**, abre `public/config.js` y pon tu `CONTACT_EMAIL`, `OWNER_NAME` y `OWNER_COUNTRY`.
- La dirección de retorno de las conexiones será:
  `https://bvpddjyzjjirpgwyeuxw.supabase.co/functions/v1/oauth-callback`

## Qué haces tú esta semana (todo gratis)
1. **Google (YouTube):** console.cloud.google.com → crea un proyecto "PublicaYa" → habilita *YouTube Data API v3* →
   *Pantalla de consentimiento de OAuth* (tipo Externo; nombre, logo, enlaces de privacidad y términos) → agrega el permiso `youtube.upload` →
   agrega tu correo como *usuario de prueba* → *Credenciales → ID de cliente de OAuth (Aplicación web)* y pega la dirección de retorno de arriba.
   Guarda el **ID de cliente** y el **secreto** (el secreto solo va en los *secrets* de Supabase, nunca en la app).
   Nota: en modo "Testing" Google puede caducar los permisos a los 7 días; para clientes reales se pide la verificación (gratis).
2. **Meta:** developers.facebook.com → *Crear app* (tipo Empresa) → agrega *Inicio de sesión de Facebook para empresas* e *Instagram* →
   en *Roles* agrega tu cuenta como probador → completa *Configuración básica* (icono, enlaces de privacidad y de eliminación de datos).
   Convierte tu Instagram en cuenta **profesional** y vincúlalo a una Página de Facebook.
3. **TikTok:** developers.tiktok.com → *Manage apps → Connect an app* → agrega *Login Kit* y *Content Posting API* (activa *Direct Post*) →
   usa el modo *Sandbox* con tu cuenta como usuario objetivo.
4. **No hagas nada con X todavía.**

Cuando tengas el ID de cliente de Google, dímelo (el **ID** es público; el **secreto** no me lo pases por aquí: lo pegas tú en Supabase → Edge Functions → Secrets).
Yo construyo la conexión de YouTube primero y la probamos con tu cuenta.

## Límites del plan gratis de Supabase (importante)
- Un proyecto **sin uso durante 1 semana se pausa**. Si se pausa, las publicaciones programadas no salen. Solución gratis: una tarea diaria en GitHub Actions que haga una consulta a la base.
- Archivos de hasta **50 MB** (videos más pesados no caben en el plan gratis).
- Las funciones del servidor tienen límite de tiempo y memoria: por eso empezamos con videos cortos.

## Textos listos para los formularios (en inglés, los revisores leen inglés)
**Descripción de la app**
> PublicaYa lets creators prepare a video once and publish or schedule it to the social accounts they connect (TikTok, Instagram, YouTube, Facebook, X). Users sign in, connect their own accounts with each network's official login, review the post, and confirm before it is published. We only publish content the user explicitly submits.

**Por qué pedimos cada permiso**
- *YouTube upload (`youtube.upload`)*: to upload the video the user selects, with the title, description and privacy they choose, to their own channel.
- *TikTok `video.publish` / `video.upload`*: to post the video the user selects to their own TikTok account after they review and confirm the caption and privacy settings shown by `creator_info`.
- *Instagram `instagram_business_content_publish` y Facebook `pages_manage_posts`*: to publish the photo or video the user selects to their own professional Instagram account / Facebook Page.
- *Lectura básica de perfil*: to show the user which account is connected (name and picture).

**Guion del video demo (1–2 min, para todas las redes)**
1. Abrir la app, iniciar sesión.
2. Pulsar «Conectar» en la red → mostrar la pantalla de login y de permisos de la red → aceptar.
3. Volver a la app y ver la cuenta conectada.
4. Subir un video, escribir título/descripción, elegir la red.
5. **Mostrar la pantalla de revisión** (título, privacidad, opciones) y pulsar Publicar.
6. Mostrar la publicación apareciendo en la red y en el Historial.
7. Mostrar «Desconectar» / cómo eliminar datos.
> TikTok rechaza demos que se salten el paso del login o de revisión antes de publicar.

## Qué viene después (yo lo construyo)
1. Conexión de YouTube de punta a punta (conectar → subir → historial) con funciones de Supabase.
2. Cola de publicaciones programadas con `pg_cron` (gratis).
3. Facebook/Instagram y luego TikTok, cuando tengas las apps creadas.
4. X al final, cuando haya saldo.
