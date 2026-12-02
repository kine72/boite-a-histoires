import JSZip from "jszip";
import * as lamejs from "@breezystack/lamejs";
import { synthesizePiper } from "./piper.js";
import "./style.css";

const app = document.querySelector("#app");
const state = { name:"", description:"", coverImage:null, coverAudio:null, ttsVoice:"fr_FR-siwis-medium", piperStatus:"Premier lancement : téléchargement du modèle vocal (environ 64 Mo). Il sera ensuite conservé sur cet appareil.", categories:[] };
let audioContext;
const uid = () => crypto.randomUUID();
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fileLabel = f => f ? (f.name || "Audio généré par Piper") : "Aucun fichier";
const categoryTemplate = (name="Histoires", kind="story") => ({id:uid(),name,kind,menuText:kind==="song"?"Choisis ta chanson":"Choisis ton histoire",image:null,titleAudio:null,menuAudio:null,items:[]});
const itemTemplate = (kind="story") => ({id:uid(),kind,title:"",image:null,titleAudio:null,audio:null,trimStart:0,trimEnd:0});
state.categories.push(categoryTemplate());

function render(){
  app.innerHTML = `
  <header class="topbar"><div class="brandmark">A</div><div><div class="eyebrow">ATELIER LOCAL</div><h1>Atelier d'histoires</h1></div><div class="topnote">Création privée · aucun envoi de fichiers</div></header>
  <main>
    <section class="intro"><div><p class="eyebrow">ÉDITEUR DE PACKS AUDIO</p><h2>Composez votre pack,<br><em>à votre rythme.</em></h2><p class="muted">Les images et les sons sont préparés directement dans votre navigateur.</p></div><div class="intro-stamp">STUdio<br><small>EXPORT ZIP</small></div></section>
    <section class="panel import-panel">
      <div class="section-head"><span class="step">ZIP</span><div><h3>Modifier un pack existant</h3><p>Ouvrir un pack ZIP pour retrouver ses histoires dans l'éditeur.</p></div></div>
      <div class="import-actions"><button class="btn secondary" id="importPackBtn" type="button">📦 Ouvrir un pack ZIP</button><span class="import-status" id="importStatus">Le pack original ne sera jamais modifié.</span></div>
      <input id="importPackFile" type="file" accept=".zip,application/zip" hidden>
    </section>
    <section class="panel">
      <div class="section-head"><span class="step">01</span><div><h3>Le pack</h3><p>Informations générales et écran d'accueil</p></div></div>
      <div class="grid two">
        <div class="pack-title-field"><label for="packName">Titre du pack *<input id="packName" value="${esc(state.name)}" placeholder="Ex. : Les aventures de Bluey"></label><p class="field-help">Ce texte sera affiché sur la couverture et prononcé à voix haute.</p><button class="btn primary tts-button" data-tts="cover">✦ Générer l’annonce vocale avec Piper</button><div class="fileline title-audio-status">${state.coverAudio ? "✓ Voix du titre prête : "+esc(fileLabel(state.coverAudio)) : "Aucune voix générée pour le moment."}</div><label class="manual-audio">Ou importer un enregistrement existant<input id="coverAudio" type="file" accept="audio/*"></label></div>
        <label>Description<textarea id="packDescription" rows="2" placeholder="Facultatif">${esc(state.description)}</textarea></label>
        <div class="upload"><label>Image de couverture *<input id="coverImage" type="file" accept="image/*"></label><small>Recadrage centré automatique en 320 × 240, couleur conservée.</small><div class="fileline">${fileLabel(state.coverImage?.file)}</div>${state.coverImage?.url ? `<img class="thumb" src="${state.coverImage.url}" alt="Couverture">` : ""}</div>
        
      </div>
    </section>
    <section class="panel piper-panel">
      <div class="section-head"><span class="step">P</span><div><h3>Synthèse vocale Piper</h3><p>Voix française locale, sans compte ni service de synthèse en ligne.</p></div></div>
      <div class="piper-controls"><label>Voix française<select id="piperVoice"><option value="fr_FR-siwis-medium" ${state.ttsVoice==="fr_FR-siwis-medium"?"selected":""}>Siwis · voix féminine · qualité moyenne</option><option value="fr_FR-tom-medium" ${state.ttsVoice==="fr_FR-tom-medium"?"selected":""}>Tom · voix masculine · qualité moyenne</option></select></label><button class="btn secondary" id="piperTest">▶ Préparer et tester la voix</button></div>
      <div class="piper-status" id="piperStatus">${esc(state.piperStatus)}</div>
      <p class="privacy">Le texte reste dans votre navigateur. Après le premier téléchargement du modèle et des composants nécessaires, la synthèse peut fonctionner hors ligne.</p>
    </section>
    <section class="panel">
      <div class="section-head"><span class="step">02</span><div><h3>Catégories et contenus</h3><p>Les catégories servent à organiser la création. Dans la boîte, tous les titres apparaissent dans une seule liste.</p></div></div>
      <div id="categories">${state.categories.map((cat,i)=>categoryMarkup(cat,i)).join("")}</div>
      <button class="btn secondary" id="addCategory">＋ Ajouter une catégorie</button>
    </section>
    <section class="panel export-panel">
      <div class="section-head"><span class="step">03</span><div><h3>Vérifier et exporter</h3><p>Création de l'archive STUdio sur cet appareil.</p></div></div>
      <div class="notice"><strong>Traitement local</strong><br>Les images, les sons et la synthèse sont traités dans votre navigateur. Aucun texte ni contenu de pack n'est envoyé à un service distant.</div>
      <div id="validation" class="validation"></div>
      <div class="export-actions"><button class="btn secondary" id="previewBtn">▶ Prévisualiser la boîte</button><button class="btn primary" id="exportBtn">Préparer et télécharger le pack ZIP <span>↗</span></button></div>
      <p class="privacy">Vos fichiers ne sont pas téléversés. L'export est généré dans la mémoire de votre navigateur.</p>
    </section>
    <footer>ATELIER D'HISTOIRES (by VB) <span>Version du 02/12/2026</span></footer>
  </main>
  <div id="toast" role="status" aria-live="polite"></div>`;

  bind();
  updateValidation();
}

