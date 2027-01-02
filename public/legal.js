/* Páginas legales: idioma (ES/EN), datos de contacto desde config.js y botón de volver */
(function(){
 const C=window.PY_CONFIG||{};
 const sg=(k,v)=>{try{return v===undefined?localStorage.getItem(k):localStorage.setItem(k,v)}catch{return null}};
 let lang=new URLSearchParams(location.search).get('lang')||sg('py_lang')||((navigator.language||'es').toLowerCase().startsWith('es')?'es':'en');
 if(lang!=='es'&&lang!=='en')lang='es';
 function fill(){
  const val={email:C.CONTACT_EMAIL,owner:C.OWNER_NAME||'PublicaYa',country:C.OWNER_COUNTRY||'Ecuador',app:C.APP_URL||location.origin};
  document.querySelectorAll('[data-c]').forEach(e=>{const v=val[e.dataset.c];
   if(!v){e.className='warn';e.textContent=e.dataset.c==='email'?'[configura CONTACT_EMAIL en config.js]':'[configurar]';return}
   if(e.dataset.c==='email'){e.innerHTML='';const a=document.createElement('a');a.href='mailto:'+v;a.textContent=v;e.append(a)}else e.textContent=v})}
 function sup(){const v=C.CONTACT_EMAIL;document.querySelectorAll('a[data-s]').forEach(a=>{if(!v){a.hidden=true;return}a.href='mailto:'+v+'?subject='+encodeURIComponent(lang==='en'?a.dataset.en:a.dataset.es)})}
 function apply(){
  document.documentElement.lang=lang;sup();
  document.querySelectorAll('[data-lang]').forEach(e=>{e.hidden=e.dataset.lang!==lang});
  document.querySelectorAll('.lb button').forEach(b=>b.classList.toggle('on',b.dataset.l===lang));
  document.title=(document.querySelector('[data-lang="'+lang+'"] h1')||{}).textContent+' · PublicaYa'}
 document.addEventListener('click',e=>{
  const b=e.target.closest('.lb button');if(b){lang=b.dataset.l;sg('py_lang',lang);apply();return}
  const k=e.target.closest('.back');if(k&&history.length>1){e.preventDefault();history.back()}});
 fill();apply();
})();
