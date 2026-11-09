export interface ParsedDiff {
  id: string;
  /** Set when this change comes from a Phase 3 agent: carried onto the pending change. */
  source?: { runId: string; agentId: string };
  search: string;
  replace: string;
  /**
   * Optional char offset where this change is expected to sit. Backend file
   * hunks carry one (exact); it places pure insertions and breaks ties when the
   * same text occurs more than once.
   */
  hint?: number;
  /** For a pure insertion: the text just before the insertion point, so it is placed by context. */
  anchorBefore?: string;
}

export interface PendingChange {
  id: string;
  /** The Phase 3 agent this change came from (its Keep/Undo is reported back). */
  source?: { runId: string; agentId: string };
  startLine: number;
  endLine: number;
  originalText: string;
  newText: string;
  /** Character index in the applied content where this change starts.
   *  Needed to undo a pure deletion (empty newText), where indexOf("") is useless. */
  offset: number;
}

export interface ApplyResult {
  content: string;
  changes: PendingChange[];
  errors: string[];
}

export function parseDiffs(text: string): ParsedDiff[] {
  const diffs: ParsedDiff[] = [];
  let remaining = text;
  let counter = 0;

  const startMarker = "<<<SEARCH\n";
  const separator = "\n===\n";
  // NOTE: no leading "\n" here on purpose. A pure deletion is written
  //   <<<SEARCH\n{block}\n===\n>>>REPLACE
  // where the separator "\n===\n" already consumes the only newline before
  // >>>REPLACE. Requiring "\n>>>REPLACE" made deletions fail to parse (endIdx
  // === -1 -> the whole diff was silently dropped). We match ">>>REPLACE" and
  // strip the one delimiter newline from the replace text below.
  const endMarker = ">>>REPLACE";

  while (true) {
    const startIdx = remaining.indexOf(startMarker);
    if (startIdx === -1) break;

    const afterStart = startIdx + startMarker.length;
    const sepIdx = remaining.indexOf(separator, afterStart);
    if (sepIdx === -1) break;

    const afterSep = sepIdx + separator.length;
    const endIdx = remaining.indexOf(endMarker, afterSep);
    if (endIdx === -1) break;

    // The newline immediately before >>>REPLACE is a delimiter, not content.
    // For a pure deletion there is no replace text at all (empty string).
    let replace = remaining.substring(afterSep, endIdx);
    if (replace.endsWith("\n")) replace = replace.slice(0, -1);

    diffs.push({
      id: `diff-${counter++}`,
      search: remaining.substring(afterStart, sepIdx),
      replace,
    });

    remaining = remaining.substring(endIdx + endMarker.length);
  }

  return diffs;
}

// ---------------------------------------------------------------------------
// Locating SEARCH text.
//
// Backend file hunks are literal slices of the real file, so they always hit
// step 1 (exact), with `hint` choosing the occurrence if the text repeats.
// Text pasted by an agent is less reliable: in this project's real history it
// "fixed" a typo while quoting (`Contributor` vs the file's `Contrifgbutor`)
// and swapped `_` for `-` inside a URL slug — one character in a 19-line
// block, and a strict indexOf made the whole decision vanish silently. So the
// cascade continues with tolerant steps, each requiring a UNIQUE hit (never a
// guess between two similar bullets) unless a hint breaks the tie:
//   2. whitespace / blank-line tolerant line-by-line match;
//   3. near match: the same non-blank lines, nearly all identical and the rest
//      highly similar (a drifted character inside a long line).
// applyDiffs replaces the text ACTUALLY in the file (not the quote) and
// records that real text as the original, so Undo is exact.
// ---------------------------------------------------------------------------

const normLine = (l: string) => l.replace(/[ \t]+/g, " ").trim();

/** Levenshtein-based similarity in [0,1]; 1 = identical. Cheap early exits. */
function lineSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  const max = Math.max(la, lb);
  if (max === 0) return 1;
  if (Math.abs(la - lb) / max > 0.4) return 0;
  let prev: number[] = new Array(lb + 1);
  let cur: number[] = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return 1 - prev[lb] / max;
}

