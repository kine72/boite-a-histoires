import JSZip from "jszip";
import { normalizeStory } from "./roles.js";
import { synthesizePiper } from "./piper.js";
import { saveDraft, loadDraft, clearDraft } from "./draft.js";
import { convertAudio, isBigAudio } from "./audio.js";
import { recordVoice, canRecord } from "./recorder.js";
import { openAudioCutter, formatTime } from "./waveform.js";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource-variable/bricolage-grotesque";
import "./style.css";

const app = document.querySelector("#app");
const state = { name:"", description:"", coverImage:null, coverAudio:null, coverNoImage:false, coverNoAudio:false, ttsVoice:"fr_FR-siwis-medium",packId:null,packVersion:0, piperStatus:"Premier lancement : téléchargement du modèle vocal (environ 64 Mo). Il sera ensuite conservé sur cet appareil.", root:null };
const uid = () => crypto.randomUUID();
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Toujours échappé : les noms de fichiers viennent de l'utilisateur ou du story.json d'un pack importé.
const fileLabel = f => f ? esc(f.name || "Audio généré par Piper") : "Aucun fichier";
// Arborescence du pack : un menu contient des histoires et des sous-menus, imbriqués à volonté.
const menuTemplate = (title="") => ({id:uid(),kind:"menu",title,image:null,titleAudio:null,menuText:"Choisis ton histoire",menuAudio:null,items:[]});
const itemTemplate = () => ({id:uid(),kind:"story",title:"",image:null,titleAudio:null,audio:null,trimStart:0,trimEnd:0});
state.root = menuTemplate("Menu principal");

// Sauvegarde automatique : chaque modification est écrite dans le navigateur peu après.
const DRAFT_KEYS=["name","description","coverImage","coverAudio","coverAudioTrim","coverNoImage","coverNoAudio","ttsVoice","packId","packVersion","root"];
let saveTimer=null,dirty=false,restoring=true,saveStatus="Création privée : rien n'est envoyé.",saveFailed=false,persistAsked=false;
const hasContent=()=>Boolean(state.name.trim()||state.description.trim()||state.coverImage||state.coverAudio||state.root.items.length||state.root.menuAudio);
function setSaveStatus(text){saveStatus=text;const el=document.querySelector("#saveStatus");if(el)el.textContent=text}
function scheduleSave(){
  if(restoring)return;
  dirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(flushSave,800);
}
async function flushSave(){
  clearTimeout(saveTimer);if(!dirty)return;
  dirty=false;
  try{
    await saveDraft(Object.fromEntries(DRAFT_KEYS.map(k=>[k,state[k]])));
    saveFailed=false;
    setSaveStatus("Brouillon enregistré sur cet appareil à "+new Date().toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})+".");
    if(!persistAsked){persistAsked=true;navigator.storage?.persist?.().catch(()=>{})}
  }catch(err){
    console.error("Sauvegarde du brouillon :",err);dirty=true;
    setSaveStatus("Brouillon NON enregistré : exportez le pack avant de fermer la page.");
    if(!saveFailed)toast("Sauvegarde automatique impossible ("+(err?.name==="QuotaExceededError"?"espace de stockage plein":err?.message||"erreur inconnue")+"). Exportez le pack pour ne rien perdre.");
    saveFailed=true;
  }
}
window.addEventListener("beforeunload",e=>{if(dirty){flushSave();e.preventDefault();e.returnValue=""}});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")flushSave()});
function resetPack(){
  Object.assign(state,{name:"",description:"",coverImage:null,coverAudio:null,coverAudioTrim:null,coverNoImage:false,coverNoAudio:false,packId:null,packVersion:0,root:menuTemplate("Menu principal")});
}
function findNode(id,menu=state.root,parent=null){
  if(menu.id===id)return {node:menu,parent};
  for(const it of menu.items){
    if(it.id===id)return {node:it,parent:menu};
    if(it.kind==="menu"){const r=findNode(id,it,menu);if(r)return r}
  }
  return null;
}
const countStories = menu => menu.items.reduce((n,it)=>n+(it.kind==="menu"?countStories(it):1),0);
const countMenus = menu => menu.items.reduce((n,it)=>n+(it.kind==="menu"?1+countMenus(it):0),0);

function render(){
  app.innerHTML = `
  <header class="bar">
    <h1>Atelier d'histoires</h1>
    <span class="save" id="saveStatus">${esc(saveStatus)}</span>
    <span class="spacer"></span>
    <div class="voice"><label for="piperVoice">Voix</label><select id="piperVoice"><option value="fr_FR-siwis-medium" ${state.ttsVoice==="fr_FR-siwis-medium"?"selected":""}>Siwis, féminine</option><option value="fr_FR-tom-medium" ${state.ttsVoice==="fr_FR-tom-medium"?"selected":""}>Tom, masculine</option></select><button class="ghost" id="piperTest" type="button">Tester</button></div>
    <button class="ghost" id="importPackBtn" type="button">Ouvrir un pack</button>
    <button class="ghost" id="newPackBtn" type="button">Nouveau pack</button>
    <a class="ghost" href="mode-emploi/">Mode d'emploi</a>
    <a class="ghost" href="https://kine72.github.io/lecteur-histoires-android/" target="_blank" rel="noopener">Lecteur Android</a>
    <input id="importPackFile" type="file" accept=".zip,application/zip" hidden>
  </header>
  <div class="layout">
    <main class="editor">
      <p class="import-status" id="importStatus" role="status"></p>
      <section class="pack" id="packSection" aria-label="Le pack">
        <div class="cover-col">
        ${state.coverNoImage?`<div class="cover"><img src="${coverShown().url}" alt="Couverture : le titre du pack écrit"></div>`:`<label class="cover${state.coverImage?"":" empty"}" data-drop="cover">${state.coverImage?.url?`<img src="${state.coverImage.url}" alt="Couverture du pack">`:`<span class="placeholder">Image de couverture</span>`}<input id="coverImage" class="file-native" type="file" accept="image/*"><span class="filebtn swap">${state.coverImage?"Changer l'image":"Choisir l'image"}</span></label>`}
        ${imageOptions("cover",Boolean(state.coverImage),state.coverNoImage,'id="coverNoImage"',"Pas d'image : écrire le titre du pack")}
        </div>
        <div class="pack-fields">
          <div class="field"><label for="packName">Titre du pack</label><input id="packName" class="title-input" value="${esc(state.name)}" placeholder="Ex. : Les aventures de Pom"></div>
          ${soundRow(state.coverAudio,{tts:'data-tts="cover"',input:'id="coverAudio"',play:'data-play="cover"',missing:"Le titre n'est pas encore prononcé.",what:"le titre du pack",none:{attr:'id="coverNoAudio"',checked:state.coverNoAudio}})}
          <div class="field"><label for="packDescription">Description (facultative)</label><textarea id="packDescription" rows="2">${esc(state.description)}</textarea></div>
          <p class="hint">L'image est recadrée au centre en 320 × 240 et garde ses couleurs. « Recadrer » permet de choisir la partie gardée. Pour aller vite : copiez une image (ou une capture d'écran), cliquez dans la carte voulue et faites Ctrl+V (⌘+V sur Mac), ou glissez le fichier sur l'image.</p>
        </div>
      </section>
      <section class="menu" id="tree" aria-label="Menu principal">${menuMarkup(state.root,0)}</section>
    </main>
    <aside class="side" aria-label="Aperçu et export">
      <div class="device" aria-hidden="true"><div class="knob"><span>◀</span><span>▶</span></div><div class="screen" id="liveScreen"></div><div class="keys"><span>II</span><span class="okk">OK</span><span>⌂</span></div></div>
      <p class="now" id="liveCaption"></p>
      <button class="ghost wide" id="previewBtn" type="button">Tester le parcours sur la boîte virtuelle</button>
      <div class="check" id="validation" aria-live="polite"></div>
      <button class="export" id="exportBtn" type="button">Exporter le pack</button>
      <p class="piper-status" id="piperStatus">${esc(state.piperStatus)}</p>
    </aside>
  </div>
  <footer class="foot">Atelier d'histoires, outil indépendant. Images, sons et textes sont traités dans votre navigateur. Version du ${__BUILD_DATE__}.</footer>
  <div id="toast" role="status" aria-live="polite"></div>`;

  decorateFileInputs();
  bind();
  updateValidation();
  updateLive();
}

// Les sélecteurs de fichier sans habillage reçoivent un bouton en français.
function decorateFileInputs(){
  app.querySelectorAll('input[type="file"]:not([hidden]):not(.file-native)').forEach(input=>{
    input.classList.add("file-native");
    const btn=document.createElement("span");btn.className="filebtn";btn.setAttribute("aria-hidden","true");
    const accept=input.getAttribute("accept")||"";
    btn.textContent=accept.startsWith("image")?"Choisir une image":"Choisir un fichier audio";
    input.after(btn);
  });
}

// Ligne « son » : écouter, générer avec Piper, ou importer un fichier.
function soundRow(file,{tts,input,play,missing,what,optional=false,none=null}){
  const noneBox=none?`<label class="check-line"><input type="checkbox" ${none.attr} ${none.checked?"checked":""}> Pas de voix</label>`:"";
  if(none?.checked)return `<div class="sound"><span class="absent">Sans voix : l'écran s'affiche en silence.</span>${noneBox}</div>`;
  return `<div class="sound">${file?`<button class="play" type="button" ${play} aria-label="Écouter ${esc(what)}"></button><span class="sound-name">${fileLabel(file)}</span>`:`<span class="${optional?"absent":"missing"}">${esc(missing)}</span>`}<span class="sound-actions">${file?`<button class="link" type="button" ${play.replace("data-play","data-cutsound")}>✂ Couper${soundTrimLabel(play)}</button>`:""}<button class="link tts-button" type="button" ${tts}>${file?"Régénérer":"Générer"} avec Piper</button><button class="link rec-button" type="button" ${tts.replace("data-tts","data-rec")}>${file?"Réenregistrer":"Enregistrer"} ma voix</button><label class="link">Importer un son<input class="file-native" type="file" accept="audio/*" ${input}></label></span>${noneBox}</div>`;
}

