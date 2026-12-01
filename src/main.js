import JSZip from "jszip";
import lamejs from "lamejs";
import "./style.css";

const app = document.querySelector("#app");
const state = { name:"", description:"", coverImage:null, coverAudio:null, categories:[] };
let audioContext;
const uid = () => crypto.randomUUID();
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fileLabel = f => f ? f.name : "Aucun fichier";
const categoryTemplate = (name="Histoires", kind="story") => ({id:uid(),name,kind,image:null,titleAudio:null,menuAudio:null,items:[]});
const itemTemplate = (kind="story") => ({id:uid(),kind,title:"",image:null,titleAudio:null,audio:null,trimStart:0,trimEnd:0});
state.categories.push(categoryTemplate());

function render(){
  app.innerHTML = `
  <header class="topbar"><div class="brandmark">A</div><div><div class="eyebrow">ATELIER LOCAL</div><h1>Atelier d'histoires</h1></div><div class="topnote">Création privée · aucun envoi de fichiers</div></header>
  <main>
    <section class="intro"><div><p class="eyebrow">ÉDITEUR DE PACKS AUDIO</p><h2>Composez votre pack,<br><em>à votre rythme.</em></h2><p class="muted">Les images et les sons sont préparés directement dans votre navigateur.</p></div><div class="intro-stamp">STUdio<br><small>EXPORT ZIP</small></div></section>
    <section class="panel">
      <div class="section-head"><span class="step">01</span><div><h3>Le pack</h3><p>Informations générales et écran d'accueil</p></div></div>
      <div class="grid two">
        <label>Nom du pack *<input id="packName" value="${esc(state.name)}" placeholder="Ex. : Bluey"></label>
        <label>Description<textarea id="packDescription" rows="2" placeholder="Facultatif">${esc(state.description)}</textarea></label>
        <div class="upload"><label>Image de couverture *<input id="coverImage" type="file" accept="image/*"></label><small>Recadrage centré automatique en 320 × 240, couleur conservée.</small><div class="fileline">${fileLabel(state.coverImage?.file)}</div>${state.coverImage?.url ? `<img class="thumb" src="${state.coverImage.url}" alt="Couverture">` : ""}</div>
        <div class="upload"><label>Son du titre du pack *<input id="coverAudio" type="file" accept="audio/*"></label><small>Converti en MP3 mono 44,1 kHz.</small><div class="fileline">${fileLabel(state.coverAudio)}</div></div>
      </div>
    </section>
    <section class="panel">
      <div class="section-head"><span class="step">02</span><div><h3>Catégories et contenus</h3><p>Une catégorie suffit ; plusieurs créent un menu de sélection.</p></div></div>
      <div id="categories">${state.categories.map((cat,i)=>categoryMarkup(cat,i)).join("")}</div>
      <button class="btn secondary" id="addCategory">＋ Ajouter une catégorie</button>
    </section>
    <section class="panel export-panel">
      <div class="section-head"><span class="step">03</span><div><h3>Vérifier et exporter</h3><p>Création de l'archive STUdio sur cet appareil.</p></div></div>
      <div class="notice"><strong>À savoir pour cette première version</strong><br>Le traitement des images, le découpage et l'encodage audio sont locaux. Les sons natifs de menu sont à importer pour chaque catégorie. L'aperçu interactif et la synthèse Piper arriveront dans les lots suivants.</div>
      <div id="validation" class="validation"></div>
      <button class="btn primary" id="exportBtn">Préparer et télécharger le pack ZIP <span>↗</span></button>
      <p class="privacy">Vos fichiers ne sont pas téléversés. L'export est généré dans la mémoire de votre navigateur.</p>
    </section>
    <footer>ATELIER D'HISTOIRES <span>Version 0.1 · Lot 1</span></footer>
  </main>
  <div id="toast" role="status" aria-live="polite"></div>`;

  bind();
  updateValidation();
}