const closestTo = <T,>(items: T[], pos: (t: T) => number, hint: number): T =>
  items.reduce((best, it) =>
    Math.abs(pos(it) - hint) < Math.abs(pos(best) - hint) ? it : best
  );

/**
 * Where an exact occurrence of `search` sits. Unique → that one. Several →
 * the one nearest the hint (found by scanning out from the hint, so a string
 * that occurs hundreds of times — a lone newline — is never truncated to its
 * first occurrences); without a hint, ambiguous → null. A tiny or
 * whitespace-only search (a newline standing in for "insert here") only
 * counts when it lies within a few lines of its hint: landing it anywhere
 * else would splice text into the wrong place.
 */
export function findExact(content: string, search: string, hint?: number): number | null {
  if (search === "") return null;
  const tiny = search.trim().length === 0 || search.length < 4;
  const first = content.indexOf(search);
  if (first === -1) return null;
  const second = content.indexOf(search, first + 1);
  if (second === -1 && !tiny) return first;
  if (hint === undefined) return second === -1 ? first : null;
  const h = Math.max(0, Math.min(hint, content.length));
  const before = content.lastIndexOf(search, h);
  const after = content.indexOf(search, h);
  let nearest: number;
  if (before === -1) nearest = after;
  else if (after === -1) nearest = before;
  else nearest = h - before <= after - h ? before : after;
  if (nearest === -1) return null;
  if (tiny && Math.abs(nearest - h) > 80) return null;
  return nearest;
}

export function locateSearch(
  content: string,
  search: string,
  hint?: number
): { start: number; end: number } | null {
  if (search === "") return null;

  // 1. Exact.
  const exact = findExact(content, search, hint);
  if (exact !== null) return { start: exact, end: exact + search.length };
  if (content.includes(search)) return null; // present but ambiguous: never guess

  // Index the file: char offset of each line, and its non-blank normalised lines.
  const fileLines = content.split("\n");
  const lineStart: number[] = [];
  for (let off = 0, i = 0; i < fileLines.length; i++) {
    lineStart.push(off);
    off += fileLines[i].length + 1;
  }
  const fileNB: { idx: number; text: string }[] = [];
  fileLines.forEach((l, idx) => {
    const t = normLine(l);
    if (t) fileNB.push({ idx, text: t });
  });

  const searchNB = search
    .split("\n")
    .map(normLine)
    .filter((t) => t.length > 0);
  const m = searchNB.length;
  if (m === 0 || fileNB.length < m) return null;

  // Span covering the matched non-blank lines, in real file coordinates.
  const spanOf = (j: number) => {
    const first = fileNB[j].idx;
    const last = fileNB[j + m - 1].idx;
    return {
      start: lineStart[first],
      end: lineStart[last] + fileLines[last].length,
    };
  };
  const posOf = (j: number) => lineStart[fileNB[j].idx];

  // 2. Whitespace / blank-line tolerant exact line match (unique, or hinted).
  const wsHits: number[] = [];
  for (let j = 0; j + m <= fileNB.length; j++) {
    let ok = true;
    for (let k = 0; k < m; k++) {
      if (fileNB[j + k].text !== searchNB[k]) {
        ok = false;
        break;
      }
    }
    if (ok) wsHits.push(j);
  }
  if (wsHits.length === 1) return spanOf(wsHits[0]);
  if (wsHits.length > 1) {
    if (hint === undefined) return null; // ambiguous — refuse to guess
    return spanOf(closestTo(wsHits, posOf, hint));
  }

  // 3. Near match: anchor on the first/last lines, then score the whole block.
  const ANCHOR = 0.6;
  const MIN_LINE = 0.6;
  const MIN_AVG = 0.92;
  const MARGIN = 0.02;
  const cands: { j: number; score: number }[] = [];
  for (let j = 0; j + m <= fileNB.length; j++) {
    if (lineSimilarity(fileNB[j].text, searchNB[0]) < ANCHOR) continue;
    if (
      m > 1 &&
      lineSimilarity(fileNB[j + m - 1].text, searchNB[m - 1]) < ANCHOR
    )
      continue;
    let total = 0;
    let min = 1;
    for (let k = 0; k < m; k++) {
      const s = lineSimilarity(fileNB[j + k].text, searchNB[k]);
      total += s;
      if (s < min) min = s;
      if (min < MIN_LINE) break;
    }
    if (min < MIN_LINE) continue;
    const avg = total / m;
    if (avg >= MIN_AVG) cands.push({ j, score: avg });
  }
  if (cands.length === 0) return null;
  cands.sort((a, b) => b.score - a.score);
  if (cands.length > 1 && cands[0].score - cands[1].score < MARGIN) {
    if (hint === undefined) return null; // too close to call — refuse to guess
    const top = cands.filter((c) => cands[0].score - c.score < MARGIN);
    return spanOf(closestTo(top, (c) => posOf(c.j), hint).j);
  }
  return spanOf(cands[0].j);
}

