/* PublicaYa · quemar subtítulos en el MP4 (burn-in) antes de subir.
   - ffmpeg.wasm se descarga SOLO cuando hace falta (hay subtítulos activos): no pesa en el APK ni en el arranque.
   - Cada bloque de texto se dibuja con Canvas usando la MISMA fuente, color, caja semitransparente, sombra, ancho (w) y líneas (lines)
     que la vista previa (window.subStyleNorm()) y se pega con el filtro overlay en su intervalo de tiempo. No usa libass ni fuentes extra.
   - Si falla o el usuario cancela, ofrece continuar con el video ORIGINAL (nunca bloquea la publicación).
   API: PYBurn.run(file, list, {norm, ref:{w,h}, meta:{w,h,d}, fonts, pages, name}) → {file} | {choice:'original'|'abort'} */
(function(g){'use strict';
const V={ff:'0.12.10',util:'0.12.1',core:'0.12.6'},CDNS=[['jsDelivr','https://cdn.jsdelivr.net/npm/'],['unpkg','https://unpkg.com/'],['Fastly','https://fastly.jsdelivr.net/npm/']],MAXP=120,MAXSIDE=720;
let FF=null,BUSY=false;
class BErr extends Error{constructor(c,m){super(m);this.code=c}}
const short=e=>String((e&&e.message)||e||'').replace(/\s+/g,' ').trim().slice(0,140)||'sin detalle';
const tmo=(p,ms,code,msg)=>{let t;return Promise.race([p,new Promise((_,no)=>{t=setTimeout(()=>no(new BErr(code,msg)),ms)})]).finally(()=>clearTimeout(t))};
const loadScript=(src,label)=>new Promise((ok,no)=>{const s=document.createElement('script'),t=setTimeout(()=>{s.remove();no(new BErr('timeout','Tiempo agotado descargando '+label+' (conexión lenta o CDN bloqueado).'))},25000);s.src=src;s.onload=()=>{clearTimeout(t);ok()};s.onerror=()=>{clearTimeout(t);s.remove();no(new BErr('network','No se pudo descargar '+label+' (red/CDN jsDelivr): revisa tu conexión o que no esté bloqueado.'))};document.head.appendChild(s)});

/* Causa del error "failed to import ffmpeg-core.js" en Android WebView: con classWorkerURL, ffmpeg.js (UMD) crea el worker como MÓDULO (type:'module'),
   donde importScripts() no existe; el worker cae a import(coreURL) y el núcleo UMD no exporta "default". Solución: usar el núcleo ESM (dist/esm) en blob.
   Si una CDN falla se prueba la siguiente (jsDelivr → unpkg → Fastly) y el mensaje dice cuál falló y por qué. */
async function boot(nm,base){
 if(!g.FFmpegWASM)await loadScript(base+'@ffmpeg/ffmpeg@'+V.ff+'/dist/umd/ffmpeg.js','ffmpeg.js');
 if(!g.FFmpegUtil)await loadScript(base+'@ffmpeg/util@'+V.util+'/dist/umd/index.js','ffmpeg-util.js');
 if(!(g.FFmpegWASM&&g.FFmpegWASM.FFmpeg&&g.FFmpegUtil&&g.FFmpegUtil.toBlobURL))throw new BErr('import','import: faltan FFmpegWASM/FFmpegUtil');
 const{FFmpeg}=g.FFmpegWASM,{toBlobURL}=g.FFmpegUtil,B=base+'@ffmpeg/core@'+V.core+'/dist/esm',
  get=async(u,m,l,ms)=>{try{return await tmo(toBlobURL(u,m),ms,'timeout','tiempo agotado en '+l)}catch(e){if(e&&e.code)throw e;throw new BErr('network','red/CDN en '+l+': '+short(e))}};
 const worker=await get(base+'@ffmpeg/ffmpeg@'+V.ff+'/dist/umd/814.ffmpeg.js','text/javascript','814.ffmpeg.js',45000),
  core=await get(B+'/ffmpeg-core.js','text/javascript','ffmpeg-core.js(esm)',45000),
  wasm=await get(B+'/ffmpeg-core.wasm','application/wasm','ffmpeg-core.wasm',180000),ff=new FFmpeg();
 try{await tmo(ff.load({classWorkerURL:worker,coreURL:core,wasmURL:wasm}),90000,'timeout','tardó más de 90 s en iniciar')}
 catch(e){try{ff.terminate()}catch{}if(e&&e.code)throw e;throw new BErr('import','import/worker/wasm: '+short(e))}
 return ff}
async function engine(){
 if(FF)return FF;
 const fails=[];
 for(const[nm,base]of CDNS){
  try{return FF=await boot(nm,base)}
  catch(e){fails.push(nm+' ('+(e&&e.code||'error')+'): '+short(e).slice(0,70))}}
 throw new BErr('engine','No se pudo iniciar el motor de video. '+fails.join(' · '))}

/* ---------- geometría: misma lógica que la vista previa, llevada a píxeles del video ---------- */
function layout(list,o){
 const n=o.norm,size=n.size*360,fr=o.frame==='fill'||o.frame==='fit',cw=o.ref.w,ch=o.ref.h,vw=o.meta.w,vh=o.meta.h,sc=Math.min(1,MAXSIDE/Math.min(vw,vh)),
  ow=fr?720:2*Math.round(vw*sc/2),oh=fr?1280:2*Math.round(vh*sc/2),va=vw/vh,ca=cw/ch,dw=va>ca?cw:ch*va,dh=va>ca?cw/va:ch,ox0=(cw-dw)/2,oy0=(ch-dh)/2,k=fr?oh/ch:oh/dh,
  cpl=Math.max(8,Math.floor((cw*(n.w?n.w:.88)-size*1.4)/(size*.58))),dur=o.meta.d||1e9,pages=[];
 list.forEach(s=>{const pg=o.pages(s.text,cpl,n.lines||2);if(!pg.length)return;const d=Math.max(.2,(+s.end)-(+s.start));
  pg.forEach((t,i)=>{const a=(+s.start)+d*i/pg.length,b=(+s.start)+d*(i+1)/pg.length;if(a<dur)pages.push({a,b:Math.min(b,dur),text:t})})});
 /* con encuadre 9:16 el lienzo de salida ES el contenedor de la vista previa (9:16): x,y normalizados se aplican directo */
 const cx=fr?n.x*ow:Math.min(ow,Math.max(0,(n.x*cw-ox0)/dw*ow)),cy=fr?n.y*oh:Math.min(oh,Math.max(0,(n.y*ch-oy0)/dh*oh));
 return{ow,oh,k,size,cx,cy,pages}}

function rr(x,a,b,w,h,r){r=Math.min(r,w/2,h/2);x.beginPath();x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+h,r);x.arcTo(a+w,b+h,a,b+h,r);x.arcTo(a,b+h,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath()}
function wrapLine(x,line,max){const out=[];let cur='';for(const t of line.split(/\s+/).filter(Boolean)){const tt=cur?cur+' '+t:t;if(cur&&x.measureText(tt).width>max){out.push(cur);cur=t}else cur=tt}if(cur)out.push(cur);return out.length?out:['']}

/* caja de subtítulo: fondo rgba(0,0,0,.55), radio .7em, padding .28em/.7em, sombra de texto, interlineado 1.25 */
async function bubble(text,o,L){
 const n=o.norm,fs=L.size*L.k,px=.7*fs,py=.28*fs,lh=1.25*fs,m=Math.ceil(fs*.3),fam=(o.fonts&&(o.fonts[n.font]||o.fonts.sans))||'sans-serif',font=(n.font==='bold'?900:700)+' '+fs+'px '+fam,
  c=document.createElement('canvas'),x=c.getContext('2d'),setf=()=>{x.font=font;if(n.font==='cond'&&'fontStretch' in x)x.fontStretch='condensed'};
 setf();
 const boxMax=(n.w?o.ref.w*n.w:o.ref.w*.88)*L.k;
 let lines=[];text.split('\n').forEach(l=>lines.push(...wrapLine(x,l,boxMax-2*px)));
 lines=lines.slice(0,Math.min(4,(n.lines||2)+1));
 const tw=Math.max(...lines.map(l=>x.measureText(l).width)),bw=Math.ceil(n.w?boxMax:Math.min(tw+2*px,boxMax)),bh=Math.ceil(lines.length*lh+2*py);
 c.width=bw+2*m;c.height=bh+2*m;setf();
 const box=n.boxBg!==false,drw=f=>lines.forEach((l,i)=>x[f](l,c.width/2,m+py+lh*(i+.5)));
 if(box){x.fillStyle='rgba(0,0,0,.55)';rr(x,m,m,bw,bh,.7*fs);x.fill()}
 x.textAlign='center';x.textBaseline='middle';x.fillStyle=n.color||'#fff';
 if(box)[['rgba(0,0,0,.9)',3*L.k,0],['#000',4*L.k,L.k]].forEach(([col,bl,oy])=>{x.shadowColor=col;x.shadowBlur=bl;x.shadowOffsetX=0;x.shadowOffsetY=oy;drw('fillText')});
 else{/* sin caja: contorno negro + sombra suave */
  x.lineJoin='round';x.miterLimit=2;x.strokeStyle='#000';x.lineWidth=fs*.14;x.shadowColor='rgba(0,0,0,.7)';x.shadowBlur=.15*fs;x.shadowOffsetX=0;x.shadowOffsetY=.04*fs;drw('strokeText');
  x.shadowColor='transparent';x.shadowBlur=0;x.shadowOffsetY=0;drw('fillText')}
 const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw new BErr('canvas','No se pudo dibujar el subtítulo.');
 return{buf:new Uint8Array(await blob.arrayBuffer()),w:c.width,h:c.height}}

/* ---------- ventana de progreso ---------- */
function ui(onCancel,txt){
 const d=document.createElement('div');d.id='burnov';d.style.cssText='position:fixed;inset:0;z-index:200;background:rgba(3,6,14,.84);display:flex;align-items:center;justify-content:center;padding:20px';
 d.innerHTML='<div class="card" style="max-width:380px;width:100%;text-align:center"><div class="m-title">'+(txt?'Quemando subtítulos':'Preparando video')+'</div><div class="text-sm t2 mt-2" data-m>Preparando…</div><div class="bar mt-4"><i data-b style="width:0%"></i></div><div class="text-xs t3 mt-2" data-p>0%</div><div class="text-xs t3 mt-2">Esto puede tardar unos minutos. No cierres la app.</div><div data-a style="margin-top:16px;display:grid;gap:8px"><button class="btn danger" data-c>Cancelar</button></div></div>';
 document.body.appendChild(d);
 const q=s=>d.querySelector(s);q('[data-c]').onclick=onCancel;
 return{set(p,m){if(m)q('[data-m]').textContent=m;if(p!=null){p=Math.max(0,Math.min(100,Math.round(p)));q('[data-b]').style.width=p+'%';q('[data-p]').textContent=p+'%'}},
  fail(msg,ns){return new Promise(ok=>{q('.m-title').textContent=ns?'No se pudo ajustar el video a 9:16':'No se pudieron quemar los subtítulos';q('[data-m]').textContent=msg;q('[data-b]').style.width='0%';q('[data-p]').textContent='';
   const a=q('[data-a]');a.innerHTML='<button class="cta" data-o>'+(ns?'Publicar el video original':'Publicar sin subtítulos quemados')+'</button><button class="btn" data-x>Cancelar publicación</button>';
   a.querySelector('[data-o]').onclick=()=>ok('original');a.querySelector('[data-x]').onclick=()=>ok('abort')})},
  close(){d.remove()}}}

/* ---------- quemar ---------- */
async function run(file,list,o){
 if(BUSY)return{choice:'abort'};
 /* outputFormat: original (sin recorte ni fondo) | crop_9_16 (recorte centrado) | blur_9_16 (9:16 con fondo desenfocado). subtitlesBoxBg: true=caja (BorderStyle=3), false=contorno (BorderStyle=1). */
 if(o){if(o.outputFormat)o.frame=o.outputFormat==='crop_9_16'?'fill':o.outputFormat==='blur_9_16'?'fit':null;
  if(o.norm&&typeof o.subtitlesBoxBg==='boolean')o.norm=Object.assign({},o.norm,{boxBg:o.subtitlesBoxBg})}
 BUSY=true;const hasTxt=(list||[]).some(s=>s&&String(s.text||'').trim());let cancelled=false,ff=null,nosub=false;const LOG=[],chk=()=>{if(cancelled)throw new BErr('cancelled','Cancelaste el quemado de subtítulos.')},
  win=ui(()=>{cancelled=true;win.set(null,'Cancelando…');try{FF&&FF.terminate()}catch{}FF=null},hasTxt);
 const onLog=e=>{LOG.push(e.message);if(LOG.length>8)LOG.shift()};let onProg=null;
 try{
  if(!file||!o||!o.meta||!o.meta.w||!o.ref)throw new BErr('no_meta','Faltan datos del video.');
  const L=layout((list||[]).filter(s=>s&&String(s.text||'').trim()),o);
  nosub=!L.pages.length;if(nosub&&!o.frame)throw new BErr('no_pages','No hay texto de subtítulos para quemar.');
  if(L.pages.length>MAXP)throw new BErr('too_many','Hay demasiados bloques de subtítulos ('+L.pages.length+', máximo '+MAXP+'). Junta frases o usa un video más corto.');
  win.set(3,'Descargando el motor de video (solo la primera vez)…');
  ff=await engine();chk();
  ff.on('log',onLog);
  win.set(14,'Leyendo el video…');
  await ff.writeFile('in.mp4',new Uint8Array(await file.arrayBuffer()));chk();
  for(let i=0;i<L.pages.length;i++){
   const p=L.pages[i],b=await bubble(p.text,o,L);p.x=Math.max(0,Math.min(L.ow-b.w,Math.round(L.cx-b.w/2)));p.y=Math.max(0,Math.min(L.oh-b.h,Math.round(L.cy-b.h/2)));
   await ff.writeFile('p'+i+'.png',b.buf);chk();win.set(16+8*(i+1)/L.pages.length,'Dibujando subtítulos ('+(i+1)+'/'+L.pages.length+')…')}
  /* un solo pase: encuadre 9:16 (fill=recorte centrado, fit=video completo centrado sobre fondo negro 720x1280) + subtítulos por overlay */
  let gr=o.frame==='fill'?'[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1[b0]'
   :o.frame==='fit'?'[0:v]scale=720:1280:force_original_aspect_ratio=decrease,setsar=1,pad=720:1280:(ow-iw)/2:(oh-ih)/2:black[b0]'
   :'[0:v]scale='+L.ow+':'+L.oh+':flags=bicubic,setsar=1[b0]';
  L.pages.forEach((p,i)=>{gr+=';[b'+i+']['+(i+1)+':v]overlay=x='+p.x+':y='+p.y+":enable='between(t,"+p.a.toFixed(3)+','+p.b.toFixed(3)+")'[b"+(i+1)+']'});
  gr+=';[b'+L.pages.length+']format=yuv420p[v]';
  onProg=e=>{const v=Math.max(0,Math.min(1,+e.progress||0));win.set(25+v*73,hasTxt?'Aplicando subtítulos al video…':'Preparando video…')};
  ff.on('progress',onProg);win.set(25,hasTxt?'Aplicando subtítulos al video…':'Preparando video…');
  const args=['-i','in.mp4'];L.pages.forEach((p,i)=>args.push('-i','p'+i+'.png'));
  args.push('-filter_complex',gr,'-map','[v]','-map','0:a?','-c:v','libx264','-preset','ultrafast','-crf','24','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-y','out.mp4');
  const code=await ff.exec(args,Math.max(180000,(o.meta.d||30)*20000));chk();
  if(code!==0)throw new BErr('ffmpeg','El motor de video devolvió un error: '+(LOG.slice(-2).join(' ')||'código '+code));
  const out=await ff.readFile('out.mp4');
  if(!out||!out.length)throw new BErr('ffmpeg','El video resultante quedó vacío.');
  win.set(100,'Listo');
  const stem=String(o.name||file.name||'video').replace(/\.[^.]+$/,'');
  return{file:new File([out],stem+'.mp4',{type:'video/mp4'})}}
 catch(e){
  if(!cancelled&&!(e&&e.code==='cancelled')){try{FF&&FF.terminate()}catch{}FF=null}
  const why=(cancelled||(e&&e.code==='cancelled'))?'Cancelaste el proceso.':((e&&e.message)||'Error desconocido.');
  return{choice:await win.fail(why+(nosub?' Puedes continuar con el video original (sin encuadre 9:16).':' Puedes continuar con el video original (sin subtítulos grabados).'),nosub)}}
 finally{
  try{if(ff&&FF){ff.off('log',onLog);if(onProg)ff.off('progress',onProg);const names=['in.mp4','out.mp4'];for(let i=0;i<MAXP;i++)names.push('p'+i+'.png');for(const f of names){try{await ff.deleteFile(f)}catch{}}}}catch{}
  win.close();BUSY=false}}

g.PYBurn={run,get busy(){return BUSY}};
})(window);
