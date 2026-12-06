import fs from "node:fs/promises";
import path from "node:path";
import { scanAssets } from "../assets/scanner.js";
import type { Asset } from "../assets/library.js";
import {
  NON_REACTION_SFX_CATEGORIES,
  reactionMemeAssets,
  reactionSfxAssets,
  sanitizeAnalysis,
  toPromptAsset,
  topicMemeAssets
} from "../assets/prompt-catalog.js";
import {
  MIN_CONFIDENT_SCORE,
  pickScoredAsset,
  rankAssetsForText
} from "../assets/score-asset.js";
import type {
  ReactionEmotion,
  ReactionEvent,
  ThreadAnalysis,
  ThreadData
} from "../types.js";
import { generateJsonWithRetry, parseModelJson } from "./json.js";
import { throwIfCancelled } from "./cancel.js";
import { applyMiddleCommentTransitionSfx, hasMemeOrVideo } from "./meme-rules.js";
import {
  assignMemesGlobally,
  type BeatPlan,
  buildBeatPlanPrompt,
  buildMemeShortlist,
  buildRankPrompt,
  MIN_AI_MEME_SCORE,
  normalizeBeatPlan,
  normalizeRankedPicks,
  type RankedComment
} from "./meme-pipeline.js";
import {
  assignReactionCombos,
  comboFromEmotion,
  isBuiltInComboId
} from "../timeline/meme-combo.js";

const CASUAL_MEME_DENSITY = 0.7;

export interface SuggestedMemePatch {
  topicMemeId?: string | null;
  musicType?: ThreadAnalysis["musicType"];
  reactions?: Array<{
    commentIndex: number;
    memeAssetId?: string | null;
    memeCategory?: string | null;
    sfxAssetId?: string | null;
    sfxCategory?: string | null;
    comboId?: string;
    candidates?: string[];
  }>;
}

export interface MemeSuggestionComment {
  commentIndex: number;
  text: string;
}

export type MemeSuggestionStep = "plan" | "rank";

export async function suggestMemes(
  projectDir: string,
  existing: ThreadAnalysis,
  options?: {
    signal?: AbortSignal;
    /** Called as each AI step starts, for the progress dialog. */
    onStep?: (step: MemeSuggestionStep) => void;
  }
): Promise<ThreadAnalysis> {
  const signal = options?.signal;
  const assets = await scanAssets();
  const thread = await readThread(projectDir);
  const selectableMemes = reactionMemeAssets(assets);
  const topicMemes = topicMemeAssets(assets);
  const includedComments = thread.comments
    .map((comment, index) => ({ comment, index }))
    .filter(({ comment }) => !comment.excluded);
  const includedIndexes = includedComments.map(({ index }) => index);
  const commentsByIndex = new Map(
    includedComments.map(({ comment, index }) => [index, comment])
  );

  // Step 1: moments, which comments get a meme, punch, music, topic meme.
  options?.onStep?.("plan");
  const plan = normalizeBeatPlan(
    parseModelJson<unknown>(
      await generateJsonWithRetry(
        buildBeatPlanPrompt({
          tone: existing.tone,
          topicType: existing.topicType,
          post: thread.text,
          comments: includedComments,
          topicMemes
        }),
        undefined,
        { signal }
      )
    ),
    includedIndexes,
    topicMemes.map((asset) => asset.id)
  );
  throwIfCancelled(signal);

  // Step 2: score shortlisted memes for the comments that want one.
  const memePlans = plan.comments.filter((item) => item.meme);
  let ranked: RankedComment[] = [];
  if (memePlans.length > 0 && selectableMemes.length > 0) {
    options?.onStep?.("rank");
    const shortlists = new Map(
      memePlans.map((item) => [
        item.commentIndex,
        buildMemeShortlist(
          selectableMemes,
          item,
          commentsByIndex.get(item.commentIndex)?.text ?? ""
        )
      ])
    );
    ranked = normalizeRankedPicks(
      parseModelJson<unknown>(
        await generateJsonWithRetry(
          buildRankPrompt({
            post: thread.text,
            plans: memePlans,
            comments: commentsByIndex,
            shortlists,
            videoCount: selectableMemes.filter(
              (asset) => asset.mediaKind === "video"
            ).length
          }),
          undefined,
          { signal }
        )
      ),
      memePlans.map((item) => item.commentIndex),
      selectableMemes
    );
    throwIfCancelled(signal);
  }

  // Step 3: one meme per comment, best total for the whole video.
  const patch = patchFromRankedPicks(plan, ranked, selectableMemes);
  const analysis = applyMemeSuggestions(
    existing,
    patch,
    assets,
    includedIndexes,
    includedComments.map(({ comment, index }) => ({
      commentIndex: index,
      text: comment.text
    }))
  );
  return attachMemeSuggestions(analysis, plan, ranked);
}