// Coupe d'un son court (titre, annonce, titre du pack) : gardée à côté du son, avec une empreinte du fichier.
// Un son remplacé (Piper, micro, autre fichier) n'a plus la même empreinte : sa coupe est oubliée d'elle-même.
const soundSig=f=>f?[f.name||"",f.size,f.lastModified||"",f.type||""].join("|"):"";
function soundSlot(key,nodeId){
  if(key==="cover")return {holder:state,field:"coverAudio"};
  const node=nodeId?findNode(nodeId)?.node:null;
  return node?{holder:node,field:key}:null;
}
function trimOf(holder,field){
  const t=holder?.[field+"Trim"],f=holder?.[field];
  return t&&f&&t.sig===soundSig(f)?t:{start:0,end:0};
}
function soundTrimLabel(play){
  const key=play.match(/data-play="([^"]+)"/)?.[1],id=play.match(/data-node="([^"]+)"/)?.[1];
  const slot=key&&soundSlot(key,id);if(!slot)return "";
  const t=trimOf(slot.holder,slot.field);
  return t.start||t.end?` (coupé ${formatTime(t.start,true)} / ${formatTime(t.end,true)})`:"";
}
async function cutSoundDialog(key,nodeId){
  const slot=soundSlot(key,nodeId);if(!slot||cutting)return;
  const file=slot.holder[slot.field];if(!file)return;
  const t=trimOf(slot.holder,slot.field);
  const what=key==="cover"?"titre du pack":key==="menuAudio"?"annonce":"titre";
  cutting=true;let res;
  try{res=await openAudioCutter({file,trimStart:t.start,trimEnd:t.end,title:what,chapters:false,openSheet,toast})}
  finally{cutting=false}
  if(!res||slot.holder[slot.field]!==file)return;
  const r=x=>Math.round(x*100)/100,seg=res.segments[0];
  slot.holder[slot.field+"Trim"]={start:r(seg.start),end:r(Math.max(0,res.duration-seg.end)),sig:soundSig(file)};
  render();toast("Coupe enregistrée. Elle sera appliquée à l'export et dans l'essai sur la boîte virtuelle.");
}

// Lit un pack STUdio (.zip) et le reconstruit en arbre, sans toucher à l'éditeur.
async function readPackZip(file){
    const zip=await JSZip.loadAsync(file);
    const storyEntry=zip.file("story.json");
    if(!storyEntry)throw new Error("Ce ZIP ne contient pas de story.json. Il ne semble pas s'agir d'un pack STUdio.");
    const storyJson=normalizeStory(JSON.parse(await storyEntry.async("string")));
    if(!Array.isArray(storyJson.stageNodes)||!Array.isArray(storyJson.actionNodes))throw new Error("Le fichier story.json ne contient pas la structure de pack attendue.");
    const stages=storyJson.stageNodes,actions=storyJson.actionNodes;
    const byId=new Map(stages.map(stage=>[stage.uuid,stage]));
    const actionById=new Map(actions.map(a=>[a.id,a]));
    let missing=0;
    const assetBlob=async name=>{if(!name)return null;const entry=zip.file("assets/"+name);return entry?await entry.async("blob"):null};
    const asFile=async(name,fallbackName,type)=>{
      const blob=await assetBlob(name);if(!blob){if(name)missing++;return null}
      const filename=String(name||fallbackName).split("/").pop()||fallbackName;
      return new File([blob],filename,{type:blob.type||type||"application/octet-stream"});
    };
    const asImage=async(name,{coverFallback=false}={})=>{
      let blob=await assetBlob(name),filename=name;
      if(name&&!blob)missing++;
      if(!blob&&coverFallback){const thumb=zip.file("thumbnail.png");if(thumb){blob=await thumb.async("blob");filename="thumbnail.png"}}
      if(!blob)return null;
      filename=String(filename||"couverture.png").split("/").pop();
      const ext=(filename.match(/\.(png|jpe?g|bmp)$/i)?.[0]||".png").toLowerCase();
      const mime=ext===".png"?"image/png":ext===".bmp"?"image/bmp":"image/jpeg";
      const typed=new Blob([blob],{type:mime});
      return {file:new File([typed],filename,{type:mime}),blob:typed,ext,url:URL.createObjectURL(typed)};
    };
    const cover=stages.find(stage=>stage.type==="cover")||stages.find(stage=>stage.squareOne);
    if(!cover)throw new Error("Aucun écran de couverture n'a été trouvé dans ce pack.");
    // Écran atteint par une transition (action + index d'option).
    const target=tr=>{const a=tr&&actionById.get(tr.actionNode);return a?byId.get(a.options?.[tr.optionIndex||0])||null:null};
    let skipped=0;
    const storyAudio=async story=>{const f=story?.audio?await asFile(story.audio,"histoire.mp3","audio/mpeg"):null;return f?{file:f}:null};
    const storyItem=async(option,story)=>({...itemTemplate(),title:option?.name||story?.name||"Sans titre",image:option?await asImage(option.image):null,titleAudio:option?await asFile(option.audio,"titre.mp3","audio/mpeg"):null,audio:await storyAudio(story)});
    // Reconstruit un menu à partir de l'écran qui l'ouvre (annonce vocale ou directement la liste des options).
    const readMenu=async(entry,menu,visited)=>{
      let optionsActionId=null;
      if(entry.type==="menu.questionstage"){menu.menuAudio=await asFile(entry.audio,"annonce.mp3","audio/mpeg");menu.menuText="";optionsActionId=entry.okTransition?.actionNode}
      else optionsActionId=actions.find(a=>(a.options||[]).includes(entry.uuid))?.id;
      const optionsAction=actionById.get(optionsActionId);
      if(!optionsAction||visited.has(optionsAction.id))return menu;
      visited=new Set(visited).add(optionsAction.id);
      for(const option of optionsAction.options.map(id=>byId.get(id)).filter(Boolean)){
        const next=target(option.okTransition);
        if(next&&(next.type==="menu.questionstage"||next.type==="menu.optionstage")){
          const nextActionId=next.type==="menu.questionstage"?next.okTransition?.actionNode:actions.find(a=>(a.options||[]).includes(next.uuid))?.id;
          if(visited.has(nextActionId)||next.type==="cover"){skipped++;continue} // option « retour » vers un menu parent
          const sub={...menuTemplate(option.name||"Sous-menu"),image:await asImage(option.image),titleAudio:await asFile(option.audio,"titre.mp3","audio/mpeg")};
          menu.items.push(await readMenu(next,sub,visited));
        }else if(next&&next.type==="cover"){skipped++}
        else menu.items.push(await storyItem(option,next));
      }
      return menu;
    };
    const root=menuTemplate("Menu principal");
    const first=target(cover.okTransition);
    if(first&&(first.type==="menu.questionstage"||first.type==="menu.optionstage"))await readMenu(first,root,new Set());
    else if(first)root.items.push(await storyItem(null,first));
    return {
      title:storyJson.title||file.name.replace(/\.zip$/i,""),
      description:storyJson.description||"",
      coverImage:await asImage(cover.image,{coverFallback:true}),
      coverAudio:await asFile(cover.audio,"titre-pack.mp3","audio/mpeg"),
      packId:cover.uuid||null,version:Number(storyJson.version)||1,
      root,skipped,missing
    };
}
const importReport=(p,verb)=>verb+" : "+countStories(p.root)+" contenu(s) et "+countMenus(p.root)+" sous-menu(s) récupérés, arborescence conservée."+(p.skipped?" "+p.skipped+" option(s) de retour ignorée(s).":"")+(p.missing?" Attention : "+p.missing+" fichier(s) cité(s) dans story.json absent(s) du ZIP, à rajouter avant l'export.":"")+" Le ZIP original est intact.";

async function importPack(file){
  const status=document.querySelector("#importStatus");
  const hasDraft=state.name.trim()||state.coverImage||state.coverAudio||state.root.items.length;
  if(hasDraft&&!confirm("Ouvrir ce pack remplacera le contenu actuellement présent dans l'éditeur. Continuer ?"))return;
  try{
    status.textContent="Lecture et analyse du pack ZIP…";
    const p=await readPackZip(file);
    state.name=p.title;state.description=p.description;state.coverImage=p.coverImage;state.coverAudio=p.coverAudio;
    // Même identifiant et version suivante : Lunii-QT reconnaît le pack mis à jour au lieu d'en créer un nouveau.
    state.packId=p.packId;state.packVersion=p.version;
    state.root=p.root;
    render();
    const refreshedStatus=document.querySelector("#importStatus");
    if(refreshedStatus)refreshedStatus.textContent=importReport(p,"Pack ouvert");
    toast("Pack ZIP chargé dans l'éditeur.");
  }catch(error){
    console.error("Import du pack ZIP :",error);
    status.textContent="Import impossible : "+(error.message||"fichier illisible.");
    toast("Import impossible : "+(error.message||"fichier illisible."));
  }
}

function nodeActions(id,j,count){
  return `<div class="inline-actions"><button class="iconbtn" type="button" data-action="up" data-node="${id}" aria-label="Monter" title="Monter" ${j===0?"disabled":""}>↑</button><button class="iconbtn" type="button" data-action="down" data-node="${id}" aria-label="Descendre" title="Descendre" ${j===count-1?"disabled":""}>↓</button><button class="ghost movebtn" type="button" data-action="move" data-node="${id}">Déplacer vers…</button><button class="iconbtn danger" type="button" data-action="del" data-node="${id}" aria-label="Supprimer" title="Supprimer">×</button></div>`;
}
function imageBox(node){
  const pick=node.noImage?`<div class="imgpick"><img src="${shownImage(node).url}" alt=""><span class="hint">Le titre est écrit sur l'écran.</span></div>`:`<label class="imgpick" data-drop="${node.id}">${node.image?.url?`<img src="${node.image.url}" alt="">`:`<span class="placeholder">Pas d'image</span>`}<input class="file-native" type="file" data-file="image" data-node="${node.id}" accept="image/*"><span class="filebtn">${node.image?"Changer l'image":"Choisir une image"}</span></label>`;
  return `<div class="box"><h3>Image</h3>${pick}${imageOptions(node.id,Boolean(node.image),node.noImage,`data-flag="noImage" data-node="${node.id}"`,"Pas d'image : écrire le titre")}</div>`;
}
function imageOptions(target,hasImage,noImage,attr,label){
  return `<div class="img-options"><button type="button" class="link" data-paste="${target}" title="Ou Ctrl+V (⌘+V sur Mac) après avoir cliqué dans la carte">Coller une image</button>${hasImage&&!noImage?`<button type="button" class="link" data-crop="${target}">Recadrer</button>`:""}<label class="check-line"><input type="checkbox" ${attr} ${noImage?"checked":""}> ${label}</label></div>`;
}
function titleVoiceBox(node){
  return `<div class="box"><h3>Titre prononcé</h3>${soundRow(node.titleAudio,{tts:`data-tts="title" data-node="${node.id}"`,input:`data-file="titleAudio" data-node="${node.id}"`,play:`data-play="titleAudio" data-node="${node.id}"`,missing:"Pas encore de voix pour ce titre.",what:"le titre",none:{attr:`data-flag="noTitleAudio" data-node="${node.id}"`,checked:node.noTitleAudio}})}</div>`;
}

