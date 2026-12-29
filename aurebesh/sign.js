/* Read a sign: translate Aurebesh from a photo. Everything runs on the device; the photo is never uploaded.
   How it works: you draw a box around a letter (or a whole word). The box is turned into black and white shapes,
   and each shape is compared with every glyph drawn from the app's own font, including tilted versions.
   Uses $, esc, modal, closeModal, go, toast, GLYPH_BY_R, LETTERS, NUMS, WORDS and PHRASES from index.html. */
(function(){
'use strict';
const N=24;            /* shapes are compared on an N x N grid */
const H=96;            /* a box is scaled to this height before reading */
const MIN_SCORE=0.55;  /* below this the match is shown as "?" */
const SIGN_WORDS=('DEPOT STATION DOCKING HANGAR LANDING CONTROL IMPERIAL EMPIRE REPUBLIC SECTOR LEVEL WARNING DANGER CAUTION KEEP CLEAR AUTHORIZED '+
  'PERSONNEL ONLY ENTER ENTRANCE RESTRICTED AREA HIGH VOLTAGE ENERGY REACTOR ENGINE CANTINA MARKET REPAIR STORAGE SUPPLY SECURITY DETENTION '+
  'BLOCK MEDICAL COMMAND CENTER TERMINAL PLATFORM GATE TRANSPORT SHUTTLE FIGHTER TROOPER DROIDS WATER COOLANT OXYGEN PRESSURE EMERGENCY ESCAPE POD '+
  'SIENAR KUAT CORELLIA CORUSCANT TATOOINE KESSEL LOTHAL MANDALORE JAKKU BATUU NO YES ON OFF UP DOWN LEFT RIGHT IN OUT AND OF TO FOR').split(' ');
const DICT=[...new Set(WORDS.concat(SIGN_WORDS,PHRASES.join(' ').split(/[^A-Z]+/)).filter(w=>w.length>1))];

let img=null;                  /* the photo, on its own canvas */
let view={s:1,x:0,y:0};        /* photo to screen: screen = photo * s + (x, y) */
let marks=[];                  /* {box, alts:[{r,score}], r} for a letter, {space:true} for a gap */
let drag=null,pinch=null;
const ptrs=new Map();
const cv=()=>$('signCv');

/* ---------- matching ---------- */
let templates=null;
function makeCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
/* Cut a black and white mask down to its ink and squash it onto the N x N grid, softened a little. */
function normalize(mask,w,h,b){
  const bw=b.x1-b.x0+1,bh=b.y1-b.y0+1,g=new Float32Array(N*N),K=3;
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    let t=0;
    for(let q=0;q<K;q++)for(let p=0;p<K;p++){
      const x=b.x0+Math.min(bw-1,Math.floor((i+(p+.5)/K)*bw/N)),y=b.y0+Math.min(bh-1,Math.floor((j+(q+.5)/K)*bh/N));
      t+=mask[y*w+x];
    }
    g[j*N+i]=t/(K*K);
  }
  const o=new Float32Array(N*N);let mean=0;
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    let t=0,c=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const x=i+dx,y=j+dy;if(x<0||y<0||x>=N||y>=N)continue;
      const k=(dx?1:2)*(dy?1:2);t+=g[y*N+x]*k;c+=k;
    }
    mean+=o[j*N+i]=t/c;
  }
  mean/=N*N;let len=0;
  for(let i=0;i<o.length;i++){o[i]-=mean;len+=o[i]*o[i];}
  len=Math.sqrt(len)||1;for(let i=0;i<o.length;i++)o[i]/=len;
  return {v:o,asp:Math.log(bw/bh)};
}
function bounds(mask,w,h){
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  return x1<0?null:{x0,y0,x1,y1};
}
function buildTemplates(){
  if(templates)return;
  const out=[],S=200,c=makeCanvas(S,S),x=c.getContext('2d',{willReadFrequently:true});
  LETTERS.concat(NUMS.filter(n=>/[0-9]/.test(n[0]))).forEach(([r])=>{
    [0,9].forEach(bold=>[-.2,0,.2].forEach(sy=>[-.2,0,.2].forEach(sx=>{
      x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,S,S);
      x.setTransform(1,sy,sx,1,S/2,S/2);
      x.font="90px AurC";x.textAlign='center';x.textBaseline='middle';x.lineWidth=bold;x.lineJoin='miter';
      x.fillText(r,0,0);if(bold)x.strokeText(r,0,0);
      const d=x.getImageData(0,0,S,S).data,m=new Uint8Array(S*S);
      for(let i=0;i<m.length;i++)m[i]=d[i*4+3]>127?1:0;
      const b=bounds(m,S,S);if(b)out.push(Object.assign(normalize(m,S,S,b),{r}));
    })));
  });
  templates=out;
}
/* Every glyph with its best score, best first. Digits are rarer on signs, so they need a slightly better match. */
function match(shape){
  const best={};
  for(const t of templates){
    let s=0;for(let i=0;i<N*N;i++)s+=t.v[i]*shape.v[i];
    s-=.22*Math.abs(t.asp-shape.asp);if(/[0-9]/.test(t.r))s-=.05;
    if(best[t.r]===undefined||s>best[t.r])best[t.r]=s;
  }
  return Object.keys(best).map(r=>({r,score:best[r]})).sort((a,b)=>b.score-a.score);
}

