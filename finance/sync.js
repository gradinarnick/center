// Синхронизация общего учёта и сканер чека (используют S, ui, render из index.html)
let BE=null,USER=null,unsub=[],READY=false,INVITES=[];
const metaOf=()=>{const f=S.fin;return{set:{cur:f.set.cur,sd:f.set.sd},groups:f.groups,accounts:f.accounts,cats:f.cats,budgets:f.budgets,rec:f.rec,bm:f.bm}};
const J=o=>JSON.stringify(o,o&&typeof o==='object'&&!Array.isArray(o)?Object.keys(o).sort():undefined);
function stable(v){if(Array.isArray(v))return'['+v.map(stable).join()+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>k+':'+stable(v[k])).join()+'}';return JSON.stringify(v)}
let SEEN=null,SEENM=null;
function snapLocal(){SEEN=new Map(S.fin.tx.map(t=>[t.id,stable(t)]));SEENM=stable(metaOf())}
// Отмечает автора и время, копит несинхронизированное
function track(){if(!SEEN)return;const now=Date.now(),ids=new Set();S.dirty=S.dirty||{};
  for(const t of S.fin.tx){ids.add(t.id);const prev=SEEN.get(t.id);if(prev===stable(t))continue;
    if(prev===undefined){t.created=now;t.by=USER?.email||'';t.byName=USER?.name||''}else{t.edited=now;t.editedBy=USER?.name||''}S.dirty[t.id]=1}
  for(const id of SEEN.keys())if(!ids.has(id))S.dirty[id]=0;
  if(stable(metaOf())!==SEENM)S.dirtyMeta=1;snapLocal()}
function fail(e){console.error(e);toast(e?.code==='permission-denied'?'Нет доступа к общему учёту':'Не удалось синхронизировать')}
function flush(){if(!BE||!USER||!S.book||!READY)return;
  for(const[id,v]of Object.entries(S.dirty||{})){const t=v&&S.fin.tx.find(x=>x.id===id);
    if(t&&!t.by){t.by=USER.email;t.byName=USER.name}
    (t?BE.setTx(S.book,JSON.parse(JSON.stringify(t))):BE.delTx(S.book,id)).catch(fail);delete S.dirty[id]}
  if(S.dirtyMeta){BE.updateBook(S.book,{meta:JSON.stringify(metaOf()),updated:Date.now()}).catch(fail);S.dirtyMeta=0}
  snapLocal();persist()}
let BOOK=null;
function stopBook(){unsub.forEach(u=>u&&u());unsub=[];READY=false;BOOK=null}
function watch(){stopBook();if(!S.book||!USER)return;
  let gotB=false,gotT=false;const ready=()=>{if(gotB&&gotT&&!READY){READY=true;flush()}};
  unsub.push(BE.watchBook(S.book,b=>{BOOK=b;if(b.meta&&!S.dirtyMeta){const m=JSON.parse(b.meta);Object.assign(S.fin,m,{set:{...S.fin.set,...m.set}})}gotB=true;snapLocal();persist();ready();redraw()},fail));
  unsub.push(BE.watchTx(S.book,list=>{const map=new Map(list.map(t=>[t.id,t]));
    for(const[id,v]of Object.entries(S.dirty||{})){const l=S.fin.tx.find(t=>t.id===id);if(v&&l)map.set(id,l);else map.delete(id)}
    S.fin.tx=[...map.values()];gotT=true;snapLocal();persist();ready();processRecurring();redraw()},fail))}
function redraw(){render();if(sheetFn===shareHTML)refreshSheet()}
window.startSync=b=>{BE=b;if(!BE)return;snapLocal();BE.onUser(async u=>{let done;authDone=new Promise(r=>done=r);USER=u;stopBook();INVITES=[];if(u){
      try{const L=await BE.findBooks(u.email);if(S.book&&!L.some(x=>x.id===S.book))S.book=null;INVITES=L.filter(x=>x.id!==S.book)}catch(e){fail(e)}
      if(S.book)watch();else if(INVITES.length&&!S.fin.tx.length)joinBook(INVITES[0].id)}done();redraw()})};
let authDone=null,INVMAIL='';
// одно поле и одна кнопка: вход и общий учёт создаются по пути
async function addPerson(){const el=$('#invMail'),m=(el?el.value:INVMAIL).trim().toLowerCase();if(!/^\S+@\S+\.\S+$/.test(m))return toast('Введи почту');INVMAIL=m;
  if(!USER){await BE.signIn();for(let i=0;i<50&&!USER;i++)await new Promise(r=>setTimeout(r,100))}
  if(!USER)return;await authDone;
  if(m===USER.email)return toast('Это твоя почта, впиши почту другого человека');
  const mine=INVITES.find(b=>b.owner===USER.email);let members,owner=USER.email,id;
  if(!S.book&&mine){members=mine.members;joinBook(mine.id)}
  if(!S.book){await createBook();members=[USER.email]}
  else if(!members){for(let i=0;i<50&&!BOOK;i++)await new Promise(r=>setTimeout(r,100));if(!BOOK)throw new Error('book not loaded');members=BOOK.members;owner=BOOK.owner}
  id=S.book;
  if(owner!==USER.email)return toast('Добавлять людей может только владелец учёта');
  if(!members.includes(m))await BE.updateBook(id,{members:[...members,m]});
  INVMAIL='';toast('Добавлено: '+m);refreshSheet()}

