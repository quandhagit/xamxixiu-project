import type { Asset } from "./library.js";
import { toPromptAsset } from "./prompt-catalog.js";

/**
 * Keyword fallback for picking an asset when the AI did not (or picked a
 * duplicate). Comments are Vietnamese with slang, teencode and emoji while
 * specs may be Vietnamese or English, so both sides go through the same
 * normalization: emoji/teencode → words, lowercase, no diacritics, no
 * filler words. Example comments and comedic moments in the spec count
 * the most.
 */

/** A fill/replacement below this score is a guess; leave the slot empty. */
export const MIN_CONFIDENT_SCORE = 4;

const EMOJI_WORDS: Array<[RegExp, string]> = [
  [/[=:;]\)\)+|=\)+|:v\b|:3\b|\bk{3,}\b|\b(?:ha){2,}h?\b|\b(?:hi){2,}\b|\b(?:he){2,}\b|\blmao\b|\blol\b|😂|🤣|😆|😹|😁|😄/giu, " cười "],
  [/💀|☠️?/gu, " cười chết "],
  [/😱|😨|😳|😮|😲|🤯/gu, " sốc "],
  [/😭|😢|🥲|😿|😞|😔/gu, " khóc buồn "],
  [/😡|🤬|😤|😠/gu, " tức "],
  [/🤔|🧐|🤨/gu, " nghi "],
  [/🙄|😒/gu, " khinh "],
  [/😅|🫠/gu, " quê "],
  [/🥺|👉👈/gu, " ngại "],
  [/👍|👌|💯/gu, " ok đồng tình "]
];

/** Teencode after diacritics are stripped. Empty string drops the token. */
const TEENCODE: Record<string, string> = {
  k: "khong", ko: "khong", kh: "khong", khg: "khong", hok: "khong",
  hong: "khong", k0: "khong", hem: "khong",
  j: "gi", z: "vay", dz: "vay", v: "vay",
  dc: "duoc", dk: "duoc",
  vcl: "vl", vkl: "vl", vcc: "vl", vai: "vl",
  ny: "nguoi yeu", ck: "chong", vk: "vo", ae: "anh em",
  mn: "moi nguoi", mng: "moi nguoi", bt: "binh thuong", bth: "binh thuong",
  tr: "troi", oy: "roi", r: "roi", ns: "noi", bn: "ban", bik: "biet",
  bit: "biet", hc: "hoc", lm: "lam", ntn: "nhu the nao", cx: "cung",
  sml: "sml", xl: "xin loi", sr: "xin loi", sorry: "xin loi",
  ok: "ok", oke: "ok", okela: "ok", okie: "ok", uk: "ok", uh: "ok", um: "ok"
};

const STOPWORDS = new Set([
  // Vietnamese filler (no diacritics)
  "khong", "co", "la", "cua", "va", "thi", "ma", "nay", "do", "day", "kia",
  "cai", "con", "nguoi", "minh", "toi", "tui", "tao", "may", "ban", "no",
  "ho", "chung", "cho", "voi", "duoc", "gi", "nhu", "mot", "nhung", "cac",
  "roi", "lai", "cung", "de", "o", "ra", "vao", "len", "xuong", "di", "den",
  "khi", "se", "da", "dang", "rat", "qua", "luon", "that", "oi", "a", "ah",
  "u", "nha", "nhe", "ne", "ha", "vay", "the", "thoi", "chu", "nao", "sao",
  "ai", "bi", "boi", "vi", "neu", "hay", "hoac", "tu", "trong", "ngoai",
  "tren", "duoi", "ve", "lam", "biet", "thay", "noi", "muon", "can", "phai",
  "moi", "nua", "chi", "cu", "nhieu", "it", "anh", "em", "ong", "ba",
  "kieu", "nhau", "hon", "chua", "van",
  // English filler
  "an", "is", "are", "to", "of", "and", "or", "not", "for", "with", "in",
  "on", "its", "that", "this", "be", "as", "at", "by", "from", "but", "yes",
  "so", "if", "when", "who", "what", "someone", "comment", "comments", "use",
  "used", "like", "just", "too", "very", "more", "than", "into", "out", "up",
  "it", "only", "beat", "moment", "reaction", "meme", "not", "no"
]);

interface AssetIndex {
  spec?: string;
  category: string;
  tags: Set<string>;
  beatTokens: Set<string>;
  beatPhrases: string[];
  exampleTokens: Set<string>;
  exampleBigrams: Set<string>;
  examplePhrases: string[];
  captionTokens: Set<string>;
  textTokens: Set<string>;
  avoidTokens: Set<string>;
}

const indexCache = new WeakMap<Asset, AssetIndex>();

/** Lowercase, emoji/teencode expanded, diacritics removed. Keeps filler. */
export function normalizeViText(text: string): string {
  let value = text.toLowerCase();
  for (const [pattern, words] of EMOJI_WORDS) {
    value = value.replace(pattern, words);
  }
  value = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return value
    .split(/\s+/)
    .map((word) => TEENCODE[word] ?? word)
    .join(" ")
    .trim();
}

