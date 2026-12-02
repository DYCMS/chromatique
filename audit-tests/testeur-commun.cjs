/* Node 22, Playwright. Lancer avec l'URL publiée ; --exhaustif est facultatif. */
'use strict';

async function verifierContrat({exhaustive = false} = {}) {
  const api = window.codeSecretTest;
  const palette = ['rouge', 'bleu', 'vert', 'jaune', 'orange', 'violet'];
  const words = Array.from({length: 1296}, (_, n) =>
    [216, 36, 6, 1].map(weight => palette[Math.floor(n / weight) % 6]));
  const rows = [];

  function equal(actual, expected, name) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw Error(name + ' | attendu ' + JSON.stringify(expected) + ' | obtenu ' + JSON.stringify(actual));
    }
  }
  function score(secret, guess) {
    const exact = secret.filter((color, i) => color === guess[i]).length;
    const total = palette.reduce((sum, color) => sum + Math.min(
      secret.filter(v => v === color).length, guess.filter(v => v === color).length
    ), 0);
    return [exact, total - exact];
  }
  function project(s) {
    // Projeter uniquement les champs communs. L'ordre des propriétés et les extensions sont libres.
    const hint = r => r === null ? null : [r.wellPlaced, r.misplaced];
    return {
      status: s.status, attempts: s.attempts,
      history: s.history.map(e => ({guess: e.guess, result: hint(e.result)})),
      lastGuess: s.lastGuess, lastResult: hint(s.lastResult),
      lastError: s.lastError === null ? null : s.lastError.code
    };
  }
  function model(history, status, error = null) {
    const last = history.at(-1);
    return {status, attempts: history.length, history, lastGuess: last?.guess ?? null,
      lastResult: last?.result ?? null, lastError: error};
  }
  function check(state, expected) {
    equal(project(state), expected, 'réponse');
    equal(project(api.getState()), expected, 'relecture');
    if ('secret' in state || 'solution' in state) throw Error('Révélation dans l’état');
    if (expected.lastError !== null && (typeof state.lastError.message !== 'string' ||
        !state.lastError.message.trim())) throw Error('Message de refus vide');
  }
  async function run(id, action, expected, fn) {
    const start = performance.now();
    const trace = [];
    try {
      const observed = await fn(trace);
      rows.push({id, series: id.split('-')[0], action, expected, status: 'PASS', observed, durationMs: Math.round(performance.now() - start)});
    } catch (error) {
      rows.push({id, series: id.split('-')[0], action, expected, status: 'FAIL',
        observed: {error: String(error), trace}, durationMs: Math.round(performance.now() - start)});
    }
  }

  await run('PORT-config', 'Lire la version, les six paramètres et l’état initial en contexte neuf.',
    'API 0.2, code-couleurs-1.0, longueur 4, limite 10, répétitions, palette ordonnée et état not-started vide.', () => {
      const c = api.getConfig();
      equal([api.version, c.apiVersion, c.rulesVersion, c.secretLength, c.maxAttempts, c.allowDuplicates, c.colors],
        ['0.2', '0.2', 'code-couleurs-1.0', 4, 10, true, palette], 'configuration');
      check(api.getState(), model([], 'not-started'));
      return {configuration: c, initial: project(api.getState())};
    });
  await run('PORT-avant', 'Soumettre null avant le premier démarrage.',
    'game-not-started, message non vide, zéro essai.', async () => {
      const state = await api.submitGuess(null);
      check(state, model([], 'not-started', 'game-not-started'));
      return project(state);
    });

  const official = [
    ['0123','0214',1,2], ['0123','4501',0,2], ['0123','1032',0,4],
    ['0123','0132',2,2], ['0123','0123',4,0], ['0012','0000',2,0],
    ['0012','0102',2,2], ['0012','0012',4,0], ['0012','0100',1,2]
  ];
  const translate = str => [...str].map(n => palette[Number(n)]);
  for (const [index, [s, g, well, misplaced]] of official.entries()) {
    const secret = translate(s), guess = translate(g);
    await run('PORT-T0' + (index + 1), 'Imposer ' + secret.join('/') + ' et proposer ' + guess.join('/') + '.',
      'Table officielle, bien/mal = ' + well + '/' + misplaced + ', un essai.', async () => {
        equal(score(secret, guess), [well, misplaced], 'calcul témoin');
        check(await api.startGame({secret}), model([], 'playing'));
        const state = await api.submitGuess(guess);
        check(state, model([{guess, result: [well, misplaced]}], well === 4 ? 'won' : 'playing'));
        return project(state);
      });
  }

  // Propositions reproductibles et distinctes du secret, sauf au tour de victoire prévu.
  for (let n = 0; n < 44; n++) {
    const round = n % 11; // zéro = dix essais sans victoire
    const index = (19 + 149 * n) % 1296;
    const secret = words[index];
    await run('MULTI-' + String(n + 1).padStart(2, '0'),
      'Secret ' + secret.join('/') + '. ' + (round ? 'Victoire visée au tour ' + round : 'Dix coups perdants') + ', avec refus intercalés.',
      'À chaque appel, les six champs correspondent au modèle. Chaque mal placée vaut une présence commune moins les positions exactes. Après la fin, seul lastError peut changer.',
      async trace => {
        const history = [];
        let status = 'playing';
        check(await api.startGame({secret: secret.slice()}), model([], status));
        for (let turn = 1; turn <= 10; turn++) {
          const rejected = turn % 3 === 1 ? [palette[0], null] : turn % 3 === 2 ? ['purple'] : ['purple', ...palette.slice(0, 3)];
          const error = ['invalid-color','invalid-type','invalid-length'][turn % 3];
          const invalid = await api.submitGuess(rejected);
          trace.push({turn, rejected, expectedError: error, observedError: invalid?.lastError?.code});
          check(invalid, model(history, status, error));
          const guess = turn === round ? secret.slice() : words[(index + 1 + (137 * turn + 17 * n) % 1295) % 1296].slice();
          const result = score(secret, guess);
          history.push({guess, result});
          status = result[0] === 4 ? 'won' : turn === 10 ? 'lost' : 'playing';
          const played = await api.submitGuess(guess.slice());
          trace.push({turn, guess, expected: result, observed: [played?.lastResult?.wellPlaced, played?.lastResult?.misplaced], status: played?.status});
          check(played, model(history, status));
          if (status !== 'playing') break;
        }
        const ended = await api.submitGuess(null);
        check(ended, model(history, status, 'game-finished'));
        return {secret, status, attempts: history.length, afterFinish: ended.lastError.code, trace};
      });
  }
  if (exhaustive) {
    // Un lot par secret. Un écart termine ce lot, les lots suivants continuent.
    for (const [index, secret] of words.entries()) {
      await run('BAL-' + String(index).padStart(4, '0'), 'Secret ' + secret.join('/') + ' × 1 296 propositions.',
        'Chaque couple doit donner les deux indices de l’oracle et l’état d’un premier essai.', async trace => {
          for (const [guessIndex, guess] of words.entries()) {
            trace[0] = {index, guessIndex, secret, guess};
            await api.startGame({secret: secret.slice()});
            const result = score(secret, guess);
            check(await api.submitGuess(guess.slice()), model([{guess, result}], result[0] === 4 ? 'won' : 'playing'));
          }
          return {secret, couplesValides: words.length};
        });
    }
  }
  return rows;
}

