/**
 * The Vietnamese spec template (assets/memes/_template/spec.md) as the AI
 * must fill it, and the check a filled spec must pass before it is used.
 * Shared by the one-off migration script and the "AI viết spec" button.
 */
import type { Asset } from "../assets/library.js";
import { isVietnameseSpec, parseAssetSpec } from "../assets/asset-spec.js";

export const MEME_TEMPLATE = `# <Tên meme bằng tiếng Việt>

## Thông tin

- Chữ/thoại trong meme: "<câu chữ/thoại có trong meme>" hoặc không
- Hình ảnh: <meme cho thấy gì>
- Khoảnh khắc: <1–3 khoảnh khắc, cách nhau dấu phẩy>
- Dùng khi: <tình huống comment hợp>
- Comment mẫu: "<comment 1>"; "<comment 2>"; "<comment 3>"; "<comment 4>"
- Không dùng khi: <khi nào không dùng>
- Phân biệt với: <id meme na ná> (<khác thế nào>) hoặc không
- Sắc thái: <vd: nghi ngờ / đối chất>
- Độ mạnh: <số 0–1>
- SFX gợi ý: <nhóm SFX> hoặc không

## Ghi chú chọn

<1–2 câu: meme này đập vào câu nào thì buồn cười nhất>`;

export const SFX_TEMPLATE = `# <Tên âm thanh bằng tiếng Việt>

## Thông tin

- Âm thanh: <nghe như thế nào>
- Khoảnh khắc: <1–3 khoảnh khắc>
- Dùng khi: <nhịp dựng / comment hợp>
- Comment mẫu: "<comment 1>"; "<comment 2>"; "<comment 3>"
- Không dùng khi: <khi nào không dùng>
- Phân biệt với: <id SFX na ná> (<khác thế nào>) hoặc không
- Sắc thái: <...>
- Độ mạnh: <số 0–1>

## Ghi chú chọn

<1–2 câu>`;

/** Why a rewritten spec cannot be saved; empty when it is fine. */
export function validateVietnameseSpec(
  asset: Pick<Asset, "type">,
  spec: string
): string[] {
  const problems: string[] = [];
  const fields = parseAssetSpec(spec);
  if (!isVietnameseSpec(spec)) problems.push("không theo template tiếng Việt");
  if (!fields.title) problems.push("thiếu tên (# ...)");
  if (!fields.when) problems.push("thiếu 'Dùng khi'");
  if (!fields.avoid) problems.push("thiếu 'Không dùng khi'");
  if (fields.beats.length === 0) problems.push("thiếu 'Khoảnh khắc'");
  const minExamples = asset.type === "meme" ? 3 : 2;
  if (fields.examples.length < minExamples) {
    problems.push(`cần ít nhất ${minExamples} comment mẫu`);
  }
  return problems;
}