/* ---------- photo to shapes ---------- */
function grayPatch(box){
  const k=H/box.h,w=Math.max(8,Math.round(box.w*k)),c=makeCanvas(w,H),x=c.getContext('2d',{willReadFrequently:true});
  x.imageSmoothingQuality='high';x.drawImage(img,box.x,box.y,box.w,box.h,0,0,w,H);
  const d=x.getImageData(0,0,w,H).data;let g=new Float32Array(w*H);
  for(let i=0;i<g.length;i++)g[i]=.3*d[i*4]+.59*d[i*4+1]+.11*d[i*4+2];
  /* blur out screen lines and grain */
  for(let pass=0;pass<2;pass++){
    const o=new Float32Array(g.length);
    for(let y=0;y<H;y++)for(let u=0;u<w;u++){let t=0,n=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=u+dx,Y=y+dy;if(X>=0&&Y>=0&&X<w&&Y<H){t+=g[Y*w+X];n++;}}o[y*w+u]=t/n;}
    g=o;
  }
  /* take out a steady light-to-dark slope across the box */
  let mx=(w-1)/2,my=(H-1)/2,sxg=0,syg=0;
  for(let y=0;y<H;y++)for(let u=0;u<w;u++){sxg+=(u-mx)*g[y*w+u];syg+=(y-my)*g[y*w+u];}
  const a=sxg/(H*w*(w*w-1)/12),b=syg/(w*H*(H*H-1)/12);
  for(let y=0;y<H;y++)for(let u=0;u<w;u++)g[y*w+u]-=a*(u-mx)+b*(y-my);
  return {g,w,h:H};
}
function otsu(g){
  let lo=Infinity,hi=-Infinity;for(const v of g){if(v<lo)lo=v;if(v>hi)hi=v;}
  const hist=new Float64Array(64),k=63/((hi-lo)||1);for(const v of g)hist[Math.floor((v-lo)*k)]++;
  let sum=0;for(let i=0;i<64;i++)sum+=i*hist[i];
  let wB=0,sB=0,best=-1,cut=32;
  for(let i=0;i<64;i++){wB+=hist[i];if(!wB)continue;const wF=g.length-wB;if(!wF)break;sB+=i*hist[i];const d=sB/wB-(sum-sB)/wF,v=wB*wF*d*d;if(v>best){best=v;cut=i;}}
  return lo+(cut+1)/k;
}
/* Connected blobs of ink. Specks go, and so do bits of neighbors that touch the edge of the box. */
function blobs(m,w,h){
  const lab=new Int32Array(w*h),out=[],stack=[];
  for(let i=0;i<m.length;i++){
    if(!m[i]||lab[i])continue;
    const b={id:out.length+1,n:0,x0:w,y0:h,x1:0,y1:0};stack.push(i);lab[i]=b.id;
    while(stack.length){
      const p=stack.pop(),x=p%w,y=(p-x)/w;b.n++;
      if(x<b.x0)b.x0=x;if(x>b.x1)b.x1=x;if(y<b.y0)b.y0=y;if(y>b.y1)b.y1=y;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=w||Y>=h)continue;const q=Y*w+X;if(m[q]&&!lab[q]){lab[q]=b.id;stack.push(q);}}
    }
    out.push(b);
  }
  const big=out.filter(b=>b.n>=h*h*.006);
  const inside=big.filter(b=>b.x0>0&&b.y0>0&&b.x1<w-1&&b.y1<h-1);
  const area=l=>l.reduce((t,b)=>t+b.n,0);
  return {lab,list:(area(inside)>=area(big)*.3?inside:big).sort((a,b)=>(a.x0+a.x1)-(b.x0+b.x1))};
}
function readShape(bl,lab,w,h){
  const ids=new Set(bl.map(b=>b.id)),m=new Uint8Array(w*h);
  const b={x0:w,y0:h,x1:0,y1:0};
  bl.forEach(q=>{b.x0=Math.min(b.x0,q.x0);b.y0=Math.min(b.y0,q.y0);b.x1=Math.max(b.x1,q.x1);b.y1=Math.max(b.y1,q.y1);});
  for(let y=b.y0;y<=b.y1;y++)for(let x=b.x0;x<=b.x1;x++)if(ids.has(lab[y*w+x]))m[y*w+x]=1;
  return {alts:match(normalize(m,w,h,b)),b};
}
/* Fill thin gaps, such as a wall seam running through a letter: grow the ink by n, then shrink it back. */
function close(m,w,h,n){
  for(const want of [1,0])for(let k=0;k<n;k++){
    const o=m.slice();
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x;if(m[i]===want)continue;
      if((x>0&&m[i-1]===want)||(x<w-1&&m[i+1]===want)||(y>0&&m[i-w]===want)||(y<h-1&&m[i+w]===want))o[i]=want;
    }
    m=o;
  }
  return m;
}
/* Read one box. Tries light-on-dark and dark-on-light and keeps whichever looks more like Aurebesh.
   A wide box is treated as a word and split into letters. */