async function main() {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const {chromium} = require('playwright');
  const args = process.argv.slice(2);
  const exhaustive = args.includes('--exhaustif');
  const urls = args.filter(arg => arg !== '--exhaustif').map(arg => new URL(arg));
  if (!urls.length) throw Error('Usage : node testeur-commun.cjs [--exhaustif] URL [URL…]');
  const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    for (const original of urls) {
      const url = new URL(original);
      url.searchParams.set('test', '1');
      const out = await fs.mkdtemp(path.resolve('rapport-' + url.hostname.replace(/[^a-z\d-]/ig, '-') + '-'));
      const report = {url: url.href, startedAt: new Date().toISOString(), browser: browser.version(), exhaustive, rows: []};
      const context = await browser.newContext({serviceWorkers: 'block'});
      try {
        const page = await context.newPage();
        const response = await page.goto(url.href, {waitUntil: 'domcontentloaded'});
        if (!response?.ok()) throw Error('Chargement HTTP ' + response?.status());
        await page.waitForFunction(() => Boolean(window.codeSecretTest), null, {timeout: 20000});
        report.rows = await page.evaluate(verifierContrat, {exhaustive});
      } catch (error) {
        report.blocked = String(error);
      } finally {
        await context.close();
      }
      report.finishedAt = new Date().toISOString();
      const failed = report.rows.filter(r => r.status === 'FAIL').length;
      const counts = report.rows.length + ' contrôles terminés, ' + failed + ' en écart.';
      const lines = ['# Rapport du contrat 0.2', '', url.href, '', report.startedAt, '', counts, '',
        'Les tests PORT examinent la configuration et les valeurs officielles. MULTI compare à chaque tour l’historique, le statut, les erreurs et les indices à un modèle indépendant. BAL, si demandé, balaye chaque premier coup. Un lot en écart s’arrête au premier couple fautif.',
        '', 'Le navigateur teste l’API. L’affichage, les gestes, l’absence de l’API hors mode test et le tirage non imposé demandent des contrôles séparés. Les étapes des échecs et les observations détaillées figurent dans le JSON.', ''];
      if (report.blocked) lines.push('Exécution bloquée. ' + report.blocked, '');
      for (const row of report.rows) {
        lines.push('## ' + row.id + ' · ' + row.status, '', row.action, '', 'Attendu — ' + row.expected, '',
          'Obtenu — ' + JSON.stringify(row.observed), '');
      }
      await fs.writeFile(path.join(out, 'resultats.json'), JSON.stringify(report, null, 2));
      await fs.writeFile(path.join(out, 'rapport.md'), lines.join('\n'));
      console.log(out, counts, report.blocked || '');
      if (failed || report.blocked) process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}
module.exports = {verifierContrat};
if (require.main === module) main().catch(error => {console.error(error); process.exitCode = 1;});