function menuMarkup(menu,depth){
  const isRoot=depth===0;
  return `${isRoot?"<h2>Menu principal</h2>":""}
    <div class="announce"><strong>${isRoot?"Annonce avant la liste":"Annonce du sous-menu (facultative)"}</strong><p class="hint">${isRoot?"Lue après la couverture, avant la liste. Ex. « Choisis ton histoire ».":"Lue à l'ouverture du sous-menu. Sans annonce, la liste s'affiche directement."}</p>
      <div class="announce-row"><input data-field="menuText" data-node="${menu.id}" value="${esc(menu.menuText)}" aria-label="Texte de l'annonce" placeholder="Choisis ton histoire">${soundRow(menu.menuAudio,{tts:`data-tts="menu" data-node="${menu.id}"`,input:`data-file="menuAudio" data-node="${menu.id}"`,play:`data-play="menuAudio" data-node="${menu.id}"`,missing:isRoot?"Pas encore d'annonce.":"Pas d'annonce : la liste s'affiche directement.",optional:!isRoot,what:"l'annonce",none:isRoot?{attr:`data-flag="noMenuAudio" data-node="${menu.id}"`,checked:menu.noMenuAudio}:null})}</div></div>
    <ol class="list">${menu.items.length?menu.items.map((it,j)=>it.kind==="menu"?submenuMarkup(menu,it,j,depth):itemMarkup(menu,it,j)).join(""):`<li class="empty">Aucun contenu pour l'instant.</li>`}</ol>
    <div class="add"><button type="button" data-action="addstory" data-node="${menu.id}">Ajouter une histoire</button><button type="button" data-action="addmenu" data-node="${menu.id}">Ajouter un sous-menu</button>${menu.items.length?`<button type="button" data-action="group" data-node="${menu.id}">Regrouper dans un sous-menu…</button>`:""}${menu.items.some(it=>it.kind==="story")?`<button type="button" data-action="rename" data-node="${menu.id}">Renommer en série…</button>`:""}<button type="button" data-action="bulk" data-node="${menu.id}">Importer plusieurs fichiers…</button><button type="button" data-action="addpack" data-node="${menu.id}">Ajouter un pack existant ici…</button></div>`;
}

// Cartes repliables : seules celles ajoutées pendant la session s'ouvrent d'office.
const openItems=new Set();
const ownMissing=it=>[!it.title.trim(),!it.titleAudio&&!it.noTitleAudio,!it.image&&!it.noImage,it.kind==="menu"?!it.items.length:!it.audio?.file].filter(Boolean).length;
const nodeMissing=it=>ownMissing(it)+(it.kind==="menu"?it.items.reduce((n,c)=>n+nodeMissing(c),0):0);
function pill(it){const m=nodeMissing(it);return `<span class="pill ${m?"todo":"ok"}">${m?m+" à compléter":"Complet"}</span>`}
function thumb(it){const im=shownImage(it);return `<span class="thumb">${im?.url?`<img src="${im.url}" alt="">`:""}</span>`}

function submenuMarkup(parent,sub,j,depth){
  const n=countStories(sub);
  return `<li><details class="item submenu" data-item="${sub.id}" ${openItems.has(sub.id)?"open":""}>
    <summary class="row">${thumb(sub)}<span class="row-text"><span class="item-title">${esc(sub.title.trim()||"Nouveau sous-menu")}</span><span class="meta">Sous-menu, ${n} contenu${n>1?"s":""}</span></span>${pill(sub)}<span class="chev" aria-hidden="true"></span></summary>
    <div class="detail">
      <div class="detail-top"><div class="field grow"><label for="t-${sub.id}">Nom du sous-menu</label><input id="t-${sub.id}" data-field="title" data-node="${sub.id}" value="${esc(sub.title)}" placeholder="Ex. : Chansons"></div>${nodeActions(sub.id,j,parent.items.length)}</div>
      <div class="boxes">${titleVoiceBox(sub)}${imageBox(sub)}</div>
      <div class="nested">${menuMarkup(sub,depth+1)}</div>
    </div>
  </details></li>`;
}

function itemMarkup(parent,item,j){
  const a=item.audio;
  const cut=item.trimStart||item.trimEnd?`coupé ${formatTime(item.trimStart,true)} au début${item.trimEnd?` et ${formatTime(item.trimEnd,true)} à la fin`:""}`:"";
  const meta=a?.file?esc(a.file.name||"Audio")+(cut?", "+cut:""):"Pas encore d'audio";
  return `<li><details class="item" data-item="${item.id}" ${openItems.has(item.id)?"open":""}>
    <summary class="row">${thumb(item)}<span class="row-text"><span class="item-title">${esc(item.title.trim()||"Nouvelle histoire")}</span><span class="meta">${meta}</span></span>${pill(item)}<span class="chev" aria-hidden="true"></span></summary>
    <div class="detail">
      <div class="detail-top"><div class="field grow"><label for="t-${item.id}">Titre de l'histoire</label><input id="t-${item.id}" data-field="title" data-node="${item.id}" value="${esc(item.title)}" placeholder="Ex. : Pom à la plage"></div>${nodeActions(item.id,j,parent.items.length)}</div>
      <div class="boxes">
        <div class="box wide"><h3>Audio de l'histoire</h3>
          ${a?.file?`<audio controls preload="metadata" src="${a.url||(a.url=URL.createObjectURL(a.file))}"></audio><p class="sound-name">${fileLabel(a.file)}</p>`:`<p class="missing">Pas encore d'audio.</p>`}
          <div class="audio-actions"><label class="filebtn-wrap"><input class="file-native" type="file" data-file="audio" data-node="${item.id}" accept="audio/*"><span class="filebtn">${a?.file?"Remplacer l'audio":"Choisir un fichier audio"}</span></label><button class="filebtn rec-button" type="button" data-rec="story" data-node="${item.id}">● ${a?.file?"Réenregistrer au micro":"Enregistrer au micro"}</button></div>
          ${a?.file?`<div class="trim"><button type="button" class="ghost" data-cut="${item.id}">✂ Couper, découper en chapitres…</button><span class="hint">${cut?"Extrait "+cut+".":"Son gardé en entier."}</span></div>`:""}
        </div>
        ${titleVoiceBox(item)}${imageBox(item)}
      </div>
    </div>
  </details></li>`;
}

// Aperçu en direct : l'écran montre l'élément sur lequel on travaille.
let selectedId=null;
function updateLive(){
  const screen=document.querySelector("#liveScreen"),caption=document.querySelector("#liveCaption");if(!screen)return;
  const node=selectedId?findNode(selectedId)?.node:null;
  const url=node?shownImage(node)?.url:coverShown()?.url;
  const title=node?(node.title.trim()||"Sans titre"):(state.name.trim()||"Couverture");
  screen.innerHTML=(url?`<img src="${url}" alt="">`:`<span class="placeholder">Pas d'image</span>`)+`<p>${esc(title)}</p>`;
  caption.textContent=(node?"Aperçu de l'élément sélectionné":"Aperçu de la couverture")+". Écran en noir et blanc, comme sur la boîte.";
}
function goTo(id){
  if(id==="pack"){const s=document.querySelector("#packSection");s.scrollIntoView({behavior:"smooth",block:"center"});(state.name.trim()?s.querySelector("input,label"):document.querySelector("#packName")).focus({preventScroll:true});return}
  if(id===state.root.id){const t=document.querySelector("#tree .announce");t.scrollIntoView({behavior:"smooth",block:"center"});t.querySelector("input").focus({preventScroll:true});return}
  const card=document.querySelector(`details[data-item="${id}"]`);if(!card)return;
  for(let d=card;d;d=d.parentElement?.closest("details.item")){d.open=true;openItems.add(d.dataset.item)}
  card.scrollIntoView({behavior:"smooth",block:"center"});
  card.querySelector(".detail input")?.focus({preventScroll:true});
  selectedId=id;updateLive();
}
let player=null;
function playSound(btn){
  const key=btn.dataset.play,node=btn.dataset.node?findNode(btn.dataset.node)?.node:null;
  const blob=key==="cover"?state.coverAudio:node?.[key];if(!blob)return;
  if(player){player.pause();URL.revokeObjectURL(player.src)}
  // On écoute l'extrait gardé, comme il sonnera sur la boîte.
  const t=trimOf(key==="cover"?state:node,key==="cover"?"coverAudio":key);
  const p=player=new Audio(URL.createObjectURL(blob));
  if(t.start||t.end){
    p.addEventListener("loadedmetadata",()=>{p.currentTime=t.start},{once:true});
    p.addEventListener("timeupdate",()=>{if(isFinite(p.duration)&&p.currentTime>=p.duration-t.end)p.pause()});
  }
  p.play().catch(()=>toast("Lecture bloquée par le navigateur."));
}

