"use client";

import { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";

/**
 * Shown while "AI chọn meme" runs. The request can take up to a minute,
 * so it says what is happening, how long it has been, and lets the user
 * stop it (Hủy or Esc). Clicking outside does not cancel by accident.
 */
export function AiMemeProgressDialog({
  open,
  commentCount,
  step,
  onCancel
}: {
  open: boolean;
  commentCount?: number;
  /** Current AI step, from the progress event; undefined before the first. */
  step?: "plan" | "rank";
  onCancel: () => void;
}): React.ReactElement | null {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!open) {
      return;
    }
    setElapsed(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      dismissOnBackdrop={false}
      labelledBy="ai-meme-progress-title"
      className="max-w-sm p-5"
    >
      <div className="flex items-start gap-3" aria-live="polite" aria-busy="true">
        <span className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-ink-3 border-t-accent" />
        <div className="min-w-0">
          <h3 id="ai-meme-progress-title" className="text-sm font-medium text-ink">
            AI đang chọn meme…
          </h3>
          <p className="mt-1 text-[12px] leading-5 text-ink-2">
            {step === "rank"
              ? "Bước 2/2: Chấm điểm meme hợp nhất cho từng comment"
              : commentCount
                ? `Bước 1/2: Đọc ngữ cảnh ${commentCount} comment`
                : "Bước 1/2: Đọc ngữ cảnh từng comment"}
          </p>
          <p className="mt-1 text-[12px] leading-5 text-ink-3">
            Thường mất 30–90 giây.
          </p>
          <p className="mt-2 text-[12px] tabular-nums text-ink-2">
            Đã chờ {elapsed} giây
          </p>
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" size="sm" onClick={onCancel} autoFocus>
          Hủy
        </Button>
      </div>
    </Dialog>
  );
}