function readBox(box){
  buildTemplates();
  const {g,w,h}=grayPatch(box),cut=otsu(g),k=box.h/h,word=box.w>box.h*1.5;
  let best=null;
  [[1,0],[-1,0],[1,3],[-1,3]].forEach(([sign,heal])=>{
    let m=new Uint8Array(w*h);for(let i=0;i<m.length;i++)m[i]=(g[i]-cut)*sign>0?1:0;
    if(heal)m=close(m,w,h,heal);
    const {lab,list}=blobs(m,w,h);if(!list.length)return;
    let parts,score;
    if(!word||list.length>40){const r=readShape(list,lab,w,h);parts=[r];score=r.alts[0].score;}
    else{
      /* pick the split into letters with the best total match; a letter can be made of up to 3 blobs */
      const n=list.length,tot=[0],from=[null];
      for(let e=1;e<=n;e++){
        tot[e]=-Infinity;
        for(let s=Math.max(0,e-3);s<e;s++){
          const r=readShape(list.slice(s,e),lab,w,h);
          if(r.b.x1-r.b.x0>h*1.6)continue;
          const v=tot[s]+(r.alts[0].score-.4)*(e-s);
          if(v>tot[e]){tot[e]=v;from[e]={s,r};}
        }
        if(!from[e]){const r=readShape(list.slice(e-1,e),lab,w,h);tot[e]=tot[e-1]-.4;from[e]={s:e-1,r};}
      }
      parts=[];for(let e=n;e>0;e=from[e].s)parts.unshift(from[e].r);
      const tall=Math.max(...parts.map(p=>p.b.y1-p.b.y0));
      parts=parts.filter(p=>p.b.y1-p.b.y0>tall*.45);
      score=parts.reduce((t,p)=>t+p.alts[0].score,0)/parts.length;
    }
    if(!best||score>best.score)best={score,parts};
  });
  if(!best)return [];
  return best.parts.map(p=>({
    alts:p.alts,r:p.alts[0].score>=MIN_SCORE?p.alts[0].r:'?',
    box:word?{x:box.x+p.b.x0*k,y:box.y+p.b.y0*k,w:(p.b.x1-p.b.x0+1)*k,h:(p.b.y1-p.b.y0+1)*k}:box
  }));
}