/**
 * Turns the plan and the AI's ranked picks into the patch the rest of the
 * pipeline applies (SFX pairing, combos, transitions). Every planned
 * comment is listed, so a comment left without a meme stays that way.
 */
export function patchFromRankedPicks(
  plan: BeatPlan,
  ranked: RankedComment[],
  memes: Asset[]
): SuggestedMemePatch {
  const assigned = assignMemesGlobally(ranked);
  const memeById = new Map(memes.map((asset) => [asset.id, asset]));
  const picksByIndex = new Map(ranked.map((row) => [row.commentIndex, row.picks]));
  return {
    topicMemeId: plan.topicMemeId ?? undefined,
    musicType: plan.musicType,
    reactions: plan.comments.map((item) => {
      const memeAssetId = assigned.get(item.commentIndex) ?? null;
      return {
        commentIndex: item.commentIndex,
        memeAssetId,
        memeCategory: memeAssetId ? memeById.get(memeAssetId)?.category ?? null : null,
        sfxAssetId: null,
        sfxCategory: null,
        comboId: memeAssetId ? item.punch : "none",
        candidates: (picksByIndex.get(item.commentIndex) ?? [])
          .filter((pick) => pick.assetId !== memeAssetId && pick.score >= MIN_AI_MEME_SCORE)
          .map((pick) => pick.assetId)
      };
    })
  };
}

/** Stores the AI's moments and top picks on each reaction for the picker. */
export function attachMemeSuggestions(
  analysis: ThreadAnalysis,
  plan: BeatPlan,
  ranked: RankedComment[]
): ThreadAnalysis {
  const beatsByIndex = new Map(plan.comments.map((item) => [item.commentIndex, item.beats]));
  const picksByIndex = new Map(ranked.map((row) => [row.commentIndex, row.picks]));
  return {
    ...analysis,
    reactions: analysis.reactions.map((reaction) => {
      if (!beatsByIndex.has(reaction.commentIndex)) {
        return reaction;
      }
      const picks = picksByIndex.get(reaction.commentIndex) ?? [];
      return {
        ...reaction,
        memeBeats: beatsByIndex.get(reaction.commentIndex),
        memeSuggestions: picks
      };
    })
  };
}

export function applyMemeSuggestions(
  existing: ThreadAnalysis,
  parsed: SuggestedMemePatch,
  assets: Asset[],
  includedIndexes: number[],
  comments: MemeSuggestionComment[] = []
): ThreadAnalysis {
  const commentsByIndex = new Map(
    comments.map((item) => [item.commentIndex, item.text])
  );
  const candidatesByIndex = new Map<number, string[]>();
  /** Comments the AI answered for: its "no meme" is a decision, not a gap. */
  const decidedByAi = new Set<number>();
  const reactionsByIndex = new Map(
    existing.reactions.map((reaction) => [reaction.commentIndex, { ...reaction }])
  );
  for (const item of parsed.reactions ?? []) {
    const current = reactionsByIndex.get(item.commentIndex);
    if (!current) {
      continue;
    }
    candidatesByIndex.set(item.commentIndex, item.candidates ?? []);
    decidedByAi.add(item.commentIndex);
    reactionsByIndex.set(item.commentIndex, {
      ...current,
      memeAssetId: item.memeAssetId ?? null,
      memeCategory: item.memeCategory ?? null,
      sfxAssetId: item.sfxAssetId ?? null,
      sfxCategory: item.sfxCategory ?? null,
      comboId: isBuiltInComboId(item.comboId ?? "")
        ? item.comboId
        : current.comboId
    });
  }

  const analysis: ThreadAnalysis = {
    ...existing,
    topicMemeId: parsed.topicMemeId ?? existing.topicMemeId ?? null,
    musicType: parsed.musicType ?? existing.musicType,
    reactions: [...reactionsByIndex.values()].sort(
      (left, right) => left.commentIndex - right.commentIndex
    )
  };
  if (!analysis.topicMemeId) {
    analysis.topicMemeId = topicMemeAssets(assets)[0]?.id ?? null;
  }
  dedupeReactionAssets(analysis, assets, candidatesByIndex, commentsByIndex);
  fillMissingMemeSlots(analysis, assets, commentsByIndex, decidedByAi);
  const memeById = new Map(
    assets
      .filter((asset) => asset.type === "meme")
      .map((asset) => [asset.id, asset])
  );
  analysis.reactions = assignReactionCombos(
    analysis.reactions,
    (reaction) =>
      memeById.get(reaction.memeAssetId ?? "")?.mediaKind === "video"
  );
  sanitizeAnalysis(analysis, assets);
  applyMiddleCommentTransitionSfx(
    analysis,
    includedIndexes,
    assets
      .filter(
        (asset) =>
          asset.type === "sfx" &&
          asset.category === "transition"
      )
      .map((asset) => asset.id)
  );
  return analysis;
}

