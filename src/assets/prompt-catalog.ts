import type {
  ReactionEvent,
  ThreadAnalysis
} from "../types.js";
import type { Asset } from "./library.js";
import {
  findAsset,
  isSampleAsset
} from "./library.js";
import { memeCategoryForEmotion } from "../timeline/meme-combo.js";
import { parseAssetSpec } from "./asset-spec.js";

export interface PromptAsset {
  id: string;
  kind: Asset["mediaKind"];
  category: string;
  tags: string[];
  intensity: number;
  /** Meme name from the spec heading. */
  name?: string;
  /** Text or line inside the meme. */
  caption?: string;
  /** What it shows / what it is best for. */
  use: string;
  /** Comedic moments it fits. */
  beats?: string[];
  /** Comment situations it fits. */
  when: string;
  /** Example viewer comments. */
  examples?: string[];
  avoid: string;
  /** How it differs from look-alike assets. */
  siblings?: string;
  /** Suggested SFX category for image memes. */
  sfx?: string;
  note?: string;
}

export function isSelectableAsset(
  asset: Asset,
  options?: { includeTopic?: boolean }
): boolean {
  if (isSampleAsset(asset)) {
    return false;
  }
  if (
    asset.type === "meme" &&
    asset.category === "topic" &&
    !options?.includeTopic
  ) {
    return false;
  }
  return true;
}

const promptAssetCache = new WeakMap<Asset, { spec?: string; value: PromptAsset }>();

export function toPromptAsset(asset: Asset): PromptAsset {
  const cached = promptAssetCache.get(asset);
  if (cached && cached.spec === asset.spec) {
    return cached.value;
  }
  const parsed = parseAssetSpec(asset.spec);
  const label = fileLabel(asset);
  const value: PromptAsset = {
    id: asset.id,
    kind: asset.mediaKind,
    category: asset.category,
    tags: asset.tags,
    intensity: asset.intensity,
    ...(parsed.title ? { name: parsed.title } : {}),
    ...(parsed.caption ? { caption: parsed.caption } : {}),
    use: parsed.visual || fallbackUse(asset, label),
    ...(parsed.beats.length > 0 ? { beats: parsed.beats } : {}),
    when: parsed.when || fallbackWhen(asset, label),
    ...(parsed.examples.length > 0 ? { examples: parsed.examples } : {}),
    avoid: parsed.avoid || fallbackAvoid(asset),
    ...(parsed.siblings ? { siblings: parsed.siblings } : {}),
    ...(parsed.sfx && asset.mediaKind === "image" ? { sfx: parsed.sfx } : {}),
    ...(parsed.guidance ? { note: parsed.guidance } : {})
  };
  promptAssetCache.set(asset, { spec: asset.spec, value });
  return value;
}

/**
 * One compact JSON object per line. Shorter than pretty JSON (the catalog
 * holds 100+ assets) and keeps each asset's fields together for the model.
 */
export function formatPromptAssets(assets: Asset[]): string {
  if (assets.length === 0) {
    return "(none)";
  }
  return assets
    .map((asset) => JSON.stringify(toPromptAsset(asset)))
    .join("\n");
}

export function reactionMemeAssets(assets: Asset[]): Asset[] {
  return assets.filter(
    (asset) => asset.type === "meme" && isSelectableAsset(asset)
  );
}

export function reactionSfxAssets(assets: Asset[]): Asset[] {
  return assets.filter(
    (asset) => asset.type === "sfx" && isSelectableAsset(asset)
  );
}

export function topicMemeAssets(assets: Asset[]): Asset[] {
  return assets.filter(
    (asset) =>
      asset.type === "meme" &&
      asset.category === "topic" &&
      isSelectableAsset(asset, { includeTopic: true })
  );
}

export function sanitizeAnalysis(
  analysis: ThreadAnalysis,
  assets: Asset[]
): ThreadAnalysis {
  const usedMemeIds = new Set<string>();
  analysis.reactions = (analysis.reactions ?? []).map((reaction) =>
    sanitizeReaction(reaction, assets, usedMemeIds)
  );
  return analysis;
}