function joinBook(id){if(S.fin.tx.length){try{localStorage.setItem(LS+'.before-join',JSON.stringify(S))}catch(e){}}
  S.book=id;S.fin.tx=[];S.fin.rec=[];S.dirty={};S.dirtyMeta=0;snapLocal();persist();INVITES=[];watch();toast('Подключено к общему учёту')}
async function createBook(){const id=uid()+uid();track();
  await BE.createBook(id,{owner:USER.email,members:[USER.email],names:{[USER.email]:USER.name},meta:JSON.stringify(metaOf()),updated:Date.now()});
  S.book=id;S.dirtyMeta=0;S.dirty={};for(const t of S.fin.tx){t.by=t.by||USER.email;t.byName=t.byName||USER.name;t.created=t.created||Date.now();S.dirty[t.id]=1}snapLocal();persist();watch()}

// ---------- экран «Общий доступ» ----------
function shareHTML(){let h=head('Общий доступ');
  if(!BE)return h+`<p class="pad mut">Облако ещё не подключено. Пока записи хранятся только на этом устройстве.</p>`;
  const form=`<div class=fld><label>Почта Google того, кого добавить</label><input id=invMail type=email autocomplete=off placeholder="name@gmail.com" value="${esc(INVMAIL)}"></div><div class=btns><button class="btn pri" data-a=invite>Добавить</button></div>`;
  const hint=`<p class="mut xs pad">Этот человек ставит приложение, открывает «Общий доступ» и входит под этой почтой.</p>`;
  if(!USER)return h+form+hint+`<p class="mut xs pad">В первый раз откроется вход в Google.</p><div class=btns><button class=btn data-a=gIn>Меня пригласили: войти</button></div>`;
  h+=`<div class="card pad"><b>${esc(USER.name)}</b><div class="mut sm">${esc(USER.email)}</div></div>`;
  for(const b of INVITES)h+=`<div class="card pad"><div class=sm>Тебя пригласил(а) ${esc(b.owner)}</div><div class=btns><button class="btn pri" data-a=join data-v="${b.id}">Подключиться к общему учёту</button></div>${S.fin.tx.length?'<p class="mut xs">Твои прежние записи сохранятся отдельной копией на этом устройстве.</p>':''}</div>`;
  if(!S.book)h+=form+hint;
  else if(BOOK){const own=BOOK.owner===USER.email;
    h+=`<div class=sech>Участники</div><div class=card>${BOOK.members.map(m=>`<div class=srow>${icon('people')}<span class=ell>${esc(BOOK.names?.[m]||m)}${m===BOOK.owner?' <span class="mut xs">владелец</span>':''}</span><span class=sp></span>${own&&m!==USER.email?`<button class="ib dng" data-a=kick data-v="${esc(m)}" aria-label="Убрать">${icon('trash')}</button>`:''}</div>`).join('')}</div>`;
    if(own)h+=form+hint}
  else h+=`<p class="pad mut">Загружаю…</p>`;
  return h+`<div class=btns><button class=btn data-a=gOut>Выйти</button></div>`}

// ---------- Gemini: свой ключ или встроенный через Firebase ----------
const KEY='center.fin.gemini';
const gkey=()=>{try{return localStorage.getItem(KEY)||''}catch(e){return''}};
const aiReady=()=>!!(gkey()||(window.FIN_AI_LOGIC&&BE&&USER));
async function askAI(parts,schema,heavy){
  const k=gkey();if(!k)return BE.ai(parts,schema);let last;
  const L=heavy?[['gemini-3.8-flash'],['gemini-3.6-flash'],['gemini-3.5-flash-lite']]:[['gemini-3.6-flash','minimal'],['gemini-3.5-flash-lite','minimal'],['gemini-3.8-flash','low'],['gemini-3.5-flash-lite']];
  for(const[model,think]of L){try{
    const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':k},signal:AbortSignal.timeout?.(heavy?45000:20000),
      body:JSON.stringify({contents:[{parts:parts.map(p=>typeof p==='string'?{text:p}:p)}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema,...(think?{thinkingConfig:{thinkingLevel:think}}:{})}})});
    if(!r.ok)throw Object.assign(new Error('Gemini '+r.status),{status:r.status});
    const j=await r.json();return JSON.parse(j.candidates[0].content.parts.map(p=>p.thought?'':p.text||'').join(''))}catch(e){last=e;if([401,403,429].includes(e.status))break}}
  throw last}
const aiError=e=>[400,401,403].includes(e?.status)?'Ключ Gemini не принят. Проверь его в «Ещё → Помощник Gemini».':e?.status===429?'Лимит Gemini на сейчас исчерпан, попробуй позже.':!gkey()?'Встроенный Gemini ещё не включён. Нажми «Ключ Gemini» и вставь свой ключ.':'Gemini не ответил. Проверь интернет и попробуй ещё раз.';
const needAI=()=>{toast('Сначала вставь ключ Gemini');openSheet(keyHTML)};
function keyHTML(){return head('Помощник Gemini')+`<div class="card pad"><p class=sm>${gkey()?'Свой ключ добавлен и хранится только на этом телефоне.':BE&&USER?'Помощник уже работает через вход Google. Свой ключ не обязателен.':'Добавь свой ключ или войди через Google в «Общем доступе».'}</p></div>
  <div class=fld><label>Свой ключ Gemini API (из Google AI Studio)</label><input id=gk type=password autocomplete=off placeholder="${gkey()?'Ключ сохранён, вставь новый для замены':'Вставь ключ'}"></div>
  <div class=btns><button class="btn pri" data-a=keySave>Сохранить</button>${gkey()?'<button class="btn dng" data-a=keyDel>Удалить ключ</button>':''}</div>`}