function categoryMarkup(cat,i){
  return `<article class="category" data-category="${cat.id}">
    <div class="category-head"><div><span class="eyebrow">CATÉGORIE ${String(i+1).padStart(2,"0")}</span><input class="category-name" data-field="name" value="${esc(cat.name)}" aria-label="Nom de catégorie"></div><div class="inline-actions"><button class="iconbtn" data-action="upcat" title="Monter" ${i===0?"disabled":""}>↑</button><button class="iconbtn" data-action="downcat" title="Descendre" ${i===state.categories.length-1?"disabled":""}>↓</button><button class="iconbtn danger" data-action="delcat" title="Supprimer">×</button></div></div>
    <div class="grid two cat-files">
      ${state.categories.length>1 ? `<div class="upload"><label>Voix du titre de la catégorie *<input type="file" data-file="titleAudio" accept="audio/*"></label><small>Annonce le nom de la catégorie dans le menu.</small><div class="fileline">${fileLabel(cat.titleAudio)}</div></div>` : ""}
      <div class="upload"><label>Son de menu natif *<input type="file" data-file="menuAudio" accept="audio/*"></label><small>« Choisis ton histoire » ou « Choisis ta chanson ».</small><div class="fileline">${fileLabel(cat.menuAudio)}</div></div>
      <div class="upload"><label>Image de catégorie (facultative)<input type="file" data-file="image" accept="image/*"></label><small>320 × 240, couleur conservée.</small><div class="fileline">${fileLabel(cat.image?.file)}</div>${cat.image?.url ? `<img class="thumb smallthumb" src="${cat.image.url}" alt="">` : ""}</div>
    </div>
    <div class="items-head"><h4>Contenus de cette catégorie</h4><button class="btn small secondary" data-action="additem">＋ Ajouter ${cat.kind==="song"?"une chanson":"une histoire"}</button></div>
    <div class="items">${cat.items.map((item,j)=>itemMarkup(cat,item,j)).join("")}</div>
  </article>`;
}

function itemMarkup(cat,item,j){
  return `<div class="item" data-item="${item.id}">
    <div class="item-top"><span class="item-number">${String(j+1).padStart(2,"0")}</span><input data-field="title" value="${esc(item.title)}" placeholder="${cat.kind==="song"?"Titre de la chanson":"Titre de l'histoire"} *"><div class="inline-actions"><button class="iconbtn" data-action="upitem" title="Monter" ${j===0?"disabled":""}>↑</button><button class="iconbtn" data-action="downitem" title="Descendre" ${j===cat.items.length-1?"disabled":""}>↓</button><button class="iconbtn danger" data-action="delitem" title="Supprimer">×</button></div></div>
    <div class="grid two item-files">
      <div class="upload"><label>Voix du titre *<input type="file" data-file="titleAudio" accept="audio/*"></label><small>Fichier audio du titre (Piper sera ajouté au lot 3).</small><div class="fileline">${fileLabel(item.titleAudio)}</div></div>
      <div class="upload"><label>Image *<input type="file" data-file="image" accept="image/*"></label><small>Conversion automatique en 320 × 240 RGB.</small><div class="fileline">${fileLabel(item.image?.file)}</div>${item.image?.url ? `<img class="thumb smallthumb" src="${item.image.url}" alt="">` : ""}</div>
      <div class="upload audio-upload"><label>Audio du contenu *<input type="file" data-file="audio" accept="audio/*"></label><small>MP3, WAV ou autre format décodable par le navigateur.</small><div class="fileline">${fileLabel(item.audio?.file)}</div>
        ${item.audio ? `<audio controls src="${item.audio.url}"></audio><div class="trim"><label>Coupe début (s)<input type="number" min="0" step="0.1" data-field="trimStart" value="${item.trimStart}"></label><label>Coupe fin (s)<input type="number" min="0" step="0.1" data-field="trimEnd" value="${item.trimEnd}"></label></div>` : ""}
      </div>
    </div>
  </div>`;
}

