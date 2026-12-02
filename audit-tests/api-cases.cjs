/* Oracle et contrôles indépendants. Aucune fonction interne du jeu n'est appelée. */
async function apiCases() {
  const api = window.codeSecretTest;
  const C = ['rouge','bleu','vert','jaune','orange','violet'];
  const R=C[0], B=C[1], V=C[2], J=C[3], O=C[4], Vi=C[5];
  const secret=[R,R,B,V], wrong=[Vi,Vi,Vi,Vi];
  const rows=[];
  const copy=x=>JSON.parse(JSON.stringify(x));
  const pick=s=>Object.fromEntries(['status','attempts','history','lastGuess','lastResult','lastError'].map(k=>[k,s[k]]));
  const core=s=>Object.fromEntries(['status','attempts','history','lastGuess','lastResult'].map(k=>[k,s[k]]));
  const equal=(a,b,label='valeurs')=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+': '+JSON.stringify(a)+' != '+JSON.stringify(b));};
  const ok=(x,label)=>{if(!x)throw Error(label);};
  const dom=()=>document.querySelector('main').innerHTML;
  function invariant(s) {
    ok(['not-started','playing','won','lost'].includes(s.status),'status');
    ok(Number.isInteger(s.attempts)&&s.attempts>=0&&s.attempts<=10,'attempts entier 0..10');
    equal(s.attempts,s.history.length,'attempts/history');
    equal(s.lastGuess,s.history.length?s.history.at(-1).guess:null,'lastGuess');
    equal(s.lastResult,s.history.length?s.history.at(-1).result:null,'lastResult');
    for(const row of s.history){ok(row.guess.length===4&&row.guess.every(c=>C.includes(c)),'identifiants');const r=row.result;ok(Number.isInteger(r.wellPlaced)&&Number.isInteger(r.misplaced)&&r.wellPlaced>=0&&r.misplaced>=0&&r.wellPlaced+r.misplaced<=4,'bornes indices');}
    ok(!('secret'in s)&&!('solution'in s),'pas de secret/solution dans Etat');
    equal(JSON.parse(JSON.stringify(s)),s,'sérialisation JSON');
  }
  function screen(s) {
    const actual=[...document.querySelectorAll('#history .history-row')].map(row=>({guess:[...row.querySelectorAll('.peg')].map(p=>p.getAttribute('aria-label')),result:(()=>{const ns=[...row.querySelectorAll('.feedback-number')].map(n=>Number(n.textContent));return {wellPlaced:ns[0],misplaced:ns[1]};})()}));
    equal(actual,s.history,'historique DOM/API');
    equal(document.querySelector('#history-count').textContent,`${s.attempts} / 10`,'compteur DOM');
    equal(document.querySelector('#secret').textContent,'????','secret caché en test');
    const ended=['won','lost'].includes(s.status);
    equal(document.querySelector('#result').hidden,!ended,'bandeau résultat');
    if(ended)equal(document.querySelector('#result-title').textContent,s.status==='won'?'Victoire !':'Partie perdue','résultat');
  }
  async function test(id,action,expected,fn) {
    const begin=performance.now();
    try{const observed=await fn();rows.push({id,series:id.split('-')[0],action,expected,status:'PASS',observed:observed??'Assertions exécutées sans écart.',durationMs:Math.round(performance.now()-begin)});}
    catch(e){rows.push({id,series:id.split('-')[0],action,expected,status:'FAIL',observed:String(e.stack||e),durationMs:Math.round(performance.now()-begin)});}
  }
  const initial={status:'not-started',attempts:0,history:[],lastGuess:null,lastResult:null,lastError:null};
  const empty={...initial,status:'playing'};
  await test('API-01','Lire l’état immédiatement après chargement neuf en ?test=1.','Etat initial exact pour les sept champs du contrat ; écran vide, secret caché.',()=>{const s=api.getState();equal(pick(s),initial);invariant(s);screen(s);return pick(s);});
  await test('API-02','Lire version, configuration et vérifier le caractère synchrone des lectures.','Version 0.2 ; valeurs et ordre de palette fixés par le contrat ; aucune promesse pour les getters.',()=>{const cfg=api.getConfig();ok(!cfg?.then&&!api.getState()?.then,'getters synchrones');equal(api.version,'0.2');for(const [k,v]of Object.entries({apiVersion:'0.2',rulesVersion:'code-couleurs-1.0',secretLength:4,maxAttempts:10,allowDuplicates:true,colors:C}))equal(cfg[k],v,k);return cfg;});
  const guesses=[
    ['omise',()=>undefined,'invalid-type'],['null',()=>null,'invalid-type'],['objet',()=>({}),'invalid-type'],['nombre',()=>42,'invalid-type'],['booléen',()=>true,'invalid-type'],['chaine',()=>R,'invalid-type'],['fonction',()=>()=>[],'invalid-type'],['tableau typé',()=>new Uint8Array(4),'invalid-type'],['String objet',()=>new String(R),'invalid-type'],
    ['tableau creux 4',()=>Array(4),'invalid-type'],['trou parmi quatre',()=>{const a=[R,B,V,J];delete a[1];return a;},'invalid-type'],['élément undefined',()=>[R,B,V,undefined],'invalid-type'],['élément null',()=>[R,B,V,null],'invalid-type'],['élément nombre',()=>[R,B,V,0],'invalid-type'],['élément objet',()=>[R,B,V,{}],'invalid-type'],['élément tableau',()=>[R,B,V,[]],'invalid-type'],['élément symbole',()=>[R,B,V,Symbol('x')],'invalid-type'],['élément BigInt',()=>[R,B,V,1n],'invalid-type'],['type avant longueur courte',()=>[R,null],'invalid-type'],['type avant longueur longue',()=>[R,R,R,R,null],'invalid-type'],
    ['vide',()=>[],'invalid-length'],['longueur 1',()=>[R],'invalid-length'],['longueur 2',()=>[R,B],'invalid-length'],['longueur 3',()=>[R,B,V],'invalid-length'],['longueur 5',()=>[R,B,V,J,O],'invalid-length'],['longueur 6',()=>C.slice(),'invalid-length'],['longueur avant couleur',()=>['purple'],'invalid-length'],
    ['majuscule',()=>[R,B,V,'Violet'],'invalid-color'],['espace final',()=>[R,B,V,'violet '],'invalid-color'],['espace initial',()=>[R,B,V,' violet'],'invalid-color'],['anglais',()=>[R,B,V,'purple'],'invalid-color'],['CSS',()=>[R,B,V,'#8054a4'],'invalid-color'],['abréviation',()=>[R,B,V,'Vi'],'invalid-color'],['vide chaîne',()=>[R,B,V,''],'invalid-color'],['chiffre chaîne',()=>[R,B,V,'5'],'invalid-color'],['saut de ligne',()=>[R,B,V,'violet\n'],'invalid-color'],
    ['tableau valide',()=>[R,B,V,J],null]
  ];
  for(const phase of ['initial','playing','won','lost']){
    let n=0;
    for(const [name,make,error]of guesses){
      if(phase==='playing'&&!error)continue;
      const id=`REF-${phase}-${String(++n).padStart(2,'0')}`;
      await test(id,`submitGuess(${name}) depuis ${phase}.`,phase==='initial'?'game-not-started prioritaire ; données de partie inchangées.':phase==='playing'?`${error} ; seule lastError peut changer ; message visible non vide.`:'game-finished prioritaire ; partie et historique inchangés.',async()=>{
        if(phase==='playing') {await api.startGame({secret});await api.submitGuess(wrong);}
        if(phase==='won'){await api.startGame({secret});await api.submitGuess(secret);}
        if(phase==='lost'){await api.startGame({secret});for(let i=0;i<10;i++)await api.submitGuess(wrong);}
        const before=copy(api.getState());
        const p=api.submitGuess(make());ok(p instanceof Promise,'submitGuess doit renvoyer Promise');const s=await p;
        equal(core(s),core(before),'refus sans mutation');const code=phase==='initial'?'game-not-started':phase==='playing'?error:'game-finished';
        equal(s.lastError.code,code);ok(typeof s.lastError.message==='string'&&s.lastError.message.trim().length>0,'message non vide');invariant(s);screen(s);
        if(phase==='playing')ok(document.querySelector('#error').textContent.trim().length>0,'refus visible');
        return {lastError:s.lastError,status:s.status,attempts:s.attempts,historyUnchanged:true};
      });
    }
  }
  const options=[
    ['null',()=>null,'invalid-options'],['tableau',()=>[],'invalid-options'],['nombre',()=>7,'invalid-options'],['booléen',()=>false,'invalid-options'],['chaine',()=>R,'invalid-options'],['fonction',()=>()=>{},'invalid-options'],['Date',()=>new Date(0),'invalid-options'],['RegExp',()=>/a/,'invalid-options'],['Map',()=>new Map(),'invalid-options'],['instance de classe',()=>new(class Options{constructor(){this.secret=secret;}})(),'invalid-options'],['prototype non ordinaire',()=>Object.create({secret}),'invalid-options'],['clé inconnue',()=>({foo:1}),'invalid-options'],['clé inconnue avant secret invalide',()=>({foo:1,secret:null}),'invalid-options'],['clé symbole inconnue',()=>({[Symbol('foo')]:1}),'invalid-options'],
    ...guesses.filter(g=>g[2]).map(([n,f,e])=>['secret '+n,()=>({secret:f()}),e])
  ];
  for(const phase of ['playing','won','lost']){
    let n=0;
    for(const [name,make,code]of options){
      await test(`START-${phase}-${String(++n).padStart(2,'0')}`,`startGame(${name}) depuis ${phase}, après un refus conservé.`,`Promise rejetée par Error.code=${code} ; les sept champs, lastError et le DOM principal restent identiques.`,async()=>{
        await api.startGame({secret});
        if(phase==='playing')await api.submitGuess(wrong);
        if(phase==='won')await api.submitGuess(secret);
        if(phase==='lost')for(let i=0;i<10;i++)await api.submitGuess(wrong);
        await api.submitGuess(null);
        const before=copy(api.getState()),html=dom();let caught;
        const p=api.startGame(make());ok(p instanceof Promise,'startGame Promise');try{await p;}catch(e){caught=e;}
        ok(caught instanceof Error,'rejet Error');equal(caught.code,code);ok(caught.message.trim().length>0,'message');equal(api.getState(),before,'Etat strictement inchangé');equal(dom(),html,'DOM strictement inchangé');invariant(before);
        return {code:caught.code,message:caught.message,stateUnchanged:true,domUnchanged:true};
      });
    }
  }
  for(const phase of ['playing','won','lost']){
    for(const form of ['omise','undefined','vide','secret']){
      await test(`RESET-${phase}-${form}`,`Redémarrer depuis ${phase} avec options ${form}.`,'Promise résolue vers playing, 0 essai, historique vide et trois last… à null ; interface remise à zéro.',async()=>{
        await api.startGame({secret});if(phase==='won')await api.submitGuess(secret);else if(phase==='lost')for(let i=0;i<10;i++)await api.submitGuess(wrong);else await api.submitGuess(wrong);
        await api.submitGuess(null);
        const p=form==='omise'?api.startGame():api.startGame(form==='undefined'?undefined:form==='vide'?{}:{secret});ok(p instanceof Promise,'Promise');const s=await p;equal(pick(s),empty);screen(s);invariant(s);return pick(s);
      });
    }
  }
  const known=[[[R,B,V,J],[R,V,B,O],1,2],[[R,B,V,J],[O,Vi,R,B],0,2],[[R,B,V,J],[B,R,J,V],0,4],[[R,B,V,J],[R,B,J,V],2,2],[[R,B,V,J],[R,B,V,J],4,0],[[R,R,B,V],[R,R,R,R],2,0],[[R,R,B,V],[R,B,R,V],2,2],[[R,R,B,V],[R,R,B,V],4,0],[[R,R,B,V],[R,B,R,R],1,2]];
  for(let i=0;i<known.length;i++){
    const [s,g,w,m]=known[i];await test(`T${String(i+1).padStart(2,'0')}`,`Secret ${s.join(', ')} ; proposition ${g.join(', ')}.`,`Valeurs littérales du tableau officiel : ${w} bien placées et ${m} mal placées, 1 essai.`,async()=>{await api.startGame({secret:s});const state=await api.submitGuess(g);equal(state.lastResult,{wellPlaced:w,misplaced:m});equal(state.attempts,1);equal(state.status,w===4?'won':'playing');equal(state.lastError,null);screen(state);invariant(state);return pick(state);});
  }
  for(let winAt=1;winAt<=10;winAt++){
    await test(`LIFE-win-${winAt}`,`${winAt-1} propositions de quatre bleus puis quatre rouges, secret quatre rouges.`,`Victoire exactement à l’essai ${winAt} ; chaque préfixe playing, historique chronologique et indices visibles.`,async()=>{
      await api.startGame({secret:[R,R,R,R]});
      for(let k=1;k<winAt;k++){const s=await api.submitGuess([B,B,B,B]);equal(s.status,'playing');equal(s.attempts,k);equal(s.lastResult,{wellPlaced:0,misplaced:0});invariant(s);screen(s);}
      const s=await api.submitGuess([R,R,R,R]);equal(s.status,'won');equal(s.attempts,winAt);invariant(s);screen(s);return {status:s.status,attempts:s.attempts,historyLength:s.history.length};
    });
  }
  await test('LIFE-refus9','Neuf propositions incorrectes, proposition de longueur 1 puis bon code.','Refus sans dixième essai, puis won à 10 et erreur effacée.',async()=>{await api.startGame({secret:[R,R,R,R]});for(let k=0;k<9;k++)await api.submitGuess([B,B,B,B]);let s=await api.submitGuess([R]);equal(s.attempts,9);equal(s.status,'playing');equal(s.lastError.code,'invalid-length');screen(s);s=await api.submitGuess([R,R,R,R]);equal(s.status,'won');equal(s.attempts,10);equal(s.lastError,null);screen(s);return pick(s);});
  await test('LIFE-loss10','Dix propositions identiques incorrectes, puis tentative exacte.','lost seulement à 10 ; historique conservé ; code exact après la fin refusé.',async()=>{await api.startGame({secret:[R,R,R,R]});for(let k=1;k<=10;k++){const s=await api.submitGuess([B,B,B,B]);equal(s.status,k===10?'lost':'playing');equal(s.attempts,k);screen(s);invariant(s);}const before=core(api.getState());const s=await api.submitGuess([R,R,R,R]);equal(s.lastError.code,'game-finished');equal(core(s),before);screen(s);return {status:s.status,attempts:s.attempts,lastError:s.lastError};});
  await test('COPY-01','Modifier le tableau du secret après startGame, puis jouer son ancienne valeur.','L’ancien secret reste gagnant ; aucune dépendance au tableau fourni.',async()=>{const a=secret.slice();await api.startGame({secret:a});a.fill(Vi);const s=await api.submitGuess(secret);equal(s.status,'won');screen(s);return pick(s);});
  await test('COPY-02','Modifier le tableau de proposition après submitGuess.','Historique et lastGuess conservent la proposition reçue.',async()=>{await api.startGame({secret});const g=[R,B,R,V];await api.submitGuess(g);g.fill(Vi);const s=api.getState();equal(s.lastGuess,[R,B,R,V]);equal(s.history[0].guess,[R,B,R,V]);screen(s);return pick(s);});
  await test('COPY-03','Modifier profondément un Etat retourné et l’objet de configuration.','Les getters suivants et le DOM restent identiques à la copie avant modification.',async()=>{await api.startGame({secret});const s=await api.submitGuess([R,B,R,V]);const before=copy(s),html=dom();s.lastGuess.fill(Vi);s.lastResult.wellPlaced=4;s.history[0].guess.fill(Vi);s.history[0].result.misplaced=0;s.history.push({});s.status='lost';s.attempts=10;const cfg=api.getConfig();cfg.colors.fill('x');cfg.maxAttempts=1;equal(api.getState(),before);equal(api.getConfig().colors,C);equal(api.getConfig().maxAttempts,10);equal(dom(),html);return {stateIndependent:true,configIndependent:true,domUnchanged:true};});
  await test('COPY-04','Modifier lastError renvoyée, puis relire après getConfig/getState répétés.','Erreur indépendante ; lectures sans effet sur Etat ni DOM.',async()=>{await api.startGame({secret});await api.submitGuess(null);const before=copy(api.getState()),html=dom();const s=api.getState();s.lastError.code='altéré';s.lastError.message='altéré';for(let k=0;k<20;k++){api.getConfig();api.getState();}equal(api.getState(),before);equal(dom(),html);return {lastErrorIndependent:true,gettersReadOnly:true};});
  await test('COPY-05','Envoyer une proposition valide après invalid-color.','lastError remise à null, 1 essai et résultat 2/2.',async()=>{await api.startGame({secret});await api.submitGuess([R,B,R,'Violet']);const s=await api.submitGuess([R,B,R,V]);equal(s.lastError,null);equal(s.attempts,1);equal(s.lastResult,{wellPlaced:2,misplaced:2});screen(s);return pick(s);});
  await test('COPY-06','Modifier l’historique vide et les champs de la réponse de startGame.','Etat courant playing inchangé, historique vide et DOM identique.',async()=>{const s=await api.startGame({secret});const before=copy(api.getState()),html=dom();s.history.push({guess:secret,result:{wellPlaced:4,misplaced:0}});s.status='won';s.attempts=9;s.lastGuess=secret;s.lastResult={wellPlaced:4,misplaced:0};equal(api.getState(),before);equal(dom(),html);return {startResultIndependent:true};});
  await test('COPY-07','Modifier toutes les structures imbriquées renvoyées par getState après un essai valide.','Le getter suivant et le DOM restent identiques à la copie prise avant modification.',async()=>{await api.startGame({secret});await api.submitGuess([R,B,R,V]);const before=copy(api.getState()),html=dom(),s=api.getState();s.history[0].guess.fill(Vi);s.history[0].result.wellPlaced=4;s.lastGuess.fill(Vi);s.lastResult.misplaced=0;s.history.length=0;s.attempts=0;s.status='lost';equal(api.getState(),before);equal(dom(),html);return {stateGetterDeeplyIndependent:true};});
  // Observation du hasard : on déduit les effectifs via les six propositions monochromes.
  await test('RAND-01','Démarrer 40 parties sans secret, alternativement startGame(), undefined et {} ; sonder les six couleurs.','Chaque jeu est compatible avec un code fixe de quatre couleurs de la palette ; les six effectifs totalisent quatre. La distribution uniforme ne peut pas être prouvée par cet échantillon.',async()=>{
    const samples=[];const totals=Object.fromEntries(C.map(c=>[c,0]));let repetitions=0;
    for(let n=0;n<40;n++){
      const start=await (n%3===0?api.startGame():api.startGame(n%3===1?undefined:{}));equal(pick(start),empty);screen(start);
      const counts=Object.fromEntries(C.map(c=>[c,0]));const history=[];
      for(const c of C){const s=await api.submitGuess([c,c,c,c]);invariant(s);screen(s);equal(s.lastResult.misplaced,0,'proposition monochrome : toutes ses occurrences présentes sont bien placées');counts[c]=s.lastResult.wellPlaced+s.lastResult.misplaced;history.push({guess:[c,c,c,c],result:copy(s.lastResult)});if(s.status==='won')break;}
      equal(Object.values(counts).reduce((a,b)=>a+b,0),4,'total des effectifs');
      for(const c of C)totals[c]+=counts[c];if(Object.values(counts).some(n=>n>1))repetitions++;
      samples.push({n,counts,history});
    }
    return {samples:40,totals,repetitionSamples:repetitions,draws:samples};
  });
  return {rows};
}