// ---------- черновик: пишешь или говоришь, записи разносятся сами ----------
const VSCHEMA={type:'object',properties:{records:{type:'array',items:{type:'object',properties:{type:{type:'string',enum:['exp','inc','tr']},sum:{type:'number'},account:{type:'string'},to:{type:'string'},cat:{type:'string'},sub:{type:'string'},note:{type:'string'},date:{type:'string'}},required:['type','sum','account','to','cat','sub','note','date']}},heard:{type:'string'}},required:['records','heard']};
async function toWav(blob){const C=window.AudioContext||window.webkitAudioContext,ctx=new C();let buf;
  try{buf=await ctx.decodeAudioData(await blob.arrayBuffer())}finally{ctx.close()}
  const rate=16000,off=new OfflineAudioContext(1,Math.max(1,Math.ceil(buf.duration*rate)),rate),src=off.createBufferSource();src.buffer=buf;src.connect(off.destination);src.start();
  const pcm=(await off.startRendering()).getChannelData(0),v=new DataView(new ArrayBuffer(44+pcm.length*2)),w=(o,t)=>[...t].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
  w(0,'RIFF');v.setUint32(4,36+pcm.length*2,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,pcm.length*2,true);
  pcm.forEach((x,i)=>v.setInt16(44+i*2,Math.max(-1,Math.min(1,x))*32767,true));
  return await new Promise(ok=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.readAsDataURL(new Blob([v],{type:'audio/wav'}))})}
async function parseRecords(said,audio){
  const f=S.fin,list=type=>f.cats[type].map(c=>c.name+(c.subs.length?' ('+c.subs.map(s=>s.name).join(', ')+')':'')).join('; ');
    const def=accById(f.set.lastAcc)||f.accounts.find(a=>!a.hidden);
    const r=await askAI([`Ты ведёшь домашнюю бухгалтерию. Сейчас ${dt(new Date())} (${WDF[new Date().getDay()]}), валюта ${f.set.cur}. Разбери фразу на записи: exp расход, inc доход, tr перевод между счетами. Счета: ${f.accounts.filter(a=>!a.hidden).map(a=>a.name).join('; ')}. Если счёт не назван, бери "${def?.name}". Для tr укажи to (куда), иначе пусто. Категории расходов: ${list('exp')}. Категории доходов: ${list('inc')}. cat и sub строго из списков (sub пустая, если не подходит; для tr обе пустые). note — коротко что это. date в формате YYYY-MM-DDTHH:MM. Ничего не выдумывай: без суммы запись не создавай. В heard напиши дословно, что сказано или написано. ${audio?'Фраза в аудиозаписи (говорят по-русски, возможны румынские названия).':'Фраза: «'+said+'»'}`,...(audio?[{inlineData:{mimeType:'audio/wav',data:audio}}]:[])],VSCHEMA);
    return{done:addRecords(r.records,said||r.heard,def),heard:String(r.heard||'').trim()}}
function addRecords(records,said,def){const f=S.fin,norm=s=>String(s||'').trim().toLowerCase(),acc=n=>f.accounts.find(a=>norm(a.name)===norm(n)),done=[];
    for(const x of records||[]){const sum=Math.round((+x.sum||0)*100)/100;if(!(sum>0))continue;const type=['exp','inc','tr'].includes(x.type)?x.type:'exp';
      const from=acc(x.account)||def;if(!from)continue;let c=null,to=null;
      if(type==='tr'){to=acc(x.to);if(!to||to.id===from.id)continue}else c=f.cats[type].find(c=>norm(c.name)===norm(x.cat))||f.cats[type].find(c=>c.name==='Другое')||f.cats[type][0];
      const id=uid();f.tx.push({id,type,date:/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(x.date)?x.date.slice(0,16):dt(new Date()),acc:from.id,to:to?.id||null,cat:c?.id||null,sub:c?.subs.find(s=>norm(s.name)===norm(x.sub))?.id||null,amt:sum,note:String(x.note||'').trim(),desc:String(said||'').trim()});done.push(id)}
    return done}

const DKEY='center.fin.draft';
let DR={text:'',queue:[],ids:[]},REC=null,DBUSY=false,DERR='',DSTART=false;
try{DR=Object.assign(DR,JSON.parse(localStorage.getItem(DKEY)||'{}'))}catch(e){}
if(DR.queue.length){DR.text=[...DR.queue,DR.text].filter(Boolean).join('\n');DR.queue=[]}
const dsave=()=>{try{localStorage.setItem(DKEY,JSON.stringify(DR))}catch(e){}};
const dstatus=()=>DBUSY?'Разбираю…':DERR||('Напиши и нажми Enter: строка сама уйдёт в записи.');
function dlist(){const L=DR.ids.map(id=>S.fin.tx.find(t=>t.id===id)).filter(Boolean);
  return L.length?`<div class=dhead><span>Разнесено</span><button class=dclear data-a=dClear>Скрыть</button></div>${txGroups(L)}`:''}
