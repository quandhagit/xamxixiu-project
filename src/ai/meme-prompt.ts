import type { Asset } from "../assets/library.js";
import { formatPromptAssets } from "../assets/prompt-catalog.js";
import { MEME_BEATS } from "../assets/asset-spec.js";
import type { ThreadComment } from "../types.js";

/**
 * Meme-picking rules shared by the first analysis (analyze.ts) and the
 * "Gợi ý meme" button (suggest-memes.ts), so both pick the same way.
 */

export const MEME_CATALOG_LEGEND = `
Each asset line is JSON. Fields (written in Vietnamese):
- name: tên meme. caption: chữ/thoại nằm trong meme — what the meme "says".
- use: what it shows. beats: khoảnh khắc hài it fits. when: comment situations it fits.
- examples: example viewer comments it fits. avoid: when not to use it.
- siblings: look-alike assets and how this one differs. note: extra editor guidance.
- kind: "image" or "video". intensity: 0–1 punch strength.
`.trim();

export const MEME_AUDIENCE_NOTE = `
AUDIENCE: Vietnamese viewers. Comments are Vietnamese internet speech with
slang, teencode and emoji (k/ko = không, j = gì, đc = được, vl/vcl = rất,
=)) / :)) / 🤣 = cười, 💀 = cười chết hoặc quê). Read the joke the way a
Vietnamese viewer would, including sarcasm (khen đểu, cà khịa).
`.trim();

/** How to judge whether one meme fits one comment. */
export const MEME_JUDGING_RULES = `
HOW TO JUDGE A MEME FOR A COMMENT:
- Compare the comment's moment with the asset's beats, when and examples.
  An asset whose examples sound like the comment is the strongest match.
- The caption (chữ/thoại in the meme) must make sense as a reply to the
  comment. If the caption contradicts the comment, the asset is wrong even
  when the emotion label matches.
- Respect avoid. Use siblings to choose between look-alike assets.
- Do not judge by category or emotion label alone.
`.trim();

export function memeSelectionRules(options: {
  videoCount: number;
  imageCount: number;
}): string {
  const videoRule =
    options.videoCount === 0
      ? "There are no video memes. Use image memes plus SFX."
      : `Video memes exist (${options.videoCount} videos, ${options.imageCount} images). ` +
        "When a video and an image fit a comment equally well, prefer the video. " +
        "Never take a weaker-fitting asset just to reach a video ratio.";
  return `
${MEME_AUDIENCE_NOTE}

HOW TO PICK A MEME FOR A COMMENT:
1. Read the comment with its post and parent comment. Decide its comedic
   moment (khoảnh khắc), e.g. ${MEME_BEATS.join(", ")}.
2. Judge the assets as below.
3. If nothing clearly fits, return null for that comment. A wrong meme is
   worse than no meme.

${MEME_JUDGING_RULES}

DENSITY:
- Casual or humorous threads: a meme on about 60–80% of comments, leaving
  breathing room, but only where a meme clearly fits.
- Serious, sad, sensitive or educational threads: few or no memes.
- ${videoRule}
`.trim();
}

/**
 * Comments are named "c<index>" in prompts and answers. Plain numbers get
 * renumbered from 0 by the model when the first comment is not 0 (an
 * excluded comment), which shifts every answer by one comment.
 */
export function commentKey(index: number): string {
  return `c${index}`;
}

/** Index from "c3", "C3", "3" or 3; undefined when it is not one. */
export function parseCommentKey(value: unknown): number | undefined {
  const match = String(value ?? "").trim().match(/^c?(\d+)$/i);
  return match ? Number(match[1]) : undefined;
}

/**
 * Answer entries keyed by comment: accepts { "c3": {...} } (asked for)
 * and [{ "commentIndex": 3, ... }] / [{ "id": "c3", ... }] (older shape).
 */
export function entriesByComment(
  value: unknown
): Array<[number, Record<string, unknown>]> {
  const entries: Array<[number, Record<string, unknown>]> = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const entry = (item ?? {}) as Record<string, unknown>;
      const index =
        parseCommentKey(entry.comment) ??
        parseCommentKey(entry.id) ??
        parseCommentKey(entry.commentIndex);
      if (index !== undefined) entries.push([index, entry]);
    }
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      const index = parseCommentKey(key);
      if (index !== undefined) {
        entries.push([index, (item ?? {}) as Record<string, unknown>]);
      }
    }
  }
  return entries;
}

export function formatCommentsForMemePrompt(
  comments: Array<{ comment: ThreadComment; index: number }>
): string {
  return comments
    .map(({ comment, index }) => {
      const parent =
        comment.parentCommentIndex === undefined ||
        comment.parentCommentIndex === null
          ? ""
          : ` (trả lời ${commentKey(comment.parentCommentIndex)})`;
      return `[${commentKey(index)}]${parent} ${comment.text}`;
    })
    .join("\n");
}

export function memeCatalogSection(options: {
  memes: Asset[];
  sfx: Asset[];
  topicMemes: Asset[];
}): string {
  return `
${MEME_CATALOG_LEGEND}

AVAILABLE MEME ASSETS:
${formatPromptAssets(options.memes)}

AVAILABLE SFX ASSETS:
${formatPromptAssets(options.sfx)}

AVAILABLE TOPIC MEMES:
${formatPromptAssets(options.topicMemes)}
`.trim();
}
