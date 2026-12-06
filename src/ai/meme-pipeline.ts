/**
 * "AI chọn meme" in two AI steps plus a global assignment:
 *
 * 1. Plan: the AI reads the whole thread and, per comment, names its
 *    comedic moments (khoảnh khắc), whether it deserves a meme, how hard
 *    the reaction should hit, and the point of the joke. No memes yet.
 * 2. Rank: each meme comment gets a shortlist (memes sharing its moment,
 *    plus the best keyword matches). The AI scores up to 3 of them, with a
 *    reason, judging every comment on its own.
 * 3. Assign: the app gives each meme to at most one comment so the whole
 *    video scores highest, instead of the first comment taking the best.
 */
import type { Asset } from "../assets/library.js";
import { MEME_BEATS } from "../assets/asset-spec.js";
import { formatPromptAssets, toPromptAsset } from "../assets/prompt-catalog.js";
import { normalizeViText, rankAssetsForText } from "../assets/score-asset.js";
import type { MemeSuggestion, ThreadComment } from "../types.js";
import { isBuiltInComboId } from "../timeline/meme-combo.js";
import {
  commentKey,
  entriesByComment,
  formatCommentsForMemePrompt,
  MEME_AUDIENCE_NOTE,
  MEME_CATALOG_LEGEND,
  MEME_JUDGING_RULES
} from "./meme-prompt.js";

/** Below this AI score a meme is not used (it may still be suggested). */
export const MIN_AI_MEME_SCORE = 5;
/** Most memes the AI sees for one comment. */
export const SHORTLIST_SIZE = 14;

export type MemePunch = "punch" | "cringe" | "shock" | "soft" | "none";

export interface CommentBeatPlan {
  commentIndex: number;
  beats: string[];
  meme: boolean;
  punch: MemePunch;
  point: string;
}

export interface BeatPlan {
  musicType?: "funny" | "dramatic" | "chill" | "sad" | "neutral";
  topicMemeId?: string | null;
  comments: CommentBeatPlan[];
}

export interface RankedComment {
  commentIndex: number;
  picks: MemeSuggestion[];
}

export interface PlanComment {
  comment: ThreadComment;
  index: number;
}

const MUSIC_TYPES = new Set(["funny", "dramatic", "chill", "sad", "neutral"]);
const CANONICAL_BEATS = new Map(
  MEME_BEATS.map((beat) => [normalizeViText(beat), beat as string])
);

// ---------------------------------------------------------------- step 1

export function buildBeatPlanPrompt(options: {
  tone?: string;
  topicType?: string;
  post: string;
  comments: PlanComment[];
  topicMemes: Asset[];
}): string {
  return `
You are a short-form video editor planning meme reactions for a Vietnamese
Threads video. Tone: ${options.tone ?? "unknown"}. Topic type: ${options.topicType ?? "unknown"}.

STEP 1 OF 2: understand every comment. Do NOT pick memes yet.

${MEME_AUDIENCE_NOTE}

For every comment decide:
- beats: 1–2 comedic moments (khoảnh khắc), spelled exactly as in this list:
  ${MEME_BEATS.join(", ")}.
  Name what makes the comment land for a Vietnamese viewer, not its literal
  emotion word. Sarcastic praise (khen đểu) is "cà khịa", not "khen".
- meme: true when a visual reaction makes this moment land harder. false for
  plain information, sincere sad or serious lines, or when a meme would kill
  the joke. Casual or humorous threads: about 60–80% true. Serious, sad or
  educational threads: mostly false.
- punch: how hard the reaction should hit: punch | cringe | shock | soft | none.
- point: at most 12 Vietnamese words: the joke or point as a viewer gets it.

Also choose musicType (funny | dramatic | chill | sad | neutral) and
topicMemeId from AVAILABLE TOPIC MEMES (null when the list is empty).

AVAILABLE TOPIC MEMES:
${formatPromptAssets(options.topicMemes)}

Post: ${options.post}

Comments (each starts with its key in brackets):
${formatCommentsForMemePrompt(options.comments)}

Return JSON only. "comments" has one entry per comment, keyed by the exact
key shown in brackets (${options.comments.map(({ index }) => commentKey(index)).join(", ")}):
{
  "musicType": "funny",
  "topicMemeId": "id or null",
  "comments": {
    "${commentKey(options.comments[0]?.index ?? 0)}": { "beats": ["cà khịa"], "meme": true, "punch": "punch", "point": "..." }
  }
}
`.trim();
}