function draftView(){return`<div class=draft>
  <div class=dbox><textarea id=draft placeholder="Пиши как удобно:&#10;хлеб 20&#10;заправка 500 картой&#10;зарплата 12000">${esc(DR.text)}</textarea>
  <div class=dbar><button class=dbtn data-a=aiTap aria-label="Говорить">${icon('mic')}</button><button class=dbtn data-a=scan aria-label="Фото чека">${icon('camera')}</button><span class=sp></span><button class=dgo data-a=dGo ${DBUSY?'disabled':''}>${icon('spark')}Разнести</button></div></div>
  <p id=dstat class="dstat ${DERR?'err':''}">${esc(dstatus())}</p>
  ${gkey()?'':`<button class=dkey data-a=aiKey>${icon('spark')}<span><b>Подключить Gemini</b><br>Вставь свой ключ, чтобы записи разносились сами</span></button>`}
  <div id=dlist>${dlist()}</div></div>`}
// пока человек печатает, поле не пересоздаётся
function drawDraft(){const t=$('#draft');if(!t)return false;if(t.value!==DR.text)t.value=DR.text;
  const st=$('#dstat');st.textContent=dstatus();st.classList.toggle('err',!!DERR);$('#dlist').innerHTML=dlist();
  $('[data-a=dGo]').disabled=DBUSY;return true}
const dshow=()=>{if(ui.fin.tab==='draft'&&!drawDraft())render()};
async function pump(){if(DBUSY)return;DBUSY=true;
  while(DR.queue.length){const said=DR.queue[0];DERR='';dshow();
    try{const r=await parseRecords(said,null);DR.queue.shift();
      if(r.done.length){DR.ids=[...r.done,...DR.ids].slice(0,30);save();render();toast('Добавлено: '+r.done.length)}else{DR.text=[said,DR.text].filter(Boolean).join('\n');DERR='Не нашёл суммы. Напиши, что и за сколько.'}}
    catch(e){console.error(e);DR.text=[...DR.queue,DR.text].filter(Boolean).join('\n');DR.queue=[];DERR=aiError(e)}
    dsave()}
  DBUSY=false;dshow()}
function dSend(all){const t=$('#draft');if(t)DR.text=t.value;const cut=all?DR.text.length:DR.text.lastIndexOf('\n')+1,part=DR.text.slice(0,cut).trim();
  if(!part){dsave();return}if(!aiReady()){dsave();return needAI()}
  DR.queue.push(part);DR.text=DR.text.slice(cut);dsave();dshow();pump()}
document.addEventListener('input',e=>{if(e.target.id!=='draft')return;DR.text=e.target.value;DERR='';dsave();
  if(e.inputType==='insertLineBreak'||e.inputType==='insertParagraph')dSend(false)});
// разговор с помощником: отвечает, переспрашивает, записывает и считает
const CSCHEMA={type:'object',properties:{heard:{type:'string'},reply:{type:'string'},records:VSCHEMA.properties.records,remove:{type:'array',items:{type:'string'}},actions:{type:'array',items:{type:'object',properties:{do:{type:'string',enum:['open','account_add','account_rename','account_balance','account_hide','category_add','category_rename','budget_set','currency','export_csv','receipt']},screen:{type:'string',enum:['records','calendar','weeks','months','totals','stats','budget','draft','accounts','account','more']},name:{type:'string'},newName:{type:'string'},kind:{type:'string',enum:['exp','inc','cash','card','save']},amount:{type:'number'},month:{type:'integer'},year:{type:'integer'}},required:['do']}}},required:['heard','reply','records','remove','actions']};
function doActions(list){const f=S.fin,n=s=>String(s||'').trim().toLowerCase(),acc=x=>f.accounts.find(a=>n(a.name)===n(x)),cat=(x,k)=>[...(k==='inc'?[]:f.cats.exp),...(k==='exp'?[]:f.cats.inc)].find(c=>n(c.name)===n(x));
  const keep=()=>JSON.stringify([f.accounts,f.cats,f.budgets,f.set.cur]),before=keep();let go=false,receipt=false;const failed=[];
  for(const a of list||[]){let ok=true;const num=typeof a.amount==='number'&&isFinite(a.amount)?Math.round(a.amount*100)/100:null;
    if(a.do==='open'){const u=ui.fin,sub={records:'daily',calendar:'cal',weeks:'week',months:'month',totals:'sum'}[a.screen];
      if(a.screen==='account'&&!acc(a.name))ok=false;else{go=true;Object.assign(u,{acc:null,scat:null});
        if(a.month>=1&&a.month<=12){u.m=a.month-1;u.per='M'}if(a.year>2000)u.y=a.year;
        if(sub)Object.assign(u,{tab:'tx',sub});else if(a.screen==='stats'||a.screen==='budget')Object.assign(u,{tab:'stats',ssub:a.screen});
        else if(a.screen==='account')Object.assign(u,{tab:'acc',acc:acc(a.name).id});else u.tab={draft:'draft',accounts:'acc',more:'more'}[a.screen]||u.tab}}
    else if(a.do==='account_add'){if(!a.name||acc(a.name))ok=false;else f.accounts.push({id:uid(),name:a.name.trim(),group:{cash:'cash',save:'save',card:'debit'}[a.kind]||'debit',init:num||0,inTotal:true,hidden:false,desc:''})}
    else if(a.do==='account_rename'){const x=acc(a.name);if(x&&a.newName)x.name=a.newName.trim();else ok=false}
    else if(a.do==='account_balance'){const x=acc(a.name);if(x&&num!==null)x.init=Math.round(((+x.init||0)+num-(balances()[x.id]||0))*100)/100;else ok=false}
    else if(a.do==='account_hide'){const x=acc(a.name);if(x)x.hidden=true;else ok=false}
    else if(a.do==='category_add'){const k=a.kind==='inc'?'inc':'exp';if(a.name&&!cat(a.name,k))f.cats[k].push({id:uid(),name:a.name.trim(),emoji:'tag',subs:[]});else ok=false}
    else if(a.do==='category_rename'){const c=cat(a.name,a.kind);if(c&&a.newName)c.name=a.newName.trim();else ok=false}
    else if(a.do==='budget_set'){const c=cat(a.name,'exp');if(c&&num>0)f.budgets[c.id]=num;else if(c&&num===0)delete f.budgets[c.id];else ok=false}
    else if(a.do==='currency'){if(a.name)f.set.cur=a.name.trim().slice(0,6);else ok=false}
    else if(a.do==='export_csv')ACT.csvAll();
    else if(a.do==='receipt')receipt=true;
    if(!ok)failed.push(a.name||a.screen||a.do)}
  return{snap:keep()!==before?before:null,go,receipt,failed}}