async function importPack(file){
  const status=document.querySelector("#importStatus");
  const hasDraft=state.name.trim()||state.coverImage||state.coverAudio||state.categories.some(c=>c.items.length);
  if(hasDraft&&!confirm("Ouvrir ce pack remplacera le contenu actuellement présent dans l'éditeur. Continuer ?"))return;
  try{
    status.textContent="Lecture et analyse du pack ZIP…";
    const zip=await JSZip.loadAsync(file);
    const storyEntry=zip.file("story.json");
    if(!storyEntry)throw new Error("Ce ZIP ne contient pas de story.json. Il ne semble pas s'agir d'un pack STUdio.");
    const storyJson=JSON.parse(await storyEntry.async("string"));
    if(!Array.isArray(storyJson.stageNodes)||!Array.isArray(storyJson.actionNodes))throw new Error("Le fichier story.json ne contient pas la structure de pack attendue.");
    const stages=storyJson.stageNodes,actions=storyJson.actionNodes;
    const byId=new Map(stages.map(stage=>[stage.uuid,stage]));
    const assetBlob=async name=>{if(!name)return null;const entry=zip.file("assets/"+name);return entry?await entry.async("blob"):null};
    const asFile=async(name,fallbackName,type)=>{
      const blob=await assetBlob(name);if(!blob)return null;
      const filename=String(name||fallbackName).split("/").pop()||fallbackName;
      return new File([blob],filename,{type:blob.type||type||"application/octet-stream"});
    };
    const asImage=async name=>{
      let blob=await assetBlob(name),filename=name;
      if(!blob){const thumb=zip.file("thumbnail.png");if(thumb){blob=await thumb.async("blob");filename="thumbnail.png"}}
      if(!blob)return null;
      const imageFile=new File([blob],String(filename||"couverture.png").split("/").pop(),{type:blob.type||"image/png"});
      return {file:imageFile,blob,url:URL.createObjectURL(blob)};
    };
    const cover=stages.find(stage=>stage.type==="cover");
    if(!cover)throw new Error("Aucun écran de couverture n'a été trouvé dans ce pack.");
    const question=stages.find(stage=>stage.type==="menu.questionstage");
    const options=stages.filter(stage=>stage.type==="menu.optionstage");
    const coverImage=await asImage(cover.image),coverAudio=await asFile(cover.audio,"titre-pack.mp3","audio/mpeg");
    const groups=new Map();
    for(const option of options){
      const groupKey=option.groupId||"default";
      if(!groups.has(groupKey))groups.set(groupKey,{id:groupKey==="default"?uid():groupKey,name:"Catégorie "+(groups.size+1),kind:"story",menuText:"Choisis ton histoire",image:null,titleAudio:null,menuAudio:null,items:[]});
      const linkedAction=actions.find(actionNode=>actionNode.id===option.okTransition?.actionNode);
      const targetId=linkedAction?.options?.[option.okTransition?.optionIndex||0];
      const story=byId.get(targetId)||stages.find(stage=>stage.type==="story"&&stage.name===option.name);
      groups.get(groupKey).items.push({id:uid(),kind:"story",title:option.name||"Sans titre",image:await asImage(option.image),titleAudio:await asFile(option.audio,"titre.mp3","audio/mpeg"),audio:story?{file:await asFile(story.audio,"histoire.mp3","audio/mpeg")}:null,trimStart:0,trimEnd:0});
    }
    const categories=[...groups.values()];
    if(!categories.length)categories.push({id:uid(),name:"Histoires",kind:"story",menuText:"Choisis ton histoire",image:null,titleAudio:null,menuAudio:null,items:[]});
    categories[0].menuAudio=await asFile(question?.audio,"annonce.mp3","audio/mpeg");
    state.name=storyJson.title||file.name.replace(/\.zip$/i,"");
    state.description=storyJson.description||"";
    state.coverImage=coverImage;state.coverAudio=coverAudio;state.categories=categories;
    render();
    const itemCount=categories.reduce((total,category)=>total+category.items.length,0);
    const refreshedStatus=document.querySelector("#importStatus");
    if(refreshedStatus)refreshedStatus.textContent="Pack ouvert : "+itemCount+" contenu(s) récupéré(s). Les catégories ont été reconstituées automatiquement. Le ZIP original est intact.";
    toast("Pack ZIP chargé dans l'éditeur.");
  }catch(error){
    console.error("Import du pack ZIP :",error);
    status.textContent="Import impossible : "+(error.message||"fichier illisible.");
    toast("Import impossible : "+(error.message||"fichier illisible."));
  }
}