function canonicalBeat(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) {
    return undefined;
  }
  const normalized = normalizeViText(value);
  return CANONICAL_BEATS.get(normalized) ?? value.trim().toLowerCase();
}

/** Keeps only valid, known comments; fills sensible defaults. */
export function normalizeBeatPlan(
  raw: unknown,
  commentIndexes: number[],
  topicMemeIds: string[]
): BeatPlan {
  const data = (raw ?? {}) as Record<string, unknown>;
  const wanted = new Set(commentIndexes);
  const seen = new Set<number>();
  const comments: CommentBeatPlan[] = [];
  for (const [commentIndex, entry] of entriesByComment(data.comments)) {
    if (!wanted.has(commentIndex) || seen.has(commentIndex)) {
      continue;
    }
    seen.add(commentIndex);
    const beats = [...new Set(
      (Array.isArray(entry.beats) ? entry.beats : [entry.beats])
        .map(canonicalBeat)
        .filter((beat): beat is string => Boolean(beat))
    )].slice(0, 2);
    const punch = String(entry.punch ?? "");
    comments.push({
      commentIndex,
      beats,
      meme: entry.meme === true || entry.meme === "true",
      punch: isBuiltInComboId(punch) ? (punch as MemePunch) : "none",
      point: typeof entry.point === "string" ? entry.point.trim() : ""
    });
  }
  const musicType = String(data.musicType ?? "");
  const topicMemeId =
    typeof data.topicMemeId === "string" && topicMemeIds.includes(data.topicMemeId)
      ? data.topicMemeId
      : null;
  return {
    ...(MUSIC_TYPES.has(musicType)
      ? { musicType: musicType as BeatPlan["musicType"] }
      : {}),
    topicMemeId,
    comments: comments.sort((left, right) => left.commentIndex - right.commentIndex)
  };
}

// ------------------------------------------------------------ shortlists

/**
 * Memes worth showing the AI for one comment: those sharing its moment
 * (best keyword match first), then the best keyword matches overall, so a
 * misread moment cannot hide the obvious meme.
 */
export function buildMemeShortlist(
  memes: Asset[],
  plan: Pick<CommentBeatPlan, "beats" | "point">,
  commentText: string,
  size = SHORTLIST_SIZE
): Asset[] {
  const query = [commentText, plan.point, ...plan.beats].join(" ");
  const ranked = rankAssetsForText(memes, query);
  const wantedBeats = new Set(plan.beats.map((beat) => normalizeViText(beat)));
  const sharesBeat = (asset: Asset) =>
    (toPromptAsset(asset).beats ?? []).some((beat) =>
      wantedBeats.has(normalizeViText(beat))
    );
  const byBeat = ranked.filter((item) => sharesBeat(item.asset));
  const keywordSlots = Math.max(4, Math.floor(size / 2));
  const picked: Asset[] = [];
  const add = (asset: Asset) => {
    if (picked.length < size && !picked.includes(asset)) {
      picked.push(asset);
    }
  };
  for (const item of ranked.slice(0, keywordSlots)) {
    if (item.score > 0) add(item.asset);
  }
  for (const item of byBeat) add(item.asset);
  for (const item of ranked) add(item.asset);
  return picked;
}

// ---------------------------------------------------------------- step 2

export function buildRankPrompt(options: {
  post: string;
  plans: CommentBeatPlan[];
  comments: Map<number, ThreadComment>;
  shortlists: Map<number, Asset[]>;
  videoCount: number;
}): string {
  const union = [...new Set(
    [...options.shortlists.values()].flat()
  )];
  const blocks = options.plans.map((plan) => {
    const comment = options.comments.get(plan.commentIndex);
    const parent =
      comment?.parentCommentIndex === undefined || comment.parentCommentIndex === null
        ? ""
        : ` (trả lời ${commentKey(comment.parentCommentIndex)})`;
    const ids = (options.shortlists.get(plan.commentIndex) ?? []).map((asset) => asset.id);
    return [
      `[${commentKey(plan.commentIndex)}]${parent} ${comment?.text ?? ""}`,
      `  khoảnh khắc: ${plan.beats.join(", ") || "?"} · ý: ${plan.point || "?"}`,
      `  candidates: ${ids.join(" | ")}`
    ].join("\n");
  });
  const videoRule = options.videoCount > 0
    ? "- When a video and an image fit equally well, give the video the higher score."
    : "";
  return `
You are a short-form video editor. STEP 2 OF 2: score memes for each comment.

${MEME_AUDIENCE_NOTE}

${MEME_JUDGING_RULES}

SCORING (0–10):
- 9–10: the meme's caption and moment fit perfectly; a viewer laughs.
- 7–8: clearly fits.
- 5–6: fits, but generic.
- Below 5: do not list it.
${videoRule}

RULES:
- For each comment list up to 3 memes from ITS candidates only, best first.
  An empty list is fine when nothing fits.
- Judge each comment on its own. The same meme may be listed for several
  comments; the app gives each meme to one comment only.
- reason: one short Vietnamese sentence on why the meme fits THIS comment
  (its line or moment vs. what the comment says).
- Copy ids exactly.

${MEME_CATALOG_LEGEND}

MEME ASSETS:
${formatPromptAssets(union)}

Post: ${options.post}

COMMENTS TO MATCH:
${blocks.join("\n\n")}

Return JSON only. "comments" is keyed by the exact comment key shown in
brackets (${options.plans.map((plan) => commentKey(plan.commentIndex)).join(", ")}):
{
  "comments": {
    "${commentKey(options.plans[0]?.commentIndex ?? 0)}": { "picks": [ { "id": "meme id", "score": 8, "reason": "..." } ] }
  }
}
`.trim();
}