let CH={msgs:[],busy:false,rec:false,live:null,text:'',mute:false};
try{CH.mute=localStorage.getItem('center.fin.mute')==='1'}catch(e){}
const bubble=m=>{const L=(m.ids||[]).map(id=>S.fin.tx.find(t=>t.id===id)).filter(Boolean);
  return`<div class="msg ${m.me?'me':''} ${m.err?'err':''}">${esc(m.t)}</div>${m.receipt?'<button class="btn pri" data-a=scan>Сфотографировать чек</button>':''}${L.length||m.removed?.length||m.snap?`<div class=madd>${L.map(t=>txRow(t)).join('')}<button class=dclear data-a=aiUndo data-v="${CH.msgs.indexOf(m)}">${m.removed?.length||m.snap?'Вернуть как было':'Отменить запись'}</button></div>`:''}`};
function aiHTML(){return head('Помощник',`<button class=ib data-a=aiMute aria-label="Голос ответа">${CH.mute?'🔇':'🔊'}</button>`)+
  `<div class=chat>${CH.msgs.length?CH.msgs.map(bubble).join(''):'<div class=msg>Привет! Говори или пиши как обычно. Например: «купил хлеб за двадцать» или «сколько я потратил в этом месяце?»</div>'}
  ${CH.rec&&CH.live!==null?`<div class="msg me" id=live>${esc(CH.live||'…')}</div>`:''}${CH.rec?'<p class=chst>Слушаю…</p>':CH.busy?'<p class=chst>Думаю…</p>':''}</div>
  <div class=cbar><input id=chin autocomplete=off enterkeyhint=send placeholder="Напиши сообщение" value="${esc(CH.text)}"><button class=dbtn data-a=aiSend aria-label="Отправить">➤</button><button class="dbtn mic2 ${CH.rec?'on':''}" data-a=aiTap aria-label="Говорить">${icon('mic')}</button></div>`}
const aiShow=()=>{if(sheetFn!==aiHTML)return;const had=document.activeElement?.id==='chin';refreshSheet();const i=$('#chin');if(!i)return;if(had)i.focus();i.scrollIntoView({block:'end'})};
function speak(t){if(CH.mute||!window.speechSynthesis)return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.lang='ru-RU';speechSynthesis.speak(u)}
function chatContext(){const f=S.fin,B=balances(),list=type=>f.cats[type].map(c=>c.name+(c.subs.length?' ('+c.subs.map(s=>s.name).join(', ')+')':'')).join('; ');
  const name=t=>t.type==='tr'?'перевод→'+accName(t.to):(catById(t.type,t.cat)?.name||'');
  const sums={};for(const t of f.tx)if(t.type!=='tr'){const k=t.date.slice(0,7)+' '+(t.type==='inc'?'доход':'расход')+' '+name(t);sums[k]=(sums[k]||0)+t.amt}
  return`Счета и остатки: ${f.accounts.filter(a=>!a.hidden).map(a=>a.name+' = '+(B[a.id]||0).toFixed(2)).join('; ')}.
Категории расходов: ${list('exp')}. Категории доходов: ${list('inc')}.
Суммы по месяцам и категориям:\n${Object.entries(sums).sort().reverse().slice(0,150).map(([k,v])=>k+' '+v.toFixed(2)).join('\n')||'пусто'}
Последние записи (id|дата|тип|сумма|счёт|категория|заметка):\n${[...f.tx].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,60).map(t=>[t.id,t.date,t.type,t.amt,accName(t.acc),name(t),t.note||''].join('|')).join('\n')||'пусто'}`}
async function chatSend(text,audio){
  if(CH.busy)return;CH.busy=true;
  const hist=CH.msgs.filter(m=>!m.err).slice(-12).map(m=>(m.me?'Пользователь: ':'Ты: ')+m.t).join('\n');
  const mine={me:true,t:text||'🎤 …'};CH.msgs.push(mine);aiShow();
  try{const f=S.fin,def=accById(f.set.lastAcc)||f.accounts.find(a=>!a.hidden);
    const r=await askAI([`Ты доброжелательный помощник в приложении домашних финансов. Разговаривай по-русски, просто и коротко, как живой человек (1–3 предложения, без разметки). Сейчас ${dt(new Date())} (${WDF[new Date().getDay()]}), валюта ${f.set.cur}.
Ты умеешь: записывать расходы, доходы и переводы (records), управлять приложением (actions), отвечать на вопросы о деньгах по данным ниже, удалять записи, которые пользователь прямо просит удалить (их id в remove). Изменить запись = удалить и создать заново.
Правила: человек говорит свободно, с оговорками и ошибками распознавания; пойми смысл. Если не хватает суммы или непонятно, что он хочет, не угадывай, а переспроси в reply. Числа и остатки бери только из данных. Если счёт не назван, бери "${def?.name}". cat и sub строго из списков (для tr пустые). date в формате YYYY-MM-DDTHH:MM. actions: open открывает экран (screen; month и year, если назван период; account с name — конкретный счёт); account_add (name, kind cash/card/save, amount — начальный остаток); account_rename (name,newName); account_balance — человек говорит, сколько сейчас на счёте (name, amount), не создавай для этого доход; account_hide; category_add (name, kind exp/inc); category_rename; budget_set (name — категория расходов, amount, 0 убирает); currency (name); export_csv; receipt — сфотографировать чек. Удалять счета и категории ты не можешь: скажи, что это делается вручную. records, remove и actions пустые, если человек просто спрашивает или разговаривает. В reply скажи, что именно записал или удалил.
${chatContext()}
Разговор до этого:\n${hist||'нет'}
${audio?'Новое сообщение пользователя в аудиозаписи. В heard напиши его дословно.':'Новое сообщение пользователя: «'+text+'». В heard повтори его.'}`,...(audio?[{inlineData:{mimeType:'audio/wav',data:audio}}]:[])],CSCHEMA);
    if(audio)mine.t=String(r.heard||'').trim()||'🎤 (не расслышал)';
    const gone=(r.remove||[]).filter(id=>f.tx.some(t=>t.id===id));
    const removed=f.tx.filter(t=>gone.includes(t.id));f.tx=f.tx.filter(t=>!gone.includes(t.id));
    const act=doActions(r.actions);
    const ids=addRecords(r.records,mine.t,def);
    const reply=String(r.reply||'').trim()||(ids.length?'Записал.':'Не понял, скажи ещё раз другими словами.');
    CH.msgs.push({t:reply+(act.failed.length?' Не получилось: '+act.failed.join(', ')+'.':''),ids,removed,snap:act.snap,receipt:act.receipt});
    if(act.go){CH.busy=false;save();closeSheet();window.scrollTo(0,0);toast(reply);speak(reply);return}
    if(ids.length||removed.length||act.snap){DR.ids=[...ids,...DR.ids].slice(0,30);dsave();save();render()}
    speak(reply)}
  catch(e){console.error(e);if(audio)mine.t='🎤 голосовое';CH.msgs.push({t:aiError(e),err:true})}
  CH.busy=false;aiShow()}