function categoryMarkup(cat,i){
  return `<article class="category" data-category="${cat.id}">
    <div class="category-head"><div><span class="eyebrow">CATÉGORIE ${String(i+1).padStart(2,"0")}</span><input class="category-name" data-field="name" value="${esc(cat.name)}" aria-label="Nom de catégorie"></div><div class="inline-actions"><button class="iconbtn" data-action="upcat" title="Monter" ${i===0?"disabled":""}>↑</button><button class="iconbtn" data-action="downcat" title="Descendre" ${i===state.categories.length-1?"disabled":""}>↓</button><button class="iconbtn danger" data-action="delcat" title="Supprimer">×</button></div></div>
    <div class="grid two cat-files">
      ${i===0 ? `<div class="upload"><label>Annonce vocale avant la liste *<input type="file" data-file="menuAudio" accept="audio/*"></label><small>Ex. « Choisis ton histoire ou ta chanson ». Cette annonce est lue une seule fois après l'accueil, puis la liste des titres s'affiche automatiquement.</small><div class="fileline">${fileLabel(cat.menuAudio)}</div><label class="tts-text-label">Texte à prononcer<input data-field="menuText" value="${esc(cat.menuText)}"></label><button class="btn small tts-button" data-tts="category-menu" data-category="${cat.id}">Générer l'annonce avec Piper</button></div>` : `<div class="upload"><small>Les contenus de cette catégorie seront intégrés à la liste commune. Aucun écran de catégorie ne sera affiché.</small></div>`}
    </div>
    <div class="items-head"><h4>Contenus de cette catégorie</h4><button class="btn small secondary" data-action="additem">＋ Ajouter ${cat.kind==="song"?"une chanson":"une histoire"}</button></div>
    <div class="items">${cat.items.map((item,j)=>itemMarkup(cat,item,j)).join("")}</div>
  </article>`;
}

function itemMarkup(cat,item,j){
  return `<div class="item" data-item="${item.id}">
    <div class="item-top"><span class="item-number">${String(j+1).padStart(2,"0")}</span><input data-field="title" value="${esc(item.title)}" placeholder="${cat.kind==="song"?"Titre de la chanson":"Titre de l'histoire"} *"><div class="inline-actions"><button class="iconbtn" data-action="upitem" title="Monter" ${j===0?"disabled":""}>↑</button><button class="iconbtn" data-action="downitem" title="Descendre" ${j===cat.items.length-1?"disabled":""}>↓</button><button class="iconbtn danger" data-action="delitem" title="Supprimer">×</button></div></div>
    <div class="grid two item-files">
      <div class="upload"><strong>Voix automatique du titre</strong><small>Le texte saisi juste au-dessus sera prononcé par la voix Piper sélectionnée.</small><button class="btn primary tts-button" data-tts="item-title" data-category="${cat.id}" data-item="${item.id}" type="button">✦ Générer « ${esc(item.title||"le titre")} » avec Piper</button><div class="fileline">${item.titleAudio ? "✓ Voix du titre prête : "+esc(fileLabel(item.titleAudio)) : "Aucune voix générée."}</div><label class="manual-audio">Ou importer un enregistrement existant<input type="file" data-file="titleAudio" accept="audio/*"></label></div>
      <div class="upload"><label>Image *<input type="file" data-file="image" accept="image/*"></label><small>Conversion automatique en 320 × 240 RGB.</small><div class="fileline">${fileLabel(item.image?.file)}</div>${item.image?.url ? `<img class="thumb smallthumb" src="${item.image.url}" alt="">` : ""}</div>
      <div class="upload audio-upload"><label>Audio du contenu *<input type="file" data-file="audio" accept="audio/*"></label><small>MP3, WAV ou autre format décodable par le navigateur.</small><div class="fileline">${fileLabel(item.audio?.file)}</div>
        ${item.audio ? `<audio controls src="${item.audio.url}"></audio><div class="trim"><label>Coupe début (s)<input type="number" min="0" step="0.1" data-field="trimStart" value="${item.trimStart}"></label><label>Coupe fin (s)<input type="number" min="0" step="0.1" data-field="trimEnd" value="${item.trimEnd}"></label></div>` : ""}
      </div>
    </div>
  </div>`;
}

function bind(){
  const importInput=document.querySelector("#importPackFile");
  document.querySelector("#importPackBtn").addEventListener("click",()=>importInput.click());
  importInput.addEventListener("change",async e=>{
    const file=e.target.files?.[0];
    if(file)await importPack(file);
    e.target.value="";
  });
  document.querySelector("#packName").addEventListener("input",e=>{state.name=e.target.value;updateValidation()});
  document.querySelector("#packDescription").addEventListener("input",e=>state.description=e.target.value);
  document.querySelector("#coverImage").addEventListener("change",async e=>{if(e.target.files[0]){state.coverImage=await loadImage(e.target.files[0]);render()}});
  document.querySelector("#coverAudio").addEventListener("change",e=>{state.coverAudio=e.target.files[0]||null;render()});
  document.querySelector("#piperVoice").addEventListener("change",e=>{state.ttsVoice=e.target.value});
  document.querySelector("#piperTest").addEventListener("click",testPiperVoice);
  document.querySelector("#addCategory").addEventListener("click",()=>{if(state.categories.length===1&&state.categories[0].menuText==="Choisis ton histoire")state.categories[0].menuText="Choisis ton histoire ou ta chanson";state.categories.push(categoryTemplate(state.categories.length===1?"Chansons":"Nouvelle catégorie", "song"));render()});
  document.querySelectorAll(".category").forEach(el=>{
    const cat=state.categories.find(c=>c.id===el.dataset.category);
    el.querySelector('[data-field="name"]').addEventListener("input",e=>{cat.name=e.target.value;updateValidation()});
    const menuText=el.querySelector('[data-field="menuText"]');
    if(menuText)menuText.addEventListener("input",e=>{cat.menuText=e.target.value});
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
  document.querySelector("#previewBtn").addEventListener("click",previewPack);
  document.querySelectorAll("[data-tts]").forEach(btn=>btn.addEventListener("click",()=>generateTtsForButton(btn)));
}


async function testPiperVoice(){
  const btn=document.querySelector("#piperTest"),status=document.querySelector("#piperStatus");
  btn.disabled=true;btn.textContent="Chargement de Piper…";
  try{
    state.piperStatus="Chargement du modèle vocal. Le premier téléchargement peut prendre quelques minutes.";status.textContent=state.piperStatus;
    const wav=await synthesizePiper("Bonjour ! Voici un essai de la voix française Piper.",{voiceId:state.ttsVoice,onProgress:p=>{if(p?.total)status.textContent="Téléchargement du modèle vocal : "+Math.round(p.loaded/p.total*100)+" %"}});
    const url=URL.createObjectURL(wav),audio=new Audio(url);
    audio.onended=()=>URL.revokeObjectURL(url);
    await audio.play();
    state.piperStatus="Voix prête. Le modèle est conservé dans le stockage local de ce navigateur.";status.textContent=state.piperStatus;
  }catch(err){console.error(err);status.textContent="Erreur Piper : "+(err.message||"chargement ou synthèse impossible.");toast("Piper : "+(err.message||"erreur inconnue."))}
  finally{btn.disabled=false;btn.textContent="▶ Préparer et tester la voix"}
}

async function generateTtsForButton(btn){
  const type=btn.dataset.tts;
  const cat=state.categories.find(c=>c.id===btn.dataset.category);
  const item=cat?.items.find(i=>i.id===btn.dataset.item);
  let text="",assign=null,label="";
  if(type==="cover"){text=state.name;assign=blob=>state.coverAudio=blob;label="titre du pack"}
  if(type==="category-title"&&cat){text=cat.name;assign=blob=>cat.titleAudio=blob;label="titre de catégorie"}
  if(type==="category-menu"&&cat){text=cat.menuText;assign=blob=>cat.menuAudio=blob;label="son du menu"}
  if(type==="item-title"&&item){text=item.title;assign=blob=>item.titleAudio=blob;label="titre du contenu"}
  if(!text?.trim()){toast("Saisissez d'abord le texte à prononcer.");return}
  const status=document.querySelector("#piperStatus"),old=btn.textContent;
  btn.disabled=true;btn.textContent="Génération…";
  try{
    if(status){state.piperStatus="Piper prépare : "+text;status.textContent=state.piperStatus;}
    const wav=await synthesizePiper(text,{voiceId:state.ttsVoice,onProgress:p=>{if(status&&p?.total)status.textContent="Chargement du modèle : "+Math.round(p.loaded/p.total*100)+" %"}});
    assign(wav);
    if(status){state.piperStatus="Voix générée. Le fichier sera converti en MP3 mono 44,1 kHz lors de l'export.";status.textContent=state.piperStatus;}
    toast("Voix générée pour le "+label+".");
    render();
  }catch(err){console.error(err);if(status){state.piperStatus="Erreur Piper : "+(err.message||"synthèse impossible.");status.textContent=state.piperStatus;}toast("Piper : "+(err.message||"erreur inconnue."))}
  finally{if(btn.isConnected){btn.disabled=false;btn.textContent=old}}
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
    if(i===0&&!c.menuAudio)errors.push("Ajoutez l’annonce vocale qui précède la liste des titres.");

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


async function preparePack(){
  const errors=validate();updateValidation();if(errors.length)throw new Error("Corrigez les points signalés avant de continuer.");
  const zip=new JSZip();
  const imageAsset=async img=>{if(!img)return null;return await addAsset(zip,img.blob,".png")};
  const audioAsset=async (file,a=0,b=0)=>{if(!file)return null;return await addAsset(zip,await encodeMp3(file,a,b),".mp3")};
  const coverImg=await imageAsset(state.coverImage),coverSound=await audioAsset(state.coverAudio);
  const stages=[],actions=[],allEntries=[];
  for(let ci=0;ci<state.categories.length;ci++){
    const cat=state.categories[ci],group=cat.id;
    for(let ii=0;ii<cat.items.length;ii++){
      const it=cat.items[ii];
      allEntries.push({item:it,group,image:await imageAsset(it.image),titleAudio:await audioAsset(it.titleAudio),audio:await audioAsset(it.audio.file,it.trimStart,it.trimEnd)});
    }
  }
  const cover=stage({name:"Couverture",type:"cover",image:coverImg,audio:coverSound,controls:controls(true,true,false,false,false),squareOne:true,x:0,y:0});
  const prompt=await audioAsset(state.categories[0].menuAudio);
  const q=stage({name:"Annonce",type:"menu.questionstage",audio:prompt,controls:controls(false,false,false,false,true),x:1,y:0});
  const options=allEntries.map((e,i)=>stage({name:e.item.title,type:"menu.optionstage",image:e.image,audio:e.titleAudio,controls:controls(true,true,true,false,false),groupId:e.group,x:i,y:1}));
  const stories=allEntries.map((e,i)=>stage({name:e.item.title,type:"story",audio:e.audio,controls:controls(false,false,true,true,true),groupId:e.group,x:i,y:2}));
  const choose=action("Choix des contenus","menu.optionsaction",options);
  const question=action("Annonce avant la liste","menu.questionaction",[q]);
  actions.push(question,choose);
  cover.okTransition=transition(question);
  q.okTransition=transition(choose);
  options.forEach((s,i)=>{
    const a=action("Lecture : "+allEntries[i].item.title,"story.storyaction",[stories[i]],allEntries[i].group);
    actions.push(a);s.okTransition=transition(a);
  });
  stories.forEach((s,i)=>s.okTransition=transition(choose,i));
  stages.push(cover,q,...options,...stories);
  const cleanStages=stages.map(s=>({uuid:s.uuid,name:s.name,type:s.type,groupId:s.groupId,position:s.position,...(s.squareOne?{squareOne:true}:{}),image:s.image,audio:s.audio,okTransition:s.okTransition,homeTransition:s.homeTransition,controlSettings:s.controlSettings}));
  const storyJson={format:"v1",title:state.name.trim(),...(state.description.trim()?{description:state.description.trim()}:{}),version:1,nightModeAvailable:false,stageNodes:cleanStages,actionNodes:actions};
  zip.file("story.json",JSON.stringify(storyJson,null,2));
  zip.file("thumbnail.png",state.coverImage.blob);
  return {zip,storyJson};
}

async function exportPack(){
  const btn=document.querySelector("#exportBtn");btn.disabled=true;btn.textContent="Préparation de l'archive…";
  try{
    const {zip}=await preparePack();
    const blob=await zip.generateAsync({type:"blob",compression:"DEFLATE",compressionOptions:{level:6}});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=(state.name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g,"-")||"pack")+".zip";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);toast("Archive ZIP générée.");
  }catch(err){console.error(err);toast("Erreur : "+(err.message||"impossible de générer le pack."))}
  finally{btn.disabled=false;btn.innerHTML='Préparer et télécharger le pack ZIP <span>↗</span>'}
}

async function previewPack(){
  const btn=document.querySelector("#previewBtn");btn.disabled=true;btn.textContent="Préparation de l'aperçu…";
  try{const {zip,storyJson}=await preparePack();openPreview(storyJson,zip)}
  catch(err){console.error(err);toast("Aperçu impossible : "+(err.message||"erreur de préparation."))}
  finally{btn.disabled=false;btn.textContent="▶ Prévisualiser la boîte"}
}

function openPreview(storyJson,zip){
  const old=document.querySelector("#previewOverlay");if(old)old.remove();
  const overlay=document.createElement("div");overlay.id="previewOverlay";overlay.className="preview-overlay";
  overlay.innerHTML=`
    <section class="preview-modal" role="dialog" aria-modal="true" aria-label="Prévisualisation du pack">
      <header class="preview-header"><div><p class="eyebrow">SIMULATION DU PARCOURS</p><h2>Votre boîte d'histoires</h2></div><button class="iconbtn" id="closePreview" aria-label="Fermer">×</button></header>
      <div class="preview-layout">
        <div class="device-shell">
          <div class="device-screen" id="deviceScreen"><div class="screen-brand">ATELIER</div><div class="screen-title">${esc(storyJson.title)}</div><div class="screen-hint">Appuyez sur OK</div></div>
          <div class="device-controls">
            <button id="wheelLeft" aria-label="Molette gauche">◀</button><button id="deviceOk" class="ok-button">OK</button><button id="wheelRight" aria-label="Molette droite">▶</button>
            <button id="deviceHome" class="home-button">⌂ Maison</button><button id="devicePause" class="pause-button">Ⅱ Pause / Lecture</button>
          </div>
        </div>
        <aside class="preview-side"><div class="preview-status" id="previewStatus">Prêt à démarrer</div><div class="preview-track" id="previewTrack"></div><div class="preview-diagnostics" id="previewDiagnostics"></div><p class="preview-help">Utilisez les commandes ou les flèches du clavier. Entrée = OK, Espace = pause, Échap = fermer.</p></aside>
      </div>
    </section>`;
  document.body.append(overlay);
  const stages=storyJson.stageNodes||[],actions=storyJson.actionNodes||[];
  const byId=new Map(stages.map(s=>[s.uuid,s]));
  const screen=overlay.querySelector("#deviceScreen"),status=overlay.querySelector("#previewStatus"),track=overlay.querySelector("#previewTrack");
  const audio=new Audio();let current=stages.find(s=>s.type==="cover")||stages[0],selected=0,previousMenu=null,objectUrl=null,closed=false;
  const actionFor=id=>actions.find(a=>a.id===id);
  const optionStages=a=>(a?.options||[]).map(id=>byId.get(id)).filter(Boolean);
  const menuAction=stage=>actions.find(a=>(a.options||[]).includes(stage.uuid)&&a.type==="menu.optionsaction");
  const diagnostics=[];
  const reachable=new Set(),visit=id=>{if(reachable.has(id))return;reachable.add(id);const s=byId.get(id);if(!s?.okTransition)return;const a=actionFor(s.okTransition.actionNode);for(const n of optionStages(a))visit(n.uuid)};
  const cover=stages.find(s=>s.type==="cover");if(cover)visit(cover.uuid);
  for(const s of stages.filter(s=>s.type==="story"))if(!reachable.has(s.uuid))diagnostics.push("Histoire inaccessible : "+(s.name||"sans titre"));
  for(const s of stages)if(!s.name?.trim())diagnostics.push("Titre vide sur un écran.");
  for(const s of stages)if(["cover","menu.questionstage","menu.optionstage","story"].includes(s.type)&&!s.audio)diagnostics.push("Son manquant : "+(s.name||s.type));
  overlay.querySelector("#previewDiagnostics").innerHTML=diagnostics.length?'<strong>Points à vérifier</strong><ul>'+diagnostics.map(d=>'<li>'+esc(d)+'</li>').join("")+'</ul>':'<strong>Contrôle du parcours : aucun problème détecté.</strong>';
  const getAsset=async name=>{if(!name)return null;const f=zip.file("assets/"+name);return f?await f.async("blob"):null};
  async function playAsset(name){
    if(!name)return;
    try{const blob=await getAsset(name);if(!blob)return; if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(blob);audio.src=objectUrl;audio.currentTime=0;await audio.play();status.textContent="Lecture : "+(current?.name||"audio")}
    catch{status.textContent="Audio prêt. Appuyez sur Lecture si le navigateur bloque le démarrage automatique."}
  }
  function show(){
    if(closed)return;
    const isCover=current.type==="cover",isStory=current.type==="story",isQuestion=current.type==="menu.questionstage";
    const imageName=current.image;
    screen.innerHTML=`<div class="screen-brand">ATELIER</div><div class="screen-content">${imageName?'<div class="screen-art" id="screenArt"></div>':''}<div class="screen-title">${esc(current.name||storyJson.title)}</div><div class="screen-hint">${isCover?'Accueil · OK pour commencer':isQuestion?'Annonce vocale avant la liste':isStory?'Lecture en cours':'Tournez la molette puis OK'}</div></div><div class="screen-footer">${isStory?'▶ LECTURE':isCover?'MENU PRINCIPAL':isQuestion?'MENU':'◀  ●  ▶'}</div>`;
    if(imageName)getAsset(imageName).then(blob=>{if(blob&&!closed&&current?.uuid===screen.dataset.stage){const u=URL.createObjectURL(blob);const art=screen.querySelector("#screenArt");if(art){art.style.backgroundImage='url("'+u+'")';art.dataset.url=u}}});
    screen.dataset.stage=current.uuid;
    status.textContent=(current.type||"Écran")+" · "+(current.name||"Sans titre");
    track.textContent="Parcours : "+(isCover?"Couverture":isQuestion?"Annonce vocale":isStory?"Histoire":current.name);
    if(current.audio)playAsset(current.audio);else{audio.pause();status.textContent="Aucun son associé à cet écran."}
  }
  function currentOptions(){
    const a=menuAction(current);return optionStages(a);
  }
  function move(delta){
    if(current.type!=="menu.optionstage")return;
    const opts=currentOptions();if(!opts.length)return;
    const index=Math.max(0,opts.findIndex(s=>s.uuid===current.uuid));
    const next=(index+delta+opts.length)%opts.length;current=opts[next];selected=next;show();
  }
  function ok(){
    if(!current)return;
    const tr=current.okTransition;if(!tr?.actionNode){status.textContent="Aucune action associée à OK.";return}
    const a=actionFor(tr.actionNode);if(!a){status.textContent="Action introuvable dans story.json.";return}
    const opts=optionStages(a);if(!opts.length){status.textContent="Cette action ne mène à aucun écran.";return}
    const target=opts[Math.min(tr.optionIndex||0,opts.length-1)];
    if(current.type==="menu.optionstage"&&target.type==="story"){previousMenu=current}
    current=target;selected=0;show();
  }
  function home(){current=cover||stages[0];selected=0;previousMenu=null;audio.pause();show()}
  function pause(){if(audio.paused){audio.play().catch(()=>status.textContent="Lecture audio bloquée par le navigateur.")}else audio.pause()}
  audio.addEventListener("ended",()=>{if(current?.type==="menu.questionstage"&&current.okTransition){ok();return}if(current?.type==="story"&&current.okTransition){const tr=current.okTransition,a=actionFor(tr.actionNode),opts=optionStages(a);current=opts[Math.min(tr.optionIndex||0,opts.length-1)]||previousMenu||cover;show()}});
  const close=()=>{closed=true;audio.pause();if(objectUrl)URL.revokeObjectURL(objectUrl);overlay.querySelectorAll("[data-url]").forEach(x=>URL.revokeObjectURL(x.dataset.url));overlay.remove();document.removeEventListener("keydown",keys)};
  const keys=e=>{if(!document.querySelector("#previewOverlay"))return;if(e.key==="Escape"){close();return}if(e.key==="ArrowLeft"){e.preventDefault();move(-1)}if(e.key==="ArrowRight"){e.preventDefault();move(1)}if(e.key==="Enter"){e.preventDefault();ok()}if(e.code==="Space"){e.preventDefault();pause()}};
  document.addEventListener("keydown",keys);
  overlay.querySelector("#closePreview").addEventListener("click",close);
  overlay.querySelector("#wheelLeft").addEventListener("click",()=>move(-1));
  overlay.querySelector("#wheelRight").addEventListener("click",()=>move(1));
  overlay.querySelector("#deviceOk").addEventListener("click",ok);
  overlay.querySelector("#deviceHome").addEventListener("click",home);
  overlay.querySelector("#devicePause").addEventListener("click",pause);
  show();
}
function toast(msg){const t=document.querySelector("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),5000)}
render();
