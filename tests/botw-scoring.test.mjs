import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEER_SCORING_START, CHEER_MAX_PER_WEEK, cheerScoringOn, rankRound, capCheers, cheerCounts, formatScore } from '../botw-scoring.js';

const NEW = '2026-12-07';
const OLD = '2026-11-30';
const vote = (bandId, uid, t) => ({ bandId, uid, t });
const cheer = (bandId, uid, t) => ({ bandId, uid, t });

test('cheers start counting with the 2026-12-07 round; the current week stays votes-only', () => {
  assert.equal(CHEER_SCORING_START, '2026-12-07');
  assert.equal(cheerScoringOn('2026-11-30'), false);
  assert.equal(cheerScoringOn('2026-12-07'), true);
  const r = rankRound([vote('a', 'u1', 1)], {}, [cheer('b', 'u2', 2), cheer('b', 'u2', 3), cheer('b', 'u3', 4)], OLD);
  assert.deepEqual(r.list.map(x => [x.bandId, x.votes, x.cheers, x.score]), [['a', 1, 0, 1]]);
  assert.deepEqual(r.winners, ['a']);
});

test('score = votes + 0.25 * cheers', () => {
  const r = rankRound(
    [vote('a', 'u1', 1), vote('a', 'u2', 2), vote('b', 'u3', 3)],
    {},
    [cheer('b', 'u4', 4), cheer('b', 'u4', 5), cheer('b', 'u4', 6), cheer('b', 'u4', 7), cheer('a', 'u3', 8)],
    NEW
  );
  const a = r.list.find(x => x.bandId === 'a'), b = r.list.find(x => x.bandId === 'b');
  assert.deepEqual([a.votes, a.cheers, a.score], [2, 1, 2.25]);
  assert.deepEqual([b.votes, b.cheers, b.score], [1, 4, 2]);
  assert.deepEqual(r.winners, ['a']);
});

test('one voter maxes out at 1 vote + 4 cheers = 2 votes, extra cheers are ignored', () => {
  const six = Array.from({ length: 6 }, (_, i) => cheer('a', 'same', 10 + i));
  const r = rankRound([vote('a', 'same', 1)], {}, six, NEW);
  assert.equal(r.list[0].cheers, CHEER_MAX_PER_WEEK);
  assert.equal(r.list[0].score, 2);
  assert.equal(capCheers(six).length, 4);
  assert.deepEqual(cheerCounts(capCheers(six)), { a: 4 });
});

test('the cap is per voter across all bands, earliest cheers win', () => {
  const mixed = [cheer('a', 'u', 1), cheer('b', 'u', 2), cheer('c', 'u', 3), cheer('d', 'u', 4), cheer('e', 'u', 5)];
  assert.deepEqual(capCheers(mixed).map(c => c.bandId), ['a', 'b', 'c', 'd']);
});

test('a band with only cheers can place; ties break on first to reach the score, then likes', () => {
  const r = rankRound([vote('a', 'u1', 100)], { b: 5, a: 0 }, [cheer('b', 'u2', 1), cheer('b', 'u2', 2), cheer('b', 'u2', 3), cheer('b', 'u2', 4)], NEW);
  // both score 1; b reached it at t=4, a at t=100, so b wins
  assert.deepEqual(r.winners, ['b']);
  const tie = rankRound([vote('a', 'u1', 5)], { a: 1, b: 9 }, [cheer('b', 'u2', 5), cheer('b', 'u2', 5), cheer('b', 'u2', 5), cheer('b', 'u2', 5)], NEW);
  // same score, same time -> most likes (b)
  assert.deepEqual(tie.winners, ['b']);
  const co = rankRound([vote('a', 'u1', 5)], { a: 2, b: 2 }, [cheer('b', 'u2', 5), cheer('b', 'u2', 5), cheer('b', 'u2', 5), cheer('b', 'u2', 5)], NEW);
  assert.deepEqual(co.winners.sort(), ['a', 'b']);
});

test('votes-only rounds keep the old tie-break exactly', () => {
  const r = rankRound([vote('a', 'u1', 1), vote('b', 'u2', 2), vote('a', 'u3', 3), vote('b', 'u4', 4)], { a: 0, b: 0 }, [], OLD);
  assert.deepEqual(r.list.map(x => [x.bandId, x.votes, x.reachedAt]), [['a', 2, 3], ['b', 2, 4]]);
  assert.deepEqual(r.winners, ['a']);
});

test('formatScore trims trailing zeros', () => {
  assert.equal(formatScore(7), '7');
  assert.equal(formatScore(7.25), '7.25');
  assert.equal(formatScore(7.5), '7.5');
});

test('page copy: each-cheer-counts-as-1/4-vote line is there and the cap is never shown to visitors', async () => {
  const fs = await import('node:fs');
  const js = fs.readFileSync(new URL('../band-of-the-week.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../band-of-the-week.html', import.meta.url), 'utf8');
  assert.match(html, /Each cheer counts as 1\/4 vote\./);
  assert.doesNotMatch(html, /don't count toward the win|Votes decide the winner/);
  assert.match(js, /Each cheer counts as 1\/4 vote\./);
  assert.doesNotMatch(js, /don't count toward the win|small part of a vote/);
  assert.match(js, /all cheered out for this week/);
  // user-facing cheer strings must not contain the cap number
  const strings = [...js.matchAll(/toast\('([^']*)'\)|const done = '((?:[^'\\]|\\.)*)'/g)].map(m => m[1] || m[2]).join('\n');
  assert.doesNotMatch(strings, /\b(4|four)\b/i);
});