/** Valid picks only: known meme ids, no repeats, scores clamped, best first. */
export function normalizeRankedPicks(
  raw: unknown,
  commentIndexes: number[],
  memes: Asset[]
): RankedComment[] {
  const data = (raw ?? {}) as Record<string, unknown>;
  const memeIds = new Set(memes.map((asset) => asset.id));
  const wanted = new Set(commentIndexes);
  const result = new Map<number, RankedComment>();
  for (const [commentIndex, entry] of entriesByComment(data.comments)) {
    if (!wanted.has(commentIndex) || result.has(commentIndex)) {
      continue;
    }
    const picks: MemeSuggestion[] = [];
    for (const pick of Array.isArray(entry.picks) ? entry.picks : []) {
      const value = (pick ?? {}) as Record<string, unknown>;
      const assetId = typeof value.id === "string" ? value.id : "";
      const score = Number(value.score);
      if (!memeIds.has(assetId) || picks.some((p) => p.assetId === assetId)) {
        continue;
      }
      picks.push({
        assetId,
        score: Number.isFinite(score) ? Math.max(0, Math.min(10, score)) : 0,
        reason: typeof value.reason === "string" ? value.reason.trim() : ""
      });
    }
    picks.sort((left, right) => right.score - left.score);
    result.set(commentIndex, { commentIndex, picks: picks.slice(0, 3) });
  }
  return [...result.values()];
}

// ---------------------------------------------------------------- step 3

/**
 * Gives each meme to at most one comment, maximizing the total AI score
 * (Hungarian algorithm). A comment can stay without a meme; picks below
 * minScore are never used. Equal scores keep the AI's own order.
 */
export function assignMemesGlobally(
  ranked: RankedComment[],
  minScore = MIN_AI_MEME_SCORE
): Map<number, string> {
  const rows = ranked.filter((row) =>
    row.picks.some((pick) => pick.score >= minScore)
  );
  const assignment = new Map<number, string>();
  if (rows.length === 0) {
    return assignment;
  }
  const assets = [...new Set(
    rows.flatMap((row) =>
      row.picks.filter((pick) => pick.score >= minScore).map((pick) => pick.assetId)
    )
  )];
  // Columns: every asset, then one "no meme" column per row.
  const columns = assets.length + rows.length;
  const FORBIDDEN = 1e6;
  const cost = rows.map((row) => {
    const line = new Array<number>(columns).fill(FORBIDDEN);
    row.picks.forEach((pick, rank) => {
      const column = assets.indexOf(pick.assetId);
      if (pick.score >= minScore && column >= 0) {
        line[column] = -(pick.score + (3 - rank) * 0.01);
      }
    });
    for (let column = assets.length; column < columns; column += 1) {
      line[column] = 0;
    }
    return line;
  });
  const chosen = hungarian(cost);
  rows.forEach((row, index) => {
    const column = chosen[index];
    if (column !== undefined && column < assets.length && cost[index][column] < 0) {
      assignment.set(row.commentIndex, assets[column]);
    }
  });
  return assignment;
}

/** Min-cost assignment of n rows to m ≥ n columns; returns a column per row. */
function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  const m = cost[0]?.length ?? 0;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const p = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j += 1) {
        if (used[j]) continue;
        const current = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (current < minv[j]) {
          minv[j] = current;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j += 1) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const result = new Array<number>(n);
  for (let j = 1; j <= m; j += 1) {
    if (p[j] !== 0) {
      result[p[j] - 1] = j - 1;
    }
  }
  return result;
}