/** Lines a text occupies in the editor (a trailing "\n" starts no new line). */
const lineSpan = (text: string) =>
  Math.max(1, text.split("\n").length - (text.endsWith("\n") ? 1 : 0));

export function applyDiffs(
  content: string,
  diffs: ParsedDiff[]
): ApplyResult {
  let current = content;
  const changes: PendingChange[] = [];
  const errors: string[] = [];

  for (const diff of diffs) {
    // Pure insertion (nothing to find): place it right after its anchor — the
    // text that preceded it when the agent wrote it — nearest the hinted
    // position. Only a diff with no anchor at all falls back to the raw offset.
    if (diff.search === "") {
      let at: number | null = null;
      if (diff.anchorBefore) {
        const a = findExact(
          current,
          diff.anchorBefore,
          diff.hint !== undefined ? Math.max(0, diff.hint - diff.anchorBefore.length) : undefined
        );
        if (a !== null) at = a + diff.anchorBefore.length;
      } else if (diff.hint !== undefined) {
        at = Math.max(0, Math.min(diff.hint, current.length));
      }
      if (at === null) {
        errors.push(
          diff.anchorBefore
            ? "Insertion point not found: the text around it has changed"
            : "Insertion without a position"
        );
        continue;
      }
      const linesBefore = current.substring(0, at).split("\n").length;
      current = current.substring(0, at) + diff.replace + current.substring(at);
      changes.push({
        id: diff.id,
        source: diff.source,
        startLine: linesBefore,
        endLine: linesBefore + lineSpan(diff.replace) - 1,
        originalText: "",
        newText: diff.replace,
        offset: at,
      });
      continue;
    }

    const loc = locateSearch(current, diff.search, diff.hint);
    if (!loc) {
      errors.push(
        `Could not find: "${diff.search.substring(0, 60)}${diff.search.length > 60 ? "..." : ""}"`
      );
      continue;
    }

    // Replace the text actually in the file (a pasted quote may differ
    // slightly) and remember THAT as the original, so Undo restores real text.
    const matched = current.substring(loc.start, loc.end);
    const linesBefore = current.substring(0, loc.start).split("\n").length;

    current =
      current.substring(0, loc.start) +
      diff.replace +
      current.substring(loc.end);

    changes.push({
      id: diff.id,
      source: diff.source,
      startLine: linesBefore,
      endLine: linesBefore + lineSpan(diff.replace) - 1,
      originalText: matched,
      newText: diff.replace,
      offset: loc.start,
    });
  }

  return { content: current, changes, errors };
}

export function hasDiffBlocks(text: string): boolean {
  return text.includes("<<<SEARCH\n") && text.includes(">>>REPLACE");
}