function sanitizeReaction(
  reaction: ReactionEvent,
  assets: Asset[],
  usedMemeIds: Set<string>
): ReactionEvent {
  const meme = resolveSelectable(
    assets,
    reaction.memeAssetId,
    "meme"
  );
  let memeAssetId = reaction.memeAssetId ?? null;
  let memeCategory = reaction.memeCategory ?? null;
  let sfxAssetId = reaction.sfxAssetId ?? null;
  let sfxCategory = reaction.sfxCategory ?? null;

  if (memeAssetId) {
    if (!meme) {
      memeAssetId = null;
      memeCategory =
        memeCategory ?? memeCategoryForEmotion(reaction.emotion);
    } else if (usedMemeIds.has(meme.id)) {
      memeAssetId = null;
      memeCategory = memeCategory ?? meme.category;
    } else {
      memeAssetId = meme.id;
      usedMemeIds.add(meme.id);
      if (meme.category !== "video" && meme.category !== "topic") {
        memeCategory = meme.category;
      }
    }
  }

  const selectedMeme = memeAssetId
    ? resolveSelectable(assets, memeAssetId, "meme")
    : undefined;

  const sfx = resolveSelectable(assets, sfxAssetId, "sfx");
  if (sfxAssetId) {
    if (!sfx) {
      sfxAssetId = null;
    } else {
      sfxAssetId = sfx.id;
      sfxCategory = sfx.category;
    }
  }

  if (
    selectedMeme?.mediaKind === "image" &&
    !sfxAssetId &&
    !sfxCategory
  ) {
    const fallbackSfx = fallbackSfxForMeme(selectedMeme, assets);
    if (fallbackSfx) {
      sfxAssetId = fallbackSfx.id;
      sfxCategory = fallbackSfx.category;
    } else {
      memeAssetId = null;
      memeCategory = null;
    }
  }

  for (const id of reaction.extraMemeAssetIds ?? []) {
    usedMemeIds.add(id);
  }

  return {
    ...reaction,
    memeAssetId,
    memeCategory,
    sfxAssetId,
    sfxCategory,
    extraMemeAssetIds: reaction.extraMemeAssetIds,
    extraSfxAssetIds: reaction.extraSfxAssetIds
  };
}

/** SFX categories that are cuts, not reactions to pair with an image meme. */
export const NON_REACTION_SFX_CATEGORIES = new Set(["transition", "open topic"]);

/**
 * SFX for an image meme the AI left without one: the meme spec's suggested
 * SFX category first, then any reaction SFX (never a transition cut).
 */
function fallbackSfxForMeme(meme: Asset, assets: Asset[]): Asset | undefined {
  const pool = assets.filter(
    (asset) =>
      asset.type === "sfx" &&
      isSelectableAsset(asset) &&
      !NON_REACTION_SFX_CATEGORIES.has(asset.category)
  );
  const suggested = toPromptAsset(meme).sfx;
  return (
    (suggested && pool.find((asset) => asset.category === suggested)) ||
    pool[0] ||
    assets.find((asset) => asset.type === "sfx" && isSelectableAsset(asset))
  );
}

function resolveSelectable(
  assets: Asset[],
  id: string | null | undefined,
  type: Asset["type"]
): Asset | undefined {
  if (!id) {
    return undefined;
  }
  const asset = findAsset(assets, { id, type });
  if (!asset || !isSelectableAsset(asset)) {
    return undefined;
  }
  return asset;
}

function fileLabel(asset: Asset): string {
  const basename = asset.file.split(/[\\/]/).pop() ?? asset.id;
  return basename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function fallbackUse(asset: Asset, label: string): string {
  if (asset.type === "sfx") {
    return `Âm thanh ${asset.category} (${label})`;
  }
  if (asset.mediaKind === "video") {
    return `Video phản ứng: ${label}`;
  }
  return `Ảnh phản ứng ${asset.category} (${label})`;
}

function fallbackWhen(asset: Asset, label: string): string {
  if (asset.type === "sfx") {
    return `Nhịp dựng kiểu ${asset.category}, hợp với ${label}.`;
  }
  const tags = asset.tags.length > 0
    ? asset.tags.join(", ")
    : asset.category;
  return `Comment cần phản ứng kiểu ${tags}.`;
}

function fallbackAvoid(asset: Asset): string {
  if (asset.category === "transition") {
    return "Câu chốt cần SFX phản ứng chứ không phải tiếng chuyển cảnh.";
  }
  return "Nội dung nghiêm túc, nhạy cảm, bi kịch hoặc thiếu tôn trọng.";
}
