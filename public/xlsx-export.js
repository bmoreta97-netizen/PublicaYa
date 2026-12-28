/* PublicaYa · Exportación del historial a Excel (.xlsx) real.
   Sin dependencias y sin conexión: arma el libro OOXML a mano y lo empaqueta en un ZIP.
   Estilos: encabezado azul oscuro, filas alternadas con bordes finos, badges de Estado y fila de totales. */
(function(g){'use strict';
const HEAD=['Archivo / Contenido','Fecha','Hora','Red Social','Cuenta','Estado','Vistas','Me gustas','Retención (%)','Tipo de cuenta'];
const BADGE={ok:['DCFCE7','166534'],prog:['DBEAFE','1E40AF'],pend:['FEF3C7','92400E'],err:['FEE2E2','991B1B'],sim:['E2E8F0','475569']};
const xe=s=>String(s==null?'':s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const CL=i=>String.fromCharCode(65+i);

/* ---- ZIP sin compresión (STORE) + CRC32 ---- */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
function zip(files){const enc=new TextEncoder(),out=[],cd=[],u16=v=>[v&255,v>>8&255],u32=v=>[v&255,v>>8&255,v>>16&255,v>>>24&255];let off=0;
 for(const [name,data] of files){const nb=enc.encode(name),d=typeof data==='string'?enc.encode(data):data,c=crc32(d);
  const lh=Uint8Array.from([0x50,0x4B,3,4,...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(c),...u32(d.length),...u32(d.length),...u16(nb.length),...u16(0)]);
  out.push(lh,nb,d);
  cd.push(Uint8Array.from([0x50,0x4B,1,2,...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(c),...u32(d.length),...u32(d.length),...u16(nb.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(off)]),nb);
  off+=lh.length+nb.length+d.length}
 let n=0;cd.forEach(x=>n+=x.length);
 const end=Uint8Array.from([0x50,0x4B,5,6,0,0,0,0,...u16(files.length),...u16(files.length),...u32(n),...u32(off),0,0]);
 const all=[...out,...cd,end];let len=0;all.forEach(x=>len+=x.length);const res=new Uint8Array(len);let p=0;all.forEach(x=>{res.set(x,p);p+=x.length});return res}

/* ---- Registro de estilos (fuentes, rellenos, bordes y combinaciones) ---- */
function Styles(){const fonts=[],fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>'],borders=['<border><left/><right/><top/><bottom/><diagonal/></border>'],xfs=['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
 const idx=(a,x)=>{let i=a.indexOf(x);if(i<0){a.push(x);i=a.length-1}return i};
 const font=o=>idx(fonts,`<font>${o.b?'<b/>':''}${o.i?'<i/>':''}<sz val="${o.sz||11}"/><color rgb="FF${o.c||'1F2937'}"/><name val="Calibri"/><family val="2"/></font>`);
 font({});
 const fill=c=>c?idx(fills,`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`):0;
 const border=(c,top)=>c?idx(borders,`<border><left style="thin"><color rgb="FF${c}"/></left><right style="thin"><color rgb="FF${c}"/></right><top style="${top?'medium':'thin'}"><color rgb="FF${top||c}"/></top><bottom style="thin"><color rgb="FF${c}"/></bottom><diagonal/></border>`):0;
 const xf=o=>{const f=font(o.font||{}),fl=fill(o.fill),b=border(o.border,o.top),n=o.fmt||0,
  s=`<xf numFmtId="${n}" fontId="${f}" fillId="${fl}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${o.h||'left'}" vertical="center"${o.indent?` indent="${o.indent}"`:''}${o.wrap?' wrapText="1"':''}/></xf>`;return idx(xfs,s)};
 const xml=()=>`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/></numFmts><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
 return{xf,xml}}

/* ---- Utilidades de datos ---- */
function parseFecha(txt){const m=String(txt||'').match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[,\sT]+(\d{1,2}):(\d{2}))?/);if(!m)return{f:String(txt||''),h:''};
 let y=+m[3];if(y<100)y+=2000;const f=Math.floor((Date.UTC(y,+m[2]-1,+m[1])-Date.UTC(1899,11,30))/864e5);return{f,h:m[4]!=null?(+m[4]*60+ +m[5])/1440:''}}
function estadoDe(n){const s=String(n.estado||n.status||n.st||(n.err||n.error?'error':'publicado')).toLowerCase();
 if(/simul/.test(s))return['Simulado','sim'];if(/elimin|remov|delet/.test(s))return['Eliminado','err'];if(/err|fall|fail/.test(s))return['Error','err'];if(/prog|sched|agend/.test(s))return['Programado','prog'];if(/pend|proces|cola|queue/.test(s))return['Pendiente','pend'];return['Publicado','ok']}

/* ---- Construcción del libro ---- */
function build(rows){const meta=rows.meta||{},ST=Styles(),sst=[],sid=new Map(),S=t=>{t=String(t==null?'':t);if(!sid.has(t)){sid.set(t,sst.length);sst.push(t)}return sid.get(t)};
 const NAVY='1E3A8A',LINE='E2E8F0',ZEBRA='F8FAFC',TOT='DBEAFE';
 const sHead=ST.xf({font:{b:1,c:'FFFFFF',sz:11},fill:NAVY,border:NAVY,h:'left',indent:1}),sHeadR=ST.xf({font:{b:1,c:'FFFFFF'},fill:NAVY,border:NAVY,h:'right',indent:1});
 const base=z=>({fill:z?ZEBRA:'FFFFFF',border:LINE});
 const sT=z=>ST.xf({...base(z),h:'left',indent:1,wrap:1}),sD=z=>ST.xf({...base(z),h:'left',indent:1,fmt:164}),sH=z=>ST.xf({...base(z),h:'left',indent:1,fmt:165}),sN=z=>ST.xf({...base(z),h:'right',indent:1,fmt:3}),sP=z=>ST.xf({...base(z),h:'right',indent:1,fmt:9});
 const sB=k=>ST.xf({font:{b:1,c:BADGE[k][1]},fill:BADGE[k][0],border:LINE,h:'left',indent:1});
 const tot={font:{b:1,c:NAVY},fill:TOT,border:LINE,top:NAVY},sTotT=ST.xf({...tot,h:'left',indent:1}),sTotN=ST.xf({...tot,h:'right',indent:1,fmt:3}),sTotP=ST.xf({...tot,h:'right',indent:1,fmt:9}),sNote=ST.xf({font:{i:1,c:'64748B',sz:10},h:'left',indent:1});
 const simS={font:{i:1,b:1,c:'475569'},fill:'F1F5F9',border:LINE},sSimT=ST.xf({...simS,h:'left',indent:1}),sSimN=ST.xf({...simS,h:'right',indent:1,fmt:3});
 const n=rows.length,last=n+1,tr=last+1;
 /* Celdas de métricas: número si la red lo entregó; «N/D» si es una cuenta REAL sin dato (no se inventa nada); vacío en las de prueba sin dato. */
 const isN=v=>v!==null&&v!==undefined&&v!==''&&isFinite(+v),mc=(c,r,v,x,z)=>isN(v)?cell(c,r,+v,sN(z),'n'):x.real?cell(c,r,'N/D',sN(z),'s'):cell(c,r,'',sN(z),'e'),
  validRet=x=>x.real&&isN(x.vistas)&&isN(x.ret),
  retCell=(r,x,z)=>(validRet(x)||(!x.real&&isN(x.ret)))?cell(8,r,(+x.ret)/100,sP(z),'n'):x.real?cell(8,r,'N/D',sP(z),'s'):cell(8,r,'',sP(z),'e');
 const len=[HEAD,...rows.map(x=>[x.c,'00/00/0000','00:00',x.red,x.cuenta,'Programado',(+x.vistas||0).toLocaleString('es'),(+x.likes||0).toLocaleString('es'),'100%','Prueba (simulada)'])],W=HEAD.map((h,i)=>{const m=Math.max(...len.map(r=>String(r[i]).length));return Math.min(i===0?60:34,Math.max(i===0?24:10,Math.ceil(m*1.15)+5))});
 W[1]=Math.max(W[1],20);W[2]=Math.max(W[2],12);W[4]=Math.max(W[4],26);W[5]=Math.max(W[5],30);
 const cell=(c,r,v,s,t)=>t==='s'?`<c r="${CL(c)}${r}" s="${s}" t="s"><v>${S(v)}</v></c>`:t==='n'?`<c r="${CL(c)}${r}" s="${s}"><v>${v}</v></c>`:t==='f'?`<c r="${CL(c)}${r}" s="${s}"${typeof v[1]==='string'?' t="str"':''}><f>${v[0]}</f><v>${typeof v[1]==='string'?xe(v[1]):v[1]}</v></c>`:`<c r="${CL(c)}${r}" s="${s}"/>`;
 let sheet=`<row r="1" ht="30" customHeight="1">${HEAD.map((h,i)=>cell(i,1,h,i>5&&i<9?sHeadR:sHead,'s')).join('')}</row>`;
 rows.forEach((x,i)=>{const r=i+2,z=i%2===1,[et,ek]=estadoDe(x),ln=Math.max(1,...[[0,x.c],[3,x.red],[4,x.cuenta]].map(([k,t])=>Math.ceil(String(t==null?'':t).length*1.1/Math.max(1,W[k]-3)))),ht=ln>1?15*ln+9:22;
  sheet+=`<row r="${r}" ht="${ht}" customHeight="1">${cell(0,r,x.c,sT(z),'s')}${typeof x.f==='number'?cell(1,r,x.f,sD(z),'n'):cell(1,r,x.f,sT(z),'s')}${x.h===''?cell(2,r,'',sH(z),'e'):cell(2,r,x.h,sH(z),'n')}${cell(3,r,x.red,sT(z),'s')}${cell(4,r,x.cuenta,sT(z),'s')}${cell(5,r,et,sB(ek),'s')}${mc(6,r,x.vistas,x,z)}${mc(7,r,x.likes,x,z)}${retCell(r,x,z)}${cell(9,r,x.real?'Real':'Prueba (simulada)',sT(z),'s')}</row>`});
 /* Totales: SOLO cuentas reales con estado Publicado y dato disponible. Las de prueba/simuladas van en su propia fila y no cuentan como publicaciones reales. */
 const okRows=rows.filter(x=>x.real&&estadoDe(x)[1]==='ok'),ok=okRows.length,simRows=rows.filter(x=>!x.real),sim=simRows.length,
  views=okRows.reduce((a,x)=>a+(isN(x.vistas)?+x.vistas:0),0),likes=okRows.reduce((a,x)=>a+(isN(x.likes)?+x.likes:0),0),
  rv=okRows.filter(validRet),avg=rv.length?rv.reduce((a,x)=>a+(+x.ret),0)/rv.length/100:'N/D',
  simViews=simRows.reduce((a,x)=>a+(isN(x.vistas)?+x.vistas:0),0),simLikes=simRows.reduce((a,x)=>a+(isN(x.likes)?+x.likes:0),0);
 const uniq=k=>new Set(rows.map(k)).size,uq=(a,k)=>new Set(a.map(k)).size,realRows=rows.filter(x=>x.real);
 sheet+=`<row r="${tr}" ht="28" customHeight="1">${cell(0,tr,'RESUMEN / TOTALES',sTotT,'s')}${cell(1,tr,uq(rows,x=>String(x.c||'').trim().toLowerCase())+' archivos únicos',sTotT,'s')}${cell(2,tr,n+' envíos',sTotT,'s')}${cell(3,tr,uniq(x=>x.red)+' redes',sTotT,'s')}${cell(4,tr,uq(realRows,x=>x.red+'|'+x.cuenta)+' cuentas reales'+(sim?' · '+uq(simRows,x=>x.red+'|'+x.cuenta)+' de prueba':''),sTotT,'s')}${cell(5,tr,ok+' de '+n+' publicados'+(sim?' · '+sim+' simulados':''),sTotT,'s')}${n?cell(6,tr,[`SUMIFS(G2:G${last},F2:F${last},&quot;Publicado&quot;,J2:J${last},&quot;Real&quot;)`,views],sTotN,'f'):cell(6,tr,0,sTotN,'n')}${n?cell(7,tr,[`SUMIFS(H2:H${last},F2:F${last},&quot;Publicado&quot;,J2:J${last},&quot;Real&quot;)`,likes],sTotN,'f'):cell(7,tr,0,sTotN,'n')}${n?cell(8,tr,[`IFERROR(AVERAGEIFS(I2:I${last},F2:F${last},&quot;Publicado&quot;,J2:J${last},&quot;Real&quot;),&quot;N/D&quot;)`,avg],sTotP,'f'):cell(8,tr,0,sTotP,'n')}${cell(9,tr,'Solo cuentas reales',sTotT,'s')}</row>`;
 let nr=tr+1;
 if(sim){sheet+=`<row r="${nr}" ht="24" customHeight="1">${cell(0,nr,'PRUEBA / SIMULADAS (aparte: no cuentan en los totales reales)',sSimT,'s')}${cell(1,nr,uq(simRows,x=>String(x.c||'').trim().toLowerCase())+' archivos',sSimT,'s')}${cell(2,nr,sim+' envíos',sSimT,'s')}${cell(3,nr,'',sSimT,'e')}${cell(4,nr,'',sSimT,'e')}${cell(5,nr,sim+' simulados',sSimT,'s')}${n?cell(6,nr,[`SUMIFS(G2:G${last},J2:J${last},&quot;Prueba (simulada)&quot;)`,simViews],sSimN,'f'):cell(6,nr,0,sSimN,'n')}${n?cell(7,nr,[`SUMIFS(H2:H${last},J2:J${last},&quot;Prueba (simulada)&quot;)`,simLikes],sSimN,'f'):cell(7,nr,0,sSimN,'n')}${cell(8,nr,'',sSimT,'e')}${cell(9,nr,'Cifras de prueba, no reales',sSimT,'s')}</row>`;nr++}
 sheet+=`<row r="${nr}" ht="20" customHeight="1">${cell(0,nr,'Vistas, Me gustas y Retención (%): los totales usan solo cuentas REALES con estado Publicado y dato disponible. N/D = la red no entregó la cifra (hoy TikTok y X no la dan). Nada se inventa ni se estima.',sNote,'s')}</row>`;nr++;
 sheet+=`<row r="${nr}" ht="20" customHeight="1">${cell(0,nr,'Exportación: '+n+' envíos de '+(meta.entries!=null?meta.entries:'?')+' publicaciones del historial · '+(meta.filtro||'sin filtro por fecha ni sesión (historial completo)')+(meta.skipped?' · '+meta.skipped+' publicaciones sin redes no generan filas':'')+'.',sNote,'s')}</row>`;
 const sheetXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:J${nr}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${W.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheet}</sheetData>${n?`<autoFilter ref="A1:J${last}"/>`:''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
 const NS='http://schemas.openxmlformats.org/',R=NS+'officeDocument/2006/relationships',HDR='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const now=new Date().toISOString().replace(/\.\d+Z$/,'Z');
 return zip([
  ['[Content_Types].xml',`${HDR}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`],
  ['_rels/.rels',`${HDR}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${NS}package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${R}/extended-properties" Target="docProps/app.xml"/></Relationships>`],
  ['docProps/core.xml',`${HDR}<cp:coreProperties xmlns:cp="${NS}package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Historial PublicaYa</dc:title><dc:creator>PublicaYa</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`],
  ['docProps/app.xml',`${HDR}<Properties xmlns="${R}/extended-properties"><Application>PublicaYa</Application></Properties>`],
  ['xl/workbook.xml',`${HDR}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets><sheet name="Historial" sheetId="1" r:id="rId1"/></sheets>${n?`<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Historial!$A$1:$J$${last}</definedName></definedNames>`:''}</workbook>`],
  ['xl/_rels/workbook.xml.rels',`${HDR}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
  ['xl/styles.xml',ST.xml()],
  ['xl/worksheets/sheet1.xml',sheetXml],
  ['xl/sharedStrings.xml',`${HDR}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.length}" uniqueCount="${sst.length}">${sst.map(t=>`<si><t xml:space="preserve">${xe(t)}</t></si>`).join('')}</sst>`]])}

/* ---- Entrega del archivo (app Android con Capacitor o navegador) ---- */
const b64=u8=>{let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)};
async function save(name,bytes){const C=g.Capacitor,P=C&&C.Plugins;
 if(C&&C.isNativePlatform&&C.isNativePlatform()){
  if(!(P&&P.Filesystem&&P.Share))throw new Error('plugins-nativos');
  const r=await P.Filesystem.writeFile({path:name,data:b64(bytes),directory:'CACHE'});
  await P.Share.share({title:'Historial de PublicaYa',text:'Historial exportado desde PublicaYa',url:r.uri,dialogTitle:'Guardar o abrir con…'});return}
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}

/* ---- Punto de entrada: lo llama el botón "Exportar Excel" del Historial ---- */
/* ¿Cuenta real o de prueba? Real = YouTube/TikTok con ID de video devuelto por la API, o X compartido; el resto (Instagram, Facebook…) y handles como @mi_cuenta son simulaciones. */
const SIMH=/^@?(mi[_ ]?cuenta|cuenta[_ ]?(demo|prueba|test)|demo|prueba|test|ejemplo)\b/i;
const esReal=n=>{if(SIMH.test(String(n.h||'').trim()))return false;if(n.pid==='youtube'||n.pid==='tiktok'||n.pid==='instagram'||n.pid==='facebook')return !!n.vid;if(n.pid==='x')return !!n.shared;return false};
function collect(hist,plName){const rows=[];let skipped=0;
 hist.forEach(e=>{const d=parseFecha(e.date),nets=e.nets||[];if(!nets.length)skipped++;
  nets.forEach(n=>{const real=esReal(n);let est=n.removed?'Eliminado':(n.estado||n.status||n.st);if(!est&&!(n.err||n.error)&&!real)est='simulado';
   /* X no entrega cifras: nunca se muestran las guardadas (eran 0 o inventadas) */
   const vi=n.pid==='x'?null:(typeof nViews==='function'?nViews(n):n.views),li=n.pid==='x'?null:(typeof nLikes==='function'?nLikes(n):n.likes);
   rows.push({c:e.name,f:d.f,h:d.h,red:plName(n.pid),cuenta:n.h,estado:est,err:n.err||n.error,vistas:vi,likes:li,ret:n.pid==='x'?null:n.ret,real})})});
 rows.meta={entries:hist.length,skipped,filtro:'sin filtro por fecha ni sesión (historial completo)'};return rows}
g.PYXlsx={build,save,collect,parseFecha};
g.exportXlsx=async function(){
 const rows=collect(social.history(),pid=>PL(pid).name);
 if(!rows.length)return toast('Aún no hay publicaciones en el historial para exportar.','err');
 const d=new Date(),name='PublicaYa_historial_'+d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')+'.xlsx';
 try{await save(name,build(rows));toast('✓ Excel listo: '+name,'ok')}
 catch(err){console.error('Exportar Excel:',err);toast(err&&err.message==='plugins-nativos'?'Falta actualizar la app para guardar archivos. Mostrando CSV.':'No se pudo crear el Excel. Mostrando CSV.','err');exportCsvLegacy()}};
})(window);