function aiSendText(){const t=(CH.text||'').trim();if(!t)return;if(!aiReady())return needAI();if(REC){REC.drop=true;REC.stop()}if(CH.busy)return;CH.text='';chatSend(t,null)}
document.addEventListener('input',e=>{if(e.target.id!=='chin')return;CH.text=e.target.value;if(REC){REC.drop=true;REC.stop()}});
document.addEventListener('keydown',e=>{if(e.target.id==='chin'&&e.key==='Enter'){e.preventDefault();aiSendText()}});
async function aiTap(){if(REC){REC.stop();return}
  if(DSTART)return;if(!aiReady())return needAI();
  if(sheetFn!==aiHTML)openSheet(aiHTML);aiShow();
  if(CH.busy)return;window.speechSynthesis?.cancel();
  if(SR&&!noSR)return listenLive();
  return recordAudio()}
// слова видны сразу: распознаёт сам телефон, Gemini получает готовый текст
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let noSR=false;
function listenLive(){let text='',cur='',last=Date.now(),done=false,over=false,fall=false,rec,w;const t0=Date.now();
  const L={drop:false,stop(){if(done)return;done=true;try{rec.stop()}catch(e){finish()}setTimeout(finish,1200)}};
  const all=()=>(text+' '+cur).trim();
  function finish(){if(over)return;over=true;done=true;clearInterval(w);text=all();cur='';if(REC===L)REC=null;CH.rec=false;CH.live=null;
    try{rec.abort()}catch(e){}
    if(L.drop||sheetFn!==aiHTML)return aiShow();
    if(text)return chatSend(text,null);
    if(fall)return recordAudio();
    CH.msgs.push({t:'Не расслышал. Нажми микрофон и скажи ещё раз.',err:true});aiShow()}
  function start(){rec=new SR();const me=rec;rec.lang='ru-RU';rec.interimResults=true;rec.continuous=false;
    rec.onresult=e=>{if(me!==rec||over)return;cur=[...e.results].map(r=>r[0].transcript).join('');last=Date.now();CH.live=all();const b=$('#live');if(b){b.textContent=CH.live;b.scrollIntoView({block:'nearest'})}};
    rec.onerror=e=>{if(['not-allowed','service-not-allowed','network','language-not-supported','audio-capture'].includes(e.error)){noSR=fall=true;done=true}};
    rec.onend=()=>{if(me!==rec||over)return;text=all();cur='';if(!done&&(text?Date.now()-last<1500:Date.now()-t0<8000)){try{start();return}catch(e){}}finish()};
    rec.start()}
  try{start()}catch(e){noSR=true;return recordAudio()}
  REC=L;CH.rec=true;CH.live='';
  w=setInterval(()=>{if(sheetFn!==aiHTML){L.drop=true;return L.stop()}const now=Date.now();if((all()&&now-last>1600)||(!all()&&now-t0>8000)||now-t0>60000)L.stop()},100);
  aiShow()}
