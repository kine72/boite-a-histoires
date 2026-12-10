import JSZip from "jszip";
import { synthesizePiper } from "./piper.js";
import { saveDraft, loadDraft, clearDraft } from "./draft.js";
import { convertAudio, isBigAudio } from "./audio.js";
import "./style.css";

const app = document.querySelector("#app");
const state = { name:"", description:"", coverImage:null, coverAudio:null, ttsVoice:"fr_FR-siwis-medium",packId:null,packVersion:0, piperStatus:"Premier lancement : téléchargement du modèle vocal (environ 64 Mo). Il sera ensuite conservé sur cet appareil.", root:null };
const uid = () => crypto.randomUUID();
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Toujours échappé : les noms de fichiers viennent de l'utilisateur ou du story.json d'un pack importé.
const fileLabel = f => f ? esc(f.name || "Audio généré par Piper") : "Aucun fichier";
// Arborescence du pack : un menu contient des histoires et des sous-menus, imbriqués à volonté.
const menuTemplate = (title="") => ({id:uid(),kind:"menu",title,image:null,titleAudio:null,menuText:"Choisis ton histoire",menuAudio:null,items:[]});
const itemTemplate = () => ({id:uid(),kind:"story",title:"",image:null,titleAudio:null,audio:null,trimStart:0,trimEnd:0});
state.root = menuTemplate("Menu principal");