/* Une série d'indices, dans le vrai navigateur, après promesses résolues. */
async function scoringCases({series,pairs}) {
  const api=window.codeSecretTest,C=['rouge','bleu','vert','jaune','orange','violet'];
  const code=n=>[Math.floor(n/216)%6,Math.floor(n/36)%6,Math.floor(n/6)%6,n%6].map(i=>C[i]);
  // Appariement injectif par recherche exhaustive après retrait des positions exactes.
  function oracle(s,g){let wellPlaced=0;const left=[],right=[];for(let i=0;i<4;i++){if(s[i]===g[i])wellPlaced++;else{left.push(s[i]);right.push(g[i]);}}function best(i,used){if(i===left.length)return 0;let n=best(i+1,used);for(let j=0;j<right.length;j++)if(!(used&(1<<j))&&left[i]===right[j])n=Math.max(n,1+best(i+1,used|(1<<j)));return n;}return {wellPlaced,misplaced:best(0,0)};}
  const traces=[],failures=[];let passed=0;const started=performance.now();
  for(let i=0;i<pairs.length;i++){
    const [si,gi]=pairs[i],s=code(si),g=code(gi),expected=oracle(s,g);let state,reason=null,ui;
    try{
      await api.startGame({secret:s});state=await api.submitGuess(g);
      const row=document.querySelector('#history .history-row');
      const nums=[...row.querySelectorAll('.feedback-number')].map(n=>Number(n.textContent));
      ui={guess:[...row.querySelectorAll('.peg')].map(n=>n.getAttribute('aria-label')),wellPlaced:nums[0],misplaced:nums[1],rows:document.querySelectorAll('#history .history-row').length,count:document.querySelector('#history-count').textContent,hidden:document.querySelector('#secret').textContent};
      const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
      if(!equal(state.lastResult,expected))throw Error('indices API');
      if(state.attempts!==1||state.history.length!==1||state.lastError!==null)throw Error('compte/historique/erreur');
      if(!equal(state.lastGuess,g)||!equal(state.history[0].guess,g)||!equal(state.history[0].result,expected))throw Error('copies historique');
      if(state.status!==(expected.wellPlaced===4?'won':'playing'))throw Error('statut');
      if(ui.rows!==1||!equal(ui.guess,g)||ui.wellPlaced!==expected.wellPlaced||ui.misplaced!==expected.misplaced||ui.count!=='1 / 10'||ui.hidden!=='????')throw Error('synchronisation DOM');
      if('secret'in state||'solution'in state)throw Error('révélation Etat');
      passed++;
    }catch(e){reason=String(e);if(failures.length<100)failures.push({case:i,secret:s,guess:g,expected,observed:state,ui,reason});}
    traces.push([si,gi,expected.wellPlaced,expected.misplaced,state?.lastResult?.wellPlaced??null,state?.lastResult?.misplaced??null,reason===null?1:0]);
  }
  return {series,planned:pairs.length,executed:traces.length,passed,failed:traces.length-passed,failures,traces,durationMs:Math.round(performance.now()-started)};
}
module.exports={apiCases,scoringCases};