function bind(){
  const importInput=document.querySelector("#importPackFile");
  document.querySelector("#importPackBtn").addEventListener("click",()=>importInput.click());
  importInput.addEventListener("change",async e=>{
    const file=e.target.files?.[0];
    if(file)await importPack(file);
    e.target.value="";
  });
  document.querySelector("#packName").addEventListener("input",e=>{state.name=e.target.value;updateValidation();updateLive()});
  document.querySelector("#packDescription").addEventListener("input",e=>{state.description=e.target.value;scheduleSave()});
  document.querySelector("#newPackBtn").addEventListener("click",async()=>{
    if(hasContent()&&!confirm("Effacer le pack en cours et repartir de zéro ? Le brouillon enregistré sur cet appareil sera supprimé."))return;
    clearTimeout(saveTimer);dirty=false;
    try{await clearDraft()}catch(err){console.error(err)}
    resetPack();setSaveStatus("Nouveau pack. Le brouillon sera enregistré automatiquement.");render();
  });
  document.querySelector("#coverImage")?.addEventListener("change",async e=>{if(e.target.files[0]){state.coverImage=await loadImage(e.target.files[0]);render()}});
  document.querySelector("#coverNoImage").addEventListener("change",e=>{state.coverNoImage=e.target.checked;render()});
  document.querySelector("#coverNoAudio").addEventListener("change",e=>{state.coverNoAudio=e.target.checked;render()});
  document.querySelector("#coverAudio")?.addEventListener("change",e=>{state.coverAudio=e.target.files[0]||null;warnBig(state.coverAudio);render()});
  document.querySelector("#piperVoice").addEventListener("change",e=>{state.ttsVoice=e.target.value;scheduleSave()});
  document.querySelector("#piperTest").addEventListener("click",testPiperVoice);
  const tree=document.querySelector("#tree");
  tree.addEventListener("toggle",e=>{const d=e.target;if(!d.matches?.("details.item"))return;if(d.open){openItems.add(d.dataset.item);selectedId=d.dataset.item;updateLive()}else openItems.delete(d.dataset.item)},true);
  tree.addEventListener("input",e=>{
    const f=e.target.dataset.field;if(f!=="title"&&f!=="menuText")return;
    const hit=findNode(e.target.dataset.node);if(!hit)return;
    hit.node[f]=e.target.value;updateValidation();
    if(f==="title"){const card=e.target.closest(".item");if(card)card.querySelector(".item-title").textContent=e.target.value.trim()||(card.classList.contains("submenu")?"Nouveau sous-menu":"Nouvelle histoire");updateLive()}
  });
  tree.addEventListener("change",async e=>{
    const el=e.target,hit=findNode(el.dataset.node);if(!hit)return;
    const node=hit.node;
    if(el.dataset.flag){node[el.dataset.flag]=el.checked;render();return}
    const key=el.dataset.file,f=el.files?.[0];if(!key||!f)return;
    if(key==="image")node.image=await loadImage(f);
    else if(key==="audio"){node.audio={file:f,url:URL.createObjectURL(f)};warnBig(f)}
    else node[key]=f;
    render();
  });
  tree.addEventListener("click",e=>{
    const btn=e.target.closest("[data-action]");if(!btn)return;
    const hit=findNode(btn.dataset.node);if(!hit)return;
    const {node,parent}=hit,action=btn.dataset.action;
    if(action==="addstory"){const it=itemTemplate();openItems.add(it.id);node.items.push(it);render();document.querySelector(`[data-node="${it.id}"][data-field="title"]`)?.focus();return}
    if(action==="addmenu"){const m={...menuTemplate(""),menuText:"Choisis ta chanson"};openItems.add(m.id);node.items.push(m);render();document.querySelector(`[data-node="${m.id}"][data-field="title"]`)?.focus();return}
    if(action==="group"){groupDialog(node);return}
    if(action==="addpack"){addPackInto(node);return}
    if(action==="bulk"){bulkImport(node);return}
    if(action==="rename"){renameDialog(node);return}
    if(action==="move"){moveDialog(node,parent);return}
    if(!parent)return;
    const list=parent.items,idx=list.indexOf(node);
    if(action==="up"&&idx>0)[list[idx-1],list[idx]]=[list[idx],list[idx-1]];
    if(action==="down"&&idx<list.length-1)[list[idx+1],list[idx]]=[list[idx],list[idx+1]];
    if(action==="del"){
      if(node.kind==="menu"&&node.items.length&&!confirm(`Supprimer le sous-menu « ${node.title||"sans nom"} » et tout son contenu ?`))return;
      list.splice(idx,1);
    }
    render();
  });
  tree.addEventListener("focusin",e=>{const card=e.target.closest("[data-item]");if(card&&selectedId!==card.dataset.item){selectedId=card.dataset.item;updateLive()}});
  document.querySelector("#packSection").addEventListener("focusin",()=>{if(selectedId!==null){selectedId=null;updateLive()}});
  document.querySelector("#exportBtn").addEventListener("click",exportPack);
  document.querySelector("#previewBtn").addEventListener("click",previewPack);
  document.querySelectorAll("[data-tts]").forEach(btn=>btn.addEventListener("click",()=>generateTtsForButton(btn)));
}


// #app n'est jamais recréé (seul son contenu l'est) : cet écouteur est posé une seule fois, pas à chaque rendu.
app.addEventListener("click",e=>{
  const play=e.target.closest("[data-play]");if(play){playSound(play);return}
  const rec=e.target.closest("[data-rec]");if(rec){recordForButton(rec);return}
  const crop=e.target.closest("[data-crop]");if(crop){cropDialog(crop.dataset.crop);return}
  const cut=e.target.closest("[data-cut]");if(cut){cutDialog(cut.dataset.cut);return}
  const cs=e.target.closest("[data-cutsound]");if(cs){cutSoundDialog(cs.dataset.cutsound,cs.dataset.node);return}
  const paste=e.target.closest("[data-paste]");if(paste){pasteButton(paste.dataset.paste);return}
  const go=e.target.closest("[data-goto]");if(go)goTo(go.dataset.goto);
});

// --- Réorganiser l'arborescence : déplacer, regrouper, ajouter un pack existant ---
// Les nœuds sont déplacés tels quels : images, voix et audios déjà choisis les suivent.
const menuPath=(id,menu=state.root,trail=[])=>{
  if(menu.id===id)return trail;
  for(const it of menu.items)if(it.kind==="menu"){const r=menuPath(id,it,[...trail,it.title.trim()||"Sous-menu sans nom"]);if(r)return r}
  return null;
};
const menuLabel=menu=>menu===state.root?"Menu principal":["Menu principal",...(menuPath(menu.id)||[])].join(" › ");
function allMenus(menu=state.root,depth=0,out=[]){out.push({menu,depth});for(const it of menu.items)if(it.kind==="menu")allMenus(it,depth+1,out);return out}
const contains=(menu,id)=>menu.items.some(it=>it.id===id||(it.kind==="menu"&&contains(it,id)));

// Petite fenêtre réutilisable : <dialog> natif, gros boutons, utilisable au doigt.
function openSheet(title,hint,body){
  const dlg=document.createElement("dialog");dlg.className="sheet";
  dlg.innerHTML=`<h2>${esc(title)}</h2>${hint?`<p class="hint">${hint}</p>`:""}<div class="sheet-body">${body}</div><div class="sheet-buttons"><button type="button" class="ghost sheet-cancel">Annuler</button></div>`;
  document.body.append(dlg);
  const close=()=>{dlg.close();dlg.remove()};
  dlg.querySelector(".sheet-cancel").addEventListener("click",close);
  dlg.addEventListener("cancel",e=>{e.preventDefault();close()});
  dlg.addEventListener("click",e=>{if(e.target===dlg)close()});
  dlg.showModal();
  return {dlg,close};
}
function afterReorg(focusId,msg){
  render();
  if(focusId)goTo(focusId);
  if(msg)toast(msg);
}

function moveDialog(node,parent){
  const what=node.kind==="menu"?"le sous-menu":"l'histoire";
  const name=node.title.trim()||(node.kind==="menu"?"Nouveau sous-menu":"Nouvelle histoire");
  const choices=allMenus().filter(({menu})=>menu!==node&&!(node.kind==="menu"&&contains(node,menu.id)));
  const body=`<ul class="dest">${choices.map(({menu,depth})=>`<li style="--depth:${depth}"><button type="button" class="dest-btn" data-dest="${menu.id}" ${menu===parent?"disabled":""}><span>${esc(menu===state.root?"Menu principal":menu.title.trim()||"Sous-menu sans nom")}</span><small>${menu===parent?"Déjà ici":countStories(menu)+" contenu(s)"}</small></button></li>`).join("")}</ul>`;
  const {dlg,close}=openSheet(`Déplacer ${what} « ${name} »`,"Choisissez où le ranger. Il sera placé à la fin de la liste ; les flèches ↑ ↓ permettent ensuite d'ajuster l'ordre.",body);
  dlg.addEventListener("click",e=>{
    const b=e.target.closest("[data-dest]");if(!b||b.disabled)return;
    const dest=findNode(b.dataset.dest)?.node;if(!dest)return;
    parent.items.splice(parent.items.indexOf(node),1);
    dest.items.push(node);
    close();
    afterReorg(node.id,`« ${name} » rangé dans « ${menuLabel(dest)} ».`);
  });
}

function groupDialog(menu){
  const rows=menu.items.map(it=>`<li><label class="pick"><input type="checkbox" value="${it.id}"><span>${esc(it.title.trim()||(it.kind==="menu"?"Nouveau sous-menu":"Nouvelle histoire"))}</span><small>${it.kind==="menu"?"sous-menu":"histoire"}</small></label></li>`).join("");
  const body=`<div class="field"><label for="groupName">Nom du nouveau sous-menu</label><input id="groupName" placeholder="Ex. : Plume"></div><p class="sheet-label">À ranger dedans :</p><ul class="picks">${rows}</ul><button type="button" class="export sheet-ok">Créer le sous-menu</button>`;
  const {dlg,close}=openSheet("Regrouper dans un sous-menu",`Les éléments cochés de « ${esc(menuLabel(menu))} » passent dans un nouveau sous-menu, à la place du premier d'entre eux. Rien n'est perdu : images et sons suivent.`,body);
  const input=dlg.querySelector("#groupName");input.focus();
  dlg.querySelector(".sheet-ok").addEventListener("click",()=>{
    const ids=[...dlg.querySelectorAll(".picks input:checked")].map(c=>c.value);
    if(!input.value.trim()){toast("Donnez un nom au sous-menu.");input.focus();return}
    if(!ids.length){toast("Cochez au moins un élément à ranger.");return}
    const picked=menu.items.filter(it=>ids.includes(it.id));
    const at=menu.items.indexOf(picked[0]);
    const sub={...menuTemplate(input.value.trim()),menuText:"",items:picked};
    menu.items=menu.items.filter(it=>!ids.includes(it.id));
    menu.items.splice(at,0,sub);
    openItems.add(sub.id);
    close();
    afterReorg(sub.id,`Sous-menu « ${sub.title} » créé avec ${picked.length} élément(s). Pensez à lui donner une voix et une image.`);
  });
}

