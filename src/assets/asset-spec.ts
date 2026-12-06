/**
 * Reads a meme/SFX spec (markdown) into fields the AI prompt and the
 * keyword scorer use. Understands the Vietnamese template
 * (assets/memes/_template/spec.md) and the older English labels, so specs
 * written before the switch keep working.
 */

export interface AssetSpecFields {
  /** `# Tên meme` heading. */
  title?: string;
  /** Text or spoken line in the meme itself. */
  caption?: string;
  /** What the picture/video shows. Old specs: "Best for". */
  visual?: string;
  /** Comedic moments ("khoảnh khắc"), e.g. "bóc phốt", "quê độ". */
  beats: string[];
  /** The comment situations it fits. Old specs: "Works with comments that". */
  when?: string;
  /** Example comments, as viewers would type them. */
  examples: string[];
  /** When not to use it. */
  avoid?: string;
  /** How it differs from look-alike assets. */
  siblings?: string;
  tone?: string;
  intensity?: number;
  /** Suggested SFX category, or undefined for "none"/"không". */
  sfx?: string;
  /** Free-form note under "## Ghi chú chọn" / "## Selection guidance". */
  guidance?: string;
}

const LABELS: Record<
  Exclude<keyof AssetSpecFields, "title" | "guidance">,
  string[]
> = {
  caption: ["Chữ/thoại trong meme", "Chữ trong meme", "Thoại trong meme", "Chữ/thoại", "Caption"],
  visual: ["Hình ảnh", "Mô tả hình", "Âm thanh", "Best for"],
  beats: ["Khoảnh khắc", "Beat"],
  when: ["Dùng khi", "Works with comments that"],
  examples: ["Comment mẫu", "Example comments"],
  avoid: ["Không dùng khi", "Do not use when"],
  siblings: ["Phân biệt với", "Distinguish from"],
  tone: ["Sắc thái", "Tone"],
  intensity: ["Độ mạnh", "Intensity"],
  sfx: ["SFX gợi ý", "Suggested SFX"]
};

const GUIDANCE_HEADINGS = ["Ghi chú chọn", "Selection guidance"];

/** Values that mean "no suggestion". */
const NONE_VALUES = new Set(["none", "không", "khong", "null", "-", ""]);

/**
 * Comedic moments the template suggests. Free text is allowed; this list
 * keeps specs consistent so the AI and the scorer can line comments up with
 * assets.
 */
export const MEME_BEATS = [
  "cà khịa",
  "bóc phốt",
  "nghi ngờ",
  "quê độ",
  "cạn lời",
  "đơ",
  "hết cứu",
  "đồng tình",
  "khen",
  "vui",
  "cười bò",
  "nhịn hết nổi",
  "tức",
  "dỗi",
  "sốc",
  "sợ",
  "buồn hài",
  "tự hủy",
  "ngại",
  "thả thính",
  "chửi yêu",
  "phán xét",
  "giác ngộ"
] as const;

export function parseAssetSpec(spec?: string): AssetSpecFields {
  const fields: AssetSpecFields = { beats: [], examples: [] };
  if (!spec?.trim()) {
    return fields;
  }
  const title = spec.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (title) {
    fields.title = title;
  }
  const caption = field(spec, LABELS.caption);
  if (caption && !NONE_VALUES.has(stripQuotes(caption).toLowerCase())) {
    fields.caption = stripQuotes(caption);
  }
  const visual = field(spec, LABELS.visual);
  if (visual) fields.visual = visual;
  const when = field(spec, LABELS.when);
  if (when) fields.when = when;
  const avoid = field(spec, LABELS.avoid);
  if (avoid) fields.avoid = avoid;
  const siblings = field(spec, LABELS.siblings);
  if (siblings && !NONE_VALUES.has(siblings.toLowerCase())) {
    fields.siblings = siblings;
  }
  const tone = field(spec, LABELS.tone);
  if (tone) fields.tone = tone;
  const beats = field(spec, LABELS.beats);
  if (beats) {
    fields.beats = splitList(beats);
  }
  const examples = field(spec, LABELS.examples);
  if (examples) {
    fields.examples = splitExamples(examples);
  }
  const intensity = Number(field(spec, LABELS.intensity)?.replace(",", "."));
  if (Number.isFinite(intensity) && intensity >= 0 && intensity <= 1) {
    fields.intensity = intensity;
  }
  const sfx = field(spec, LABELS.sfx)
    ?.split(/[(\s]/)[0]
    ?.trim()
    .toLowerCase();
  if (sfx && !NONE_VALUES.has(sfx)) {
    fields.sfx = sfx;
  }
  const guidance = section(spec, GUIDANCE_HEADINGS);
  if (guidance) {
    fields.guidance = guidance;
  }
  return fields;
}

/** True when the spec already uses the Vietnamese template labels. */
export function isVietnameseSpec(spec?: string): boolean {
  if (!spec) {
    return false;
  }
  return /^-\s*(Dùng khi|Comment mẫu|Khoảnh khắc)\s*:/im.test(spec);
}

function field(spec: string, labels: string[]): string | undefined {
  for (const label of labels) {
    const match = spec.match(
      new RegExp(`^\\s*[-*]\\s*${escapeRegExp(label)}\\s*:\\s*(.*)$`, "im")
    );
    const value = match?.[1]?.trim();
    if (value) {
      return value;
    }
  }
  return undefined;
}

function section(spec: string, headings: string[]): string | undefined {
  const lines = spec.split(/\r?\n/);
  const start = lines.findIndex((line) => {
    const heading = line.match(/^#{2,}\s+(.+)$/)?.[1]?.trim().toLowerCase();
    return heading !== undefined &&
      headings.some((name) => name.toLowerCase() === heading);
  });
  if (start < 0) {
    return undefined;
  }
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,}\s+/.test(line)) {
      break;
    }
    body.push(line);
  }
  const text = body.join(" ").replace(/\s+/g, " ").trim();
  return text || undefined;
}

function splitList(value: string): string[] {
  return [...new Set(
    value
      .split(/[,;/|]/)
      .map((item) => stripQuotes(item.trim()).toLowerCase())
      .filter(Boolean)
  )];
}

/**
 * Examples are usually quoted: "xạo vừa thôi", "bịa à". Without quotes they
 * are split on ; or |, never on commas (a comment can contain commas).
 */
function splitExamples(value: string): string[] {
  for (const pattern of [/["“”]([^"“”]+)["“”]/g, /'([^']+)'/g]) {
    const quoted = [...value.matchAll(pattern)]
      .map((match) => match[1].trim())
      .filter(Boolean);
    if (quoted.length > 0) {
      return [...new Set(quoted)];
    }
  }
  return [...new Set(
    value
      .split(/[;|]/)
      .map((item) => item.trim())
      .filter(Boolean)
  )];
}

function stripQuotes(value: string): string {
  return value.replace(/^["“”']+|["“”']+$/g, "").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
