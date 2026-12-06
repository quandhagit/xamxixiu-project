/**
 * "AI viết spec": drafts a Vietnamese spec for one meme or SFX. With a
 * Gemini key the model looks at the picture (3 frames for a video) and
 * listens to the audio; otherwise it works from the file name, tags and any
 * existing spec. The draft is returned for the user to review, not saved.
 */
import type OpenAI from "openai";
import path from "node:path";
import type { Asset } from "../assets/library.js";
import { isSampleAsset } from "../assets/library.js";
import { MEME_BEATS, parseAssetSpec } from "../assets/asset-spec.js";
import { assetMediaInput, type AssetMediaInput } from "./asset-media-input.js";
import { type ChatTarget, getAiLabel, getVisionChat } from "./client.js";
import { generateJsonWithRetry, parseModelJson } from "./json.js";
import {
  MEME_TEMPLATE,
  SFX_TEMPLATE,
  validateVietnameseSpec
} from "./spec-template.js";

export interface AssetSpecDraft {
  spec: string;
  /** Template checks the draft fails; empty when it is complete. */
  problems: string[];
  /** The model looked at the image/frames. */
  sawImage: boolean;
  /** The model listened to the audio. */
  heardAudio: boolean;
  /** Which AI wrote it ("Gemini", "DeepSeek"). */
  model: string;
}

type Part = OpenAI.Chat.ChatCompletionContentPart;

/** One line per look-alike candidate: same type, with name and moments. */
function knownAssetLines(asset: Asset, library: Asset[]): string {
  return library
    .filter(
      (item) =>
        item.id !== asset.id &&
        item.type === asset.type &&
        !isSampleAsset(item) &&
        item.category !== "topic"
    )
    .map((item) => {
      const fields = parseAssetSpec(item.spec);
      const beats = fields.beats.length > 0 ? ` [${fields.beats.join(", ")}]` : "";
      return `${item.id}${fields.title ? ` — ${fields.title}` : ""}${beats}`;
    })
    .join("\n");
}

export function buildDraftSpecPrompt(
  asset: Asset,
  library: Asset[],
  media: Pick<AssetMediaInput, "imageNote"> & { image: boolean; audio: boolean }
): string {
  const isMeme = asset.type === "meme";
  const senses = [
    media.image ? `You can see ${media.imageNote ?? "the asset"} (attached image).` : "",
    media.audio ? "You can hear its audio (attached). Write down any spoken Vietnamese line exactly." : "",
    !media.image && !media.audio
      ? "You cannot see or hear the file: work only from the file name, folder, tags and the current spec. Do not invent visual details."
      : ""
  ].filter(Boolean).join("\n");
  return `
You write the spec of one asset for a Vietnamese meme video editor. The
app's AI reads these specs to pick a meme or sound for each viewer comment,
so the spec must describe its comedic use precisely, in natural Vietnamese.

${senses}

Fill EXACTLY this template (keep the "- Label:" lines and headings):
${isMeme ? MEME_TEMPLATE : SFX_TEMPLATE}

RULES:
- Tên: short Vietnamese name. Keep well-known names (Cheems, Pikachu, Shrek…).
${isMeme ? `- Chữ/thoại trong meme: the exact text visible in the image, or the line
  spoken in the audio. Vietnamese video file names are usually the line.
  If there is none, write: không` : "- Âm thanh: what it sounds like."}
- Hình ảnh / Âm thanh: what is actually there, in one sentence.
- Khoảnh khắc: 1–3 items, preferably from: ${MEME_BEATS.join(", ")}.
- Comment mẫu: 4–6 short comments a Vietnamese Threads/TikTok viewer would
  really type at this moment, with natural slang/teencode where it fits.
  Each in double quotes, separated by "; ".
- Không dùng khi: concrete situations where it would feel wrong.
- Phân biệt với: 1–2 look-alikes from KNOWN ASSETS (copy ids exactly) and how
  this one differs; "không" when none is close.
- Độ mạnh: 0–1, how hard the reaction hits.${isMeme ? `
- SFX gợi ý: an SFX category (boom, ding, fail, impact, record-scratch, sad,
  slap, suspicious, wow) for an image meme; "không" for a video meme.` : ""}
- If the current spec has correct facts, keep them.

ASSET:
${JSON.stringify({
    id: asset.id,
    type: asset.type,
    kind: asset.mediaKind,
    category: asset.category,
    tags: asset.tags,
    file: path.basename(asset.file),
    folder: path.basename(path.dirname(asset.file)),
    currentSpec: asset.spec ?? ""
  })}

KNOWN ASSETS (id — name [moments]):
${knownAssetLines(asset, library)}

Return JSON only: { "spec": "full markdown spec" }
`.trim();
}

function errorStatus(error: unknown): number | undefined {
  return error instanceof Error && "status" in error && typeof error.status === "number"
    ? error.status
    : undefined;
}

export async function draftAssetSpec(
  asset: Asset,
  library: Asset[],
  options?: { signal?: AbortSignal; media?: AssetMediaInput; chat?: ChatTarget | null }
): Promise<AssetSpecDraft> {
  if (asset.type !== "meme" && asset.type !== "sfx") {
    throw new Error("Chỉ viết spec cho meme và SFX.");
  }
  // null: force text-only (tests); undefined: Gemini when its key is set.
  const vision = options?.chat === null ? undefined : options?.chat ?? getVisionChat();
  const media = vision
    ? options?.media ?? await assetMediaInput(asset).catch(() => ({} as AssetMediaInput))
    : {};

  // Try with everything the model can take, then drop audio, then images:
  // an endpoint that rejects a part answers 400, and text still works.
  const attempts: Array<{ image: boolean; audio: boolean }> = [];
  if (vision && media.image && media.audio) attempts.push({ image: true, audio: true });
  if (vision && media.image) attempts.push({ image: true, audio: false });
  if (vision && media.audio) attempts.push({ image: false, audio: true });
  attempts.push({ image: false, audio: false });

  let lastError: unknown;
  for (const attempt of attempts) {
    const text = buildDraftSpecPrompt(asset, library, {
      imageNote: media.imageNote,
      ...attempt
    });
    const usesMedia = attempt.image || attempt.audio;
    const prompt: string | Part[] = usesMedia
      ? [
        { type: "text", text },
        ...(attempt.image && media.image
          ? [{ type: "image_url", image_url: { url: media.image } } as Part]
          : []),
        ...(attempt.audio && media.audio
          ? [{ type: "input_audio", input_audio: { data: media.audio, format: "mp3" } } as Part]
          : [])
      ]
      : text;
    try {
      const raw = await generateJsonWithRetry(prompt, undefined, {
        signal: options?.signal,
        ...(vision ? { chat: vision } : {})
      });
      const spec = String(
        parseModelJson<{ spec?: unknown }>(raw).spec ?? ""
      ).trim();
      if (!spec) {
        throw new Error("AI không trả về spec.");
      }
      return {
        spec,
        problems: validateVietnameseSpec(asset, spec),
        sawImage: attempt.image,
        heardAudio: attempt.audio,
        model: vision?.label ?? getAiLabel()
      };
    } catch (error) {
      lastError = error;
      const status = errorStatus(error);
      // Only a rejected media part is worth retrying with less.
      if (!usesMedia || (status !== 400 && status !== 415 && status !== 422)) {
        throw error;
      }
    }
  }
  throw lastError;
}
