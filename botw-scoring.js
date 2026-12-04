// Band of the Week scoring. Pure helpers, no Firebase, so node tests can import them.
// From the round that starts CHEER_SCORING_START, every cheer is worth CHEER_WEIGHT of a vote.
// Earlier rounds stay votes-only. Each browser (member uid or botw-guest uid) can cheer at most
// CHEER_MAX_PER_WEEK times in a round, across all bands. Firestore rules enforce the same cap.
export const CHEER_SCORING_START = '2026-12-07';
export const CHEER_WEIGHT = 0.25;
export const CHEER_MAX_PER_WEEK = 4;

export const cheerScoringOn = weekId => String(weekId || '') >= CHEER_SCORING_START;
export const roundScore = (votes, cheers, weekId) => votes + (cheerScoringOn(weekId) ? CHEER_WEIGHT * cheers : 0);

// 7 -> "7", 7.25 -> "7.25", 7.5 -> "7.5"
export const formatScore = n => String(Math.round(Number(n || 0) * 100) / 100);

// Keep at most CHEER_MAX_PER_WEEK cheers per voter (the earliest ones), whatever the database holds.
export function capCheers(cheers) {
  const seen = new Map();
  return (cheers || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0)).filter(c => {
    if (!c || !c.bandId || !c.uid) return false;
    const n = (seen.get(c.uid) || 0) + 1;
    seen.set(c.uid, n);
    return n <= CHEER_MAX_PER_WEEK;
  });
}

export const cheerCounts = cheers => {
  const out = {};
  (cheers || []).forEach(c => { out[c.bandId] = (out[c.bandId] || 0) + 1; });
  return out;
};

// score = votes + 0.25 * cheers.
// Tie-break order stays: score > first to reach that score > most likes (all-time) > co-winners.
// weekId decides whether cheers count at all (rounds before CHEER_SCORING_START are votes-only).
export function rankRound(votes, likesById = {}, cheers = [], weekId = CHEER_SCORING_START) {
  const counted = cheerScoringOn(weekId) ? capCheers(cheers) : [];
  const by = {};
  const row = id => (by[id] ||= { bandId: id, votes: 0, cheers: 0, score: 0, reachedAt: 0 });
  const events = [
    ...votes.map(v => ({ bandId: v.bandId, t: v.t || 0, kind: 'vote' })),
    ...counted.map(c => ({ bandId: c.bandId, t: c.t || 0, kind: 'cheer' }))
  ].sort((a, b) => a.t - b.t);
  events.forEach(e => {
    const r = row(e.bandId);
    if (e.kind === 'vote') r.votes++; else r.cheers++;
    r.score = r.votes + CHEER_WEIGHT * r.cheers;
    r.reachedAt = e.t;
  });
  const list = Object.values(by).map(x => ({ ...x, likes: Number(likesById[x.bandId] || 0) }));
  const cmp = (a, b) => b.score - a.score || a.reachedAt - b.reachedAt || b.likes - a.likes;
  list.sort(cmp);
  const top = list[0];
  const winners = top ? list.filter(x => cmp(x, top) === 0).map(x => x.bandId) : [];
  return { list, winners };
}
