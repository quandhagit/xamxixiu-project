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
AUDIENCE: Vietnamese viewers. Comments are Vietnamese internet speech with
slang, teencode and emoji (k/ko = không, j = gì, đc = được, vl/vcl = rất,
=)) / :)) / 🤣 = cười, 💀 = cười chết hoặc quê). Read the joke the way a
Vietnamese viewer would, including sarcasm (khen đểu, cà khịa).

HOW TO PICK A MEME FOR A COMMENT:
1. Read the comment with its post and parent comment. Decide its comedic
   moment (khoảnh khắc), e.g. ${MEME_BEATS.join(", ")}.
2. Compare that moment with each asset's beats, when and examples. An asset
   whose examples sound like the comment is the strongest match.
3. The caption (chữ/thoại in the meme) must make sense as a reply to the
   comment. If the caption says something that contradicts the comment, the
   asset is wrong even when the emotion label matches.
4. Respect avoid. Use siblings to choose between look-alike assets.
5. Do not pick by category or emotion label alone.
6. If nothing clearly fits, return null for that comment. A wrong meme is
   worse than no meme.

DENSITY:
- Casual or humorous threads: a meme on about 60–80% of comments, leaving
  breathing room, but only where a meme clearly fits.
- Serious, sad, sensitive or educational threads: few or no memes.
- ${videoRule}
`.trim();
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
          : ` (trả lời comment ${comment.parentCommentIndex})`;
      return `Comment ${index}${parent}: ${comment.text}`;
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