/* ---------- word guesses ---------- */
function words(){const out=[[]];marks.forEach(m=>m.space?out.push([]):out[out.length-1].push(m));return out.filter(w=>w.length);}
/* Known words that fit the letters, using each letter's runner-up matches too.
   Allows a letter missing at the start and up to 2 missing in all. off = letters missing at the start. */
function guesses(w){
  if(w.length<2||w.filter(m=>m.r!=='?').length*2<w.length)return [];
  const now=w.map(m=>m.r).join(''),out=[];
  DICT.forEach(d=>{
    const gap=d.length-w.length;if(d===now||gap<0||gap>(w.length>2?2:0))return;
    let best=null;
    for(let off=0;off<=Math.min(1,gap);off++){
      let miss=0,t=gap*.15+off*.1;
      w.forEach((m,i)=>{
        const want=d[i+off];if(m.r===want)return;
        const a=m.fixed||!m.alts?null:m.alts.slice(0,6).find(q=>q.r===want);
        if(m.r==='?'&&!a){t+=.3;miss+=.5;}else if(a){t+=.1+(m.alts[0].score-a.score);miss+=.5;}else{t+=1;miss+=2;}
      });
      if(miss<=w.length/2&&(!best||t<best.t))best={d,off,t};
    }
    if(best)out.push(best);
  });
  return out.sort((a,b)=>a.t-b.t).slice(0,3);
}