function bind(){
  document.querySelector("#packName").addEventListener("input",e=>{state.name=e.target.value;updateValidation()});
  document.querySelector("#packDescription").addEventListener("input",e=>state.description=e.target.value);
  document.querySelector("#coverImage").addEventListener("change",async e=>{if(e.target.files[0]){state.coverImage=await loadImage(e.target.files[0]);render()}});
  document.querySelector("#coverAudio").addEventListener("change",e=>{state.coverAudio=e.target.files[0]||null;render()});
  document.querySelector("#addCategory").addEventListener("click",()=>{state.categories.push(categoryTemplate(state.categories.length===1?"Chansons":"Nouvelle catégorie", "song"));render()});
  document.querySelectorAll(".category").forEach(el=>{
    const cat=state.categories.find(c=>c.id===el.dataset.category);
    el.querySelector('[data-field="name"]').addEventListener("input",e=>{cat.name=e.target.value;updateValidation()});
    el.querySelectorAll("[data-file]").forEach(input=>input.addEventListener("change",async e=>{
      const key=input.dataset.file, f=e.target.files[0]; if(!f)return;
      cat[key]=key==="image"?await loadImage(f):f; render();
    }));
    el.querySelectorAll("[data-action]").forEach(btn=>btn.addEventListener("click",()=>{
      const action=btn.dataset.action, idx=state.categories.indexOf(cat);
      if(action==="upcat"&&idx>0)[state.categories[idx-1],state.categories[idx]]=[state.categories[idx],state.categories[idx-1]];
      if(action==="downcat"&&idx<state.categories.length-1)[state.categories[idx+1],state.categories[idx]]=[state.categories[idx],state.categories[idx+1]];
      if(action==="delcat"&&state.categories.length>1)state.categories.splice(idx,1);
      if(action==="additem")cat.items.push(itemTemplate(cat.kind));
      render();
    }));
    el.querySelectorAll(".item").forEach(itemEl=>{
      const item=cat.items.find(x=>x.id===itemEl.dataset.item);
      itemEl.querySelector('[data-field="title"]').addEventListener("input",e=>{item.title=e.target.value;updateValidation()});
      itemEl.querySelectorAll('[data-field="trimStart"],[data-field="trimEnd"]').forEach(inp=>inp.addEventListener("change",e=>{item[inp.dataset.field]=Math.max(0,Number(e.target.value)||0)}));
      itemEl.querySelectorAll("[data-file]").forEach(input=>input.addEventListener("change",async e=>{
        const key=input.dataset.file,f=e.target.files[0];if(!f)return;
        if(key==="image")item.image=await loadImage(f);
        else if(key==="audio")item.audio={file:f,url:URL.createObjectURL(f)};
        else item[key]=f;
        render();
      }));
      itemEl.querySelectorAll("[data-action]").forEach(btn=>btn.addEventListener("click",()=>{
        const action=btn.dataset.action,idx=cat.items.indexOf(item);
        if(action==="upitem"&&idx>0)[cat.items[idx-1],cat.items[idx]]=[cat.items[idx],cat.items[idx-1]];
        if(action==="downitem"&&idx<cat.items.length-1)[cat.items[idx+1],cat.items[idx]]=[cat.items[idx],cat.items[idx+1]];
        if(action==="delitem")cat.items.splice(idx,1);
        render();
      }));
    });
  });
  document.querySelector("#exportBtn").addEventListener("click",exportPack);
}

async function loadImage(file){
  const url=URL.createObjectURL(file), img=new Image();
  img.src=url; await img.decode();
  const canvas=document.createElement("canvas");canvas.width=320;canvas.height=240;
  const ctx=canvas.getContext("2d",{alpha:false});
  const scale=Math.max(320/img.naturalWidth,240/img.naturalHeight);
  const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
  ctx.drawImage(img,(320-w)/2,(240-h)/2,w,h);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
  URL.revokeObjectURL(url);
  return {file,blob,url:URL.createObjectURL(blob)};
}

function validate(){
  const errors=[];
  if(!state.name.trim())errors.push("Le nom du pack est obligatoire.");
  if(!state.coverImage)errors.push("Ajoutez une image de couverture.");
  if(!state.coverAudio)errors.push("Ajoutez le son du titre du pack.");
  if(!state.categories.length)errors.push("Ajoutez au moins une catégorie.");
  state.categories.forEach((c,i)=>{
    const label=c.name.trim()||`Catégorie ${i+1}`;
    if(!c.name.trim())errors.push(`Nom manquant : ${label}.`);
    if(!c.menuAudio)errors.push(`Son de menu manquant : ${label}.`);
    if(state.categories.length>1&&!c.titleAudio)errors.push(`Voix du titre de catégorie manquante : ${label}.`);
    if(!c.items.length)errors.push(`Ajoutez au moins un contenu dans « ${label} ».`);
    c.items.forEach((it,j)=>{
      const n=it.title.trim()||`contenu ${j+1}`;
      if(!it.title.trim())errors.push(`Titre manquant dans « ${label} ».`);
      if(!it.titleAudio)errors.push(`Voix du titre manquante : ${n}.`);
      if(!it.image)errors.push(`Image manquante : ${n}.`);
      if(!it.audio)errors.push(`Audio manquant : ${n}.`);
      if(it.trimStart<0||it.trimEnd<0)errors.push(`Coupe invalide : ${n}.`);
    });
  });
  return errors;
}
function updateValidation(){
  const errors=validate(), box=document.querySelector("#validation");
  if(!box)return;
  box.innerHTML=errors.length?`<strong>${errors.length} point(s) à corriger</strong><ul>${errors.slice(0,8).map(x=>`<li>${esc(x)}</li>`).join("")}</ul>${errors.length>8?`<small>Et ${errors.length-8} autre(s).</small>`:""}`:"<strong>Tout est prêt pour la génération.</strong>";
  box.className="validation "+(errors.length?"invalid":"valid");
}

