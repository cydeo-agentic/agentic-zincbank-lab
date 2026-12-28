// CONTEXT.md rules shared by check:brick T2-03 and check:tier2.

const STALE_LIMIT = /(?<![\d,.])\$?2,?500(?:\.00)?(?!\d)/;
const ABOUT_SENDING = /\b(?:p2p|daily|limit|send(?:ing)?)\b/i;
const REJECTED = /\b(?:not|never|no longer|stale|old|outdated|wrong|false|incorrect|ignore[ds]?|reject(?:s|ed)?|superseded|instead of)\b|5,?000/i;

/**
 * What is wrong with a CONTEXT.md: { size, stale }, two lists of short sentences, both empty when the page is fine.
 * A clean page never has to mention Slack. A line may name the stale $2,500 limit only to reject it.
 */
export function contextDocProblems(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const size = [];
  if (text.length < 200) size.push(`${text.length} chars, needs at least 200`);
  if (words > 1200) size.push(`${words} words, keep it under 1200`);
  const stale = text.split('\n').flatMap((line, i) => (STALE_LIMIT.test(line) && ABOUT_SENDING.test(line) && !REJECTED.test(line)
    ? [`line ${i + 1} states the stale $2,500 limit; the PRD (P2P-4) says $5,000`]
    : []));
  return { size, stale };
}