/* ---------- drawing ---------- */
function draw(){
  const c=cv();if(!c||!img)return;const x=c.getContext('2d'),q=c.width/c.clientWidth;
  x.setTransform(1,0,0,1,0,0);x.fillStyle='#060a17';x.fillRect(0,0,c.width,c.height);
  x.setTransform(q*view.s,0,0,q*view.s,q*view.x,q*view.y);x.drawImage(img,0,0);
  x.setTransform(q,0,0,q,0,0);x.lineWidth=2;x.font='800 14px system-ui,sans-serif';
  marks.forEach(m=>{if(m.space||!m.box)return;const b=m.box,X=b.x*view.s+view.x,Y=b.y*view.s+view.y;
    x.strokeStyle=m.r==='?'?'#ff5d73':'#3ddc97';x.strokeRect(X,Y,b.w*view.s,b.h*view.s);
    x.fillStyle=x.strokeStyle;x.fillRect(X,Y-18,18,18);x.fillStyle='#06120c';x.fillText(m.r,X+4,Y-4);});
  if(drag){x.strokeStyle='#ffb547';x.setLineDash([6,4]);x.strokeRect(Math.min(drag.x0,drag.x1),Math.min(drag.y0,drag.y1),Math.abs(drag.x1-drag.x0),Math.abs(drag.y1-drag.y0));x.setLineDash([]);}
}
function fit(){
  const c=cv(),q=Math.min(2,window.devicePixelRatio||1);c.width=c.clientWidth*q;c.height=c.clientHeight*q;
  if(!img)return;view.s=Math.min(c.clientWidth/img.width,c.clientHeight/img.height);
  view.x=(c.clientWidth-img.width*view.s)/2;view.y=(c.clientHeight-img.height*view.s)/2;draw();
}
function zoom(k,cx,cy){
  const c=cv();if(cx===undefined){cx=c.clientWidth/2;cy=c.clientHeight/2;}
  const s=Math.max(.05,Math.min(12,view.s*k));k=s/view.s;view.x=cx-(cx-view.x)*k;view.y=cy-(cy-view.y)*k;view.s=s;draw();
}
function renderOut(){
  const ws=words(),o=$('signOut');$('signTools').classList.toggle('hidden',!img);
  if(!img){o.innerHTML='';return;}
  if(!marks.length){o.innerHTML='<div class="sub" style="text-align:center">Pinch to zoom in, then drag a box around one letter or a whole word. Go left to right. For a tilted or blurry sign, one letter at a time works best.</div>';return;}
  const html=marks.map((m,i)=>m.space?'<span class="sgap"></span>':`<button class="chip schip${m.r==='?'?' unk':''}" data-i="${i}"><span class="g can">${m.r==='?'?'':esc(m.r)}</span>${esc(m.r)}</button>`).join('');
  const sug=ws.map((w,i)=>guesses(w).map(q=>`<button class="chip sguess" data-w="${i}" data-d="${q.d}" data-off="${q.off}">${q.d}</button>`).join('')).join('');
  o.innerHTML=`<div class="stext">${esc(ws.map(w=>w.map(m=>m.r).join('')).join(' '))}</div><div class="chips">${html}</div>
    <div class="sub" style="margin-top:8px">Wrong letter? Tap it to fix it.</div>${sug?`<div class="sub" style="margin:12px 0 6px">Could it be one of these? This is a guess.</div><div class="chips">${sug}</div>`:''}`;
  o.querySelectorAll('.schip').forEach(b=>b.onclick=()=>fix(+b.dataset.i));
  o.querySelectorAll('.sguess').forEach(b=>b.onclick=()=>{
    const w=ws[+b.dataset.w],d=b.dataset.d,off=+b.dataset.off,add=t=>[...t].map(r=>({r,fixed:true}));
    w.forEach((m,i)=>{m.r=d[i+off];m.fixed=true;});
    marks.splice(marks.indexOf(w[w.length-1])+1,0,...add(d.slice(off+w.length)));
    marks.splice(marks.indexOf(w[0]),0,...add(d.slice(0,off)));update();
  });
}
function update(){draw();renderOut();}
function fix(i){
  const m=marks[i],top=(m.alts||[]).slice(0,4).map(a=>a.r),all=LETTERS.concat(NUMS).map(n=>n[0]);
  const cell=r=>`<button class="cell" data-r="${esc(r)}"><div class="g can">${esc(r)}</div><div class="r">${esc(r)}</div></button>`;
  const h=m.r==='?'?null:GLYPH_BY_R[m.r];
  modal(`<div style="max-height:75vh;overflow:auto"><b>${m.r==='?'?'Which letter is it?':'Read as '+esc(m.r)}</b>${h?`<div class="sub" style="margin:4px 0 10px">${esc(h.hint)}</div>`:'<div style="height:10px"></div>'}
    ${top.length?`<div class="sub">Closest matches</div><div class="grid" style="margin:6px 0 12px">${top.map(cell).join('')}</div>`:''}
    <div class="sub">All letters</div><div class="grid" style="margin-top:6px">${all.map(cell).join('')}</div></div>
    <div class="row" style="margin-top:12px"><button class="big-btn alt" style="font-size:16px;padding:12px" id="fixDel">Remove</button><button class="big-btn alt" style="font-size:16px;padding:12px" onclick="closeModal()">Close</button></div>`);
  $('modal').querySelectorAll('.cell').forEach(b=>b.onclick=()=>{m.r=b.dataset.r;m.fixed=true;closeModal();update();});
  $('fixDel').onclick=()=>{marks.splice(i,1);closeModal();update();};
}