async function recordAudio(){if(DSTART)return;
  const no=m=>{CH.msgs.push({t:m,err:true});aiShow()};
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return no('Здесь нельзя записать голос. Напиши мне текстом.');
  let stream;DSTART=true;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){console.error(e);return no('Нет доступа к микрофону. Разреши его для приложения и для Chrome.')}finally{DSTART=false}
  const off=()=>stream.getTracks().forEach(t=>t.stop());
  if(sheetFn!==aiHTML)return off();
  const chunks=[],r=new MediaRecorder(stream),t0=Date.now();REC=r;CH.rec=true;
  // пауза после речи заканчивает запись
  let ctx,an,buf,floor=1,spoke=0,last=0;
  try{ctx=new(window.AudioContext||window.webkitAudioContext)();ctx.resume();an=ctx.createAnalyser();an.fftSize=1024;ctx.createMediaStreamSource(stream).connect(an);buf=new Float32Array(an.fftSize)}catch(e){an=null}
  const watch=setInterval(()=>{if(r.state==='inactive')return;const now=Date.now();
    if(an&&ctx.state==='running'){an.getFloatTimeDomainData(buf);const v=Math.sqrt(buf.reduce((a,x)=>a+x*x,0)/buf.length);floor=Math.min(floor,Math.max(v,.002));
      if(v>Math.max(.015,Math.min(floor*3,.06))){spoke++;last=now}
      const orb=$('.mic2');if(orb)orb.style.transform=`scale(${1+Math.min(v*3,.25)})`;
      if(spoke>2&&now-last>1800)return r.stop();if(!spoke&&now-t0>8000){r.drop=true;return r.stop()}}
    if(sheetFn!==aiHTML||now-t0>60000)r.stop()},100);
  r.ondataavailable=e=>chunks.push(e.data);
  r.onstop=async()=>{clearInterval(watch);off();ctx?.close().catch(()=>{});REC=null;CH.rec=false;
    if(r.drop||sheetFn!==aiHTML)return aiShow();
    try{await chatSend('',await toWav(new Blob(chunks,{type:r.mimeType})))}catch(e){console.error(e);no('Не получилось обработать запись. Попробуй ещё раз.')}};
  r.start();aiShow()}

// ---------- сканер чека ----------
let SC=null;
function shrink(file){return new Promise((ok,no)=>{const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{const k=Math.min(1,1800/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=img.width*k;c.height=img.height*k;c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);ok(c.toDataURL('image/jpeg',.85).split(',')[1])};img.onerror=no;img.src=url})}
const SCHEMA={type:'object',properties:{store:{type:'string'},date:{type:'string'},total:{type:'number'},items:{type:'array',items:{type:'object',properties:{name:{type:'string'},sum:{type:'number'},cat:{type:'string'},sub:{type:'string'}},required:['name','sum','cat','sub']}}},required:['store','date','total','items']};
async function scanFile(file){
  if(!aiReady())return needAI();
  SC={busy:true};openSheet(scanHTML);
  try{const cats=S.fin.cats.exp.map(c=>c.name+(c.subs.length?' ('+c.subs.map(s=>s.name).join(', ')+')':'')).join('; ');
    const r=await askAI([`Это фото кассового чека (Молдова; язык румынский или русский). Извлеки название магазина, дату и время в формате YYYY-MM-DDTHH:MM (пустая строка, если не видно), итоговую сумму и все позиции с ценой с учётом скидок. Каждой позиции подбери категорию cat и подкатегорию sub (пустая строка, если не подходит) строго из списка: ${cats}. Названия позиций оставь как в чеке. Ничего не выдумывай: если это не чек, верни пустой список items.`,{inlineData:{mimeType:'image/jpeg',data:await shrink(file)}}],SCHEMA,true);
    if(!r.items?.length){SC={err:'На фото не найдено позиций чека. Сними ближе и ровнее.'};return refreshSheet()}
    const norm=s=>String(s||'').trim().toLowerCase();
    SC={store:r.store||'',date:/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(r.date)?r.date.slice(0,16):dt(new Date()),total:+r.total||0,acc:accById(S.fin.set.lastAcc)?S.fin.set.lastAcc:S.fin.accounts[0]?.id,
      items:r.items.map(i=>{const c=S.fin.cats.exp.find(c=>norm(c.name)===norm(i.cat))||S.fin.cats.exp.find(c=>c.name==='Другое')||S.fin.cats.exp[0];return{name:i.name,sum:Math.round((+i.sum||0)*100)/100,cat:c.id,sub:c.subs.find(s=>norm(s.name)===norm(i.sub))?.id||''}})};
  }catch(e){console.error(e);SC={err:aiError(e)}}
  refreshSheet()}
const scanSum=()=>Math.round(SC.items.reduce((s,i)=>s+i.sum,0)*100)/100;
// Суммы по категориям; расхождение с итогом чека раскладывается пропорционально
function scanGroups(){const g=new Map();for(const i of SC.items){const k=i.cat+'|'+i.sub;if(!g.has(k))g.set(k,{cat:i.cat,sub:i.sub,amt:0,list:[]});const x=g.get(k);x.amt+=i.sum;x.list.push(i.name+' — '+NF.format(i.sum))}
  const L=[...g.values()].filter(x=>x.amt>0),sum=L.reduce((s,x)=>s+x.amt,0),target=SC.total>0?SC.total:sum;let left=Math.round(target*100);
  L.forEach((x,n)=>{const c=n===L.length-1?left:Math.round(x.amt/sum*target*100);left-=c;x.amt=c/100});return L}
