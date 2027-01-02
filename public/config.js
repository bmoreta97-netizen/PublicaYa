/* PublicaYa · configuración de la nube.
   La llave "publishable" (sb_publishable_...) es PÚBLICA por diseño: puede ir aquí.
   NUNCA pongas aquí la "secret key" / "service_role": esa solo va en servidores. */
window.PY_CONFIG={
  SUPABASE_URL:'https://bvpddjyzjjirpgwyeuxw.supabase.co',
  SUPABASE_KEY:'sb_publishable_CisbS5CUFmeYeqzSAUlyqQ_PCRHTB9l',
  /* true  = deja visible el interruptor Free/Pro y el pago simulado para que pruebes las funciones Pro.
     false = el plan sale SOLO de la base de datos (lo cambia el servidor/webhook de pagos). Pon false al lanzar. */
  TEST_MODE:true,
  /* true = YouTube y TikTok leen el video desde Cloudflare R2 (tope duro 8 GB, 150 MB por video). false = como antes (Supabase Storage, 50 MB). */
  R2:true,
  /* Datos que aparecen en la política de privacidad y los términos (TikTok, Meta y Google los revisan). PON LOS TUYOS: */
  CONTACT_EMAIL:'soportepublicaya@gmail.com',   /* correo de contacto y soporte (lo muestran las páginas legales) */
  OWNER_NAME:'PublicaYa',    /* tu nombre o el de tu empresa */
  OWNER_COUNTRY:'Ecuador'
};