/* ---------- touch and mouse ---------- */
function pos(e){const r=cv().getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function down(e){
  if(!img)return;e.preventDefault();try{cv().setPointerCapture(e.pointerId);}catch(_){}
  ptrs.set(e.pointerId,pos(e));
  if(ptrs.size===1){const p=pos(e);drag={x0:p.x,y0:p.y,x1:p.x,y1:p.y};}
  else{drag=null;const [a,b]=[...ptrs.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y)||1,x:(a.x+b.x)/2,y:(a.y+b.y)/2};draw();}
}
function move(e){
  if(!ptrs.has(e.pointerId))return;const p=pos(e);ptrs.set(e.pointerId,p);
  if(pinch&&ptrs.size>1){
    const [a,b]=[...ptrs.values()],d=Math.hypot(a.x-b.x,a.y-b.y)||1,x=(a.x+b.x)/2,y=(a.y+b.y)/2;
    view.x+=x-pinch.x;view.y+=y-pinch.y;const k=d/pinch.d;pinch={d,x,y};zoom(k,x,y);
  }else if(drag){drag.x1=p.x;drag.y1=p.y;draw();}
}
function up(e){
  if(!ptrs.delete(e.pointerId))return;
  if(!ptrs.size)pinch=null;
  const d=drag;drag=null;if(!d||e.type==='pointercancel'){draw();return;}
  let x0=(Math.min(d.x0,d.x1)-view.x)/view.s,y0=(Math.min(d.y0,d.y1)-view.y)/view.s,x1=(Math.max(d.x0,d.x1)-view.x)/view.s,y1=(Math.max(d.y0,d.y1)-view.y)/view.s;
  const small=Math.abs(d.x1-d.x0)<14||Math.abs(d.y1-d.y0)<14;
  x0=Math.max(0,x0);y0=Math.max(0,y0);x1=Math.min(img.width,x1);y1=Math.min(img.height,y1);
  if(small||x1-x0<6||y1-y0<6){draw();return;}
  const got=readBox({x:x0,y:y0,w:x1-x0,h:y1-y0});
  if(!got.length)toast('Nothing to read in that box. Try a tighter box.');
  marks=marks.concat(got);update();
}
function loadPhoto(file){
  if(!file)return;const url=URL.createObjectURL(file),im=new Image();
  im.onload=()=>{
    const k=Math.min(1,2400/Math.max(im.naturalWidth,im.naturalHeight));
    img=makeCanvas(Math.round(im.naturalWidth*k),Math.round(im.naturalHeight*k));
    const x=img.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(im,0,0,img.width,img.height);
    URL.revokeObjectURL(url);marks=[];$('signCv').classList.remove('hidden');$('signPick').textContent='Choose another photo';fit();renderOut();
  };
  im.onerror=()=>{URL.revokeObjectURL(url);toast('That photo would not open. Try a JPEG or PNG.');};
  im.src=url;
}
window.showSign=function(){
  go('sign');if(img)fit();renderOut();
  document.fonts.load('90px AurC').catch(()=>{});
};
const c=cv();
c.addEventListener('pointerdown',down);c.addEventListener('pointermove',move);c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
c.addEventListener('wheel',e=>{e.preventDefault();const p=pos(e);zoom(e.deltaY<0?1.15:1/1.15,p.x,p.y);},{passive:false});
$('signPick').onclick=()=>$('signFile').click();
$('signFile').onchange=e=>{loadPhoto(e.target.files[0]);e.target.value='';};
$('signIn').onclick=()=>zoom(1.5);$('signOutBtn').onclick=()=>zoom(1/1.5);
$('signSpace').onclick=()=>{if(marks.length&&!marks[marks.length-1].space){marks.push({space:true});update();toast('Space added. Box the next word.');}};
$('signUndo').onclick=()=>{marks.pop();update();};
$('signClear').onclick=()=>{marks=[];update();};
window.addEventListener('resize',()=>{if(img&&!$('sign').classList.contains('hidden'))fit();});
})();
