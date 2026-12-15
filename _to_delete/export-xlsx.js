/* PublicaYa · generador de Excel (.xlsx) sin librerías: funciona sin internet y pesa unos pocos KB.
   Uso: PYXlsx.build([{name,ts,net,acc,estado,views,ret}]) -> Uint8Array con el archivo .xlsx */
(function(){
const enc=new TextEncoder();
const CT=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CT[(c^b[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
const u16=v=>[v&255,v>>8&255],u32=v=>[v&255,v>>8&255,v>>16&255,v>>>24&255];
/* ZIP sin compresión (método "store"), suficiente para un .xlsx */
function zip(files){const out=[],cd=[];let off=0;
 for(const[name,data]of files){const nb=enc.encode(name),c=crc(data);
  const lh=new Uint8Array([0x50,0x4b,3,4,...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(c),...u32(data.length),...u32(data.length),...u16(nb.length),...u16(0),...nb]);
  out.push(lh,data);
  cd.push(new Uint8Array([0x50,0x4b,1,2,...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0x21),...u32(c),...u32(data.length),...u32(data.length),...u16(nb.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(off),...nb]));
  off+=lh.length+data.length}
 const cds=cd.reduce((s,x)=>s+x.length,0);
 const end=new Uint8Array([0x50,0x4b,5,6,...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(cds),...u32(off),...u16(0)]);
 const all=[...out,...cd,end],res=new Uint8Array(all.reduce((s,x)=>s+x.length,0));let p=0;for(const x of all){res.set(x,p);p+=x.length}return res}
const esc=s=>String(s==null?'':s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

/* ---------- estilos ---------- */
const X=[];
const xf=(num,font,fill,border,h)=>{X.push(`<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center"${h==='center'?'':' indent="1"'}/></xf>`);return X.length-1};
const ST={};
ST.def=xf(0,0,0,0,'left');
ST.hL=xf(0,1,2,1,'left');ST.hR=xf(0,1,2,1,'right');ST.hC=xf(0,1,2,1,'center');
[['w',7],['z',3]].forEach(([k,fill])=>{ST['t'+k]=xf(0,0,fill,1,'left');ST['d'+k]=xf(165,0,fill,1,'left');ST['h'+k]=xf(166,0,fill,1,'left');ST['n'+k]=xf(3,0,fill,1,'right');ST['p'+k]=xf(9,0,fill,1,'right')});
ST.pub=xf(0,2,4,1,'center');ST.del=xf(0,3,5,1,'center');
ST.tT=xf(0,4,6,2,'left');ST.tN=xf(3,4,6,2,'right');ST.tP=xf(9,4,6,2,'right');ST.tC=xf(167,4,6,2,'center');
const bd=(l,t)=>`<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="${t}"><color rgb="${t==='medium'?'FF1E3A8A':'FFCBD5E1'}"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>`;
const font=(b,c)=>`<font>${b?'<b/>':''}<sz val="11"/><color rgb="FF${c}"/><name val="Calibri"/><family val="2"/></font>`;
const solid=c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
const stylesXml=()=>`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="hh:mm"/><numFmt numFmtId="167" formatCode="0&quot; publicados&quot;"/></numFmts>
<fonts count="5">${font(0,'1E293B')}${font(1,'FFFFFF')}${font(1,'166534')}${font(1,'991B1B')}${font(1,'1E3A8A')}</fonts>
<fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid('1E3A8A')}${solid('F8FAFC')}${solid('DCFCE7')}${solid('FEE2E2')}${solid('DBEAFE')}${solid('FFFFFF')}</fills>
<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>${bd(0,'thin')}${bd(0,'medium')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${X.length}">${X.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/* ---------- hoja ---------- */
const COLS=['A','B','C','D','E','F','G','H'];
const HEAD=[['Archivo / Contenido','hL'],['Fecha','hL'],['Hora','hL'],['Red Social','hL'],['Cuenta','hL'],['Estado','hC'],['Vistas','hR'],['Retención (%)','hR']];
const serial=ts=>ts/864e5-new Date(ts).getTimezoneOffset()/1440+25569;
const cs=(r,s,v)=>`<c r="${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
const cn=(r,s,v)=>`<c r="${r}" s="${s}"><v>${v}</v></c>`;
const cb=(r,s)=>`<c r="${r}" s="${s}"/>`;
const cf=(r,s,f,v)=>`<c r="${r}" s="${s}"><f>${esc(f)}</f><v>${v}</v></c>`;
function sheetXml(rows){
 const n=rows.length,last=n+1,tot=n+2,pubs=rows.filter(r=>r.estado==='Publicado');
 const sumV=pubs.reduce((s,r)=>s+(+r.views||0),0),avgR=pubs.length?pubs.reduce((s,r)=>s+(+r.ret||0),0)/pubs.length/100:0;
 const disp=rows.map(r=>{const d=new Date(r.ts);return[r.name,'00/00/0000','00:00',r.net,r.acc,r.estado,Number(r.views||0).toLocaleString('es'),Math.round(r.ret)+'%']});
 const wd=COLS.map((_,c)=>{const m=Math.max(String(HEAD[c][0]).length,...disp.map(x=>String(x[c]).length));return c===1?14:c===2?10:Math.min(c===0?55:40,Math.max(c===0?26:c===5?15:c>=6?14:12,Math.ceil(m*1.1)+4))});
 wd[0]=Math.max(wd[0],Math.min(55,('RESUMEN / TOTALES · '+n+' registros').length+5));
 wd[7]=Math.max(wd[7],16);
 let x=`<row r="1" ht="30" customHeight="1">${HEAD.map(([t,s],c)=>cs(COLS[c]+1,ST[s],t)).join('')}</row>`;
 rows.forEach((r,i)=>{const R=i+2,k=i%2?'z':'w',sv=serial(Math.floor(r.ts/6e4)*6e4),dv=Math.floor(sv),tv=(sv-dv).toFixed(6);
  x+=`<row r="${R}" ht="22" customHeight="1">${cs('A'+R,ST['t'+k],r.name)}${cn('B'+R,ST['d'+k],dv)}${cn('C'+R,ST['h'+k],tv)}${cs('D'+R,ST['t'+k],r.net)}${cs('E'+R,ST['t'+k],r.acc)}${cs('F'+R,r.estado==='Publicado'?ST.pub:ST.del,r.estado)}${cn('G'+R,ST['n'+k],+r.views||0)}${cn('H'+R,ST['p'+k],((+r.ret||0)/100).toFixed(4))}</row>`});
 const T=tot;
 x+=`<row r="${T}" ht="28" customHeight="1">${cs('A'+T,ST.tT,'RESUMEN / TOTALES · '+n+' registros')}${['B','C','D','E'].map(c=>cb(c+T,ST.tT)).join('')}${cf('F'+T,ST.tC,`COUNTIF(F2:F${last},"Publicado")`,pubs.length)}${cf('G'+T,ST.tN,`SUMIF(F2:F${last},"Publicado",G2:G${last})`,sumV)}${cf('H'+T,ST.tP,`IFERROR(AVERAGEIF(F2:F${last},"Publicado",H2:H${last}),0)`,avgR.toFixed(6))}</row>`;
 return`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><tabColor rgb="FF1E3A8A"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:H${T}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="22"/><cols>${wd.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${x}</sheetData><autoFilter ref="A1:H${last}"/><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`}

function build(rows){
 const NS='http://schemas.openxmlformats.org/',F=[
 ['[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
 ['_rels/.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${NS}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
 ['xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Historial" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
 ['xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${NS}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
 ['xl/styles.xml',stylesXml()],
 ['xl/worksheets/sheet1.xml',sheetXml(rows)]];
 return zip(F.map(([n,s])=>[n,enc.encode(s)]))}
window.PYXlsx={build};
})();
