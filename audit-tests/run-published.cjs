/* Usage: CHROMATIQUE_URL=https://.../ node audit-tests/run-published.cjs */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const {apiCases,scoringCases}=require('./api-cases.cjs');
const {checkStableSecrets}=require('./stable-secret.cjs');
const C=['rouge','bleu','vert','jaune','orange','violet'];
const BASE=process.env.CHROMATIQUE_URL||'https://dycms.github.io/chromatique/';
const OUT=process.env.AUDIT_OUTPUT||'audit-output';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const enc=a=>a.reduce((n,c)=>n*6+(typeof c==='number'?c:C.indexOf(c)),0);
const code=n=>[Math.floor(n/216)%6,Math.floor(n/36)%6,Math.floor(n/6)%6,n%6].map(i=>C[i]);
function oracle(s,g){let wellPlaced=0;const a=[],b=[];for(let i=0;i<4;i++){if(s[i]===g[i])wellPlaced++;else{a.push(s[i]);b.push(g[i]);}}function match(i,mask){if(i===a.length)return 0;let best=match(i+1,mask);for(let j=0;j<b.length;j++)if(!(mask&(1<<j))&&a[i]===b[j])best=Math.max(best,1+match(i+1,mask|(1<<j)));return best;}return {wellPlaced,misplaced:match(0,0)};}
const report={schemaVersion:1,game:'Chromatique',url:BASE,startedAt:new Date().toISOString(),sourceCommit:process.env.SOURCE_COMMIT||'cc716c834987b47cf7535e5092ce6d992a47d553',runnerCommit:process.env.GITHUB_SHA||null,runURL:process.env.GITHUB_ACTIONS?`https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`:null,rows:[],scoring:[],fingerprints:{},requests:[],pageErrors:[],limitations:[]};
let browser;
let scoringCount=0,scoringFailed=0;
const traceFiles=[];
async function test(id,action,expected,fn){const t=Date.now();try{const observed=await fn();report.rows.push({id,series:id.split('-')[0],action,expected,status:'PASS',observed:observed??'Assertions exécutées sans écart.',durationMs:Date.now()-t});}catch(e){report.rows.push({id,series:id.split('-')[0],action,expected,status:'FAIL',observed:String(e.stack||e),durationMs:Date.now()-t});}console.log(id,report.rows.at(-1).status);}
const url=(testMode=true)=>{const u=new URL(BASE);u.searchParams.set('audit','20261202');if(testMode)u.searchParams.set('test','1');else u.searchParams.delete('test');return u.href;};
async function fresh({mobile=false,testMode=true}={}){
  const context=await browser.newContext({serviceWorkers:'block',viewport:mobile?{width:393,height:851}:{width:1365,height:900},isMobile:mobile,hasTouch:mobile,extraHTTPHeaders:{'Cache-Control':'no-cache'}});
  const page=await context.newPage();
  page.on('pageerror',e=>report.pageErrors.push({message:e.message,url:page.url()}));
  page.on('request',r=>{if(['fetch','xhr','websocket','eventsource'].includes(r.resourceType())||r.method()!=='GET')report.requests.push({url:r.url(),method:r.method(),type:r.resourceType()});});
  await page.goto(url(testMode),{waitUntil:'networkidle'});
  await page.waitForFunction(mode=>mode?Boolean(window.codeSecretTest):document.querySelectorAll('#slots select').length===4,testMode);
  return {context,page};
}
async function state(page){return page.evaluate(()=>window.codeSecretTest.getState());}
async function start(page,secret=['rouge','rouge','bleu','vert']){return page.evaluate(s=>window.codeSecretTest.startGame({secret:s}),secret);}
async function submit(page,guess){return page.evaluate(g=>window.codeSecretTest.submitGuess(g),guess);}
async function fill(page,g){for(let i=0;i<g.length;i++)await page.locator('#color-'+i).selectOption(g[i]);}
async function fingerprint(page,label){const records=[];for(const f of ['index.html','game.js','extensions.js','app.js','styles.css','manifest.webmanifest']){const response=await page.context().request.get(new URL(f,BASE).href,{headers:{'Cache-Control':'no-cache'}});assert.equal(response.status(),200,f);const buffer=await response.body();let reference=null;try{reference=sha(await fs.readFile(path.resolve(f)));}catch{}records.push({path:f,status:response.status(),bytes:buffer.length,sha256:sha(buffer),checkoutSHA256:reference,matchesCheckout:reference===null?null:reference===sha(buffer)});}report.fingerprints[label]=records;return records;}
(async()=>{
  await fs.mkdir(OUT,{recursive:true});
  browser=await chromium.launch({headless:true});report.environment={browser:browser.version(),node:process.version,platform:process.platform,architecture:process.arch,serviceWorkers:'bloqués, contexte neuf par parcours',desktop:'1365 × 900',mobile:'393 × 851, émulation tactile Chromium'};
  let {page,context}=await fresh();
  await test('VER-01','Comparer les six fichiers publics téléchargés par HTTPS au checkout de la version source.','Chaque réponse vaut 200 et possède exactement le SHA-256 du fichier du commit source.',async()=>{const r=await fingerprint(page,'before');assert.ok(r.every(x=>x.matchesCheckout===true));return r;});
  const first=await page.evaluate(apiCases);report.rows.push(...first.rows);console.log('Cas API terminés',first.rows.length);
  const portable = await fresh();
  try {
    const {verifierContrat} = require('./testeur-commun.cjs');
    const portableRows = await portable.page.evaluate(verifierContrat, {exhaustive: false});
    report.rows.push(...portableRows);
  } finally {
    await portable.context.close();
  }
  await test('FIXE-01', 'Jouer 30 parties sans code imposé. Après chaque coup, filtrer les 1 296 secrets possibles à partir de tous les indices et relire tout l’historique.', 'Au moins un même secret explique tous les coups de chaque partie. Une victoire identifie un seul code qui explique chaque indice passé.', () => page.evaluate(checkStableSecrets));
  // Toutes les partitions positionnelles d'un secret de longueur 4 (15), noms canoniques.
  const patterns=[];function grow(a){if(a.length===4){patterns.push(a);return;}for(let i=0;i<=Math.max(...a)+1;i++)grow([...a,i]);}grow([0]);assert.equal(patterns.length,15);
  const seen=new Set();
  async function score(series,pairs,scope){
    const r=await page.evaluate(scoringCases,{series,pairs});
    for(const [si,gi]of pairs)seen.add(si*1296+gi);
    const {traces:ts,...summary}=r;report.scoring.push({...summary,scope});
    const traceData=Buffer.from(JSON.stringify({schema:['secretIndex','guessIndex','expectedWellPlaced','expectedMisplaced','observedWellPlaced','observedMisplaced','pass1fail0'],palette:C,codeIndex:'base 6, quatre chiffres de gauche à droite',traces:ts.map((v,i)=>({id:`${series}-${String(i+1).padStart(5,'0')}`,v}))}));
    const gz=zlib.gzipSync(traceData,{level:9});const file=`scoring-${series}.json.gz`;
    await fs.writeFile(path.join(OUT,file),gz);
    traceFiles.push({file,sha256:sha(gz),uncompressedSHA256:sha(traceData),records:ts.length});
    scoringCount+=ts.length;scoringFailed+=r.failed;
    report.rows.push({id:series,series:'SCORE',action:scope,expected:'Indices par appariement injectif indépendant, puis 1 essai, historique, statut et DOM cohérents après résolution.',status:r.failed===0&&r.executed===r.planned?'PASS':'FAIL',observed:{planned:r.planned,executed:r.executed,passed:r.passed,failed:r.failed,samples:ts.filter((_,i)=>[0,1,Math.floor(ts.length/2),ts.length-1].includes(i)),failures:r.failures},durationMs:r.durationMs});
    console.log(series,r.executed,r.failed,`${r.durationMs} ms`);
  }
  if(process.env.AUDIT_EXHAUSTIVE==='1') {
    for(let first=0;first<1296;first+=16){
      const pairs=[];for(let si=first;si<first+16;si++)for(let gi=0;gi<1296;gi++)pairs.push([si,gi]);
      await score(`SCORE-F${String(first/16+1).padStart(3,'0')}`,pairs,`Secrets d’indices ${first} à ${first+15}, chacun contre les 1 296 propositions.`);
    }
  } else {
    for(let i=0;i<patterns.length;i++)await score(`SCORE-P${String(i+1).padStart(2,'0')}`,Array.from({length:1296},(_,g)=>[enc(patterns[i]),g]),`Secret canonique ${patterns[i].join('')} contre les 1 296 propositions possibles.`);
    for(let c=0;c<6;c++)await score(`SCORE-C${c+1}`,Array.from({length:1296},(_,s)=>[s,enc([c,c,c,c])]),`Tous les 1 296 secrets contre quatre ${C[c]}.`);
    await score('SCORE-EXACT',Array.from({length:1296},(_,s)=>[s,s]),'Chacun des 1 296 secrets joué exactement.');
  }
  report.pairCoverage={executed:scoringCount,unique:seen.size,universe:6**8,canonicalSecrets:patterns,allSecrets:1296,note:process.env.AUDIT_EXHAUSTIVE==='1'?'Balayage du produit 6^4 × 6^4 ; les nombres exécutés et distincts établissent la couverture obtenue.':'Couverture non exhaustive ; aucune conclusion pour les paires non exécutées.'};
  await context.close();
  // Accès, rechargement et état neuf.
  await test('ACCESS-01','Charger la page normale sans test=1 dans un contexte neuf.','codeSecretTest absent ; quatre sélecteurs, six couleurs et quatre points d’interrogation visibles.',async()=>{const x=await fresh({testMode:false});try{assert.equal(await x.page.evaluate(()=>typeof window.codeSecretTest),'undefined');assert.equal(await x.page.locator('#slots select').count(),4);assert.equal(await x.page.locator('#palette button').count(),6);assert.equal(await x.page.locator('#secret').textContent(),'????');assert.equal(await x.page.locator('#validate').isEnabled(),true);return {apiAbsent:true,slots:4,colors:6,secretHidden:true};}finally{await x.context.close();}});
  await test('ACCESS-02','Ouvrir avec un paramètre existant, test=1 et une ancre ; démarrer, jouer puis recharger.','Autres paramètres conservés ; après rechargement not-started, 0 essai, historique vide et aucune ancienne imposition conservée dans l’état exposé.',async()=>{const x=await fresh();try{const u=new URL(BASE);u.searchParams.set('autre','conserve');u.searchParams.set('test','1');u.hash='proposal';await x.page.goto(u.href);await x.page.waitForFunction(()=>Boolean(window.codeSecretTest));await start(x.page);await submit(x.page,['rouge','rouge','bleu','vert']);await x.page.reload();await x.page.waitForFunction(()=>Boolean(window.codeSecretTest));const s=await state(x.page);assert.equal(s.status,'not-started');assert.equal(s.attempts,0);assert.deepEqual(s.history,[]);assert.equal(s.lastError,null);assert.equal(new URL(x.page.url()).searchParams.get('autre'),'conserve');return s;}finally{await x.context.close();}});
  await test('ACCESS-03','Dans un contexte test neuf, appeler startGame(null).','Rejet invalid-options depuis not-started ; Etat et DOM intégralement inchangés.',async()=>{const x=await fresh();try{return await x.page.evaluate(async()=>{const a=codeSecretTest,b=JSON.stringify(a.getState()),d=document.querySelector('main').innerHTML;let code;try{await a.startGame(null);}catch(e){if(!(e instanceof Error))throw Error('Error manquante');code=e.code;}if(code!=='invalid-options'||JSON.stringify(a.getState())!==b||document.querySelector('main').innerHTML!==d)throw Error('Mutation ou code erroné');return {code,unchanged:true};});}finally{await x.context.close();}});
  // Interface visible : interactions natives sur bureau et tactile.
  ({page,context}=await fresh());
  await test('UI-01','Cliquer Nouvelle partie depuis not-started.','Le clic démarre le même Etat API en playing, sans essai, et active la validation.',async()=>{assert.equal(await page.locator('#validate').isDisabled(),true);await page.locator('#new-game').click();const s=await state(page);assert.equal(s.status,'playing');assert.equal(s.attempts,0);assert.equal(await page.locator('#validate').isEnabled(),true);return s;});
  for(let n=0;n<4;n++)await test(`UI-incomplete-${n}`,`Choisir ${n} couleur(s) puis cliquer Valider.`,'Erreur visible ; 0 essai et aucun historique ajouté.',async()=>{await start(page);await fill(page,C.slice(0,n));await page.locator('#validate').click();const s=await state(page);assert.equal(s.attempts,0);assert.equal(s.history.length,0);assert.ok((await page.locator('#error').innerText()).trim().length>0);return {state:s,error:await page.locator('#error').innerText()};});
  await test('UI-02','Saisir rouge, bleu, rouge, vert ; modifier la deuxième case en rouge puis revenir en bleu ; valider.', 'Ordre et modifications transmis à l’API ; avec secret rouge rouge bleu vert : 2 bien placées, 2 mal placées et 1 essai.',async()=>{await start(page);await fill(page,['rouge','bleu','rouge','vert']);await page.locator('#color-1').selectOption('rouge');assert.equal((await state(page)).attempts,0);await page.locator('#color-1').selectOption('bleu');await page.locator('#validate').click();const s=await state(page);assert.deepEqual(s.lastGuess,['rouge','bleu','rouge','vert']);assert.deepEqual(s.lastResult,{wellPlaced:2,misplaced:2});assert.equal(s.attempts,1);assert.deepEqual(await page.locator('#history .feedback-number').allTextContents(),['2','2']);assert.equal(await page.locator('#history .history-row').isVisible(),true);return s;});
  await test('UI-03','Injecter une option purple dans un sélecteur puis valider avec trois couleurs autorisées.','Robustesse : couleur non autorisée refusée avec explication, aucun essai ni historique.',async()=>{await start(page);await fill(page,['rouge','bleu','vert']);await page.locator('#color-3').evaluate(el=>{el.add(new Option('Test invalide','purple'));el.value='purple';el.dispatchEvent(new Event('change',{bubbles:true}));});await page.locator('#validate').click();const s=await state(page);assert.equal(s.attempts,0);assert.equal(s.history.length,0);assert.ok((await page.locator('#error').innerText()).trim());return {state:s,error:await page.locator('#error').innerText(),syntheticDOMOption:true};});
  await test('UI-04','Revenir à une page neuve ; choisir quatre rouges au clavier avec les listes et valider par Entrée.','Saisie possible sans souris ; secret rouge rouge bleu vert : 2 bien placées, 0 mal placée.',async()=>{await page.goto(url());await page.waitForFunction(()=>Boolean(window.codeSecretTest));await start(page);for(let i=0;i<4;i++){await page.locator('#color-'+i).focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');}await page.locator('#validate').focus();await page.keyboard.press('Enter');const s=await state(page);assert.deepEqual(s.lastGuess,Array(4).fill('rouge'));assert.deepEqual(s.lastResult,{wellPlaced:2,misplaced:0});return s;});
  await test('UI-05','Gagner par la saisie visible puis tenter un clic de validation forcé et soumettre le formulaire par événement.','Victoire visible et historique persistant ; validation désactivée ; aucune donnée de partie changée après la fin.',async()=>{await start(page);await fill(page,['rouge','rouge','bleu','vert']);await page.locator('#validate').click();const before=await state(page);assert.equal(before.status,'won');assert.equal(await page.locator('#result-title').innerText(),'Victoire !');assert.equal(await page.locator('#result').isVisible(),true);assert.equal(await page.locator('#validate').isDisabled(),true);await page.locator('#validate').evaluate(el=>el.click());await page.locator('#proposal').evaluate(el=>el.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));const after=await state(page);for(const k of ['status','attempts','history','lastGuess','lastResult'])assert.deepEqual(after[k],before[k]);assert.equal(await page.locator('#history .history-row').isVisible(),true);return {before,after};});
  await test('UI-06','Depuis la victoire, cliquer Nouvelle partie dans le bandeau.','playing, 0 essai, quatre cases vides, historique et anciens indices effacés, secret caché.',async()=>{await page.locator('#result-new-game').click();const s=await state(page);assert.equal(s.status,'playing');assert.equal(s.attempts,0);assert.deepEqual(await page.locator('#slots select').evaluateAll(es=>es.map(e=>e.value)),['','','','']);assert.equal(await page.locator('#history .history-row').count(),0);assert.equal(await page.locator('#secret').textContent(),'????');return s;});
  await test('UI-07','Produire dix erreurs par API, contrôler le bandeau visible puis redémarrer au bouton.','Défaite visible, dix propositions visibles ; clic de reprise remet à zéro le même Etat API.',async()=>{await start(page,Array(4).fill('rouge'));for(let i=0;i<10;i++)await submit(page,Array(4).fill('bleu'));assert.equal(await page.locator('#result-title').innerText(),'Partie perdue');assert.equal(await page.locator('#history .history-row').count(),10);assert.equal(await page.locator('#history .history-row').last().isVisible(),true);assert.equal(await page.locator('#validate').isDisabled(),true);await page.locator('#result-new-game').click();const s=await state(page);assert.equal(s.attempts,0);assert.equal(s.status,'playing');return s;});
  await test('UI-08','Jouer deux propositions par API, annuler puis confirmer un abandon au bouton Nouvelle partie.','Annuler conserve Etat et historique ; confirmer remet à zéro.',async()=>{await start(page);await submit(page,Array(4).fill('violet'));await submit(page,['rouge','bleu','rouge','vert']);const before=await state(page);page.once('dialog',d=>d.dismiss());await page.locator('#new-game').click();assert.deepEqual(await state(page),before);page.once('dialog',d=>d.accept());await page.locator('#new-game').click();const s=await state(page);assert.equal(s.attempts,0);assert.equal(s.status,'playing');return {cancelPreserved:true,confirmed:s};});
  await test('UI-09','Lire palette, règles et un essai valide dans l’interface.','Six noms visibles, règles affichées, quatre pions nommés et deux nombres agrégés, sans étiquette de position correcte sur les pions de cet essai.',async()=>{await start(page);await submit(page,['rouge','bleu','rouge','vert']);const labels=await page.locator('#palette .color-button').allTextContents();for(const c of C)assert.ok(labels.some(t=>t.toLowerCase().includes(c)));assert.equal(await page.locator('#rules-title').isVisible(),true);assert.equal(await page.locator('#history .feedback-number').count(),2);const pegs=await page.locator('#history .peg').evaluateAll(es=>es.map(e=>({name:e.getAttribute('aria-label'),className:e.className})));assert.ok(pegs.every(p=>C.includes(p.name)&&p.className==='peg'));return {labels,pegs,feedback:await page.locator('#history .feedback-item').allTextContents(),rulesDisplayed:await page.locator('.rules-list').innerText()};});
  await test('MIX-01', 'Dans la même partie, alterner API, bouton Valider et API pendant dix tours. Au neuvième, intercaler une saisie incomplète. Gagner au dixième par le bouton.',
    'À chaque tour, les lignes visibles et celles de getState sont identiques au modèle ; le refus préserve les neuf lignes et le dernier clic donne la victoire.', async () => {
      const secret = ['rouge', 'rouge', 'bleu', 'vert'];
      const history = [];
      await start(page, secret);
      const observations = [];
      for (let turn = 1; turn <= 10; turn++) {
        const guess = turn === 10 ? secret : code(1200 - turn * 103);
        if (turn % 2) await submit(page, guess);
        else { await fill(page, guess); await page.locator('#validate').click(); }
        history.push({guess, result: oracle(secret, guess)});
        const current = await state(page);
        assert.deepEqual(current.history, history);
        assert.equal(current.attempts, turn);
        assert.equal(current.status, turn === 10 ? 'won' : 'playing');
        assert.equal(current.lastError, null);
        const visible = await page.locator('#history .history-row').evaluateAll(rows => rows.map(row => ({
          guess: [...row.querySelectorAll('.peg')].map(p => p.getAttribute('aria-label')),
          hints: [...row.querySelectorAll('.feedback-number')].map(p => Number(p.textContent))
        })));
        assert.deepEqual(visible, history.map(entry => ({guess: entry.guess, hints: [entry.result.wellPlaced, entry.result.misplaced]})));
        observations.push({turn, input: turn % 2 ? 'API' : 'interface', last: visible.at(-1), status: current.status});
        if (turn === 9) {
          await page.locator('#color-0').selectOption('');
          await page.locator('#validate').click();
          const refused = await state(page);
          assert.deepEqual(refused.history, history);
          assert.equal(refused.attempts, 9);
          assert.ok((await page.locator('#error').innerText()).trim().length > 0);
          observations.push({refusedAt: 9, visibleError: await page.locator('#error').innerText()});
        }
      }
      assert.equal(await page.locator('#result-title').innerText(), 'Victoire !');
      return observations;
    });
  for(const mode of ['assisted','automatic'])await test(`EXT-${mode}`,`Sélectionner le mode ${mode}, imposer le secret et envoyer le T01 via l’API.`,'Même palette, quatre cases, dix essais et résultat T01 1/2 ; l’extension ne modifie pas cet exemple du contrat.',async()=>{await start(page);await page.locator('#game-mode').selectOption(mode);await start(page,['rouge','bleu','vert','jaune']);const s=await submit(page,['rouge','vert','bleu','orange']);assert.deepEqual(s.lastResult,{wellPlaced:1,misplaced:2});assert.equal(s.attempts,1);return s;});
  await test('EXT-assistance','Demander une aide et placer sa proposition après un indice connu.','Aucun essai consommé ; proposition proposée compatible avec les indices antérieurs, calculés par l’oracle indépendant.',async()=>{await start(page);await page.locator('#game-mode').selectOption('assisted');await start(page);await submit(page,['rouge','bleu','rouge','vert']);const before=await state(page);await page.locator('#get-hint').click();assert.deepEqual(await state(page),before);await page.locator('#use-hint').click();const g=await page.locator('#slots select').evaluateAll(es=>es.map(e=>e.value));assert.equal(g.length,4);assert.ok(g.every(c=>C.includes(c)));for(const row of before.history)assert.deepEqual(oracle(g,row.guess),row.result);return {candidate:g,attemptsUnchanged:true,message:await page.locator('#deduction-message').innerText()};});
  await test('EXT-auto-pause','Jouer un coup automatique, lancer puis mettre en pause et attendre 1,5 seconde.','Un coup unique consomme exactement un essai ; après la pause, les données de partie restent identiques.',async()=>{await start(page);await page.locator('#game-mode').selectOption('automatic');await start(page,Array(4).fill('violet'));await page.locator('#auto-step').click();assert.equal((await state(page)).attempts,1);if((await state(page)).status==='playing'){await page.locator('#auto-toggle').click();assert.equal((await state(page)).status,'playing','Le scénario doit réellement atteindre la pause');await page.locator('#auto-toggle').click();}const before=await state(page);await page.waitForTimeout(1500);const after=await state(page);assert.deepEqual(after,before);return {...after,pauseExercised:true};});
  await test('EXT-test-archive','Terminer une partie gagnée en test et lire les archives.','Aucune partie de test dans les archives de ce contexte neuf.',async()=>{await start(page);await submit(page,['rouge','rouge','bleu','vert']);assert.equal(await page.locator('#game-archive .archived-game').count(),0);return {testArchiveCount:0};});
  await test('EXT-clock','Démarrer une partie, attendre puis gagner ; attendre encore.','Le chronomètre augmente pendant le jeu et reste figé après la victoire.',async()=>{await page.goto(url());await page.waitForFunction(()=>Boolean(window.codeSecretTest));await start(page);await page.waitForFunction(()=>document.querySelector('#elapsed').textContent!=='00:00',null,{timeout:4500});const active=await page.locator('#elapsed').innerText();assert.notEqual(active,'00:00');await submit(page,['rouge','rouge','bleu','vert']);const ended=await page.locator('#elapsed').innerText();await page.waitForTimeout(1300);assert.equal(await page.locator('#elapsed').innerText(),ended);return {active,ended};});
  await context.close();
  ({page,context}=await fresh({mobile:true}));
  await test('MOBILE-01','Sur viewport 393 × 851 tactile, démarrer et toucher Rouge, Bleu, Rouge, Vert.','Les touches remplissent les quatre cases ; validation donne 2/2, 1 essai et un historique visible.',async()=>{await start(page);for(const n of ['Rouge','Bleu','Rouge','Vert'])await page.getByRole('button',{name:'Choisir '+n,exact:true}).tap();await page.locator('#validate').tap();const s=await state(page);assert.deepEqual(s.lastGuess,['rouge','bleu','rouge','vert']);assert.deepEqual(s.lastResult,{wellPlaced:2,misplaced:2});assert.equal(s.attempts,1);assert.equal(await page.locator('#history .history-row').isVisible(),true);return s;});
  await test('MOBILE-02','Contrôler le débordement horizontal et le nom accessible des couleurs sur le même écran émulé.','Largeur de contenu au plus égale à celle de la fenêtre (tolérance 1 px) ; six boutons nommés.',async()=>{const m=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth,names:[...document.querySelectorAll('#palette button')].map(e=>e.getAttribute('aria-label'))}));assert.ok(m.scroll<=m.viewport+1);assert.equal(m.names.length,6);assert.ok(m.names.every(n=>n&&n.startsWith('Choisir ')));return m;});
  await test('MOBILE-03','Imposer une victoire puis toucher Nouvelle partie dans le bandeau.','Bandeau visible ; toucher redonne playing et 0 essai.',async()=>{await start(page);await submit(page,['rouge','rouge','bleu','vert']);assert.equal(await page.locator('#result').isVisible(),true);await page.locator('#result-new-game').tap();const s=await state(page);assert.equal(s.status,'playing');assert.equal(s.attempts,0);return s;});
  await test('PWA-01','Faire analyser le manifeste et charger les quatre PNG depuis le site publié.','Aucune erreur de manifeste ; démarrage normal dans /chromatique/ ; PNG aux dimensions déclarées 192, 512, 180 et 32.',async()=>{const cdp=await context.newCDPSession(page);const m=await cdp.send('Page.getAppManifest');assert.deepEqual(m.errors,[]);const data=JSON.parse(m.data);assert.equal(new URL(data.start_url,m.url).search,'');assert.equal(new URL(data.scope,m.url).pathname,'/chromatique/');assert.equal(data.short_name,'Chromatique');const icons=[...data.icons.map(i=>({url:new URL(i.src,m.url).href,size:Number(i.sizes.split('x')[0])})),{url:await page.locator('[rel="apple-touch-icon"]').evaluate(e=>e.href),size:180},{url:await page.locator('[rel="icon"]').evaluate(e=>e.href),size:32}];for(const i of icons){const r=await context.request.get(i.url);assert.equal(r.status(),200);const b=await r.body();assert.equal(b.subarray(1,4).toString(),'PNG');assert.equal(b.readUInt32BE(16),i.size);assert.equal(b.readUInt32BE(20),i.size);}return {url:m.url,display:data.display,icons};});
  await context.close();
  ({page,context}=await fresh({testMode:false}));
  await test('NORMAL-01','Jouer quatre rouges par l’interface normale, puis répéter si la partie n’est pas déjà gagnée.','La partie normale atteint une fin à 1 ou 10 essais ; révélation finale de quatre couleurs autorisées, archivage local et reprise possibles.',async()=>{let n=0;while(!(await page.locator('#result').isVisible())&&n<10){await fill(page,Array(4).fill('rouge'));await page.locator('#validate').click();n++;}assert.equal(await page.locator('#result').isVisible(),true);const title=await page.locator('#result-title').innerText();assert.ok(['Victoire !','Partie perdue'].includes(title));const secret=await page.locator('#secret .peg').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));assert.equal(secret.length,4);assert.ok(secret.every(c=>C.includes(c)));const history=await page.locator('#history .history-row').evaluateAll(es=>es.map(e=>({guess:[...e.querySelectorAll('.peg')].map(p=>p.getAttribute('aria-label')),result:(()=>{const n=[...e.querySelectorAll('.feedback-number')].map(x=>Number(x.textContent));return {wellPlaced:n[0],misplaced:n[1]};})()})));for(const row of history)assert.deepEqual(row.result,oracle(secret,row.guess));assert.equal(await page.locator('#game-archive .archived-game').count(),1);await page.reload();assert.equal(await page.locator('#game-archive .archived-game').count(),1);return {title,attempts:n,revealedSecret:secret,history,archivePersistsAfterReload:true};});
  await test('NORMAL-02', 'En mode normal, jouer des propositions variées. Vérifier le masquage avant chaque coup et recalculer tous les indices à partir de la révélation finale.', 'Secret masqué durant le jeu. Pour chaque essai, les quatre pions visibles et les deux indices concordent avec la proposition et le même code final.', async () => {
    const played = [];
    for (let turn = 0; turn < 10; turn++) {
      assert.equal(await page.locator('#secret').textContent(), '????');
      const guess = code((321 + turn * 137) % 1296);
      await fill(page, guess);
      await page.locator('#validate').click();
      played.push(guess);
      if (await page.locator('#result').isVisible()) break;
    }
    const secret = await page.locator('#secret .peg').evaluateAll(es => es.map(e => e.getAttribute('aria-label')));
    assert.equal(secret.length, 4);
    assert.ok(secret.every(c => C.includes(c)));
    const rows = page.locator('#history .history-row');
    assert.equal(await rows.count(), played.length);
    const history = [];
    for (const [index, guess] of played.entries()) {
      const row = rows.nth(index);
      const pegs = await row.locator('.peg').evaluateAll(es => es.map(e => e.getAttribute('aria-label')));
      const hints = (await row.locator('.feedback-number').allTextContents()).map(Number);
      const expected = oracle(secret, guess);
      assert.deepEqual(pegs, guess);
      assert.deepEqual(hints, [expected.wellPlaced, expected.misplaced]);
      history.push({guess, hints});
    }
    const won = history.at(-1).hints[0] === 4;
    assert.equal(await page.locator('#result-title').innerText(), won ? 'Victoire !' : 'Partie perdue');
    if (!won) assert.equal(played.length, 10);
    return {secret, hiddenBeforeGuesses: played.length, history, won};
  });
  await test('VER-02','Retélécharger les six fichiers publics après les essais.','Empreintes identiques au début : absence de changement de ces fichiers pendant l’exécution.',async()=>{const r=await fingerprint(page,'after');assert.deepEqual(r.map(x=>x.sha256),report.fingerprints.before.map(x=>x.sha256));return r;});
  await test('NET-01','Observer les requêtes fetch/XHR/WebSocket/EventSource et les erreurs JS des parcours exécutés.','Aucun appel applicatif/IA ni erreur JavaScript observé pendant ces parcours ; ne prouve rien pour les chemins non exécutés.',()=>{assert.deepEqual(report.requests,[]);assert.deepEqual(report.pageErrors,[]);return {requests:report.requests,pageErrors:report.pageErrors};});
  await context.close();
})().catch(e=>{report.fatal=String(e.stack||e);console.error(report.fatal);}).finally(async()=>{
  if(browser)await browser.close();
  report.finishedAt=new Date().toISOString();
  report.summary={namedExecuted:report.rows.length,namedPassed:report.rows.filter(r=>r.status==='PASS').length,namedFailed:report.rows.filter(r=>r.status==='FAIL').length,scoringExecuted:scoringCount,scoringFailed};
  report.trace={files:traceFiles,records:scoringCount};
  await fs.mkdir(OUT,{recursive:true});await fs.writeFile(path.join(OUT,'results.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({summary:report.summary,pairCoverage:report.pairCoverage,fatal:report.fatal}));
  if(report.fatal||report.summary.namedFailed)process.exitCode=1;
});