// Import en masse : les MP3 et images numérotés (01, 02…) deviennent une histoire par numéro, dans l'ordre.
// « 03 Le loup.mp3 » donne l'histoire n° 3 ; le texte après le numéro pré-remplit le titre. Sans image, l'image reste vide.
const isAudioFile=f=>f.type.startsWith("audio/")||/\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i.test(f.name);
const isImageFile=f=>f.type.startsWith("image/")||/\.(png|jpe?g|gif|bmp|webp|heic|heif|avif)$/i.test(f.name);
// Numéro au début (« 03 Le loup ») ou, à défaut, à la fin (« Les Fantômes du Père Lachaise-3 »).
function fileNumber(name){
  const base=name.replace(/\.[^.]+$/,"");
  const clean=t=>t.replace(/_+/g," ").replace(/^[\s.\-–—)\]:#]+|[\s.\-–—(\[:#]+$/g,"").trim();
  let m=base.match(/^\s*(\d+)/);
  if(m)return {n:parseInt(m[1],10),rest:clean(base.slice(m[0].length))};
  m=base.match(/(\d+)\s*$/);
  if(m)return {n:parseInt(m[1],10),rest:clean(base.slice(0,m.index))};
  return null;
}
// « Le loup titre.mp3 » (ou « Le loup - titre », « 03_titre »…) est le titre prononcé de « Le loup.mp3 ».
const TITLE_SUFFIX=/[\s_\-–—.]*(titre|title)\s*$/i;
function groupNumberedFiles(files){
  const groups=new Map(),loose=new Map(),looseImages=[],looseTitles=[],ignored=[],duplicates=[];
  const baseName=name=>name.replace(/\.[^.]+$/,"").trim();
  const keyOf=name=>baseName(name).toLocaleLowerCase("fr");
  for(const f of files){
    let kind=isAudioFile(f)?"audio":isImageFile(f)?"image":null;
    if(!kind){ignored.push(f.name);continue}
    let name=f.name;
    if(kind==="audio"){
      const base=baseName(f.name),stripped=base.replace(TITLE_SUFFIX,"");
      if(stripped!==base&&stripped.trim()){kind="titleAudio";name=stripped+".mp3"}
    }
    const num=fileNumber(name);
    if(!num){
      // Sans numéro : un son devient une histoire, ajoutée après les numérotées ; image et titre vont avec le son du même nom.
      if(kind==="image"){looseImages.push(f);continue}
      if(kind==="titleAudio"){looseTitles.push({f,key:keyOf(name)});continue}
      const key=keyOf(name);
      if(loose.has(key)){duplicates.push(f.name);continue}
      loose.set(key,{n:null,audio:f,image:null,titleAudio:null,title:baseName(f.name).replace(/_+/g," ").trim()});
      continue;
    }
    const g=groups.get(num.n)||{n:num.n,audio:null,image:null,titleAudio:null,title:""};
    if(g[kind]){duplicates.push(f.name);continue}
    g[kind]=f;
    if(num.rest&&(kind==="audio"||!g.title))g.title=num.rest;
    groups.set(num.n,g);
  }
  for(const img of looseImages){
    const g=loose.get(keyOf(img.name));
    if(g&&!g.image)g.image=img;else ignored.push(img.name);
  }
  for(const {f,key} of looseTitles){
    const g=loose.get(key);
    if(g&&!g.titleAudio)g.titleAudio=f;else ignored.push(f.name);
  }
  const list=[...groups.values()].sort((a,b)=>a.n-b.n);
  // Même texte partout (le nom de la série) : ce n'est pas un titre, on laisse vide.
  if(list.length>1&&list.every(g=>g.title===list[0].title))list.forEach(g=>g.title="");
  const rest=[...loose.values()].sort((a,b)=>a.audio.name.localeCompare(b.audio.name,"fr",{numeric:true,sensitivity:"base"}));
  return {groups:[...list,...rest],ignored,duplicates};
}
function bulkImport(menu){
  const input=document.createElement("input");input.type="file";input.multiple=true;input.accept="audio/*,image/*,.mp3,.m4a,.wav";
  input.addEventListener("change",async()=>{
    const files=[...(input.files||[])];if(!files.length)return;
    const status=document.querySelector("#importStatus");
    const {groups,ignored,duplicates}=groupNumberedFiles(files);
    if(!groups.length){toast("Aucun fichier audio trouvé dans la sélection.");return}
    if(status)status.textContent=`Création de ${groups.length} histoire(s)…`;
    const created=[];let badImages=0,noAudio=0;
    for(const g of groups){
      const it={...itemTemplate(),title:g.title};
      if(g.audio){it.audio={file:g.audio,url:URL.createObjectURL(g.audio)};warnBig(g.audio)}else noAudio++;
      if(g.titleAudio)it.titleAudio=g.titleAudio;
      if(g.image){try{it.image=await loadImage(g.image)}catch(err){console.error("Image illisible :",g.image.name,err);badImages++}}
      if(!it.image)it.noImage=true; // sans image : le titre est écrit en blanc sur fond noir
      created.push(it);
    }
    menu.items.push(...created);
    const withImg=created.filter(it=>it.image).length;const withVoice=created.filter(it=>it.titleAudio).length;
    afterReorg(created[0].id,`${created.length} histoire(s) créée(s). Il reste à vérifier les titres et à leur donner une voix.`);
    const parts=[`${created.length} histoire(s) ajoutée(s) dans « ${menuLabel(menu)} », dans l'ordre des numéros puis, pour les fichiers sans numéro, dans l'ordre alphabétique, dont ${withImg} avec image${created.length>withImg?` (les autres affichent leur titre écrit sur fond noir)`:""}${withVoice?`, et ${withVoice} avec leur titre prononcé (fichier « … titre »)`:""}.`];
    if(noAudio)parts.push(`${noAudio} numéro(s) sans fichier audio.`);
    if(badImages)parts.push(`${badImages} image(s) illisible(s).`);
    if(duplicates.length)parts.push(`En double, fichier non utilisé : ${duplicates.join(", ")}.`);
    if(ignored.length)parts.push(`Ignoré(s), pas un son ni une image, ou image / « titre » sans histoire du même nom : ${ignored.join(", ")}.`);
    parts.push("Restent à faire : le titre et sa voix pour chaque histoire. « Renommer en série… » sous la liste les fait tous d'un coup (Chapitre 1, 2, 3…).");
    const refreshed=document.querySelector("#importStatus");
    if(refreshed)refreshed.textContent=parts.join(" ");
    const titled=created.filter(it=>it.title.trim()).length;
    renameDialog(menu,created,{title:"Titres et voix des histoires importées",intro:`${created.length} histoire(s) importée(s)${titled?`, dont ${titled} avec un titre tiré du nom de fichier`:""}. Numérotez-les d'un coup (Chapitre 1, 2, 3…) et générez leurs voix, ou annulez pour le faire plus tard.`});
  });
  input.click();
}

// Renommer en série : « Chapitre {n} » numérote les histoires de la liste dans l'ordre affiché (les sous-menus ne comptent pas).
// La voix des titres peut suivre, générée par Piper l'une après l'autre.
const seriesTitle=(model,n)=>{const m=model.trim()||"Chapitre {n}";return m.includes("{n}")?m.replaceAll("{n}",String(n)):m+" "+n};
const SERIES_MODELS=["Chapitre {n}","Partie {n}","Épisode {n}","Histoire {n}"];
// list : les histoires à traiter (par défaut toutes celles du menu). Appelée aussi après un import en masse ou un découpage.
function renameDialog(menu,list=null,{title="Renommer en série",intro="",model="Chapitre {n}"}={}){
  const stories=list||menu.items.filter(it=>it.kind==="story");
  if(!stories.length)return;
  const titled=stories.filter(it=>it.title.trim()).length;
  const body=`<label class="check-line"><input type="checkbox" id="seriesRename" ${titled===stories.length?"":"checked"}> Renommer ${titled?`(${titled} ont déjà un titre, il sera remplacé)`:"les histoires"}</label>
    <div class="series-fields">
    <div class="chips" role="group" aria-label="Modèles">${SERIES_MODELS.map(m=>`<button type="button" class="chip" data-model="${esc(m)}">${esc(m.replace(" {n}",""))}</button>`).join("")}</div>
    <div class="field"><label for="seriesModel">Nouveau titre</label><input id="seriesModel" value="${esc(model)}"></div>
    <p class="hint">{n} est remplacé par le numéro. Ex. : « Miss Catastrophe, chapitre {n} ».</p>
    <div class="field"><label for="seriesStart">Premier numéro</label><input id="seriesStart" type="number" min="0" step="1" value="1" style="max-width:8em"></div>
    </div>
    ${stories.some(it=>!it.image&&!it.noImage)?`<label class="check-line"><input type="checkbox" id="seriesNoImage" checked> Histoires sans image : écrire le titre sur fond noir (${stories.filter(it=>!it.image&&!it.noImage).length})</label>`:""}
    <label class="check-line"><input type="checkbox" id="seriesVoice" ${stories.every(it=>it.titleAudio)?"":"checked"}> <span id="seriesVoiceLabel">Générer la voix des titres avec Piper</span></label>
    <p class="sheet-label" id="seriesPreview"></p>
    <button type="button" class="export sheet-ok"></button>`;
  const {dlg,close}=openSheet(title,intro||`Toutes les histoires de « ${esc(menuLabel(menu))} » sont renommées dans l'ordre de la liste. Les sous-menus ne sont pas touchés.`,body);
  const modelIn=dlg.querySelector("#seriesModel"),start=dlg.querySelector("#seriesStart"),preview=dlg.querySelector("#seriesPreview"),renameBox=dlg.querySelector("#seriesRename"),voiceBox=dlg.querySelector("#seriesVoice"),ok=dlg.querySelector(".sheet-ok");
  const first=()=>Math.max(0,parseInt(start.value,10)||0);
  const show=()=>{
    const on=renameBox.checked;
    dlg.querySelector(".series-fields").hidden=!on;
    const names=on?stories.map((_,i)=>seriesTitle(modelIn.value,first()+i)):stories.map(it=>it.title.trim()||"(sans titre)");
    preview.textContent=(on?"Aperçu : « ":"Titres gardés : « ")+names.slice(0,2).join(" », « ")+(names.length>2?" » … « "+names[names.length-1]:"")+" ».";
    dlg.querySelectorAll(".chip").forEach(c=>c.setAttribute("aria-pressed",String(c.dataset.model===modelIn.value)));
    // Titres changés : toutes les voix sont refaites. Sinon, seules les histoires sans voix en reçoivent une.
    const voiced=stories.filter(it=>it.titleAudio).length;
    dlg.querySelector("#seriesVoiceLabel").textContent=on||!voiced?`Générer la voix des titres avec Piper${voiced?` (remplace les voix déjà là : ${voiced})`:""}`:`Générer avec Piper la voix des titres qui n'en ont pas (${stories.length-voiced})`;
    const verbs=[on&&"Renommer",voiceBox.checked&&"donner une voix à"].filter(Boolean);
    ok.textContent=verbs.length?verbs.join(" et ").replace(/^./,c=>c.toUpperCase())+` ${on?stories.length:stories.length-voiced} histoire(s)`:"Valider";
  };
  dlg.querySelector(".chips").addEventListener("click",e=>{const c=e.target.closest("[data-model]");if(!c)return;modelIn.value=c.dataset.model;show()});
  for(const el of [modelIn,start,renameBox,voiceBox])el.addEventListener("input",show);
  show();
  if(renameBox.checked){modelIn.focus();modelIn.select()}
  ok.addEventListener("click",async()=>{
    const a=first(),rename=renameBox.checked,withVoice=voiceBox.checked;
    const noImg=dlg.querySelector("#seriesNoImage")?.checked;
    stories.forEach((it,i)=>{if(rename)it.title=seriesTitle(modelIn.value,a+i);if(noImg&&!it.image)it.noImage=true});
    const missing=withVoice?stories.filter(it=>!it.title.trim()).length:0;
    close();
    afterReorg(null,rename?`${stories.length} histoire(s) renommée(s).`:"C'est noté.");
    if(withVoice)await voiceSeries(stories.filter(it=>!it.noTitleAudio&&it.title.trim()&&(rename||!it.titleAudio)));
    if(missing)toast(`${missing} histoire(s) sans titre : pas de voix générée pour elles.`);
  });
}
let voicing=false;
async function voiceSeries(items){
  if(voicing){toast("Une génération de voix est déjà en cours.");return}
  if(!items.length)return;
  voicing=true;
  const say=t=>{state.piperStatus=t;const el=document.querySelector("#piperStatus");if(el)el.textContent=t};
  let done=0;
  try{
    for(const it of items){
      if(!findNode(it.id))continue; // supprimée entre-temps
      say(`Voix des titres : ${done+1} sur ${items.length} (${it.title})…`);
      it.titleAudio=await synthesizePiper(it.title,{voiceId:state.ttsVoice,onProgress:p=>{if(p?.total)say("Chargement du modèle vocal : "+Math.round(p.loaded/p.total*100)+" %")}});
      done++;
    }
    say(`Voix générées pour ${done} titre(s). Elles seront converties en MP3 à l'export.`);
    toast(`Voix générées pour ${done} titre(s).`);
  }catch(err){
    console.error("Voix en série :",err);
    say(`Erreur Piper après ${done} titre(s) : ${err.message||"synthèse impossible"}. Relancez « Renommer en série » ou générez les voix restantes une par une.`);
    toast("Piper : "+(err.message||"erreur inconnue."));
  }finally{voicing=false;render()}
}

