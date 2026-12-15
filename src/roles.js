// Les packs STUdio « génériques » (exportés par STUdio, Lunii-QT ou trouvés en ligne)
// marquent tous leurs écrans "stage" et la couverture squareOne. On leur redonne
// les rôles qu'écrit l'éditeur, d'après leurs réglages de boutons.
// Les types déjà précis (packs de l'éditeur) ne sont jamais modifiés.
export function stageRole(stage){
  if(stage.type&&stage.type!=="stage")return stage.type;
  if(stage.squareOne)return "cover";
  const c=stage.controlSettings||{};
  if(c.pause)return "story";
  if(c.autoplay&&!c.wheel&&stage.okTransition?.actionNode)return "menu.questionstage";
  return "menu.optionstage";
}
export function normalizeStory(story){
  if(Array.isArray(story?.stageNodes))for(const stage of story.stageNodes)stage.type=stageRole(stage);
  return story;
}