function words(text: string): string[] {
  const normalized = normalizeViText(text);
  return normalized ? normalized.split(" ") : [];
}

/** Content words of a comment or spec field: normalized, no filler. */
export function tokenizeAssetQuery(text: string): string[] {
  return words(text).filter(
    (word) => (word.length > 1 || /\d/.test(word)) && !STOPWORDS.has(word)
  );
}

function bigrams(tokens: string[]): Set<string> {
  const pairs = new Set<string>();
  for (let index = 0; index + 1 < tokens.length; index += 1) {
    pairs.add(`${tokens[index]} ${tokens[index + 1]}`);
  }
  return pairs;
}

function assetIndex(asset: Asset): AssetIndex {
  const cached = indexCache.get(asset);
  if (cached && cached.spec === asset.spec) {
    return cached;
  }
  const prompt = toPromptAsset(asset);
  const tokenSet = (values: Array<string | undefined>) =>
    new Set(values.flatMap((value) => (value ? tokenizeAssetQuery(value) : [])));
  const examples = prompt.examples ?? [];
  const beats = prompt.beats ?? [];
  const index: AssetIndex = {
    spec: asset.spec,
    category: normalizeViText(prompt.category),
    tags: tokenSet(prompt.tags.map((tag) => tag.replace(/-/g, " "))),
    beatTokens: tokenSet(beats),
    beatPhrases: beats
      .map((beat) => normalizeViText(beat))
      .filter((beat) => beat.includes(" ")),
    exampleTokens: tokenSet(examples),
    exampleBigrams: new Set(
      examples.flatMap((example) => [...bigrams(tokenizeAssetQuery(example))])
    ),
    examplePhrases: examples
      .map((example) => normalizeViText(example))
      .filter((example) => example.length >= 4),
    // Vietnamese meme names are usually the meme's own line.
    captionTokens: tokenSet([prompt.caption, prompt.name]),
    textTokens: tokenSet([
      prompt.id.replace(/[/_-]+/g, " "),
      prompt.name,
      prompt.use,
      prompt.when,
      prompt.note
    ]),
    avoidTokens: tokenSet([prompt.avoid])
  };
  indexCache.set(asset, index);
  return index;
}

export function scoreAssetForText(asset: Asset, query: string): number {
  const queryWords = words(query);
  const tokens = [...new Set(tokenizeAssetQuery(query))];
  if (tokens.length === 0) {
    return 0;
  }
  const index = assetIndex(asset);
  const phrase = ` ${queryWords.join(" ")} `;
  let score = 0;
  for (const example of index.examplePhrases) {
    if (phrase.includes(` ${example} `)) {
      score += 8;
    }
  }
  for (const beat of index.beatPhrases) {
    if (phrase.includes(` ${beat} `)) {
      score += 6;
    }
  }
  for (const pair of bigrams(tokenizeAssetQuery(query))) {
    if (index.exampleBigrams.has(pair)) {
      score += 3;
    }
  }
  for (const token of tokens) {
    let positive = false;
    if (index.category === token) {
      score += 6;
      positive = true;
    }
    if (index.tags.has(token)) {
      score += 4;
      positive = true;
    }
    if (index.beatTokens.has(token)) {
      score += 4;
      positive = true;
    }
    if (index.exampleTokens.has(token)) {
      score += 2;
      positive = true;
    }
    if (index.captionTokens.has(token)) {
      score += 2;
      positive = true;
    }
    if (index.textTokens.has(token)) {
      score += 1;
      positive = true;
    }
    if (!positive && index.avoidTokens.has(token)) {
      score -= 3;
    }
  }
  return score;
}

/** Deterministic per comment, so ties do not always land on the "-01" file. */
function tieBreak(query: string, id: string): number {
  let hash = 2166136261;
  const value = `${query}\u0000${id}`;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function rankAssetsForText(candidates: Asset[], query: string): Array<{
  asset: Asset;
  score: number;
}> {
  return candidates
    .map((asset) => ({ asset, score: scoreAssetForText(asset, query) }))
    .sort(
      (left, right) =>
        right.score - left.score ||
        tieBreak(query, left.asset.id) - tieBreak(query, right.asset.id)
    );
}

export function pickScoredAsset(
  candidates: Asset[],
  usedIds: Set<string>,
  query: string,
  allowReuse: boolean,
  options?: { minScore?: number }
): Asset | null {
  const unused = candidates.filter((asset) => !usedIds.has(asset.id));
  const pool = unused.length > 0 ? unused : allowReuse ? candidates : [];
  if (pool.length === 0) {
    return null;
  }
  const best = rankAssetsForText(pool, query)[0];
  if (
    !best ||
    (options?.minScore !== undefined && best.score < options.minScore)
  ) {
    return null;
  }
  usedIds.add(best.asset.id);
  return best.asset;
}