// Couper l'audio d'une histoire : forme d'onde, début et fin, et répartition en chapitres.
// Les chapitres partagent le même fichier : chacun garde son propre extrait (trimStart, trimEnd).
let cutting=false;
async function cutDialog(id){
  const hit=findNode(id);if(!hit||!hit.node.audio?.file||cutting)return;
  const {node,parent}=hit;
  cutting=true;
  let res;
  try{res=await openAudioCutter({file:node.audio.file,trimStart:node.trimStart,trimEnd:node.trimEnd,title:node.title.trim(),openSheet,toast})}
  finally{cutting=false}
  if(!res||!findNode(id))return;
  const r=t=>Math.round(t*10)/10;
  const [first,...others]=res.segments;
  node.trimStart=r(first.start);node.trimEnd=r(Math.max(0,res.duration-first.end));
  if(!others.length){render();toast("Coupe enregistrée. Elle sera appliquée à l'export.");return}
  const made=others.map(seg=>({...itemTemplate(),audio:{file:node.audio.file},trimStart:r(seg.start),trimEnd:r(Math.max(0,res.duration-seg.end)),image:node.image,noImage:node.noImage||!node.image}));
  parent.items.splice(parent.items.indexOf(node)+1,0,...made);
  const all=[node,...made];
  afterReorg(node.id,`${all.length} histoires créées à partir du même son.`);
  renameDialog(parent,all,{title:"Nommer les chapitres",intro:`${all.length} chapitres viennent d'être créés à partir de « ${esc(node.audio.file.name||"l'audio")} ». Donnez-leur un titre et une voix d'un coup, ou annulez pour le faire à la main.`});
}

// Ajoute un pack .zip déjà fait comme sous-menu : sa couverture devient l'image, son titre parlé devient le titre du sous-menu.
function addPackInto(menu){
  const input=document.createElement("input");input.type="file";input.accept=".zip,application/zip";
  input.addEventListener("change",async()=>{
    const file=input.files?.[0];if(!file)return;
    const status=document.querySelector("#importStatus");
    try{
      if(status)status.textContent="Lecture du pack à ajouter…";
      const p=await readPackZip(file);
      const sub={...p.root,title:p.title,image:p.coverImage,titleAudio:p.coverAudio};
      menu.items.push(sub);openItems.add(sub.id);
      afterReorg(sub.id,`Pack « ${p.title} » ajouté comme sous-menu.`);
      const refreshed=document.querySelector("#importStatus");
      if(refreshed)refreshed.textContent=importReport(p,`Pack « ${p.title} » ajouté dans « ${menuLabel(menu)} »`);
    }catch(error){
      console.error("Ajout d'un pack :",error);
      if(status)status.textContent="Ajout impossible : "+(error.message||"fichier illisible.");
      toast("Ajout impossible : "+(error.message||"fichier illisible."));
    }
  });
  input.click();
}

async function testPiperVoice(){
  const btn=document.querySelector("#piperTest"),status=document.querySelector("#piperStatus");
  btn.disabled=true;btn.textContent="Chargement…";
  try{
    state.piperStatus="Chargement du modèle vocal. Le premier téléchargement peut prendre quelques minutes.";status.textContent=state.piperStatus;
    const wav=await synthesizePiper("Bonjour ! Voici un essai de la voix française Piper.",{voiceId:state.ttsVoice,onProgress:p=>{if(p?.total)status.textContent="Téléchargement du modèle vocal : "+Math.round(p.loaded/p.total*100)+" %"}});
    const url=URL.createObjectURL(wav),audio=new Audio(url);
    audio.onended=()=>URL.revokeObjectURL(url);
    await audio.play();
    state.piperStatus="Voix prête. Le modèle est conservé dans le stockage local de ce navigateur.";status.textContent=state.piperStatus;
  }catch(err){console.error(err);status.textContent="Erreur Piper : "+(err.message||"chargement ou synthèse impossible.");toast("Piper : "+(err.message||"erreur inconnue."))}
  finally{btn.disabled=false;btn.textContent="Tester"}
}