// Sauvegarde automatique : chaque modification est écrite dans le navigateur peu après.
const DRAFT_KEYS=["name","description","coverImage","coverAudio","ttsVoice","packId","packVersion","root"];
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
  Object.assign(state,{name:"",description:"",coverImage:null,coverAudio:null,packId:null,packVersion:0,root:menuTemplate("Menu principal")});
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
  <header class="topbar"><div class="brandmark">A</div><div><div class="eyebrow">ATELIER LOCAL</div><h1>Atelier d'histoires</h1></div><div class="topnote" id="saveStatus">${esc(saveStatus)}</div><a class="helplink" href="mode-emploi/">Mode d'emploi</a></header>
  <main>
    <section class="intro"><div><p class="eyebrow">ÉDITEUR DE PACKS AUDIO</p><h2>Composez votre pack,<br><em>à votre rythme.</em></h2><p class="muted">Les images et les sons sont préparés directement dans votre navigateur.</p></div><div class="intro-stamp">STUdio<br><small>EXPORT ZIP</small></div></section>
    <section class="panel import-panel">
      <div class="section-head"><span class="step">ZIP</span><div><h3>Modifier un pack existant</h3><p>Ouvrir un pack ZIP pour retrouver ses histoires dans l'éditeur.</p></div></div>
      <div class="import-actions"><button class="btn secondary" id="importPackBtn" type="button">📦 Ouvrir un pack ZIP</button><button class="btn secondary" id="newPackBtn" type="button">Nouveau pack vide</button><span class="import-status" id="importStatus">Le pack original ne sera jamais modifié.</span></div>
      <input id="importPackFile" type="file" accept=".zip,application/zip" hidden>
    </section>
    <section class="panel">
      <div class="section-head"><span class="step">01</span><div><h3>Le pack</h3><p>Informations générales et écran d'accueil</p></div></div>
      <div class="grid two">
        <div class="pack-title-field"><label for="packName">Titre du pack *<input id="packName" value="${esc(state.name)}" placeholder="Ex. : Les aventures de Bluey"></label><p class="field-help">Ce texte sera affiché sur la couverture et prononcé à voix haute.</p><button class="btn primary tts-button" data-tts="cover">✦ Générer l’annonce vocale avec Piper</button><div class="fileline title-audio-status">${state.coverAudio ? "✓ Voix du titre prête : "+fileLabel(state.coverAudio) : "Aucune voix générée pour le moment."}</div><label class="manual-audio">Ou importer un enregistrement existant<input id="coverAudio" type="file" accept="audio/*"></label></div>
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
      <div class="section-head"><span class="step">02</span><div><h3>Menus et contenus</h3><p>Le menu principal peut contenir des histoires et des sous-menus (par exemple « Chansons »), eux-mêmes imbriquables. L'export reproduit exactement cette arborescence.</p></div></div>
      <div id="tree">${menuMarkup(state.root,0)}</div>
    </section>
    <section class="panel export-panel">
      <div class="section-head"><span class="step">03</span><div><h3>Vérifier et exporter</h3><p>Création de l'archive STUdio sur cet appareil.</p></div></div>
      <div class="notice"><strong>Traitement local</strong><br>Les images, les sons et la synthèse sont traités dans votre navigateur. Aucun texte ni contenu de pack n'est envoyé à un service distant.</div>
      <div id="validation" class="validation"></div>
      <div class="export-actions"><button class="btn secondary" id="previewBtn">▶ Prévisualiser la boîte</button><button class="btn primary" id="exportBtn">Préparer et télécharger le pack ZIP <span>↗</span></button></div>
      <p class="privacy">Vos fichiers ne sont pas téléversés. L'export est généré dans la mémoire de votre navigateur.</p>
    </section>
    <footer>ATELIER D'HISTOIRES (by VB) <span>Version du 08/12/2026</span></footer>
  </main>
  <div id="toast" role="status" aria-live="polite"></div>`;

  decorateFileInputs();
  bind();
  updateValidation();
}

// Remplace l'aspect du sélecteur natif (« Choose File », selon la langue du navigateur) par un bouton en français.
function decorateFileInputs(){
  app.querySelectorAll('input[type="file"]:not([hidden])').forEach(input=>{
    input.classList.add("file-native");
    const btn=document.createElement("span");btn.className="filebtn";btn.setAttribute("aria-hidden","true");
    const accept=input.getAttribute("accept")||"";
    btn.textContent=accept.startsWith("image")?"Choisir une image":"Choisir un fichier audio";
    input.after(btn);
  });
}

async function importPack(file){
  const status=document.querySelector("#importStatus");
  const hasDraft=state.name.trim()||state.coverImage||state.coverAudio||state.root.items.length;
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
    state.name=storyJson.title||file.name.replace(/\.zip$/i,"");
    state.description=storyJson.description||"";
    state.coverImage=await asImage(cover.image,{coverFallback:true});
    // Même identifiant et version suivante : Lunii-QT reconnaît le pack mis à jour au lieu d'en créer un nouveau.
    state.packId=cover.uuid||null;state.packVersion=Number(storyJson.version)||1;state.coverAudio=await asFile(cover.audio,"titre-pack.mp3","audio/mpeg");
    state.root=root;
    render();
    const refreshedStatus=document.querySelector("#importStatus");
    if(refreshedStatus)refreshedStatus.textContent="Pack ouvert : "+countStories(root)+" contenu(s) et "+countMenus(root)+" sous-menu(s) récupérés, arborescence conservée."+(skipped?" "+skipped+" option(s) de retour ignorée(s).":"")+(missing?" Attention : "+missing+" fichier(s) cité(s) dans story.json absent(s) du ZIP, à rajouter avant l'export.":"")+" Le ZIP original est intact.";
    toast("Pack ZIP chargé dans l'éditeur.");
  }catch(error){
    console.error("Import du pack ZIP :",error);
    status.textContent="Import impossible : "+(error.message||"fichier illisible.");
    toast("Import impossible : "+(error.message||"fichier illisible."));
  }
}

function nodeActions(id,j,count){
  return `<div class="inline-actions"><button class="iconbtn" data-action="up" data-node="${id}" title="Monter" ${j===0?"disabled":""}>↑</button><button class="iconbtn" data-action="down" data-node="${id}" title="Descendre" ${j===count-1?"disabled":""}>↓</button><button class="iconbtn danger" data-action="del" data-node="${id}" title="Supprimer">×</button></div>`;
}
function titleAndImageMarkup(node,label){
  return `<div class="upload"><strong>Voix automatique du titre</strong><small>Le texte saisi juste au-dessus sera prononcé par la voix Piper sélectionnée.</small><button class="btn primary tts-button" data-tts="title" data-node="${node.id}" type="button">✦ Générer « ${esc(node.title||label)} » avec Piper</button><div class="fileline">${node.titleAudio ? "✓ Voix du titre prête : "+fileLabel(node.titleAudio) : "Aucune voix générée."}</div><label class="manual-audio">Ou importer un enregistrement existant<input type="file" data-file="titleAudio" data-node="${node.id}" accept="audio/*"></label></div>
      <div class="upload"><label>Image *<input type="file" data-file="image" data-node="${node.id}" accept="image/*"></label><small>Conversion automatique en 320 × 240 RGB.</small><div class="fileline">${fileLabel(node.image?.file)}</div>${node.image?.url ? `<img class="thumb smallthumb" src="${node.image.url}" alt="">` : ""}</div>`;
}

function menuMarkup(menu,depth){
  const isRoot=depth===0;
  return `<div class="menu-node" data-menu="${menu.id}">
    <div class="grid two cat-files"><div class="upload"><label>${isRoot?"Annonce vocale avant la liste *":"Annonce vocale du sous-menu (facultative)"}<input type="file" data-file="menuAudio" data-node="${menu.id}" accept="audio/*"></label><small>${isRoot?"Ex. « Choisis ton histoire ou ta chanson ». Lue une fois après l'accueil, puis la liste s'affiche.":"Ex. « Choisis ta chanson ». Lue à l'ouverture du sous-menu. Sans annonce, la liste s'affiche directement."}</small><div class="fileline">${fileLabel(menu.menuAudio)}</div><label class="tts-text-label">Texte à prononcer<input data-field="menuText" data-node="${menu.id}" value="${esc(menu.menuText)}"></label><button class="btn small tts-button" data-tts="menu" data-node="${menu.id}" type="button">Générer l'annonce avec Piper</button></div></div>
    <div class="items-head"><h4>${isRoot?"Contenus du menu principal":"Contenus de ce sous-menu"}</h4><div class="inline-actions"><button class="btn small secondary" data-action="addstory" data-node="${menu.id}" type="button">＋ Histoire</button><button class="btn small secondary" data-action="addmenu" data-node="${menu.id}" type="button">＋ Sous-menu</button></div></div>
    <div class="items">${menu.items.map((it,j)=>it.kind==="menu"?submenuMarkup(menu,it,j,depth):itemMarkup(menu,it,j)).join("")}</div>
  </div>`;
}

function submenuMarkup(parent,sub,j,depth){
  return `<article class="category submenu" data-item="${sub.id}">
    <div class="item-top"><span class="item-number">${String(j+1).padStart(2,"0")}</span><span class="eyebrow">SOUS-MENU · NIVEAU ${depth+1}</span><input data-field="title" data-node="${sub.id}" value="${esc(sub.title)}" placeholder="Nom du sous-menu *">${nodeActions(sub.id,j,parent.items.length)}</div>
    <div class="grid two item-files">${titleAndImageMarkup(sub,"le nom du sous-menu")}</div>
    ${menuMarkup(sub,depth+1)}
  </article>`;
}

// Cartes repliables : seules les histoires ajoutées pendant la session s'ouvrent d'office.
const openItems=new Set();
const itemMissing=it=>[!it.title.trim(),!it.titleAudio,!it.image,!it.audio?.file].filter(Boolean).length;
function itemMarkup(parent,item,j){
  const missing=itemMissing(item);
  return `<details class="item" data-item="${item.id}" ${openItems.has(item.id)?"open":""}>
    <summary class="item-summary"><span class="item-number">${String(j+1).padStart(2,"0")}</span><span class="item-title">${esc(item.title.trim()||"Nouvelle histoire")}</span><span class="item-state ${missing?"todo":"ok"}">${missing?missing+" élément(s) à compléter":"Complet"}</span></summary>
    <div class="item-top"><input data-field="title" data-node="${item.id}" value="${esc(item.title)}" placeholder="Titre de l'histoire *" aria-label="Titre de l'histoire">${nodeActions(item.id,j,parent.items.length)}</div>
    <div class="grid two item-files">
      ${titleAndImageMarkup(item,"le titre")}
      <div class="upload audio-upload"><label>Audio du contenu *<input type="file" data-file="audio" data-node="${item.id}" accept="audio/*"></label><small>MP3, WAV ou autre format décodable par le navigateur.</small><div class="fileline">${fileLabel(item.audio?.file)}</div>
        ${item.audio ? `<audio controls src="${item.audio.url||(item.audio.url=URL.createObjectURL(item.audio.file))}"></audio><div class="trim"><label>Coupe début (s)<input type="number" min="0" step="0.1" data-field="trimStart" data-node="${item.id}" value="${item.trimStart}"></label><label>Coupe fin (s)<input type="number" min="0" step="0.1" data-field="trimEnd" data-node="${item.id}" value="${item.trimEnd}"></label></div>` : ""}
      </div>
    </div>
  </details>`;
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
  document.querySelector("#packDescription").addEventListener("input",e=>{state.description=e.target.value;scheduleSave()});
  document.querySelector("#newPackBtn").addEventListener("click",async()=>{
    if(hasContent()&&!confirm("Effacer le pack en cours et repartir de zéro ? Le brouillon enregistré sur cet appareil sera supprimé."))return;
    clearTimeout(saveTimer);dirty=false;
    try{await clearDraft()}catch(err){console.error(err)}
    resetPack();setSaveStatus("Nouveau pack. Le brouillon sera enregistré automatiquement.");render();
  });
  document.querySelector("#coverImage").addEventListener("change",async e=>{if(e.target.files[0]){state.coverImage=await loadImage(e.target.files[0]);render()}});
  document.querySelector("#coverAudio").addEventListener("change",e=>{state.coverAudio=e.target.files[0]||null;warnBig(state.coverAudio);render()});
  document.querySelector("#piperVoice").addEventListener("change",e=>{state.ttsVoice=e.target.value;scheduleSave()});
  document.querySelector("#piperTest").addEventListener("click",testPiperVoice);
  const tree=document.querySelector("#tree");
  tree.addEventListener("toggle",e=>{const d=e.target;if(d.matches?.("details.item"))d.open?openItems.add(d.dataset.item):openItems.delete(d.dataset.item)},true);
  tree.addEventListener("input",e=>{
    const f=e.target.dataset.field;if(f!=="title"&&f!=="menuText")return;
    const hit=findNode(e.target.dataset.node);if(!hit)return;
    hit.node[f]=e.target.value;updateValidation();
    if(f==="title"){const card=e.target.closest(".item");if(card)card.querySelector(".item-title").textContent=e.target.value.trim()||"Nouvelle histoire"}
  });
  tree.addEventListener("change",async e=>{
    const el=e.target,hit=findNode(el.dataset.node);if(!hit)return;
    const node=hit.node;
    if(el.dataset.field==="trimStart"||el.dataset.field==="trimEnd"){node[el.dataset.field]=Math.max(0,Number(el.value)||0);scheduleSave();return}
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
    if(action==="addmenu"){node.items.push({...menuTemplate(""),menuText:"Choisis ta chanson"});render();return}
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
  if(!state.root.menuAudio)errors.push("Ajoutez l’annonce vocale qui précède la liste des titres.");
  const checkMenu=(menu,label)=>{
    if(!menu.items.length)errors.push(`Ajoutez au moins un contenu dans « ${label} ».`);
    menu.items.forEach((it,j)=>{
      const n=it.title.trim()||(it.kind==="menu"?`sous-menu ${j+1}`:`contenu ${j+1}`);
      if(!it.title.trim())errors.push(`${it.kind==="menu"?"Nom de sous-menu":"Titre"} manquant dans « ${label} ».`);
      if(!it.titleAudio)errors.push(`Voix du titre manquante : ${n}.`);
      if(!it.image)errors.push(`Image manquante : ${n}.`);
      if(it.kind==="menu"){checkMenu(it,n);return}
      if(!it.audio)errors.push(`Audio manquant : ${n}.`);
      if(it.trimStart<0||it.trimEnd<0)errors.push(`Coupe invalide : ${n}.`);
    });
  };
  checkMenu(state.root,"Menu principal");
  return errors;
}
function updateValidation(){
  scheduleSave();
  const errors=validate(), box=document.querySelector("#validation");
  if(!box)return;
  box.innerHTML=errors.length?`<strong>${errors.length} point(s) à corriger</strong><ul>${errors.slice(0,8).map(x=>`<li>${esc(x)}</li>`).join("")}</ul>${errors.length>8?`<small>Et ${errors.length-8} autre(s).</small>`:""}`:"<strong>Tout est prêt pour la génération.</strong>";
  box.className="validation "+(errors.length?"invalid":"valid");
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
  const countAudio=menu=>(menu.menuAudio?1:0)+menu.items.reduce((n,it)=>n+(it.titleAudio?1:0)+(it.kind==="menu"?countAudio(it):(it.audio?.file?1:0)),0);
  const totalAudio=(state.coverAudio?1:0)+countAudio(state.root);let doneAudio=0;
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
  const coverImg=await imageAsset(state.coverImage),coverSound=await audioAsset(state.coverAudio,"titre du pack");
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
    for(const it of menu.items)entries.push({it,image:await imageAsset(it.image),titleAudio:await audioAsset(it.titleAudio,"titre de « "+(it.title.trim()||"sans titre")+" »")});
    const options=entries.map(e=>stage({name:e.it.title.trim(),type:"menu.optionstage",image:e.image,audio:e.titleAudio,controls:controls(true,true,true,false,false),groupId:group,home,x:col++,y:y+1}));
    const choose=action(depth?"Choix : "+menu.title.trim():"Choix des contenus","menu.optionsaction",options,group);
    actions.push(choose);
    let entry=choose;
    const prompt=await audioAsset(menu.menuAudio,"annonce de « "+(depth?menu.title.trim():"Menu principal")+" »");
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
  zip.file("thumbnail.png",state.coverImage.blob);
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
  finally{btn.disabled=false;btn.innerHTML='Préparer et télécharger le pack ZIP <span>↗</span>'}
}

async function previewPack(){
  const btn=document.querySelector("#previewBtn");btn.disabled=true;btn.textContent="Préparation de l'aperçu…";
  try{const {zip,storyJson}=await preparePack({onProgress:t=>btn.textContent=t});openPreview(storyJson,zip)}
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