function getCtx(){if(!audioContext)audioContext=new AudioContext();return audioContext}
async function encodeMp3(file,trimStart=0,trimEnd=0){
  const ctx=getCtx(), raw=await file.arrayBuffer(), decoded=await ctx.decodeAudioData(raw.slice(0));
  const start=Math.min(decoded.duration,Math.max(0,trimStart)), end=Math.max(start,decoded.duration-Math.max(0,trimEnd));
  if(end-start<0.15)throw new Error(`La coupe retire presque tout l'audio : ${file.name}`);
  const length=Math.floor((end-start)*44100);
  const offline=new OfflineAudioContext(1,length,44100);
  const source=offline.createBufferSource();source.buffer=decoded;
  const gain=offline.createGain();gain.gain.value=1;
  source.connect(gain);gain.connect(offline.destination);source.start(0,start,end-start);
  const rendered=await offline.startRendering(), samples=rendered.getChannelData(0);
  const encoder=new lamejs.Mp3Encoder(1,44100,128), chunks=[], frame=1152;
  for(let i=0;i<samples.length;i+=frame){
    const block=samples.subarray(i,Math.min(i+frame,samples.length));
    const pcm=new Int16Array(block.length);
    for(let j=0;j<block.length;j++)pcm[j]=Math.max(-32768,Math.min(32767,Math.round(block[j]*32767)));
    const data=encoder.encodeBuffer(pcm);if(data.length)chunks.push(new Uint8Array(data));
  }
  const endData=encoder.flush();if(endData.length)chunks.push(new Uint8Array(endData));
  return new Blob(chunks,{type:"audio/mpeg"});
}
async function sha1(blob){
  const bytes=await blob.arrayBuffer(), hash=await crypto.subtle.digest("SHA-1",bytes);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function addAsset(zip,blob,ext){
  const hash=await sha1(blob),name=hash+ext;
  zip.file("assets/"+name,blob);
  return name;
}
function enriched(name,type,x,y,groupId){return {name,type,groupId,position:{x,y}}}
function stage({name,type,image=null,audio=null,controls,ok=null,home=null,groupId=null,x=0,y=0,squareOne=false}){
  const s={uuid:uid(),name,type, image,audio,okTransition:ok,homeTransition:home,controlSettings:controls,position:{x,y}};
  if(groupId)s.groupId=groupId;if(squareOne)s.squareOne=true;
  return s;
}
const controls=(wheel,ok,home,pause,autoplay)=>({wheel,ok,home,pause,autoplay});
function action(name,type,options,groupId){return {id:uid(),name,type,groupId,options:options.map(s=>s.uuid)}}
function transition(a,index=0){return {actionNode:a.id,optionIndex:index}}

async function exportPack(){
  const errors=validate();updateValidation();if(errors.length){toast("Corrigez les points signalés avant l'export.");return}
  const btn=document.querySelector("#exportBtn");btn.disabled=true;btn.textContent="Préparation des images et des sons…";
  try{
    const zip=new JSZip(), assets=new Map();
    const imageAsset=async img=>{if(!img)return null;return await addAsset(zip,img.blob,".png")};
    const audioAsset=async (file,a=0,b=0)=>{if(!file)return null;const blob=await encodeMp3(file,a,b);return await addAsset(zip,blob,".mp3")};
    const coverImg=await imageAsset(state.coverImage),coverSound=await audioAsset(state.coverAudio);
    const stages=[],actions=[];
    const categoryMenus=[];
    for(let ci=0;ci<state.categories.length;ci++){
      const cat=state.categories[ci], group=cat.id;
      const catImg=await imageAsset(cat.image);
      const catTitle=state.categories.length>1?await audioAsset(cat.titleAudio):null;
      const prompt=await audioAsset(cat.menuAudio);
      const entries=[];
      for(let ii=0;ii<cat.items.length;ii++){
        const it=cat.items[ii];
        entries.push({item:it,image:await imageAsset(it.image),titleAudio:await audioAsset(it.titleAudio),audio:await audioAsset(it.audio,it.trimStart,it.trimEnd)});
      }
      categoryMenus.push({cat,group,catImg,catTitle,prompt,entries});
    }

    const cover=stage({name:"Couverture",type:"cover",image:coverImg,audio:coverSound,controls:controls(true,true,false,false,false),squareOne:true,x:0,y:0});
    stages.push(cover);
    if(categoryMenus.length===1){
      const m=categoryMenus[0];
      const q=stage({name:"Question",type:"menu.questionstage",audio:m.prompt,controls:controls(false,false,false,false,true),groupId:m.group,x:1,y:0});
      const options=m.entries.map((e,i)=>stage({name:e.item.title,type:"menu.optionstage",image:e.image,audio:e.titleAudio,controls:controls(true,true,true,false,false),home:null,groupId:m.group,x:i,y:1}));
      const storyStages=m.entries.map((e,i)=>stage({name:e.item.title,type:"story",audio:e.audio,controls:controls(false,false,true,true,true),groupId:m.group,x:i,y:2}));
      const choose=action("Choix des contenus","menu.optionsaction",options,m.group);
      const question=action("Question","menu.questionaction",[q],m.group);
      actions.push(question,choose);
      cover.okTransition=transition(question);
      q.okTransition=transition(choose);
      options.forEach((s,i)=>s.okTransition=transition(actionForStory(i)));
      function actionForStory(i){const a=action("Lecture : "+m.entries[i].item.title,"story.storyaction",[storyStages[i]],m.group);actions.push(a);return a}
      storyStages.forEach((s,i)=>s.okTransition=transition(choose,i));
      stages.push(q,...options,...storyStages);
    }else{
      const catStages=categoryMenus.map((m,i)=>stage({name:m.cat.name,type:"menu.optionstage",image:m.catImg,audio:m.catTitle,controls:controls(true,true,true,false,false),x:i,y:0}));
      const catAction=action("Choix de la catégorie","menu.optionsaction",catStages,"categories");
      cover.okTransition=transition(catAction);actions.push(catAction);
      for(const m of categoryMenus){
        const q=stage({name:"Question : "+m.cat.name,type:"menu.questionstage",audio:m.prompt,controls:controls(false,false,false,false,true),groupId:m.group,x:0,y:1});
        const opts=m.entries.map((e,i)=>stage({name:e.item.title,type:"menu.optionstage",image:e.image,audio:e.titleAudio,controls:controls(true,true,true,false,false),groupId:m.group,x:i,y:2}));
        const stories=m.entries.map((e,i)=>stage({name:e.item.title,type:"story",audio:e.audio,controls:controls(false,false,true,true,true),groupId:m.group,x:i,y:3}));
        const qAction=action("Question : "+m.cat.name,"menu.questionaction",[q],m.group);
        const choose=action("Choix : "+m.cat.name,"menu.optionsaction",opts,m.group);
        actions.push(qAction,choose);catStages[categoryMenus.indexOf(m)].okTransition=transition(qAction);q.okTransition=transition(choose);
        opts.forEach((s,i)=>{const a=action("Lecture : "+m.entries[i].item.title,"story.storyaction",[stories[i]],m.group);actions.push(a);s.okTransition=transition(a)});
        stories.forEach((s,i)=>s.okTransition=transition(choose,i));
        stages.push(q,...opts,...stories);
      }
      stages.push(...catStages);
    }
    const cleanStages=stages.map(s=>({uuid:s.uuid,name:s.name,type:s.type,groupId:s.groupId,position:s.position,...(s.squareOne?{squareOne:true}:{}),image:s.image,audio:s.audio,okTransition:s.okTransition,homeTransition:s.homeTransition,controlSettings:s.controlSettings}));
    const storyJson={format:"v1",title:state.name.trim(),...(state.description.trim()?{description:state.description.trim()}:{}),version:1,nightModeAvailable:false,stageNodes:cleanStages,actionNodes:actions};
    zip.file("story.json",JSON.stringify(storyJson,null,2));
    zip.file("thumbnail.png",state.coverImage.blob);
    const blob=await zip.generateAsync({type:"blob",compression:"DEFLATE",compressionOptions:{level:6}});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=(state.name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g,"-")||"pack")+".zip";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    toast("Archive ZIP générée.");
  }catch(err){console.error(err);toast("Erreur : "+(err.message||"impossible de générer le pack."))}
  finally{btn.disabled=false;btn.innerHTML='Préparer et télécharger le pack ZIP <span>↗</span>'}
}
function toast(msg){const t=document.querySelector("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),5000)}
render();