async function generateTtsForButton(btn){
  const type=btn.dataset.tts;
  const node=findNode(btn.dataset.node)?.node;
  let text="",assign=null,label="";
  if(type==="cover"){text=state.name;assign=blob=>state.coverAudio=blob;label="titre du pack"}
  if(type==="menu"&&node){text=node.menuText;assign=blob=>node.menuAudio=blob;label="son du menu"}
  if(type==="title"&&node){text=node.title;assign=blob=>node.titleAudio=blob;label=node.kind==="menu"?"titre du sous-menu":"titre du contenu"}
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

// Enregistrement au micro : même destination que Piper ou l'import d'un fichier.
async function recordForButton(btn){
  if(!canRecord()){toast("Ce navigateur ne permet pas d'enregistrer au micro. Essayez Chrome, Edge, Firefox ou Safari à jour.");return}
  const type=btn.dataset.rec,node=btn.dataset.node?findNode(btn.dataset.node)?.node:null;
  const name=t=>t?.trim()?" « "+esc(t.trim())+" »":"";
  let what="",hint="",assign=null;
  if(type==="cover"){what="le titre du pack";hint="Dites simplement le titre"+(state.name.trim()?" : "+name(state.name).trim():"")+".";assign=f=>state.coverAudio=f}
  else if(type==="menu"&&node){what="l'annonce du menu";hint=node.menuText?.trim()?"Par exemple :"+name(node.menuText)+".":"";assign=f=>node.menuAudio=f}
  else if(type==="title"&&node){what=node.kind==="menu"?"le nom du sous-menu":"le titre de l'histoire";hint="Dites simplement"+(node.title.trim()?name(node.title):" le titre")+".";assign=f=>node.titleAudio=f}
  else if(type==="story"&&node){what="l'histoire"+name(node.title);hint="Lisez l'histoire. Vous pouvez faire des pauses et reprendre à la suite.";assign=f=>{node.audio={file:f,url:URL.createObjectURL(f)};node.trimStart=0;node.trimEnd=0}}
  if(!assign)return;
  const file=await recordVoice({what,hint});
  if(!file)return;
  assign(file);
  render();
  toast("Enregistrement gardé. Il sera converti en MP3 à l'export.");
}

// --- Coller ou déposer une image : elle va sur l'élément sélectionné (la carte ouverte ou cliquée), sinon sur la couverture.
async function setImageFrom(target,file){
  const node=target==="cover"?null:findNode(target)?.node;
  if(target!=="cover"&&!node)return;
  let img;
  try{img=await loadImage(file)}catch(err){console.error("Image collée :",err);toast("Image illisible.");return}
  if(target==="cover"){state.coverImage=img;state.coverNoImage=false}else{node.image=img;node.noImage=false}
  render();
  const name=target==="cover"?"la couverture":"« "+(node.title.trim()||(node.kind==="menu"?"Nouveau sous-menu":"Nouvelle histoire"))+" »";
  toast(`Image placée sur ${name}. « Recadrer » pour choisir la partie gardée.`);
}
const clipboardImage=dt=>{for(const it of dt?.items||[])if(it.kind==="file"&&it.type.startsWith("image/"))return it.getAsFile();return null};
document.addEventListener("paste",e=>{
  if(document.querySelector("dialog[open]"))return;
  const file=clipboardImage(e.clipboardData);if(!file)return;
  // Dans un champ de texte, un texte copié reste collé normalement.
  if(e.target.matches?.("input,textarea")&&e.clipboardData.types.includes("text/plain"))return;
  e.preventDefault();
  setImageFrom(selectedId&&findNode(selectedId)?selectedId:"cover",file);
});
async function pasteButton(target){
  const fallback="copiez l'image puis, dans la carte, faites Ctrl+V (⌘+V sur Mac).";
  if(!navigator.clipboard?.read){toast("Ce navigateur ne lit pas le presse-papiers par un bouton : "+fallback);return}
  try{
    for(const item of await navigator.clipboard.read()){
      const type=item.types.find(t=>t.startsWith("image/"));
      if(type){const blob=await item.getType(type);await setImageFrom(target,new File([blob],"image-collee."+(type.split("/")[1]||"png"),{type}));return}
    }
    toast("Pas d'image dans le presse-papiers. Copiez d'abord une image : clic droit puis « Copier l'image », ou une capture d'écran.");
  }catch(err){console.error("Presse-papiers :",err);toast("Accès au presse-papiers refusé : "+fallback)}
}
app.addEventListener("dragover",e=>{const z=e.target.closest("[data-drop]");if(z&&[...(e.dataTransfer?.types||[])].includes("Files")){e.preventDefault();z.classList.add("drop-over")}});
app.addEventListener("dragleave",e=>{const z=e.target.closest?.("[data-drop]");if(z&&!z.contains(e.relatedTarget))z.classList.remove("drop-over")});
app.addEventListener("drop",e=>{
  const z=e.target.closest("[data-drop]");if(!z)return;
  e.preventDefault();z.classList.remove("drop-over");
  const f=[...(e.dataTransfer?.files||[])].find(isImageFile);
  if(f)setImageFrom(z.dataset.drop,f);else toast("Déposez un fichier image.");
});

// Recadrage : zoom ≥ 1, x et y entre -1 et 1 (0 = centré, 1 = bord gauche ou haut).
const CENTER={zoom:1,x:0,y:0};
function drawCrop(ctx,img,{zoom=1,x=0,y=0}=CENTER){
  const scale=Math.max(320/img.naturalWidth,240/img.naturalHeight)*zoom;
  const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
  ctx.fillStyle="#000";ctx.fillRect(0,0,320,240);
  ctx.drawImage(img,(320-w)/2*(1-x),(240-h)/2*(1-y),w,h);
}
async function decodeImage(file){const url=URL.createObjectURL(file),img=new Image();img.src=url;try{await img.decode()}finally{URL.revokeObjectURL(url)}return img}
async function loadImage(file,crop=CENTER){
  const img=await decodeImage(file);
  const canvas=document.createElement("canvas");canvas.width=320;canvas.height=240;
  drawCrop(canvas.getContext("2d",{alpha:false}),img,crop);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
  return {file,blob,url:URL.createObjectURL(blob),crop:{...crop}};
}

// « Pas d'image » : un écran noir avec le titre écrit en blanc, comme sur la boîte.
function titleCanvas(text){
  const c=document.createElement("canvas");c.width=320;c.height=240;
  const ctx=c.getContext("2d",{alpha:false});
  ctx.fillStyle="#000";ctx.fillRect(0,0,320,240);
  ctx.fillStyle="#fff";ctx.textAlign="center";ctx.textBaseline="middle";
  const words=String(text).split(/\s+/).filter(Boolean);
  let size=44,lines=[];
  for(;size>=16;size-=2){
    ctx.font=`700 ${size}px "Atkinson Hyperlegible",system-ui,sans-serif`;
    lines=[];let line="";
    for(const w of words){const t=line?line+" "+w:w;if(ctx.measureText(t).width>288&&line){lines.push(line);line=w}else line=t}
    if(line)lines.push(line);
    if(lines.length*size*1.2<=200&&lines.every(l=>ctx.measureText(l).width<=288))break;
  }
  const lh=size*1.2,top=120-(lines.length-1)*lh/2;
  lines.forEach((l,i)=>ctx.fillText(l,160,top+i*lh,300));
  return c;
}
const titleUrls=new Map();
function titleImageUrl(text){
  if(!titleUrls.has(text)){if(titleUrls.size>200)titleUrls.clear();titleUrls.set(text,titleCanvas(text).toDataURL("image/png"))}
  return titleUrls.get(text);
}
async function titleImage(text){
  const blob=await new Promise(resolve=>titleCanvas(text).toBlob(resolve,"image/png"));
  return {blob,ext:".png"};
}
const shownImage=node=>node.noImage?{url:titleImageUrl(node.title.trim()||"Sans titre")}:node.image;
const coverShown=()=>state.coverNoImage?{url:titleImageUrl(state.name.trim()||"Mon pack")}:state.coverImage;

// Fenêtre « Recadrer » : flèches pour déplacer le cadre, + et − pour zoomer. Utilisable au doigt.
async function cropDialog(target){
  const node=target==="cover"?null:findNode(target)?.node;
  const current=target==="cover"?state.coverImage:node?.image;
  if(!current?.file&&!current?.blob)return;
  const source=current.file||current.blob;
  let img;
  try{img=await decodeImage(source)}catch{toast("Image illisible : choisissez-la à nouveau.");return}
  const crop={...CENTER,...(current.crop||{})};
  const body=`<canvas class="crop-view" width="320" height="240" aria-label="Aperçu du cadrage"></canvas>
    <div class="crop-pad">
      <button type="button" class="iconbtn" data-move="up" aria-label="Monter le cadre">↑</button>
      <button type="button" class="iconbtn" data-move="left" aria-label="Cadre vers la gauche">←</button>
      <button type="button" class="ghost" data-move="center">Centrer</button>
      <button type="button" class="iconbtn" data-move="right" aria-label="Cadre vers la droite">→</button>
      <button type="button" class="iconbtn" data-move="down" aria-label="Descendre le cadre">↓</button>
      <span class="crop-zoom"><button type="button" class="iconbtn" data-move="out" aria-label="Dézoomer">−</button><input type="range" class="crop-slider" min="1" max="4" step="0.05" aria-label="Zoom"><button type="button" class="iconbtn" data-move="in" aria-label="Zoomer">+</button></span>
    </div>
    <button type="button" class="export sheet-ok">Garder ce cadrage</button>`;
  const {dlg,close}=openSheet("Recadrer l'image","Le cadre montre ce qui sera affiché sur la boîte (en noir et blanc sur l'écran). Zoomez (molette, curseur ou + et −) pour rogner les bords, puis faites glisser l'image ou utilisez les flèches.",body);
  const view=dlg.querySelector(".crop-view"),ctx=view.getContext("2d",{alpha:false});
  const slider=dlg.querySelector(".crop-slider");
  const draw=()=>{drawCrop(ctx,img,crop);slider.value=String(crop.zoom)};draw();
  const clamp=v=>Math.max(-1,Math.min(1,Math.round(v*100)/100));
  slider.addEventListener("input",()=>{crop.zoom=Number(slider.value);draw()});
  // Glisser l'image au doigt ou à la souris.
  let dragPt=null;
  view.addEventListener("pointerdown",e=>{dragPt={x:e.clientX,y:e.clientY};view.setPointerCapture(e.pointerId);view.classList.add("dragging")});
  view.addEventListener("pointermove",e=>{
    if(!dragPt)return;
    const k=320/view.clientWidth,dx=(e.clientX-dragPt.x)*k,dy=(e.clientY-dragPt.y)*k;dragPt={x:e.clientX,y:e.clientY};
    const scale=Math.max(320/img.naturalWidth,240/img.naturalHeight)*crop.zoom,w=img.naturalWidth*scale,h=img.naturalHeight*scale;
    if(w>320.5)crop.x=Math.max(-1,Math.min(1,crop.x-dx*2/(320-w)));
    if(h>240.5)crop.y=Math.max(-1,Math.min(1,crop.y-dy*2/(240-h)));
    draw();
  });
  const stopDrag=()=>{dragPt=null;view.classList.remove("dragging")};
  view.addEventListener("pointerup",stopDrag);view.addEventListener("pointercancel",stopDrag);
  view.addEventListener("wheel",e=>{e.preventDefault();crop.zoom=Math.max(1,Math.min(4,Math.round(crop.zoom*(e.deltaY<0?1.1:1/1.1)*100)/100));draw()},{passive:false});
  dlg.querySelector(".crop-pad").addEventListener("click",e=>{
    const m=e.target.closest("[data-move]")?.dataset.move;if(!m)return;
    // Plus on zoome, plus chaque pas est fin.
    const step=0.25/Math.sqrt(crop.zoom);
    if(m==="left")crop.x=clamp(crop.x+step);
    if(m==="right")crop.x=clamp(crop.x-step);
    if(m==="up")crop.y=clamp(crop.y+step);
    if(m==="down")crop.y=clamp(crop.y-step);
    if(m==="in")crop.zoom=Math.min(4,Math.round(crop.zoom*1.2*100)/100);
    if(m==="out")crop.zoom=Math.max(1,Math.round(crop.zoom/1.2*100)/100);
    if(m==="center")Object.assign(crop,CENTER);
    draw();
  });
  dlg.querySelector(".sheet-ok").addEventListener("click",async()=>{
    const done=await loadImage(source instanceof File?source:new File([source],"image.png",{type:source.type||"image/png"}),crop);
    if(target==="cover")state.coverImage=done;else node.image=done;
    close();render();toast("Cadrage enregistré.");
  });
}

function validate(){
  const errors=[],add=(text,id)=>errors.push({text,id});
  if(!state.name.trim())add("Donnez un titre au pack.","pack");
  if(!state.coverImage&&!state.coverNoImage)add("Ajoutez l'image de couverture.","pack");
  if(!state.coverAudio&&!state.coverNoAudio)add("Faites prononcer le titre du pack.","pack");
  if(!state.root.menuAudio&&!state.root.noMenuAudio)add("Ajoutez l'annonce avant la liste.",state.root.id);
  const checkMenu=(menu,label)=>{
    if(!menu.items.length)add(`Ajoutez au moins un contenu dans « ${label} ».`,menu.id);
    menu.items.forEach((it,j)=>{
      const n=it.title.trim()||(it.kind==="menu"?`sous-menu ${j+1}`:`histoire ${j+1}`);
      if(!it.title.trim())add(`${it.kind==="menu"?"Nom de sous-menu":"Titre"} manquant dans « ${label} ».`,it.id);
      if(!it.titleAudio&&!it.noTitleAudio)add(`${n} : titre pas encore prononcé.`,it.id);
      if(!it.image&&!it.noImage)add(`${n} : image manquante.`,it.id);
      if(it.kind==="menu"){checkMenu(it,n);return}
      if(!it.audio?.file)add(`${n} : audio manquant.`,it.id);
      if(it.trimStart<0||it.trimEnd<0)add(`${n} : coupe invalide.`,it.id);
    });
  };
  checkMenu(state.root,"Menu principal");
  return errors;
}
function updateValidation(){
  scheduleSave();
  const errors=validate(), box=document.querySelector("#validation");
  if(!box)return;
  const n=countStories(state.root);
  box.innerHTML=errors.length
    ?`<h3>Avant d'exporter</h3><ul>${errors.slice(0,8).map(e=>`<li><button type="button" class="goto" data-goto="${e.id}">${esc(e.text)}</button></li>`).join("")}</ul>${errors.length>8?`<p class="more">Et ${errors.length-8} autre(s).</p>`:""}`
    :`<h3>Prêt à exporter</h3><p>${n} contenu${n>1?"s":""}. Testez le parcours, puis exportez.</p>`;
  box.className="check "+(errors.length?"invalid":"valid");
  document.querySelector("#exportBtn")?.classList.toggle("blocked",errors.length>0);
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


async function preparePack({forExport=false,onProgress=()=>{}}={}){
  const errors=validate();updateValidation();if(errors.length)throw new Error("Corrigez les points signalés avant de continuer.");
  const zip=new JSZip();
  const imageAsset=async img=>{if(!img)return null;return await addAsset(zip,img.blob,img.ext||".png")};
  const nodeImage=async it=>it.noImage?await titleImage(it.title.trim()||"Sans titre"):it.image;
  const voice=it=>it.noTitleAudio?null:it.titleAudio;
  const coverPicture=state.coverNoImage?await titleImage(state.name.trim()||"Mon pack"):state.coverImage;
  const countAudio=menu=>(menu.menuAudio&&!menu.noMenuAudio?1:0)+menu.items.reduce((n,it)=>n+(voice(it)?1:0)+(it.kind==="menu"?countAudio(it):(it.audio?.file?1:0)),0);
  const totalAudio=(state.coverAudio&&!state.coverNoAudio?1:0)+countAudio(state.root);let doneAudio=0;
  const audioAsset=async (file,label,a=0,b=0)=>{
    if(!file)return null;
    const report=p=>onProgress("Conversion audio "+(doneAudio+1)+"/"+totalAudio+(p>0?" ("+Math.round(p*100)+" %)":"")+" : "+label);
    report(0);
    let mp3;
    try{mp3=await convertAudio(file,{trimStart:a,trimEnd:b,onProgress:report})}
    catch(err){throw new Error("Audio illisible ou trop lourd : "+label+" ("+(err?.message||"erreur de décodage")+").")}
    doneAudio++;
    return await addAsset(zip,mp3,".mp3");
  };
  const coverImg=await imageAsset(coverPicture),coverSound=state.coverNoAudio?null:await audioAsset(state.coverAudio,"titre du pack",trimOf(state,"coverAudio").start,trimOf(state,"coverAudio").end);
  const stages=[],actions=[];
  let col=0;
  if(!state.packId)state.packId=uid();
  const version=forExport?state.packVersion+1:Math.max(1,state.packVersion);
  const cover=stage({name:"Couverture",type:"cover",image:coverImg,audio:coverSound,controls:controls(true,true,false,false,false),squareOne:true,x:0,y:0});
  cover.uuid=state.packId;
  stages.push(cover);
  // Construit un menu (annonce + liste d'options) et renvoie l'action qui l'ouvre.
  // home : transition du bouton Maison depuis ce menu (null = couverture), up : retour au menu parent.
  const buildMenu=async(menu,depth,home)=>{
    const group=menu.id,y=depth*3+1,entries=[];
    for(const it of menu.items)entries.push({it,image:await imageAsset(await nodeImage(it)),titleAudio:await audioAsset(voice(it),"titre de « "+(it.title.trim()||"sans titre")+" »",trimOf(it,"titleAudio").start,trimOf(it,"titleAudio").end)});
    const options=entries.map(e=>stage({name:e.it.title.trim(),type:"menu.optionstage",image:e.image,audio:e.titleAudio,controls:controls(true,true,true,false,false),groupId:group,home,x:col++,y:y+1}));
    const choose=action(depth?"Choix : "+menu.title.trim():"Choix des contenus","menu.optionsaction",options,group);
    actions.push(choose);
    let entry=choose;
    const prompt=menu.noMenuAudio?null:await audioAsset(menu.menuAudio,"annonce de « "+(depth?menu.title.trim():"Menu principal")+" »",trimOf(menu,"menuAudio").start,trimOf(menu,"menuAudio").end);
    if(prompt){
      const q=stage({name:depth?"Annonce : "+menu.title.trim():"Annonce",type:"menu.questionstage",audio:prompt,controls:controls(false,false,false,false,true),groupId:group,x:col,y});
      q.okTransition=transition(choose);
      entry=action(q.name,"menu.questionaction",[q],group);
      actions.push(entry);stages.push(q);
    }
    stages.push(...options);
    for(let i=0;i<entries.length;i++){
      const {it}=entries[i],back=transition(choose,i);
      if(it.kind==="menu"){options[i].okTransition=transition(await buildMenu(it,depth+1,back));continue}
      const s=stage({name:it.title.trim(),type:"story",audio:await audioAsset(it.audio.file,"« "+it.title.trim()+" »",it.trimStart,it.trimEnd),controls:controls(false,false,true,true,true),x:col++,y:y+2});
      s.groupId=s.uuid;s.okTransition=back;s.homeTransition=back;
      const a=action("Lecture : "+it.title.trim(),"story.storyaction",[s],s.uuid);
      actions.push(a);stages.push(s);options[i].okTransition=transition(a);
    }
    return entry;
  };
  cover.okTransition=transition(await buildMenu(state.root,0,null));
  const cleanStages=stages.map(s=>({uuid:s.uuid,name:s.name,type:s.type,groupId:s.groupId,position:s.position,...(s.squareOne?{squareOne:true}:{}),image:s.image,audio:s.audio,okTransition:s.okTransition,homeTransition:s.homeTransition,controlSettings:s.controlSettings}));
  const storyJson={format:"v1",title:state.name.trim(),...(state.description.trim()?{description:state.description.trim()}:{}),version,nightModeAvailable:false,stageNodes:cleanStages,actionNodes:actions};
  zip.file("story.json",JSON.stringify(storyJson,null,2));
  zip.file("thumbnail.png",coverPicture.blob);
  if(forExport)state.packVersion=version;
  return {zip,storyJson};
}

async function exportPack(){
  const btn=document.querySelector("#exportBtn");btn.disabled=true;btn.textContent="Préparation de l'archive…";
  try{
    const {zip}=await preparePack({forExport:true,onProgress:t=>btn.textContent=t});
    btn.textContent="Compression du ZIP…";
    const blob=await zip.generateAsync({type:"blob",compression:"DEFLATE",compressionOptions:{level:6}});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=(state.name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9_-]+/g,"-").replace(/^-+|-+$/g,"")||"pack")+".zip";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);toast("Archive ZIP générée.");
  }catch(err){console.error(err);toast("Erreur : "+(err.message||"impossible de générer le pack."))}
  finally{btn.disabled=false;btn.textContent="Exporter le pack"}
}