function commentQuery(
  reaction: ReactionEvent,
  commentsByIndex: Map<number, string>
): string {
  const text = commentsByIndex.get(reaction.commentIndex) ?? "";
  const emotion =
    reaction.emotion && reaction.emotion !== "neutral"
      ? reaction.emotion
      : "";
  return `${emotion} ${text}`.trim();
}

function assignMeme(
  reaction: ReactionEvent,
  meme: Asset | null,
  sfx: Asset | null
): void {
  reaction.memeAssetId = meme?.id ?? null;
  reaction.memeCategory = meme?.category ?? null;
  if (!meme) {
    return;
  }
  if (meme.mediaKind === "video") {
    reaction.sfxAssetId = null;
    reaction.sfxCategory = null;
    reaction.comboId = "none";
    return;
  }
  reaction.sfxAssetId = sfx?.id ?? null;
  reaction.sfxCategory = sfx?.category ?? null;
  if (!isBuiltInComboId(reaction.comboId ?? "")) {
    reaction.comboId = comboFromEmotion(
      (meme.category as ReactionEmotion) || reaction.emotion,
      { previousPunch: false }
    ).id;
  }
}

/**
 * Keyword fallback for one comment. Returns null unless the best match
 * clears MIN_CONFIDENT_SCORE: an empty slot beats a meme that does not fit.
 */
function pickMemeForComment(
  memes: Asset[],
  usedMemeIds: Set<string>,
  query: string
): Asset | null {
  return pickScoredAsset(memes, usedMemeIds, query, false, {
    minScore: MIN_CONFIDENT_SCORE
  });
}

/**
 * SFX for an image meme: the meme spec's suggested SFX category first,
 * then the best keyword match. Transition cuts are never paired.
 */
function pickSfxForMeme(
  meme: Asset | null,
  sfxPool: Asset[],
  usedSfxIds: Set<string>,
  query: string
): Asset | null {
  if (!meme || meme.mediaKind === "video") {
    return null;
  }
  const reactionPool = sfxPool.filter(
    (asset) => !NON_REACTION_SFX_CATEGORIES.has(asset.category)
  );
  const pool = reactionPool.length > 0 ? reactionPool : sfxPool;
  const suggested = toPromptAsset(meme).sfx;
  const sameCategory = suggested
    ? pool.filter((asset) => asset.category === suggested)
    : [];
  return (
    pickScoredAsset(sameCategory, usedSfxIds, query, false) ??
    pickScoredAsset(pool, usedSfxIds, query, false) ??
    pickScoredAsset(pool, usedSfxIds, query, true)
  );
}

function dedupeReactionAssets(
  analysis: ThreadAnalysis,
  assets: Asset[],
  candidatesByIndex: Map<number, string[]>,
  commentsByIndex: Map<number, string>
): void {
  const memes = reactionMemeAssets(assets);
  const sfxPool = reactionSfxAssets(assets);
  const memeById = new Map(memes.map((asset) => [asset.id, asset]));
  const usedMemeIds = new Set<string>();
  const usedSfxIds = new Set<string>();

  for (const reaction of analysis.reactions) {
    const query = commentQuery(reaction, commentsByIndex);
    let meme = reaction.memeAssetId
      ? memeById.get(reaction.memeAssetId) ?? null
      : null;
    if (!meme) {
      if (reaction.sfxAssetId && usedSfxIds.has(reaction.sfxAssetId)) {
        const replacement = pickScoredAsset(sfxPool, usedSfxIds, query, false);
        reaction.sfxAssetId = replacement?.id ?? null;
        reaction.sfxCategory = replacement?.category ?? reaction.sfxCategory;
      } else if (reaction.sfxAssetId) {
        usedSfxIds.add(reaction.sfxAssetId);
      }
      continue;
    }
    if (usedMemeIds.has(meme.id)) {
      const nextId = (candidatesByIndex.get(reaction.commentIndex) ?? []).find(
        (id) => !usedMemeIds.has(id) && memeById.has(id)
      );
      meme = nextId
        ? memeById.get(nextId) ?? null
        : pickMemeForComment(memes, usedMemeIds, query);
    } else {
      usedMemeIds.add(meme.id);
    }

    let sfx = reaction.sfxAssetId
      ? sfxPool.find((asset) => asset.id === reaction.sfxAssetId) ?? null
      : null;
    if (meme?.mediaKind === "video") {
      sfx = null;
    } else if (sfx && usedSfxIds.has(sfx.id)) {
      sfx = pickSfxForMeme(meme, sfxPool, usedSfxIds, query);
    } else if (sfx) {
      usedSfxIds.add(sfx.id);
    }
    if (meme?.mediaKind === "image" && !sfx) {
      sfx = pickSfxForMeme(meme, sfxPool, usedSfxIds, query);
    }
    if (!meme) {
      reaction.memeAssetId = null;
      reaction.memeCategory = null;
      continue;
    }
    assignMeme(reaction, meme, sfx);
  }
}

