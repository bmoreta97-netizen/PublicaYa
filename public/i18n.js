/* PublicaYa · idioma Español / English (ES | EN)
   JS puro, sin librerías. La preferencia se guarda en localStorage ("py_lang").
   Cómo funciona: la app se escribe en español; en inglés, este archivo traduce el texto que aparece en pantalla
   (textos, placeholders, aria-label, title) con un diccionario exacto + patrones con números/nombres, y vuelve al
   español sin recargar. Lo que no esté en el diccionario se queda en español (nunca se rompe nada).
   Para añadir un texto nuevo: pon  "texto en español":"English text"  en DICT, o un patrón en PAT. */
(function(g){'use strict';
const KEY='py_lang';
let LANG='es';try{LANG=localStorage.getItem(KEY)==='en'?'en':'es'}catch{}

/* ---------- diccionario exacto (español → inglés) ---------- */
const DICT={
/* saldo de IA (fila de la barra lateral y aviso tras cada uso) */
"Uso de IA":"AI usage",
/* límites de IA por plan (usos/generaciones) */
"15 usos de IA en total (máx. 3 al día)":"15 AI uses in total (max. 3 per day)","100 usos de IA al mes (máx. 15 al día)":"100 AI uses per month (max. 15 per day)",
"150 usos de IA al mes (máx. 20 al día)":"150 AI uses per month (max. 20 per day)","200 usos de IA al mes (máx. 25 al día)":"200 AI uses per month (max. 25 per day)",
"Usos de IA":"AI uses","15 total":"15 total","100–200/mes":"100–200/mo",
/* workspaces por plan, tarjetas de planes y prueba gratis */
"Acceso completo · 3 workspaces":"Full access · 3 workspaces","Equivale a $8/mes · 4 workspaces":"Equals $8/month · 4 workspaces","Equivale a $7.50/mes · 5 workspaces/marcas":"Equals $7.50/month · 5 workspaces/brands",
"Separa tu trabajo en espacios (workspaces): uno por marca, cliente o perfil, cada uno con sus propias cuentas conectadas.":"Split your work into spaces (workspaces): one per brand, client or profile, each with its own connected accounts.",
"Workspaces según tu plan: 3, 4 o 5, uno por marca o cliente":"Workspaces depending on your plan: 3, 4 or 5, one per brand or client","Workspaces (3 / 4 / 5)":"Workspaces (3 / 4 / 5)",
"Pro Mensual":"Pro Monthly","Pro Trimestral":"Pro Quarterly","Pro Anual (Agencia)":"Pro Yearly (Agency)","Básico":"Basic","Básico • PLAN ACTUAL":"Basic • CURRENT PLAN",
"AHORRA 20% • PLAN ACTUAL":"SAVE 20% • CURRENT PLAN","AHORRA 25% • PLAN ACTUAL":"SAVE 25% • CURRENT PLAN",
"$10 / mes":"$10 / month","$24 / 3 meses (Equivale a $8/mes)":"$24 / 3 months (Equals $8/month)","$90 / año (Equivale a $7.50/mes)":"$90 / year (Equals $7.50/month)",
"Publicaciones ilimitadas (TikTok, IG, YT, FB, X)":"Unlimited posts (TikTok, IG, YT, FB, X)","Todo lo de Pro Mensual":"Everything in Pro Monthly","Facturado cada 3 meses":"Billed every 3 months",
"1 workspace":"1 workspace","3 workspaces":"3 workspaces","4 workspaces":"4 workspaces","5 workspaces/marcas":"5 workspaces/brands",
"Suscripción cancelada (simulación local): volviste a Free":"Subscription canceled (local simulation): you're back on Free",
/* una cuenta de red = un usuario */
"Esa cuenta ya está vinculada a otro usuario de PublicaYa.":"That account is already linked to another PublicaYa user.",
/* gestión de la suscripción */
"Suscripción Pro activa":"Pro subscription active","Renovación automática activa":"Auto-renewal on",
"Si cancelas, seguirás teniendo acceso Pro hasta que termine el periodo que ya pagaste.":"If you cancel, you'll keep Pro access until the period you already paid for ends.",
"Administrar / Cancelar suscripción":"Manage / Cancel subscription",
"La gestión de la suscripción estará disponible pronto. Mientras tanto, cancélala desde el método de pago con el que contrataste Pro.":"Subscription management will be available soon. Meanwhile, cancel it from the payment method you used to subscribe to Pro.",
/* planes: mensual / trimestral / anual */
"Elige tu plan · cancela cuando quieras":"Choose your plan · cancel anytime","Mensual":"Monthly","Trimestral":"Quarterly","Anual":"Yearly",
"Anual (Agencia)":"Yearly (Agency)","Acceso completo, sin límites":"Full access, no limits","Equivale a $8/mes":"Equals $8/month","Equivale a $7.50/mes · hasta 5 workspaces/marcas":"Equals $7.50/month · up to 5 workspaces/brands",
"AHORRA 20%":"SAVE 20%","AHORRA 25% • MEJOR VALOR":"SAVE 25% • BEST VALUE",
"/ mes":"/ month","/ 3 meses":"/ 3 months","/ año":"/ year","Suscribirme · $10/mes":"Subscribe · $10/month","Suscribirme · $24 / 3 meses":"Subscribe · $24 / 3 months","Suscribirme · $90/año":"Subscribe · $90/year",
"Publicaciones ilimitadas en TikTok, Instagram, YouTube, Facebook y X (modo rápido)":"Unlimited posts on TikTok, Instagram, YouTube, Facebook and X (quick mode)","Programación de publicaciones (próximamente)":"Post scheduling (coming soon)","Subtítulos con IA y encuadre 9:16":"AI subtitles and 9:16 framing","Textos con IA: títulos, descripciones y hashtags":"AI text: titles, descriptions and hashtags","Textos con IA":"AI text","Plan anual (Agencia): hasta 5 workspaces/marcas":"Yearly plan (Agency): up to 5 workspaces/brands",
"La prueba gratis de 7 días es única: se activa una sola vez al descargar la app y conectar tus cuentas.":"The 7-day free trial is one-time only: it activates once when you download the app and connect your accounts.",
"Suscribirme a Pro · elegir plan":"Subscribe to Pro · choose plan","Mensual $10 · Trimestral $24 (ahorra 20%) · Anual $90 (ahorra 25%) · cancela cuando quieras":"Monthly $10 · Quarterly $24 (save 20%) · Yearly $90 (save 25%) · cancel anytime",
"Prueba PublicaYa sin pagar. Cuando lo necesites, Pro desbloquea todo desde $7.50 al mes (plan anual) y puedes cancelar cuando quieras. También hay plan mensual ($10) y trimestral ($24).":"Try PublicaYa for free. When you need it, Pro unlocks everything from $7.50 a month (yearly plan) and you can cancel anytime. There's also a monthly ($10) and quarterly ($24) plan.",
"Free · Pro desde $7.50/mes":"Free · Pro from $7.50/month","Métricas y exportar a CSV / Excel":"Metrics and export to CSV / Excel",
"Quiero Pro · desde $7.50/mes":"I want Pro · from $7.50/month",
/* bienvenida (onboarding) */
"Próximamente":"Coming soon",
"PublicaYa te ahorra subir el mismo video varias veces. Lo subes una vez, escribes el texto y lo publicas desde la app en TikTok, Instagram, YouTube y Facebook. X funciona en modo rápido: se abre la app nativa de X con todo listo.":"PublicaYa saves you from uploading the same video several times. Upload it once, write the text and post it from the app to TikTok, Instagram, YouTube and Facebook. X works in quick mode: the native X app opens with everything ready.",
"TikTok, Instagram, YouTube y Facebook se publican desde la app":"TikTok, Instagram, YouTube and Facebook are posted from the app",
"X en modo rápido: abre la app nativa con tu texto listo":"X in quick mode: opens the native app with your text ready",
"Videos y carruseles de imágenes":"Videos and image carousels",
"Al descargar la app y unir tus cuentas tienes 7 días gratis de prueba. Con Pro publicas todo lo que quieras, en todas tus redes, sin contar ni preocuparte.":"When you download the app and link your accounts you get a 7-day free trial. With Pro you post as much as you want, on all your networks, without counting or worrying.",
"Prueba":"Trial","días gratis":"free days","7 días gratis":"7 days free",
"Separa tu trabajo en hasta 5 espacios (workspaces): uno por marca, cliente o perfil, cada uno con sus propias cuentas conectadas.":"Split your work into up to 5 spaces (workspaces): one per brand, client or profile, each with its own connected accounts.",
"Hasta 5 workspaces: uno por marca o cliente":"Up to 5 workspaces: one per brand or client",
"Exporta tu historial a CSV / Excel":"Export your history to CSV / Excel","Exportar CSV / Excel":"Export CSV / Excel",
"Workspaces (hasta 5)":"Workspaces (up to 5)","Métricas y CSV / Excel":"Metrics & CSV / Excel",
/* TikTok real */
"Abriendo TikTok…":"Opening TikTok…","✓ TikTok conectado":"✓ TikTok connected",
"TikTok aún no está configurado en el servidor (faltan secretos en Supabase).":"TikTok isn't configured on the server yet (Supabase secrets are missing).",
"Cancelaste el permiso de TikTok. Vuelve a intentarlo y pulsa «Autorizar».":"You cancelled the TikTok permission. Try again and tap «Authorize».",
"Falta un permiso de TikTok. Desconecta y vuelve a conectar la cuenta marcando todos los permisos.":"A TikTok permission is missing. Disconnect and reconnect the account, accepting all permissions.",
"TikTok cerró el acceso a tu cuenta. Desconéctala y vuelve a conectarla.":"TikTok closed access to your account. Disconnect it and connect it again.",
"Las funciones de TikTok no están desplegadas en Supabase. Ejecuta el workflow «Desplegar funciones de Supabase».":"The TikTok functions aren't deployed on Supabase. Run the «Deploy Supabase functions» workflow.",
"Esa cuenta de TikTok ya no está conectada. Conéctala de nuevo.":"That TikTok account is no longer connected. Connect it again.",
"En modo de prueba TikTok solo deja publicar a cuentas PRIVADAS. En TikTok: Perfil → Ajustes y privacidad → Privacidad → Cuenta privada.":"In test mode TikTok only lets PRIVATE accounts post. In TikTok: Profile → Settings and privacy → Privacy → Private account.",
"TikTok limitó las solicitudes por ahora. Espera unos minutos e inténtalo otra vez.":"TikTok is limiting requests for now. Wait a few minutes and try again.",
"Esta cuenta llegó al límite de publicaciones de hoy en TikTok. Inténtalo mañana.":"This account reached today's TikTok posting limit. Try again tomorrow.",
"TikTok no aceptó el video. Usa MP4 (H.264 + AAC).":"TikTok didn't accept the video. Use MP4 (H.264 + AAC).",
"Esta cuenta de TikTok es de prueba (no está conectada con TikTok). Desconéctala y pulsa «Conectar» para publicar videos reales.":"This TikTok account is a test one (not connected to TikTok). Disconnect it and tap «Connect» to post real videos.",
"TikTok solo admite video por ahora, no imágenes.":"TikTok only supports video for now, not images.",
"TikTok dejó el video como PRIVADO (solo tú lo ves): la app de TikTok aún está en modo de prueba.":"TikTok left the video as PRIVATE (only you can see it): the TikTok app is still in test mode.",
"TikTok sigue procesando el video: aparecerá en tu perfil en unos minutos.":"TikTok is still processing the video: it will appear on your profile in a few minutes.",
"El video está en tus borradores de TikTok: ábrelo en la app para publicarlo.":"The video is in your TikTok drafts: open it in the app to publish it.",
"TikTok no permite borrar videos desde otras apps. Ábrelo en la app de TikTok y elimínalo allí.":"TikTok doesn't allow deleting videos from other apps. Open it in the TikTok app and delete it there.",
"TikTok aún no comparte estas cifras con la app":"TikTok doesn't share these numbers with the app yet",
"se borra desde la app de TikTok":"deleted from the TikTok app",
/* TikTok: métricas reales y borrado solo del registro */
"La API oficial de TikTok no permite borrar videos desde apps externas. Solo se eliminará este registro de tu historial; si quieres borrar el video real, hazlo directamente en la app de TikTok.":"TikTok's official API doesn't allow deleting videos from external apps. Only this record will be removed from your history; if you want to delete the real video, do it directly in the TikTok app.",
"Actualizando métricas…":"Updating metrics…","Leyendo datos reales…":"Reading real data…","Métricas actualizadas ✓":"Metrics updated ✓",
"Quitar de tu historial":"Remove from your history","Quitado de tu historial ✓":"Removed from your history ✓","solo se quita de tu historial":"only removed from your history",
"Se quitó de tu historial; el video sigue en TikTok":"Removed from your history; the video is still on TikTok",
"Leyendo datos de TikTok…":"Reading TikTok data…","TikTok: leyendo datos…":"TikTok: reading data…","Actualizando datos de TikTok…":"Updating TikTok data…",
"TikTok solo comparte cifras de videos públicos. En modo de prueba tus videos son privados.":"TikTok only shares numbers for public videos. In test mode your videos are private.",
"TikTok solo comparte cifras de videos públicos":"TikTok only shares numbers for public videos",
"TikTok no comparte este dato":"TikTok doesn't share this data","Dato real de TikTok":"Real TikTok data",
"Actualizar métricas de TikTok":"Update TikTok metrics","Métricas de TikTok actualizadas ✓":"TikTok metrics updated ✓",
"TikTok no compartió las cifras de algunos videos (son privados).":"TikTok didn't share the numbers for some videos (they're private).",
"No se pudieron leer las estadísticas de TikTok.":"Couldn't read the TikTok statistics.",
"Falta el permiso de lectura de TikTok. Desconecta y vuelve a conectar tu cuenta para ver las visualizaciones, los me gusta y los comentarios.":"The TikTok read permission is missing. Disconnect and reconnect your account to see views, likes and comments.",
"Para ver las visualizaciones, los me gusta y los comentarios de TikTok, desconecta y vuelve a conectar tu cuenta (se pide un permiso nuevo de solo lectura).":"To see TikTok views, likes and comments, disconnect and reconnect your account (a new read-only permission is requested).",
"Esta cuenta de TikTok no está conectada con TikTok. Desconéctala y pulsa «Conectar» para ver cifras reales.":"This TikTok account isn't connected to TikTok. Disconnect it and tap «Connect» to see real numbers.",
/* barra y navegación */
"Estudio":"Studio","Programadas":"Scheduled","Cuentas":"Accounts","Historial":"History","Actualizar":"Upgrade","Salir":"Sign out","Menú":"Menu","Nuevo workspace":"New workspace","Atrás":"Back","Cerrar":"Close","Cerrar menú":"Close menu","Cancelar":"Cancel","Confirmar":"Confirm","Entendido":"Got it","Continuar":"Continue","Guardar":"Save","Borrar":"Clear","Enviar":"Send","Otro":"Other",
/* acceso */
"Publica en todas tus redes":"Post to all your networks","con un clic":"with one click","Sube tu video una vez y envíalo a TikTok, Instagram, YouTube, Facebook y X.":"Upload your video once and send it to TikTok, Instagram, YouTube, Facebook and X.",
"Iniciar sesión":"Sign in","Crear cuenta":"Create account","Qué bueno verte de nuevo.":"Good to see you again.","Empieza gratis en menos de un minuto.":"Start free in under a minute.","Correo":"Email","Contraseña":"Password","Mínimo 6 caracteres":"At least 6 characters","Mínimo 6 caracteres.":"At least 6 characters.","Entrar":"Sign in","Registrarme":"Sign up","o":"or","Probar en modo Demo":"Try Demo mode","¿Sin cuenta? Regístrate":"No account? Sign up","¿Ya tienes cuenta? Entra":"Already have an account? Sign in",
"Al registrarte aceptas los términos y la política de privacidad.":"By signing up you accept the terms and the privacy policy.","Privacidad":"Privacy","Términos":"Terms","Eliminar datos":"Delete data","Correo no válido.":"Invalid email.","Entrando…":"Signing in…","Creando cuenta…":"Creating account…","No se pudo entrar.":"Couldn't sign in.","Te enviamos un correo para confirmar tu cuenta. Ábrelo y luego inicia sesión.":"We sent you an email to confirm your account. Open it, then sign in.",
/* Pro */
"/ mes · cancela cuando quieras":"/ month · cancel anytime","Publicaciones ilimitadas (Free: 3 de prueba)":"Unlimited posts (Free: 3 trial posts)","Subtítulos automáticos y encuadre 9:16":"Automatic subtitles and 9:16 framing","IA para títulos, descripciones y hashtags":"AI for titles, descriptions and hashtags","Workspaces y varias cuentas por red":"Workspaces and multiple accounts per network","Gráficas comparativas y exportar a Excel":"Comparison charts and Excel export",
"El pago se conectará pronto; el plan se activa automáticamente al pagar.":"Payments will be connected soon; the plan activates automatically once you pay.","Simulación de pruebas. En producción el pago crea la suscripción y el plan cambia solo.":"Test simulation. In production, payment creates the subscription and the plan changes automatically.","Pagar $12/mes":"Pay $12/month","Ahora no":"Not now","Procesando pago…":"Processing payment…","Ahora eres Pro 🎉":"You're Pro now 🎉",
"La optimización con FFmpeg es exclusiva del plan Pro.":"FFmpeg optimization is exclusive to the Pro plan.","Los subtítulos automáticos son exclusivos del plan Pro.":"Automatic subtitles are exclusive to the Pro plan.","El generador con IA es exclusivo del plan Pro.":"The AI generator is exclusive to the Pro plan.","Agotaste las 3 publicaciones de prueba del plan Free.":"You've used all 3 trial posts of the Free plan.","Las métricas de vistas y retención son del plan Pro.":"Views and retention metrics are part of the Pro plan.","Las visualizaciones y los me gustas de cada red son del plan Pro.":"Views and likes for each network are part of the Pro plan.","Plan Free: 1 cuenta por red. Pro permite varias cuentas por red y workspaces.":"Free plan: 1 account per network. Pro allows several accounts per network and workspaces.","Los workspaces son exclusivos del plan Pro.":"Workspaces are exclusive to the Pro plan.","Exportar a Excel es exclusivo del plan Pro.":"Excel export is exclusive to the Pro plan.","Exportar el historial a Excel o CSV es exclusivo del plan Pro.":"Exporting history to Excel or CSV is exclusive to the Pro plan.",
/* Estudio · pasos */
"Contenido":"Content","Redes":"Networks","Texto":"Text","Publicar":"Publish","Elige el video o las imágenes":"Choose the video or images","¿Dónde quieres publicar?":"Where do you want to post?","Título, descripción y hashtags":"Title, description and hashtags","Revisa y publica o programa":"Review, then publish or schedule",
"Siguiente":"Next","Publicar ahora":"Publish now","Publicando…":"Publishing…","Programar publicación":"Schedule post","Subiendo a tus redes…":"Uploading to your networks…","No se pudo publicar en estas redes":"Couldn't publish to these networks","En curso":"In progress","Descartar":"Dismiss","En espera":"Waiting","Iniciando…":"Starting…","Publicado":"Published","Falló":"Failed","Sin optimizar":"Not optimized","Eliminado":"Removed","Reintentar esta red":"Retry this network",
"Primero sube un video.":"First upload a video.","Primero sube al menos una imagen.":"First upload at least one image.","Primero selecciona al menos una red.":"First select at least one network.","Sube un video primero.":"Upload a video first.","Sube al menos una imagen.":"Upload at least one image.","Selecciona al menos una red.":"Select at least one network.",
"Sin conexión a internet. Conéctate y vuelve a intentar.":"No internet connection. Connect and try again.","Elige y guarda una fecha y hora futuras (mínimo 1 minuto desde ahora).":"Pick and save a future date and time (at least 1 minute from now).","¡Publicado! Lo encuentras en Historial":"Published! Find it in History",
/* Paso 1 */
"Toca para elegir un video":"Tap to choose a video","MP4, MOV o WebM · vertical 9:16 recomendado":"MP4, MOV or WebM · vertical 9:16 recommended","Toca para elegir imágenes":"Tap to choose images","JPG, PNG o WebP · varias = carrusel":"JPG, PNG or WebP · several = carousel","Máx.: TikTok 35 · IG 10 · FB 10 · X 4":"Max: TikTok 35 · IG 10 · FB 10 · X 4",
"Quitar video":"Remove video","Zonas":"Zones","Subtítulos":"Subtitles","Portada":"Cover","Calidad del video":"Video quality","Listo para todas tus redes":"Ready for all your networks","Revisa los puntos marcados":"Check the flagged items","Formato vertical 9:16":"Vertical 9:16 format","Resolución 1080p o más":"1080p resolution or higher","Dura 60 s o menos (Reels y Shorts)":"60 s or less (Reels and Shorts)","Peso ideal (menos de 200 MB)":"Ideal size (under 200 MB)",
"Quitar todas":"Remove all","Añadir más imágenes":"Add more images","Cambiar":"Change","Quitar":"Remove","Zonas seguras 9:16":"9:16 safe zones","Subtítulos automáticos":"Automatic subtitles","Transcripción automática grabada en el video.":"Automatic transcription burned into the video.","Así se verán sobre tu video. Reproduce el video para ver el cambio de frases.":"This is how they'll look over your video. Play the video to see the phrases change.",
"Tamaño pequeño":"Small size","Tamaño medio":"Medium size","Tamaño grande":"Large size","Color blanco":"White color","Color amarillo":"Yellow color","Posición abajo":"Position: bottom","Posición centro":"Position: center","Posición arriba":"Position: top","Portada del video":"Video cover","Usar fotograma":"Use frame","Sin portada elegida":"No cover chosen","Subir imagen":"Upload image","Tu video":"Your video","Tus imágenes":"Your images","Elige qué vas a publicar":"Choose what you'll post","Video":"Video","Imágenes":"Images","Sin video":"No video",
"Video quitado":"Video removed","Imágenes quitadas":"Images removed","Portada guardada ✓":"Cover saved ✓","Portada subida ✓":"Cover uploaded ✓","Portada quitada":"Cover removed","El video aún no está listo.":"The video isn't ready yet.","Elige un archivo de video (MP4, MOV o WebM).":"Choose a video file (MP4, MOV or WebM).","No se pudo leer ese archivo. Vuelve a elegirlo desde la galería.":"Couldn't read that file. Pick it again from the gallery.","El video pesa más de 2 GB. Elige uno más corto o comprímelo.":"The video is over 2 GB. Pick a shorter one or compress it.",
/* Paso 2 */
"¿Dónde publicas?":"Where are you posting?","Elegir todas":"Select all","Grupos guardados":"Saved groups","Guardar selección":"Save selection","Eliminar grupo":"Delete group","Sin cuentas conectadas":"No connected accounts","Este workspace aún no tiene redes.":"This workspace has no networks yet.","Conectar una cuenta":"Connect an account","Límites de duración de referencia por red; pueden variar según tu cuenta.":"Reference duration limits per network; they may vary by account.","Elige al menos una red primero.":"Choose at least one network first.","Máximo 6 grupos. Elimina uno.":"Maximum 6 groups. Delete one.","Grupo guardado":"Group saved","Cumple":"Fits",
/* Paso 3 */
"Tu texto":"Your text","Asistente IA":"AI assistant","Tema o palabras clave":"Topic or keywords","Generar":"Generate","Mismo texto":"Same text","Por red":"Per network","Cada red con su propio texto":"Each network with its own text","El mismo texto en todas las redes":"The same text on all networks","El mismo texto en todas las redes · X admite 280 caracteres":"The same text on all networks · X allows 280 characters","Selecciona redes para personalizar.":"Select networks to customize.",
"Título":"Title","Descripción":"Description","Hashtags":"Hashtags","Primer comentario (opcional)":"First comment (optional)","Escribe un título":"Write a title","Cuenta de qué trata…":"Tell what it's about…","#hashtags separados por espacios":"#hashtags separated by spaces","Ej: ¿Cuál probarás primero? 👇":"E.g. Which will you try first? 👇","Hashtags con alcance":"Hashtags with reach","estimado":"estimated","Escribe hashtags arriba para ver su alcance.":"Type hashtags above to see their reach.","Plantillas":"Templates","Guardar esta":"Save this one","Eliminar plantilla":"Delete template",
"Escribe algo de texto primero.":"Write some text first.","Máximo 8 plantillas. Elimina una.":"Maximum 8 templates. Delete one.","Plantilla guardada":"Template saved","Texto generado ✨":"Text generated ✨","Escribe un tema o palabras clave.":"Enter a topic or keywords.",
"Gancho en la primera línea, 3–5 hashtags y tendencias":"Hook in the first line, 3–5 hashtags and trends","Primera línea clave, hasta 5 hashtags de nicho":"Key first line, up to 5 niche hashtags","Título con palabra clave (máx. 100) y #Shorts":"Title with a keyword (max. 100) and #Shorts","Tono conversacional, pregunta final y pocos hashtags":"Conversational tone, closing question and few hashtags","Corto y directo, 1–2 hashtags":"Short and direct, 1–2 hashtags",
/* Paso 4 y selector de fecha */
"¿Cuándo sale?":"When does it go out?","Ahora":"Now","Programar":"Schedule","Calidad máxima":"Max quality","Fecha":"Date","Hora":"Time","dd/mm/aaaa":"dd/mm/yyyy","Elige un día y una hora para programar.":"Pick a day and time to schedule.","Se publica al instante en las redes que elegiste.":"It's published instantly on the networks you chose.","Mejoras y detalles por red":"Upgrades and per-network details","Mejoras":"Upgrades","Calidad máxima (FFmpeg)":"Max quality (FFmpeg)","H.264 High · AAC 192k · 1080p 60fps · bitrate nativo por plataforma":"H.264 High · AAC 192k · 1080p 60fps · native bitrate per platform",
"Hoy":"Today","Seleccionado:":"Selected:","Mes anterior":"Previous month","Mes siguiente":"Next month","Fecha y hora borradas":"Date and time cleared","Esa fecha ya pasó. Elige hoy o un día más adelante.":"That date has passed. Pick today or a later day.","Esa fecha y hora ya pasó. Elige al menos 1 minuto más adelante.":"That date and time have passed. Pick at least 1 minute ahead.",
/* Programadas */
"Nada programado":"Nothing scheduled","Elige “Programar fecha y hora” al publicar desde el Estudio.":"Choose “Schedule date and time” when posting from the Studio.","Ir al Estudio":"Go to Studio","Requieren atención":"Need attention","Más adelante":"Later","Procesando":"Processing","En cola":"Queued","Programado":"Scheduled","Reintentar":"Retry","Adelantar":"Publish now","Cancelar programación":"Cancel schedule","Nada para este día":"Nothing for this day","Toca otro día con punto para ver sus publicaciones.":"Tap another day with a dot to see its posts.",
"Se publican solas a su hora exacta mientras esta pestaña esté abierta (simulado). Si una red falla se reintenta 3 veces y, si persiste, recibes un aviso con la red afectada.":"They publish on their own at the exact time while this tab is open (simulated). If a network fails it retries 3 times and, if it persists, you get a notice with the affected network.","Falló:":"Failed:","Programación cancelada":"Schedule canceled",
"Límite de la red alcanzado (429)":"Network limit reached (429)","Token expirado: vuelve a conectar la cuenta":"Token expired: reconnect the account","Sin conexión":"No connection",
/* Cuentas */
"Cuentas conectadas":"Connected accounts","Redes conectadas":"Connected networks","Publicas en todas tus redes":"You post on all your networks","Conectadas":"Connected","Disponibles":"Available","Conectada":"Connected","Conectar":"Connect","Desconectar":"Disconnect","Agregar otra cuenta":"Add another account","Otra cuenta":"Another account","Ver Pro":"See Pro","Pasa a Pro":"Go Pro","· varias cuentas y workspaces":"· multiple accounts and workspaces","Workspace:":"Workspace:","· varias cuentas por red":"· multiple accounts per network",
"Simulación de OAuth. En producción se abre la pantalla oficial de autorización.":"OAuth simulation. In production the official authorization screen opens.","Nombre de la cuenta":"Account name","Autorizar":"Authorize","Cuenta conectada ✓":"Account connected ✓","Escribe el nombre de la cuenta.":"Enter the account name.","✓ YouTube conectado":"✓ YouTube connected",
/* Historial */
"Historial y métricas":"History & metrics","Aún no hay publicaciones":"No posts yet","Cuando publiques desde el Estudio, verás aquí tus resultados.":"When you post from the Studio, you'll see your results here.","Publicaciones":"Posts","Vistas":"Views","Retención":"Retention","Vistas · Pro":"Views · Pro","Retención · Pro":"Retention · Pro","Exportar Excel":"Export Excel","Borrar todo":"Delete all","Borrar todo el historial":"Delete all history","Se borra el registro de publicaciones de esta app. No elimina lo ya publicado en las redes.":"This deletes the post log in this app. It does not remove what's already published on the networks.",
"Visibilidad por red":"Visibility by network","Vistas y me gustas de cada red":"Views and likes per network","Sin publicaciones en ese periodo":"No posts in that period","Quitar filtro":"Clear filter","Filtrar por fecha":"Filter by date","Consulta las vistas y los me gustas de un periodo.":"Check views and likes for a period.","Todo":"All","7 días":"7 days","30 días":"30 days","Rango":"Range","Desde":"From","Hasta":"To","Limpiar":"Clear","Aplicar":"Apply","Retención media por red":"Average retention by network","Visibilidad y retención por red":"Visibility and retention by network","Disponible solo en el plan Pro":"Available only on the Pro plan","Desbloquear con Pro":"Unlock with Pro",
"Publicaciones recientes":"Recent posts","Red":"Network","Estado":"Status","Visualizaciones":"Views","Me gustas":"Likes","Eliminar de redes":"Remove from networks","Quitar registro":"Remove entry","Quitar del historial":"Remove from history","Se quita este registro de la app. Si sigue publicado en las redes, no se borra de ellas.":"This removes the entry from the app. If it's still published on the networks, it isn't deleted from them.","Eliminar de todas las redes":"Remove from all networks","Se borra este contenido en cada red donde se publicó. Úsalo si subiste el video equivocado.":"This deletes the content on every network where it was posted. Use it if you uploaded the wrong video.",
"Eliminando de las redes…":"Removing from the networks…","Eliminado de todas las redes ✓":"Removed from all networks ✓","Quitado del historial":"Removed from history","Historial borrado":"History cleared","Oculto":"Hidden","Dato real de YouTube":"Real YouTube data","Solo plan Pro":"Pro plan only","YouTube no comparte este dato":"YouTube doesn't share this data","Leyendo datos reales de YouTube…":"Reading real YouTube data…","No disponible":"Unavailable",
"Actualizar métricas":"Refresh metrics","Métricas de YouTube actualizadas ✓":"YouTube metrics updated ✓","Actualizando datos reales de YouTube…":"Updating real YouTube data…","YouTube Shorts: leyendo datos reales…":"YouTube Shorts: reading real data…","Visualizaciones y me gustas de YouTube Shorts: datos reales de la API de YouTube. Resto de redes y retención: simulados (TODO: APIs de analítica de cada red).":"YouTube Shorts views and likes: real data from the YouTube API. Other networks and retention: simulated (TODO: analytics APIs for each network).",
"Para ver las visualizaciones y me gustas reales de YouTube, desconecta y vuelve a conectar tu cuenta (se pide un permiso nuevo de solo lectura).":"To see real YouTube views and likes, disconnect and reconnect your account (a new read-only permission is requested).",
/* menú lateral */
"Cuenta y acceso":"Account & access","Notificaciones Push":"Push notifications","Desactivadas":"Disabled","Avisos de publicación en tu teléfono":"Post alerts on your phone","Configuración de correo electrónico":"Email settings","Huella digital para entrar":"Fingerprint to sign in","Pide tu huella al abrir la app":"Asks for your fingerprint when opening the app","Solo disponible en la app Android":"Only available in the Android app","Solo disponible en la app Android.":"Only available in the Android app.",
"Plan y workspace":"Plan & workspace","Ver planes y suscripción":"View plans & subscription","Plan Pro activo":"Pro plan active","Free · pasa a Pro por $12/mes":"Free · go Pro for $12/month","Plan de prueba":"Test plan","Cambia entre Free y Pro":"Switch between Free and Pro","Espacio de trabajo":"Workspace","Cambia de marca o perfil":"Switch brand or profile","Varias marcas y perfiles":"Multiple brands and profiles","Nuevo espacio de trabajo":"New workspace",
"Configuración de la APK":"App settings","Tema de la app":"App theme","Automático":"Automatic","Oscuro":"Dark","Claro":"Light","Oscuro · el tema de siempre":"Dark · the classic theme","Idioma":"Language","Confirmar antes de publicar":"Confirm before posting","Muestra un resumen antes de enviar":"Shows a summary before sending","Recordar última red usada":"Remember last network used","Preselecciona tus redes de la última vez":"Preselects your networks from last time","Ver historial al abrir":"Open on History","La app abre directo en Historial":"The app opens straight on History","Exportar historial":"Export history",
"Soporte y legal":"Support & legal","Enviar sugerencia / Reportar error":"Send suggestion / Report a bug","Cuéntanos qué mejorar":"Tell us what to improve","Centro de ayuda y tutoriales":"Help center & tutorials","Preguntas frecuentes y recorrido":"FAQ and tour","Términos, Condiciones y Privacidad":"Terms, Conditions & Privacy","Léelos dentro de la app":"Read them inside the app","Eliminar mi cuenta y datos":"Delete my account and data","Borrado en 2 pasos":"2-step deletion","Cerrar sesión":"Sign out","Plan actual":"Current plan",
"Tema oscuro activado":"Dark theme on","Tema claro activado":"Light theme on","Confirmación antes de publicar activada ✓":"Confirmation before posting on ✓","Confirmación antes de publicar desactivada":"Confirmation before posting off","Se recordará tu última red ✓":"Your last network will be remembered ✓","Ya no se recordará la última red":"The last network won't be remembered","La app abrirá directo en Historial ✓":"The app will open straight on History ✓","La app abrirá como siempre":"The app will open as usual",
/* ventanas del menú */
"Te avisamos cuando una publicación termina o falla, incluso con la app en segundo plano.":"We'll alert you when a post finishes or fails, even with the app in the background.","Avisos de publicación":"Post alerts","Publicada, programada y errores":"Published, scheduled and errors","Permiso del teléfono":"Phone permission","Permitido":"Allowed","Bloqueado en el teléfono":"Blocked on the phone","No disponible aquí":"Not available here","Falta dar permiso":"Permission needed","Enviar aviso de prueba":"Send test alert","Permitir notificaciones":"Allow notifications","Avisos activados":"Alerts on","Avisos desactivados":"Alerts off",
"Correo electrónico":"Email","Cuenta actual:":"Current account:","Nuevo correo":"New email","Cambiar correo":"Change email","Nueva contraseña":"New password","Cambiar contraseña":"Change password","Ese ya es tu correo actual.":"That's already your current email.","Contraseña actualizada ✓":"Password updated ✓","La contraseña necesita al menos 6 caracteres.":"The password needs at least 6 characters.",
"Planes y suscripción":"Plans & subscription","Tu plan actual:":"Your current plan:","$0 · para probar":"$0 · to try it out","3 publicaciones de prueba":"3 trial posts","Programar publicaciones":"Schedule posts","1 cuenta por red":"1 account per network","$12 al mes · cancela cuando quieras":"$12 per month · cancel anytime","Publicaciones ilimitadas":"Unlimited posts","FFmpeg de máxima calidad y subtítulos":"Max-quality FFmpeg and subtitles","IA para títulos y hashtags":"AI for titles and hashtags","Métricas y exportar a Excel":"Metrics and Excel export","Actualizar a Pro · $12/mes":"Upgrade to Pro · $12/month","Volver a Free (prueba)":"Back to Free (test)",
"Elige el formato.":"Choose the format.","Sugerencia o error":"Suggestion or bug","Tu mensaje nos ayuda a mejorar PublicaYa.":"Your message helps us improve PublicaYa.","Tipo":"Type","Sugerencia":"Suggestion","Reportar error":"Report a bug","Mensaje":"Message","Cuéntanos qué pasó o qué te gustaría ver…":"Tell us what happened or what you'd like to see…","Incluir datos técnicos (versión, plan, dispositivo)":"Include technical data (version, plan, device)",
"Centro de ayuda":"Help center","Respuestas rápidas y un recorrido por la app.":"Quick answers and a tour of the app.","Ver recorrido":"Take the tour","Conectar redes":"Connect networks","¿Sigues con dudas? Escríbenos":"Still have questions? Write to us","Legal y privacidad":"Legal & privacy","Tus datos":"Your data",
"¿Cómo publico un video?":"How do I post a video?","En Estudio sigues 4 pasos: eliges el video o las imágenes, marcas las redes, escribes título, descripción y hashtags, y tocas Publicar (o programas la fecha y hora).":"In Studio you follow 4 steps: choose the video or images, pick the networks, write the title, description and hashtags, and tap Publish (or schedule the date and time).",
"¿Cómo conecto mis redes?":"How do I connect my networks?","Ve a la pestaña Cuentas y toca Conectar en cada red. Con el plan Pro puedes añadir varias cuentas por red y usar workspaces.":"Go to the Accounts tab and tap Connect on each network. With the Pro plan you can add several accounts per network and use workspaces.",
"¿Cómo programo una publicación?":"How do I schedule a post?","La programación en segundo plano estará disponible próximamente. Por ahora, en el paso 4 usa «Ahora» para publicar al instante. Cuando se active, elegirás día y hora y se publicará sola desde el servidor, aunque cierres la app.":"Background scheduling is coming soon. For now, in step 4 use “Now” to post instantly. Once it's enabled, you'll pick a day and time and it will post by itself from the server, even if you close the app.",
"¿Qué pasa si falla una red?":"What happens if a network fails?","Si el fallo es temporal (red saturada, límite momentáneo), se reintenta sola: 1 intento y hasta 2 reintentos, con una pausa corta. Si sigue fallando, o el error no se arregla solo (permiso, cuenta o límite diario), aparece un aviso con la red afectada y un botón para reintentar solo esa red.":"If the failure is temporary (busy network, momentary limit), it retries by itself: 1 attempt and up to 2 retries, with a short pause. If it keeps failing, or the error won't fix itself (permission, account or daily limit), a notice appears with the affected network and a button to retry only that network.",
"¿Qué incluye el plan Pro?":"What does the Pro plan include?","Publicaciones ilimitadas, subtítulos automáticos y encuadre 9:16, IA para textos, workspaces, métricas y exportar a Excel.":"Unlimited posts, automatic subtitles and 9:16 framing, AI for text, workspaces, metrics and Excel export.",
"¿Cómo exporto mi historial?":"How do I export my history?","Desde este menú: Configuración de la APK > Exportar historial, o en la pestaña Historial. Disponible en el plan Pro.":"From this menu: App settings > Export history, or in the History tab. Available on the Pro plan.",
"¿Cómo borro mis datos?":"How do I delete my data?","En este menú: Soporte y legal > Eliminar mi cuenta y datos. Se pide una confirmación en dos pasos.":"In this menu: Support & legal > Delete my account and data. A two-step confirmation is required.",
"¿Eliminar tu cuenta y tus datos?":"Delete your account and data?","Se borrarán tu historial, publicaciones programadas, workspaces, cuentas conectadas y ajustes. No borra lo que ya publicaste en tus redes y no se puede deshacer.":"Your history, scheduled posts, workspaces, connected accounts and settings will be deleted. It doesn't remove what you already posted on your networks and can't be undone.","Confirmación final":"Final confirmation","Eliminar todo":"Delete everything","Eliminando…":"Deleting…",
/* X · modo rápido (gratis) */
"Modo rápido (gratis)":"Quick mode (free)","Publicar en X":"Post to X","Debido a las políticas de la API de X, abriremos la app de X con tu texto y archivo listos para que solo pulses Publicar.":"Due to X's API policies, we'll open the X app with your text and file ready so you only have to tap Post.","Continuar a X":"Continue to X","Compartido en X":"Shared on X","Abriendo X…":"Opening X…","Cancelaste el menú de compartir. Pulsa “Reintentar esta red” para abrirlo otra vez.":"You closed the share menu. Tap “Retry this network” to open it again.","No se pudo abrir el menú de compartir.":"Couldn't open the share menu.","Tu video es muy grande para adjuntarlo automáticamente. Elígelo desde tu galería en X.":"Your video is too large to attach automatically. Pick it from your gallery in X.","No se pudo adjuntar el archivo: elígelo desde tu galería en X.":"Couldn't attach the file: pick it from your gallery in X.","Desde el navegador no se puede adjuntar el archivo: súbelo en X.":"Files can't be attached from the browser: upload it in X.","Compartir en X":"Share on X","Este video está en formato WebM/MKV y X no lo admite. Conviértelo a MP4 (H.264) y vuelve a intentarlo.":"This video is in WebM/MKV format and X doesn't support it. Convert it to MP4 (H.264) and try again.","Este video usa el códec HEVC (H.265): X suele rechazarlo. Si falla, conviértelo a MP4 con H.264.":"This video uses the HEVC (H.265) codec: X often rejects it. If it fails, convert it to MP4 with H.264.","X no comparte estos datos con la app":"X doesn't share this data with the app",
/* intro */
"Qué es PublicaYa":"What PublicaYa is","Incluido gratis":"Included free","Solo en Pro":"Pro only","Seguir en Free":"Stay on Free","Comenzar gratis":"Start free","Quiero Pro · $12/mes":"I want Pro · $12/month",
"Un video, todas tus redes":"One video, all your networks","PublicaYa te ahorra subir el mismo video cinco veces. Lo subes una vez, escribes el texto y lo envías a todas tus cuentas con un solo clic.":"PublicaYa saves you from uploading the same video five times. Upload it once, write the text and send it to all your accounts with one click.","TikTok, Instagram, YouTube, Facebook y X":"TikTok, Instagram, YouTube, Facebook and X","Un paso a paso simple: contenido, redes, texto y publicar":"A simple step by step: content, networks, text and publish","Cola en vivo con reintento solo en la red que falle":"Live queue with retry only on the network that fails",
"Programa y olvídate":"Schedule and forget it","Elige el día y la hora exactos y PublicaYa publica por ti, aunque no estés mirando. Si una red falla, lo reintenta y te avisa.":"Pick the exact day and time and PublicaYa posts for you, even when you're not looking. If a network fails, it retries and notifies you.","Calendario con fecha y hora exacta":"Calendar with exact date and time","Hasta 2 reintentos automáticos por red":"Up to 2 automatic retries per network","Aviso si algo no se pudo publicar":"Alert if something couldn't be posted","Programada · 18:30":"Scheduled · 18:30","Diciembre":"December",
"Cuida cada detalle":"Take care of every detail","Antes de publicar ves cómo quedará: elige la portada, revisa que nada tape tu video y sube videos o carruseles de imágenes.":"Before posting you see how it will look: choose the cover, check nothing covers your video, and upload videos or image carousels.","Zonas seguras 9:16 para TikTok, Reels y Shorts":"9:16 safe zones for TikTok, Reels and Shorts","Portada: elige un fotograma o sube tu imagen":"Cover: choose a frame or upload your image","Videos o carruseles de hasta 35 imágenes":"Videos or carousels of up to 35 images",
"Publica sin límites":"Post without limits","En Free tienes 3 publicaciones de prueba. Con Pro publicas todo lo que quieras, en todas tus redes, sin contar ni preocuparte.":"On Free you get 3 trial posts. With Pro you post as much as you want, on all your networks, without counting or worrying.","Publicaciones ilimitadas en todas tus redes":"Unlimited posts on all your networks","Sin tope por mes ni por red":"No monthly or per-network cap","Ideal si publicas todos los días":"Ideal if you post every day","Límite de prueba":"Trial limit","Sin límite":"No limit",
"Tu video, listo para vertical":"Your video, ready for vertical","Si tu clip no es vertical, elige cómo encuadrarlo en 9:16 para Reels y Shorts, en el mismo paso que los subtítulos.":"If your clip isn't vertical, choose how to frame it in 9:16 for Reels and Shorts, in the same step as the subtitles.","Rellenar 9:16 con recorte centrado":"Fill 9:16 with a centered crop","9:16 con fondo negro, sin recortar":"9:16 with black bars, no cropping","Original sin cambios para TikTok":"Original, unchanged, for TikTok","Recorte":"Crop","Fondo negro":"Black bars","Vertical":"Vertical","16:9 · horizontal":"16:9 · horizontal","9:16 · vertical":"9:16 · vertical",
"Subtítulos que se escriben solos":"Subtitles that write themselves","La IA transcribe lo que dices y lo graba en tu video. Lo ves sobre el video antes de publicar y lo dejas a tu gusto.":"AI transcribes what you say and burns it into your video. You see it over the video before posting and set it up your way.","Transcripción automática con IA":"Automatic transcription with AI","Vista previa sobre tu video":"Preview over your video","Tamaño, color y posición a tu gusto":"Size, color and position your way","Transcribiendo":"Transcribing","Aa Tamaño":"Aa Size","Color":"Color","Posición":"Position",
"La IA escribe por ti":"AI writes for you","Dile de qué trata tu video y genera título, descripción y hashtags. Cada red recibe un texto pensado para ella.":"Tell it what your video is about and it generates a title, description and hashtags. Each network gets text made for it.","Título, descripción y hashtags en segundos":"Title, description and hashtags in seconds","Un texto distinto para cada red":"A different text for each network","Respeta el límite de caracteres de cada una":"Respects each network's character limit",
"Varias marcas, varias cuentas":"Several brands, several accounts","Separa tu trabajo en workspaces: uno por marca, cliente o perfil, cada uno con sus propias cuentas conectadas.":"Split your work into workspaces: one per brand, client or profile, each with its own connected accounts.","Un workspace por marca o cliente":"One workspace per brand or client","Varias cuentas por cada red social":"Several accounts per social network","Cambias de uno a otro en un toque":"Switch between them in one tap","3 cuentas":"3 accounts",
"Mide lo que funciona":"Measure what works","Compara el rendimiento de cada red en gráficas claras y llévate tus datos cuando los necesites.":"Compare each network's performance in clear charts and take your data whenever you need it.","Vistas y retención por red":"Views and retention by network","Gráficas comparativas":"Comparison charts","Exporta tu historial a Excel":"Export your history to Excel","Vistas totales":"Total views",
"Empieza gratis, crece con Pro":"Start free, grow with Pro","Prueba PublicaYa sin pagar. Cuando lo necesites, Pro desbloquea todo por $12 al mes y puedes cancelar cuando quieras.":"Try PublicaYa for free. When you need it, Pro unlocks everything for $12 a month and you can cancel anytime.","3 de prueba":"3 trial","Ilimitadas":"Unlimited","Encuadre 9:16":"9:16 framing","Subtítulos IA":"AI subtitles","Textos con IA":"AI text","Métricas y Excel":"Metrics & Excel"
};

/* ---------- patrones (números y nombres variables) ---------- */
const WK=['M','T','W','T','F','S','S'];
const one=(n,a,b)=>n==1?a:b;
const MES={enero:'January',febrero:'February',marzo:'March',abril:'April',mayo:'May',junio:'June',julio:'July',agosto:'August',septiembre:'September',octubre:'October',noviembre:'November',diciembre:'December'};
const PAT=[
 /* saldo de IA: "Te quedan 98 usos de IA este mes · hoy: 14" / "Te queda 1 uso de IA en total" (siempre usos, nunca tokens) */
 [/^Te quedan? (\d+) usos? de IA (este mes|en total)(?: · hoy: (\d+))?$/,(m,n,s,d)=>n+one(n,' AI use',' AI uses')+' left '+(s==='este mes'?'this month':'in total')+(d!==undefined?' · today: '+d:'')],
 /* errores 429 del servidor al superar el límite de IA */
 [/^Alcanzaste tu tope diario de IA \((\d+) usos por día\)\. Vuelve a intentarlo mañana\.$/,'You reached your daily AI limit ($1 uses per day). Try again tomorrow.'],
 [/^Alcanzaste tu tope mensual de IA \((\d+) usos al mes\)\.(?: Se renueva el (\d+) de ([a-záéíóú]+)\.)?$/,(m,n,d,mo)=>'You reached your monthly AI limit ('+n+' uses per month).'+(d?' It renews on '+(MES[mo]||mo)+' '+d+'.':'')],
 [/^Usaste tus (\d+) usos de IA del plan gratis \(son en total, no se renuevan\)\. Suscríbete a Pro para seguir usando la IA\.$/,'You used all $1 of your free-plan AI uses (they are a total, not renewed). Subscribe to Pro to keep using AI.'],
 [/^Prueba · (\d+) días?$/,(m,n)=>'Trial · '+n+one(n,' day',' days')],
 [/^Prueba gratis · quedan (\d+) días?$/,(m,n)=>'Free trial · '+n+one(n,' day',' days')+' left'],
 [/^Tu plan permite (\d+) workspaces?\. Suscríbete a Pro para crear más: Mensual 3 · Trimestral 4 · Anual 5\.$/,(m,n)=>'Your plan allows '+n+one(n,' workspace',' workspaces')+'. Subscribe to Pro to create more: Monthly 3 · Quarterly 4 · Yearly 5.'],
 [/^Tu plan permite (\d+) workspaces?\. Cambia a un plan superior para crear más: Trimestral 4 · Anual 5\.$/,(m,n)=>'Your plan allows '+n+one(n,' workspace',' workspaces')+'. Switch to a higher plan to create more: Quarterly 4 · Yearly 5.'],
 [/^Llegaste al máximo de 5 workspaces de tu plan\.$/,'You reached your plan\'s maximum of 5 workspaces.'],
 [/^([✓!]) (.+)$/,(m,a,b)=>a+' '+tr(b)],
 [/^Paso (\d): (.+)$/,(m,n,t)=>'Step '+n+': '+tr(t)],
 [/^Paso (\d) de (\d)$/,'Step $1 of $2'],
 [/^Programadas \((\d+)\)$/,'Scheduled ($1)'],
 [/^(\d+) publicaci(?:ón|ones) programadas?$/,(m,n)=>n+one(n,' scheduled post',' scheduled posts')],
 [/^(\d+) imagen(?:es)?(?:\(es\))?$/,(m,n)=>n+one(n,' image',' images')],
 [/^Toca las redes de este envío · (\d+) de (\d+) seleccionadas?$/,'Tap the networks for this post · $1 of $2 selected'],
 [/^(.*) · solo video$/,'$1 · video only'],
 [/^(.+) solo admite video\.$/,'$1 only supports video.'],
 [/^Máx\. (.+)$/,'Max. $1'],
 [/^! Máx\. (.+)$/,'! Max. $1'],
 [/^Free: 3 publicaciones de prueba en todas tus redes \(te quedan (\d+)\)\. Pro: ilimitadas\.$/,'Free: 3 trial posts on all your networks ($1 left). Pro: unlimited.'],
 [/^límite (\d+)\s*(.*)$/,'limit $1 $2'],
 [/^(\d+)\/3 pruebas$/,'$1/3 trials'],
 [/^Optimizando (\d+)%$/,'Optimizing $1%'],
 [/^Subiendo (\d+)%$/,'Uploading $1%'],
 [/^Reintentando \((\d)\/3\)…$/,'Retrying ($1/3)…'],
 [/^✓ Se publicará el (.+) \((.+)\)$/,'✓ It will be published on $1 ($2)'],
 [/^✓ Guardado: (.+) · hora ajustada a (.+)$/,'✓ Saved: $1 · time adjusted to $2'],
 [/^✓ Guardado: (.+) · esa hora ya pasó hoy, se programó para mañana$/,'✓ Saved: $1 · that time already passed today, scheduled for tomorrow'],
 [/^✓ Guardado: (.+)$/,'✓ Saved: $1'],
 [/^Programada para (.+)$/,'Scheduled for $1'],
 [/^(\d+) publicadas, (\d+) con error$/,'$1 published, $2 failed'],
 [/^Demasiadas imágenes para: (.+)$/,'Too many images for: $1'],
 [/^Publicada( \(con retraso\))?: (.+) → (.+)$/,(m,l,a,b)=>'Published'+(l?' (late)':'')+': '+a+' → '+b],
 [/^(.+) publicado ✓ · míralo en Historial$/,'$1 published ✓ · see it in History'],
 [/^Conecta (\d+) más para publicar en todas$/,'Connect $1 more to post on all'],
 [/^Plan Free: (\d+)\/5 redes · 1 cuenta por red$/,'Free plan: $1/5 networks · 1 account per network'],
 [/^Conectar (.+)$/,'Connect $1'],
 [/^Eliminar de (.+)$/,'Remove from $1'],
 [/^Eliminado de (.+) ✓$/,'Removed from $1 ✓'],
 [/^Eliminando de (.+)…$/,'Removing from $1…'],
 [/^(.+) vistas$/,'$1 views'],
 [/^es tu red con más alcance \((\d+)% de las vistas\)$/,'is your network with the most reach ($1% of views)'],
 [/^YouTube Shorts: datos reales · actualizado (.+)$/,'YouTube Shorts: real data · updated $1'],
 [/^Datos reales \((.+)\) · actualizado (.+)$/,'Real data ($1) · updated $2'],
 [/^No se pudo contactar con la función «(.+?)» de Supabase \((.*)\)\. Si acaba de crearse, .+$/,(m,a,b)=>'Couldn’t reach the Supabase function «'+a+'» ('+b+'). If it was just created, deploy it in GitHub → Actions → «Deploy Supabase functions»; if it is already deployed, check its logs in Supabase → Edge Functions → '+a+' → Logs.'],
 [/^Supabase respondió con error HTTP (\d+)(?:: (.*))?$/,(m,a,b)=>'Supabase responded with HTTP error '+a+(b?': '+b:'')],
 [/^(.+) · (\S+) coment\.$/,'$1 · $2 comments'],
 [/^(.*) · programada (.+)$/,'$1 · scheduled $2'],
 [/^(⚠ )?No se pudo publicar «(.+)» en (.+?) \((.+?)\) tras (\d) intentos?: (.+)$/,(m,w,a,b,c,n,d)=>(w||'')+'Couldn’t publish «'+a+'» to '+b+' ('+c+') after '+n+one(n,' attempt',' attempts')+': '+tr(d)],
 [/^(⚠ )?Falló la publicación programada «(.+)» en (.+?) \((.+?)\) tras (\d) intentos?: (.+)$/,(m,w,a,b,c,n,d)=>(w||'')+'Scheduled post «'+a+'» failed on '+b+' ('+c+') after '+n+one(n,' attempt',' attempts')+': '+tr(d)],
 [/^• (.+) \((.+)\): (.+)$/,(m,a,b,c)=>'• '+a+' ('+b+'): '+tr(c)],
 [/^Plan (Pro|Free)$/,'$1 plan'],
 [/^PublicaYa v(\S+) · app Android$/,'PublicaYa v$1 · Android app'],
 [/^Automático · sigue al sistema \((oscuro|claro)\)$/,(m,t)=>'Automatic · follows the system ('+(t==='oscuro'?'dark':'light')+')'],
 [/^Tema automático: sigue al sistema \((oscuro|claro)\)$/,(m,t)=>'Automatic theme: follows the system ('+(t==='oscuro'?'dark':'light')+')'],
 [/^CSV \/ Excel · (\d+) publicaci(?:ón|ones)$/,(m,n)=>'CSV / Excel · '+n+one(n,' post',' posts')],
 [/^(\d+) publicaci(?:ón|ones) registradas\. Elige el formato\.$/,(m,n)=>n+one(n,' post',' posts')+' on record. Choose the format.'],
 [/^Espacio de trabajo: (.*)$/,'Workspace: $1'],
 [/^Cuenta actual: (.*)$/,'Current account: $1'],
 [/^Tu plan actual: (.*)$/,'Your current plan: $1'],
 [/^Para confirmar, escribe (.*)$/,'To confirm, type $1']
];

/* ---------- motor ---------- */
const MAP=new Map(Object.entries(DICT));
const norm=s=>s.replace(/\s+/g,' ').trim();
function tr(s){const m=/^(\s*)([\s\S]*?)(\s*)$/.exec(s),c=norm(m[2]);if(!c)return s;
 let r=MAP.get(c);
 if(r===undefined)for(const[re,f]of PAT){const x=re.exec(c);if(x){r=typeof f==='function'?f(...x):c.replace(re,f);break}}
 return r===undefined?s:m[1]+r+m[3]}
const SKIP=new Set(['SCRIPT','STYLE','TEXTAREA','CODE','PRE','NOSCRIPT']),AT=['placeholder','aria-label','title','alt'],TO=new WeakMap(),AO=new WeakMap();
function txt(n){const p=n.parentNode;if(!p||SKIP.has(p.nodeName))return;const v=n.nodeValue,o=TO.get(n);
 if(LANG==='en'){if(o&&v===o.en)return;let e;
  const gp=p.parentNode;if(p.nodeName==='SPAN'&&gp&&gp.classList&&gp.classList.contains('pk-g')){const i=[].indexOf.call(gp.children,p);if(i>=0&&i<7)e=WK[i]}   /* letras del calendario */
  if(e===undefined)e=tr(v);
  if(e!==v){TO.set(n,{es:v,en:e});n.nodeValue=e}else TO.delete(n)}
 else if(o&&v===o.en){n.nodeValue=o.es;TO.delete(n)}}
function atr(el){for(const a of AT){if(!el.hasAttribute(a))continue;const v=el.getAttribute(a);let m=AO.get(el);const o=m&&m[a];
  if(LANG==='en'){if(o&&v===o.en)continue;const e=tr(v);if(e!==v){if(!m)AO.set(el,m={});m[a]={es:v,en:e};el.setAttribute(a,e)}}
  else if(o&&v===o.en){el.setAttribute(a,o.es);delete m[a]}}}
function walk(root){if(!root)return;if(root.nodeType===3)return txt(root);if(root.nodeType!==1&&root.nodeType!==11)return;
 if(root.nodeType===1){if(SKIP.has(root.nodeName))return;atr(root)}
 const w=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);let n;
 while(n=w.nextNode()){if(n.nodeType===3)txt(n);else if(!SKIP.has(n.nodeName))atr(n)}}
const CFG={childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:AT};
const mo=new MutationObserver(rs=>{mo.disconnect();try{for(const r of rs){if(r.type==='childList')r.addedNodes.forEach(walk);else if(r.type==='characterData')txt(r.target);else atr(r.target)}}finally{mo.observe(document.body,CFG)}});
function apply(){mo.disconnect();walk(document.body);document.title=LANG==='en'?'PublicaYa · 1-click video publisher':'PublicaYa · Publicador de video en 1 clic';if(LANG==='en')mo.observe(document.body,CFG)}

/* fechas: la app pide el formato 'es'; en inglés se usa 'en-US' */
['toLocaleString','toLocaleDateString','toLocaleTimeString'].forEach(f=>{const o=Date.prototype[f];Date.prototype[f]=function(l,...a){return o.call(this,l==='es'&&LANG==='en'?'en-US':l,...a)}});

/* ---------- API pública ---------- */
function set(l){l=l==='en'?'en':'es';if(l===LANG)return;LANG=l;try{localStorage.setItem(KEY,l)}catch{}
 document.documentElement.lang=l;apply();try{if(typeof render==='function')render()}catch{}}
g.PYLang={get:()=>LANG,set,toggle:()=>set(LANG==='es'?'en':'es'),t:tr,
 btn:()=>`<button type="button" class="langtg" aria-label="Idioma / Language" title="Idioma / Language" onclick="PYLang.toggle()"><b class="${LANG==='es'?'on':''}">ES</b><i>|</i><b class="${LANG==='en'?'on':''}">EN</b></button>`};
document.documentElement.lang=LANG;
if(LANG==='en')apply();
})(window);