async function previewPack(){
  const btn=document.querySelector("#previewBtn");btn.disabled=true;btn.textContent="Préparation de l'aperçu…";
  try{const {zip,storyJson}=await preparePack({onProgress:t=>btn.textContent=t});openPreview(storyJson,zip)}
  catch(err){console.error(err);toast("Aperçu impossible : "+(err.message||"erreur de préparation."))}
  finally{btn.disabled=false;btn.textContent="Tester le parcours sur la boîte virtuelle"}
}

function openPreview(storyJson,zip){
  const old=document.querySelector("#previewOverlay");if(old)old.remove();
  const overlay=document.createElement("div");overlay.id="previewOverlay";overlay.className="preview-overlay";
  overlay.innerHTML=`
    <section class="preview-modal" role="dialog" aria-modal="true" aria-label="Prévisualisation du pack">
      <header class="preview-header"><div><h2>Tester le parcours</h2><p class="hint">Comme sur la boîte : molette, OK, Pause, Maison.</p></div><button class="iconbtn" id="closePreview" aria-label="Fermer">×</button></header>
      <div class="preview-layout">
        <div class="device-shell">
          <div class="device-screen" id="deviceScreen"><div class="screen-title">${esc(storyJson.title)}</div><div class="screen-hint">Appuyez sur OK</div></div>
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
  for(const s of stages)if(["menu.questionstage","story"].includes(s.type)&&!s.audio)diagnostics.push("Son manquant : "+(s.name||s.type));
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
    screen.innerHTML=`<div class="screen-content">${imageName?'<div class="screen-art" id="screenArt"></div>':''}<div class="screen-title">${esc(current.name||storyJson.title)}</div><div class="screen-hint">${isCover?'Accueil · OK pour commencer':isQuestion?'Annonce vocale avant la liste':isStory?'Lecture en cours':'Tournez la molette puis OK'}</div></div><div class="screen-footer">${isStory?'▶ LECTURE':isCover?'MENU PRINCIPAL':isQuestion?'MENU':'◀  ●  ▶'}</div>`;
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
function warnBig(f){if(isBigAudio(f))setTimeout(()=>toast("« "+f.name+" » pèse "+Math.round(f.size/1048576)+" Mo : la conversion peut saturer la mémoire d'une tablette ou d'un téléphone. Préférez un ordinateur, ou découpez le fichier."),50)}
function toast(msg){const t=document.querySelector("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),5000)}
async function init(){
  render();
  try{
    const draft=await loadDraft();
    if(draft?.data?.root){
      Object.assign(state,draft.data);
      const when=new Date(draft.savedAt).toLocaleString("fr-FR",{dateStyle:"short",timeStyle:"short"});
      saveStatus="Brouillon du "+when+" restauré.";
      render();
      if(hasContent())toast("Brouillon du "+when+" restauré. « Nouveau pack vide » pour repartir de zéro.");
    }
  }catch(err){console.error("Lecture du brouillon :",err);saveStatus="Brouillon illisible : la sauvegarde automatique repart de zéro."}
  restoring=false;setSaveStatus(saveStatus);
}
init();
