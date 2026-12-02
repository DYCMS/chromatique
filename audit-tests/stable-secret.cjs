/* Contrôles complémentaires du contrat public 0.2. Aucun sélecteur DOM. */
async function checkStableSecrets() {
  const api = window.codeSecretTest;
  const colors = ['rouge', 'bleu', 'vert', 'jaune', 'orange', 'violet'];
  const words = Array.from({length: 6 ** 4}, (_, n) =>
    [216, 36, 6, 1].map(power => colors[Math.floor(n / power) % 6])
  );

  // L'intersection des effectifs inclut les pions exacts. On les soustrait.
  function score(secret, guess) {
    const wellPlaced = guess.filter((color, index) => color === secret[index]).length;
    const common = colors.reduce((sum, color) => sum + Math.min(
      secret.filter(value => value === color).length,
      guess.filter(value => value === color).length
    ), 0);
    return {wellPlaced, misplaced: common - wellPlaced};
  }
  function matches(left, right) {
    return left && left.wellPlaced === right.wellPlaced && left.misplaced === right.misplaced;
  }
  const runs = [];
  for (let run = 0; run < 30; run++) {
    if (run % 3 === 0) await api.startGame();
    if (run % 3 === 1) await api.startGame(undefined);
    if (run % 3 === 2) await api.startGame({});
    let candidates = words.slice();
    const turns = [];
    for (let turn = 1; turn <= 10; turn++) {
      // Après la première proposition, choisir un candidat encore compatible.
      const guess = turn === 1 ? words[(run * 53) % words.length] :
        candidates[Math.floor(candidates.length / 2)];
      const state = await api.submitGuess(guess);
      candidates = candidates.filter(word => matches(state.lastResult, score(word, guess)));
      turns.push({guess: guess.slice(), result: state.lastResult, remaining: candidates.length});
      if (!candidates.length || state.attempts !== turn || state.history.length !== turn ||
          state.lastError !== null) throw Error(JSON.stringify({run, turns, state}));
      for (let i = 0; i < turns.length; i++) {
        const entry = state.history[i];
        if (JSON.stringify(entry.guess) !== JSON.stringify(turns[i].guess) ||
            !matches(entry.result, turns[i].result)) throw Error('Historique modifié : ' + JSON.stringify({run, turns, state}));
      }
      const status = state.lastResult.wellPlaced === 4 ? 'won' : turn === 10 ? 'lost' : 'playing';
      if (state.status !== status) throw Error('Statut : ' + JSON.stringify({run, turns, state}));
      if (status !== 'playing') {
        if (status === 'won' && (candidates.length !== 1 ||
            !turns.every(item => matches(item.result, score(guess, item.guess))))) {
          throw Error('Secret final incompatible : ' + JSON.stringify({run, turns}));
        }
        runs.push({run: run + 1, status, turns, finalCandidates: candidates.length});
        break;
      }
    }
  }
  return {runs};
}

module.exports = {checkStableSecrets};
