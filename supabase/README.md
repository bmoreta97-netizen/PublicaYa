# 0. Conexión actual de la app (LÉELO PRIMERO)

La app ya está conectada a Supabase. Pasos para que funcione:

1. En **SQL Editor** ejecuta, en este orden: `schema.sql` (solo si aún no lo corriste) y luego **`02-datos-de-usuario.sql`**.
2. En **Authentication → Providers → Email**: para probar rápido apaga **Confirm email**. Si lo dejas encendido, al registrarse el cliente recibe un correo y debe confirmarlo antes de entrar (la app ya avisa).
3. En **Authentication → URL Configuration**: pon en **Site URL** la dirección de tu app (la de GitHub Pages).
4. En **Authentication → URL Configuration → Redirect URLs** pulsa **Add URL** y agrega `publicaya://auth` (para que el enlace del correo abra la app Android). Agrega también la dirección de tu app web.
5. La URL y la llave `sb_publishable_...` están en `public/config.js`. Esa llave es pública por diseño. **Nunca** pongas ahí la *secret key* ni la `service_role`.

**Qué se guarda por cliente (tabla `user_state`):** workspaces, cuentas conectadas (simuladas), historial, programadas, contador Free y avisos. Cada cliente solo ve lo suyo (RLS). **El plan** sale de `profiles.plan`, que solo cambia el servidor.

**Probar Pro con un cliente real:** ver el final de `02-datos-de-usuario.sql`.

**Modo prueba:** en `public/config.js`, `TEST_MODE:true` deja el interruptor Free/Pro y el pago simulado para que pruebes. Antes de lanzar ponlo en `false`.

---

# Base de datos de PublicaYa en Supabase

Guía para crear la base de datos donde se guardan los datos de tus clientes.
Todo el esquema está en [`schema.sql`](schema.sql) y ya fue probado.

## 1. Crear el proyecto
1. Entra a <https://supabase.com> → **New project** (gratis para empezar).
2. Elige nombre (`publicaya`), una contraseña fuerte para la base de datos (guárdala) y la región más cercana a tus clientes.
3. Espera 1-2 minutos a que termine.

## 2. Crear las tablas
1. En el menú izquierdo: **SQL Editor → New query**.
2. Copia **todo** el contenido de `schema.sql`, pégalo y pulsa **Run**.
3. Debe decir *Success*. Revisa en **Table Editor** que aparecen: `profiles`, `workspaces`, `social_accounts`, `social_tokens`, `posts`, `post_targets`, `subscriptions`, `notifications`.
4. En **Storage** debe existir el bucket privado `media`.

> Ejecútalo una sola vez. Si lo corres otra vez dará error de “ya existe”; es normal.

## 3. Configurar el acceso (Auth)
En **Authentication → Providers → Email**: déjalo activado.
En **Authentication → URL Configuration**:
- **Site URL**: la dirección de tu app en GitHub Pages (`https://TU_USUARIO.github.io/NOMBRE_DEL_REPO/`).
- **Redirect URLs**: la misma dirección.

Recomendado en producción: activar **Confirm email** para que los clientes confirmen su correo.

## 4. Las dos llaves (muy importante)
En **Project Settings → API** verás:

| Llave | ¿Dónde se usa? | ¿Se puede poner en la app? |
|---|---|---|
| `Project URL` + **anon public key** | En la app (`index.html`) | **Sí**, está pensada para eso; la protegen las reglas de seguridad (RLS) |
| **service_role key** | Solo en el servidor (Edge Functions / Secrets) | **NUNCA** en la app ni en GitHub |

Si alguna vez subes la `service_role` a GitHub, regenérala de inmediato en esa misma pantalla.

## 5. Qué guarda cada tabla

| Tabla | Qué guarda | Quién la escribe |
|---|---|---|
| `profiles` | Cada cliente: correo, plan (`free`/`pro`), publicaciones de prueba usadas | Automático al registrarse; el plan lo cambia solo el pago |
| `subscriptions` | Estado del pago (Stripe / Lemon Squeezy) | Webhook de pagos (servidor) |
| `workspaces` | Marcas o perfiles del cliente (Free: 1) | El cliente |
| `social_accounts` | Cuentas conectadas por workspace (Free: 1 por red) | Función de OAuth (servidor) |
| `social_tokens` | Tokens de las redes, **cifrados e invisibles para la app** | Solo servidor |
| `posts` | Cada publicación: texto, archivos, opciones (FFmpeg, subtítulos), fecha programada | El cliente |
| `post_targets` | El resultado en **cada red**: estado, errores, enlace, vistas, retención, eliminada | Servidor (y el cliente al crearlas) |
| `notifications` | Avisos de fallos de programadas | Servidor |
| Storage `media` | Videos, imágenes y portadas, en `media/<id_del_cliente>/...` | El cliente (solo su carpeta) |

### Reglas que la base de datos hace cumplir sola
- Cada cliente **solo ve y modifica lo suyo** (RLS en todas las tablas).
- **Free**: 1 workspace, 1 cuenta por red y 3 publicaciones de prueba (cuentan también las programadas). Un cliente no puede saltarse el límite desde la app.
- Un cliente **no puede cambiarse el plan** a Pro; solo cambia cuando entra un pago activo y vuelve a Free al cancelarse.
- **Vistas y retención son solo Pro**: la app debe leer `my_post_targets`, que devuelve esas columnas vacías a los clientes Free (leer la tabla directo está bloqueado).
- Los tokens de TikTok, Instagram, etc. **no se pueden leer** desde la app.

## 6. Qué falta para que la app deje de ser simulada
La app hoy guarda todo en el teléfono (`localStorage`). Cada servicio del código tiene un `TODO` con su reemplazo:

| Servicio en `index.html` | Pasa a usar |
|---|---|
| `authService` | Supabase Auth (`signInWithPassword`, `signUp`, `signOut`) |
| `billingService` | Edge Function `checkout` + webhook que escribe en `subscriptions` |
| `social.wsList / addWs` | tabla `workspaces` |
| `social.connect` | Edge Function `oauth-<red>` que escribe `social_accounts` y `social_tokens` |
| `social.publish` / `removeRemote` | Edge Functions `publish` / `delete-post` con las APIs oficiales de cada red |
| `videoProcessorService` | Servicio con FFmpeg + Whisper (subtítulos) |
| `social.sched` | `posts` con `status='scheduled'` + Edge Function `publish-due` con `pg_cron` (cada minuto) |
| `social.history` | `posts` + vista `my_post_targets` |

Mientras tanto la app funciona en modo demostración; no se pierde nada.

## 7. Seguridad: lista de comprobación
- [ ] La `service_role key` está solo en los *Secrets* de las Edge Functions.
- [ ] Todas las tablas muestran **RLS enabled** en el Table Editor.
- [ ] Probaste con 2 cuentas distintas que una no ve los datos de la otra.
- [ ] **Confirm email** activado.
- [ ] Copias de seguridad: Project Settings → Database → Backups (en el plan Pro de Supabase son diarias).

## Límites del plan gratis de Supabase (para que no te sorprenda)
- Archivos de hasta **50 MB** por subida: un video largo en 1080p puede superarlo. Para videos grandes, sube de plan o comprime antes de subir.
- 1 GB de almacenamiento y 500 MB de base de datos.
- El proyecto se **pausa tras 7 días sin actividad**; con clientes reales conviene el plan Pro de Supabase.
