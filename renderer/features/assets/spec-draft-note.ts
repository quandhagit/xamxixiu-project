import type { AssetSpecDraft } from "../../../src/electron/ipc-types";

export interface SpecDraftNote {
  summary: string;
  problems: string[];
  /** The spec before the draft, for "Hoàn tác". */
  previous?: string;
}

/** What the AI could use, in one sentence the user can trust. */
export function specDraftNote(draft: AssetSpecDraft): Omit<SpecDraftNote, "previous"> {
  const senses = [
    draft.sawImage ? "xem hình" : "",
    draft.heardAudio ? "nghe tiếng" : ""
  ].filter(Boolean);
  const summary = senses.length > 0
    ? `${draft.model} đã ${senses.join(" và ")} để viết spec.`
    : `${draft.model} chỉ đọc tên file, tags và spec cũ (chưa xem hình, chưa nghe tiếng). ` +
      "Thêm Gemini API key trong Settings để AI xem được hình và nghe tiếng.";
  return { summary, problems: draft.problems };
}