function scanHTML(){const h=head('Чек');if(SC.busy)return h+`<div class=empty>${icon('camera','big')}<p>Читаю чек…</p></div>`;if(SC.err)return h+`<p class="pad mut">${SC.err}</p><div class=btns><button class="btn pri" data-a=scan>Снять ещё раз</button></div>`;
  const diff=Math.round((SC.total-scanSum())*100)/100;
  return h+`<div class=fld><label>Магазин</label><input data-sc=store value="${esc(SC.store)}"></div><div class=fld><label>Дата и время</label><input type=datetime-local data-sc=date value="${esc(SC.date)}"></div>
  <div class=fld><label>Итог по чеку</label><input data-sc=total inputmode=decimal value="${SC.total}"></div><div class=fld><label>Счёт</label><select data-sc=acc>${S.fin.accounts.filter(a=>!a.hidden).map(a=>`<option value="${a.id}" ${a.id===SC.acc?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
  <div class=sech>Позиции (${SC.items.length})</div>${SC.items.map((i,n)=>`<div class="card pad"><div class=row2><span>${esc(i.name)}</span><input class=scsum data-si=${n} inputmode=decimal value="${i.sum}"></div><select data-sk=${n}>${S.fin.cats.exp.map(c=>`<option value="${c.id}|" ${i.cat===c.id&&!i.sub?'selected':''}>${esc(c.name)}</option>`+c.subs.map(s=>`<option value="${c.id}|${s.id}" ${i.cat===c.id&&i.sub===s.id?'selected':''}>${esc(c.name)} → ${esc(s.name)}</option>`).join('')).join('')}</select></div>`).join('')}
  ${SC.total&&Math.abs(diff)>=.01?`<p class="exp sm">Позиции расходятся с итогом на ${money(diff)}. Разница распределится по категориям.</p>`:''}
  <div class=sech>Будет записано</div><div class=card>${scanGroups().map(g=>{const c=catById('exp',g.cat);return`<div class=srow>${icon(c.emoji)}<span>${esc(c.name)}</span><span class=sp></span><b class=exp>${money(g.amt)}</b></div>`}).join('')}</div>
  <div class=btns><button class="btn pri" data-a=scanSave>Сохранить</button></div>`}
function scanSave(){if(!SC.acc)return toast('Выбери счёт');const L=scanGroups();if(!L.length)return toast('Нет сумм');
  for(const g of L)S.fin.tx.push({id:uid(),type:'exp',date:SC.date,acc:SC.acc,to:null,cat:g.cat,sub:g.sub||null,amt:g.amt,note:SC.store.trim(),desc:g.list.join('\n')});
  S.fin.set.lastAcc=SC.acc;const d=parseD(SC.date);ui.fin.tab='tx';ui.fin.sub='daily';ui.fin.m=d.getMonth();ui.fin.y=d.getFullYear();save();closeSheet();toast('Чек разнесён по категориям')}
document.addEventListener('change',e=>{const el=e.target,d=el.dataset;
  if(el.id==='scanf'){const f=el.files[0];el.value='';if(f)scanFile(f);return}
  if(!SC||!SC.items)return;
  if(d.sc){SC[d.sc]=d.sc==='total'?(calc(el.value)||0):el.value;refreshSheet()}
  if(d.si!==undefined){SC.items[d.si].sum=calc(el.value)||0;refreshSheet()}
  if(d.sk!==undefined){const[c,s]=el.value.split('|');Object.assign(SC.items[d.sk],{cat:c,sub:s});refreshSheet()}});
Object.assign(ACT,{
  share:()=>openSheet(shareHTML),
  gIn:()=>BE.signIn().catch(fail),gOut:async()=>{await BE.signOut();refreshSheet()},
  mkBook:()=>createBook().then(()=>refreshSheet()).catch(fail),
  join:v=>{joinBook(v);refreshSheet()},
  invite:()=>{addPerson().catch(fail)},
  kick:(v,el)=>{if(!armed(el))return;BE.updateBook(S.book,{members:BOOK.members.filter(m=>m!==v)}).catch(fail)},
  scan:()=>$('#scanf').click(),scanSave,
  aiTap,aiSend:aiSendText,aiMute:()=>{CH.mute=!CH.mute;window.speechSynthesis?.cancel();try{localStorage.setItem('center.fin.mute',CH.mute?'1':'0')}catch(e){}aiShow()},
  aiUndo:v=>{const m=CH.msgs[+v];if(!m)return;const ids=new Set(m.ids);S.fin.tx=S.fin.tx.filter(t=>!ids.has(t.id));S.fin.tx.push(...(m.removed||[]));DR.ids=DR.ids.filter(i=>!ids.has(i));if(m.snap){const[a,c,b,cur]=JSON.parse(m.snap);Object.assign(S.fin,{accounts:a,cats:c,budgets:b});S.fin.set.cur=cur;m.snap=null}m.ids=[];m.removed=[];m.t+=' (отменено)';dsave();save();render();aiShow();toast('Отменено')},
  dGo:()=>dSend(true),dClear:()=>{DR.ids=[];dsave();dshow()},
  voice:()=>{ACT.nav('draft')},
  aiKey:()=>openSheet(keyHTML),
  keySave:()=>{const v=$('#gk').value.trim();if(!v)return toast('Вставь ключ');try{localStorage.setItem(KEY,v)}catch(e){return toast('Не удалось сохранить')}refreshSheet();toast('Ключ сохранён')},
  keyDel:(v,el)=>{if(!armed(el))return;localStorage.removeItem(KEY);refreshSheet()},
});
