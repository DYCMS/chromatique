'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {verifierContrat} = require('../audit-tests/testeur-commun.cjs');
const {checkStableSecrets} = require('../audit-tests/stable-secret.cjs');
const {apiCases} = require('./api-ecran.cjs');
const expectedFiles = require('./empreintes.json');
const base = 'https://oririii.github.io/Code-secret/';
const testURL = new URL(base);
testURL.searchParams.set('atelier','1');
testURL.searchParams.set('test','1');
const palette = ['rouge','bleu','vert','jaune','orange','violet'];
const secret = ['rouge','rouge','bleu','vert'];
const wrong = Array(4).fill('orange');
const result = {url:base, runId:process.env.GITHUB_RUN_ID, source:'78465fa5c894f13202405243fd4194d5e0909736',
  tester:process.env.GITHUB_SHA, started:new Date().toISOString(), rows:[], requests:[], errors:[]};
function score(secret,guess) {
  const exact = guess.filter((color,i)=>color===secret[i]).length;
  const total = palette.reduce((n,col)=>n+Math.min(secret.filter(v=>v===col).length,guess.filter(v=>v===col).length),0);
  return [exact,total-exact];
}
async function record(id,action,expected,fn) {
  try {result.rows.push({id,action,expected,status:'PASS',observed:await fn()});}
  catch(e) {result.rows.push({id,action,expected,status:'FAIL',observed:String(e.stack||e)});}
}
let browser;
async function open(test=true,mobile=false) {
  const ctx = await browser.newContext({serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1365,height:900}});
  const p = await ctx.newPage();
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>result.errors.push(String(e)));
  p.on('request',r=>{if(r.method()!=='GET'||['fetch','xhr','eventsource'].includes(r.resourceType()))result.requests.push({method:r.method(),type:r.resourceType(),url:r.url()});});
  p.on('websocket',ws=>result.requests.push({type:'websocket',url:ws.url()}));
  const response=await p.goto(test?testURL.href:base,{waitUntil:'networkidle'});
  assert.equal(response.status(),200);
  if(test) await p.waitForFunction(()=>Boolean(window.codeSecretTest),null,{timeout:12000});
  return p;
}
async function readState(p){return p.evaluate(()=>window.codeSecretTest.getState());}
async function start(p,code=secret){return p.evaluate(s=>window.codeSecretTest.startGame({secret:s}),code);}
async function submit(p,guess){return p.evaluate(g=>window.codeSecretTest.submitGuess(g),guess);}
async function fill(p,guess){for(const [i,v] of guess.entries())await p.locator('#color-'+(i+1)).selectOption(v);}
async function readRows(p){return p.locator('#history li').evaluateAll(rows=>rows.map(row=>({
  guess:[...row.querySelectorAll('.color-chip')].map(e=>e.innerText.trim()),
  result:row.querySelector('.indices').innerText.match(/\d+/g).map(Number)
})));}
async function version(p) {
  const files=[];
  for(const [name,gitBlob] of Object.entries(expectedFiles)) {
    const reply=await p.request.get(new URL(name,base).href,{headers:{'Cache-Control':'no-cache'}});
    const body=await reply.body();
    const hash=crypto.createHash('sha1').update('blob '+body.length+'\0').update(body).digest('hex');
    files.push({name,status:reply.status(),size:body.length,gitBlob,observedBlob:hash,
      sha256:crypto.createHash('sha256').update(body).digest('hex')});
  }
  return files;
}
async function interfaceTests() {
  const normal=await open(false);
  await record('ACCES-normal','Ouvrir le jeu sans paramètre de test.','API absente et quatre sélecteurs prêts à être activés via Nouvelle partie.',async()=>{
    const value=await normal.evaluate(()=>({api:typeof window.codeSecretTest,selects:document.querySelectorAll('select').length,
      validationDisabled:document.querySelector('#validate').disabled,version:document.querySelector('footer').innerText}));
    assert.equal(value.api,'undefined'); assert.equal(value.selects,4); return value;
  });
  await record('GUIDE','Lire les règles et les explications visibles avant le premier coup.','Les textes de règles, le pied de page et la consigne de démarrage sont visibles.',async()=>{
    const texts={};for(const [key,selector] of Object.entries({rules:'aside.notice',hint:'.hint',footer:'footer',feedback:'#feedback',legend:'.intro'})){
      const el=normal.locator(selector);assert.ok(await el.isVisible());texts[key]=await el.innerText();
    }return texts;
  });
  await record('NORMAL-jeu','Résoudre par les commandes visibles, en filtrant les 1 296 secrets compatibles avec les indices.','Chaque historique correspond aux coups effectués et à un même secret ; à la fin le message et le blocage correspondent au dernier indice.',async()=>{
    await normal.locator('#restart').click();
    let candidates=Array.from({length:1296},(_,n)=>[216,36,6,1].map(x=>palette[Math.floor(n/x)%6]));
    const trace=[];let seen=[];
    for(let n=0;n<10;n++){
      const guess=candidates[Math.floor(candidates.length/2)];
      await fill(normal,guess);await normal.locator('#validate').click();const rows=await readRows(normal);
      assert.equal(rows.length,n+1);assert.deepEqual(rows.slice(0,-1),seen);assert.deepEqual(rows.at(-1).guess,guess);
      const hint=rows.at(-1).result;
      candidates=candidates.filter(code=>String(score(code,guess))===String(hint));assert.ok(candidates.length);
      trace.push({guess,hint,remaining:candidates.length});seen=rows;
      if(hint[0]===4)break;
    }
    const won=trace.at(-1).hint[0]===4;
    assert.equal(await normal.locator('#validate').isDisabled(),true);
    const message=await normal.locator('#feedback').innerText();assert.match(message,won?/trouvé|bravo/i:/épuis|perd/i);
    assert.equal(await normal.locator('#attempts').innerText(),trace.length+' / 10');
    return {won,message,trace};
  });
  await normal.context().close();
  const p=await open();
  await record('VER-avant','Télécharger les quatre fichiers du site et relever la version affichée.','Quatre HTTP 200 ; mêmes octets que les quatre fichiers du commit de référence.',async()=>{
    result.filesBefore=await version(p);
    assert.ok(result.filesBefore.every(f=>f.status===200&&f.gitBlob===f.observedBlob));
    return {version:await p.locator('footer').innerText(),files:result.filesBefore};
  });
  await record('ACCES-recharge','Conserver un paramètre existant, jouer un coup, puis actualiser la page.','État not-started, zéro essai, historique vide et trois last… à null après rechargement.',async()=>{
    await start(p);await submit(p,wrong);await p.reload();await p.waitForFunction(()=>window.codeSecretTest);
    const s=await readState(p);assert.equal(s.status,'not-started');assert.equal(s.attempts,0);assert.deepEqual(s.history,[]);
    assert.deepEqual([s.lastError,s.lastGuess,s.lastResult],[null,null,null]);assert.equal(new URL(p.url()).searchParams.get('atelier'),'1');return s;
  });
  await record('UI-saisie','Modifier la deuxième position puis refuser les saisies de zéro à trois couleurs avec une ligne déjà enregistrée.','Zéro essai pour l’édition ; quatre refus expliqués sans perte de la première ligne. Les six options sont nommées dans les quatre listes.',async()=>{
    await start(p);await fill(p,['rouge','vert','rouge','vert']);
    await p.locator('#color-2').selectOption('bleu');assert.equal((await readState(p)).attempts,0);
    const opt=await p.locator('select').evaluateAll(ss=>ss.map(s=>[...s.options].filter(o=>o.value).map(o=>[o.value,o.text])));
    for(const list of opt){assert.deepEqual(list.map(o=>o[0]),palette);assert.deepEqual(list.map(o=>o[1].toLowerCase()),palette);}
    await p.locator('#validate').click();const first=await readState(p);
    assert.deepEqual(first.lastResult,{wellPlaced:2,misplaced:2});
    const history=await readRows(p),refusals=[];
    for(let n=0;n<4;n++) {
      await fill(p,Array.from({length:4},(_,i)=>i<n?palette[i]:''));
      await p.locator('#validate').click();const s=await readState(p);
      assert.equal(s.attempts,1);assert.deepEqual(s.history,first.history);assert.deepEqual(await readRows(p),history);
      assert.equal(s.lastError.code,'invalid-length');const msg=await p.locator('#error').innerText();assert.ok(msg.trim());refusals.push({n,msg});
    }return {options:opt,first,refusals};
  });
  await record('UI-mixte','Alterner API et bouton pendant dix coups, avec un refus à neuf essais.','Historique complet identique au modèle après chaque coup ; neuf lignes après le refus ; victoire au dixième.',async()=>{
    await start(p);const history=[], details=[];
    for(let n=1;n<=10;n++){
      const g=n===10?secret:[palette[n%6],palette[(n+1)%6],palette[(n+4)%6],palette[(n+2)%6]];
      if(n%2)await submit(p,g);else{await fill(p,g);await p.locator('#validate').click();}
      history.push({guess:g,result:score(secret,g)});const s=await readState(p);assert.equal(s.attempts,n);assert.equal(s.lastError,null);
      assert.deepEqual(s.history.map(h=>({guess:h.guess,result:[h.result.wellPlaced,h.result.misplaced]})),history);
      assert.deepEqual(await readRows(p),history);assert.equal(s.status,n===10?'won':'playing');
      assert.equal(await p.locator('#attempts').innerText(),n+' / 10');details.push({turn:n,via:n%2?'API':'bouton',guess:g,indices:history.at(-1).result,status:s.status});
      if(n===9){await p.locator('#color-1').selectOption('');await p.locator('#validate').click();assert.equal((await readState(p)).attempts,9);assert.deepEqual(await readRows(p),history);}
    }
    const victory=await p.locator('#feedback').innerText();assert.match(victory,/bravo|trouvé/i);
    assert.ok(await p.locator('#validate').isDisabled());return {details,victory};
  });
  for (const won of [true,false]) await record('UI-fin-'+(won?'gain':'perte'),'Finir la partie, relire l’écran, tenter un coup et cliquer Nouvelle partie.',
    'Le dernier statut est visible ; la fin bloque la saisie ; reprise à zéro, sélecteurs vides et utilisables.',async()=>{
    await start(p);
    for(let i=0;i<(won?1:10);i++){await fill(p,won?secret:wrong);await p.locator('#validate').click();}
    const s=await readState(p), feedback=await p.locator('#feedback').innerText(), rows=await readRows(p);
    assert.equal(s.status,won?'won':'lost');assert.match(feedback,won?/trouvé|bravo/i:/épuis|perd/i);
    assert.equal(rows.length,won?1:10);assert.equal(await p.locator('select:disabled').count(),4);assert.ok(await p.locator('#validate').isDisabled());
    await p.locator('#validate').evaluate(e=>e.click());assert.deepEqual(await readRows(p),rows);
    const after=await submit(p,secret);assert.equal(after.lastError.code,'game-finished');assert.deepEqual(after.history,s.history);
    await p.locator('#restart').click();const fresh=await readState(p);
    assert.equal(fresh.status,'playing');assert.equal(fresh.attempts,0);assert.deepEqual(await readRows(p),[]);
    assert.deepEqual(await p.locator('select').evaluateAll(es=>es.map(e=>e.value)),['','','','']);
    assert.equal(await p.locator('select:enabled').count(),4);assert.equal(fresh.lastError,null);return {feedback,final:s.status,attempts:s.attempts,restart:fresh};
  });
  await record('UI-secret','Comparer le texte de l’écran avec deux secrets différents produisant exactement la même série d’indices.','Texte visible identique au démarrage et après chacun des dix coups, jusque dans la défaite. Les deux secrets ne sont jamais renvoyés séparément dans l’état. ',async()=>{
    const traces=[];
    for(const chosen of [secret,['vert','rouge','rouge','bleu']]){
      await start(p,chosen);const views=[];
      for(let i=0;i<=10;i++){
        if(i)await submit(p,wrong);
        const s=await readState(p);assert.ok(!('solution' in s)&&!('secret' in s));
        const text=(await p.locator('main').innerText()).replace(/\b\d{2}:\d{2}\b/g,'[temps]');
        views.push(crypto.createHash('sha256').update(text).digest('hex'));
      }traces.push(views);
    }assert.deepEqual(traces[0],traces[1]);return {screensPerSecret:11,displayHashes:traces};
  });
  await p.context().close();
  const key=await open();
  await record('CLAVIER','Depuis une page neuve, atteindre Nouvelle partie par Tab puis jouer quatre rouges au clavier.','Sans clic ni placement artificiel du focus, le coup est validé et quatre couleurs entrent dans l’historique.',async()=>{
    await key.keyboard.press('Tab');let active=await key.evaluate(()=>document.activeElement.id);
    for(let i=0;active!=='restart'&&i<12;i++){await key.keyboard.press('Tab');active=await key.evaluate(()=>document.activeElement.id);}
    assert.equal(active,'restart');await key.keyboard.press('Enter');
    const path=[];
    for(let i=1;i<=4;i++){path.push(await key.evaluate(()=>document.activeElement.id));assert.equal(path.at(-1),'color-'+i);await key.keyboard.press('ArrowDown');await key.keyboard.press('Tab');}
    assert.equal(await key.evaluate(()=>document.activeElement.id),'validate');await key.keyboard.press('Enter');const s=await readState(key);
    assert.equal(s.attempts,1);assert.deepEqual(s.lastGuess,Array(4).fill('rouge'));return {path,state:s};
  });await key.context().close();
  const m=await open(true,true);
  await record('MOBILE','Écran émulé de 390 × 844 ; toucher Nouvelle partie et Valider, puis recommencer après la victoire.','Pas de débordement horizontal, résultat 2/2 et historique visible. Les valeurs des listes sont réglées par automatisation.',async()=>{
    await m.locator('#restart').tap();assert.equal((await readState(m)).status,'playing');await start(m);
    await fill(m,['rouge','bleu','rouge','vert']);await m.locator('#validate').tap();const s=await readState(m);
    assert.deepEqual(s.lastResult,{wellPlaced:2,misplaced:2});assert.equal(await m.locator('#history li').isVisible(),true);
    const widths=await m.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);assert.ok(widths[1]<=widths[0]+1);
    await fill(m,secret);await m.locator('#validate').tap();assert.equal((await readState(m)).status,'won');
    await m.locator('#restart').tap();assert.equal((await readState(m)).attempts,0);return {widths,first:s,restarted:true};
  });await m.context().close();
  const timer=await open();
  await record('CHRONO','Avancer une horloge de navigateur contrôlée ; tester avant et après cinq minutes, victoire, arrêt et remise à zéro.',
    '04:59 sans urgence ; 05:01 avec avertissement et zéro essai. Victoire toujours possible, temps figé après la fin, nouveau départ à 00:00.',async()=>{
    await timer.clock.install({time:new Date('2026-01-01T12:00:00Z')});
    await timer.clock.pauseAt(new Date('2026-01-01T12:00:05Z'));
    await start(timer);await timer.clock.fastForward(299000);
    const first=await timer.locator('#timer').innerText();assert.equal(first,'04:59');
    assert.equal(await timer.locator('#timer-notice').innerText(),'');
    await timer.clock.fastForward(2000);const second=await timer.locator('#timer').innerText();assert.equal(second,'05:01');
    const notice=await timer.locator('#timer-notice').innerText();assert.ok(notice.trim());assert.equal((await readState(timer)).attempts,0);
    assert.equal((await submit(timer,secret)).status,'won');await timer.clock.fastForward(3000);assert.equal(await timer.locator('#timer').innerText(),second);
    await start(timer);assert.equal(await timer.locator('#timer').innerText(),'00:00');return {first,second,notice,stoppedAt:second,restart:'00:00'};
  });await timer.context().close();
}
async function main() {
  browser=await chromium.launch({headless:true});
  result.browser=browser.version();result.node=process.version;
  await interfaceTests();
  let p=await open();
  const extra=await p.evaluate(apiCases);result.rows.push(...extra.rows);
  await record('FIXE-01','Résoudre 30 parties sans secret imposé et recalculer l’ensemble des candidats à chaque tour.',
    'Au moins un code explique tous les indices de chaque partie. Une victoire identifie un code unique.',()=>p.evaluate(checkStableSecrets));
  await p.context().close();p=await open();
  console.log('Exécution du testeur commun sur la page publiée.');
  const common=await p.evaluate(verifierContrat,{exhaustive:true});result.rows.push(...common);
  await record('VER-apres','Retélécharger les quatre ressources à la fin des parties.','Les quatre empreintes restent identiques.',async()=>{
    result.filesAfter=await version(p);assert.deepEqual(result.filesAfter,result.filesBefore);return result.filesAfter;
  });
  await record('RESEAU','Relever les requêtes applicatives et les erreurs de page pendant les parcours.', 'Aucun fetch, XHR, WebSocket, EventSource, appel non GET ou erreur JavaScript observé.',()=>{
    assert.deepEqual(result.errors,[]);assert.deepEqual(result.requests,[]);return {requests:result.requests,errors:result.errors};
  });
}
main().catch(e=>{result.blocked=String(e.stack||e);}).finally(async()=>{
  if(browser)await browser.close();
  result.finished=new Date().toISOString();
  fs.writeFileSync('observations.json',JSON.stringify(result));
});
