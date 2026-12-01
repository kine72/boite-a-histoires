let activeSession=null;
let activeVoice=null;

export async function synthesizePiper(text,{voiceId="fr_FR-siwis-medium",onProgress=()=>{}}={}){
  const clean=String(text||"").trim();
  if(!clean)throw new Error("Le texte à prononcer est vide.");
  if(!activeSession||activeVoice!==voiceId){
    const {TtsSession}=await import("@realtimex/piper-tts-web");
    if(!TtsSession)throw new Error("Le moteur Piper n'a pas pu être chargé.");
    activeSession=new TtsSession({
      voiceId,
      allowLocalModels:true,
      fallbackStrategy:"auto",
      progress:progress=>onProgress(progress)
    });
    activeVoice=voiceId;
  }
  return await activeSession.predict(clean);
}