function shouldFillMemeDensity(analysis: ThreadAnalysis): boolean {
  return analysis.tone !== "serious" && analysis.musicType !== "sad";
}

function fillMissingMemeSlots(
  analysis: ThreadAnalysis,
  assets: Asset[],
  commentsByIndex: Map<number, string>,
  decidedByAi: Set<number> = new Set()
): void {
  const memes = reactionMemeAssets(assets);
  const sfxPool = reactionSfxAssets(assets);
  if (memes.length === 0) {
    return;
  }
  const usedMemeIds = new Set(
    analysis.reactions
      .map((reaction) => reaction.memeAssetId)
      .filter((id): id is string => Boolean(id))
  );
  const usedSfxIds = new Set(
    analysis.reactions
      .map((reaction) => reaction.sfxAssetId)
      .filter((id): id is string => Boolean(id))
  );
  if (!shouldFillMemeDensity(analysis)) {
    return;
  }
  const targetCount = Math.max(
    1,
    Math.round(analysis.reactions.length * CASUAL_MEME_DENSITY)
  );
  // Only comments the AI skipped entirely. Ranked by how well their best
  // meme fits, so confident matches fill first; weak ones stay empty.
  const missing = analysis.reactions
    .filter(
      (reaction) =>
        !hasMemeOrVideo(reaction) && !decidedByAi.has(reaction.commentIndex)
    )
    .map((reaction) => {
      const query = commentQuery(reaction, commentsByIndex);
      const best = rankAssetsForText(
        memes.filter((asset) => !usedMemeIds.has(asset.id)),
        query
      )[0];
      return { reaction, query, score: best?.score ?? -1 };
    })
    .filter((item) => item.score >= MIN_CONFIDENT_SCORE)
    .sort((left, right) => right.score - left.score);

  let filled = analysis.reactions.filter(hasMemeOrVideo).length;
  for (const item of missing) {
    if (filled >= targetCount) {
      break;
    }
    const meme = pickMemeForComment(memes, usedMemeIds, item.query);
    if (!meme) {
      continue;
    }
    const sfx = pickSfxForMeme(meme, sfxPool, usedSfxIds, item.query);
    if (meme.mediaKind === "image" && !sfx) {
      usedMemeIds.delete(meme.id);
      continue;
    }
    assignMeme(item.reaction, meme, sfx);
    filled += 1;
  }
}

export interface MemeCandidateSet {
  commentIndex: number;
  memeAssetIds: string[];
}

export function memeCandidatesFromAnalysis(
  analysis: ThreadAnalysis,
  extra?: MemeCandidateSet[]
): MemeCandidateSet[] {
  const byIndex = new Map<number, string[]>();
  for (const reaction of analysis.reactions) {
    const ids = extra?.find((item) => item.commentIndex === reaction.commentIndex)
      ?.memeAssetIds ?? [];
    if (reaction.memeAssetId) {
      ids.unshift(reaction.memeAssetId);
    }
    byIndex.set(reaction.commentIndex, [...new Set(ids)].slice(0, 5));
  }
  return [...byIndex.entries()].map(([commentIndex, memeAssetIds]) => ({
    commentIndex,
    memeAssetIds
  }));
}

async function readThread(projectDir: string): Promise<ThreadData> {
  try {
    return JSON.parse(
      await fs.readFile(path.join(projectDir, "content.json"), "utf-8")
    ) as ThreadData;
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return JSON.parse(
        await fs.readFile(path.join(projectDir, "thread.json"), "utf-8")
      ) as ThreadData;
    }
    throw error;
  }
}
