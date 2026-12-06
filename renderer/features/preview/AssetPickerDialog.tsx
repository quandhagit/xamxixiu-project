"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { Asset } from "../../../src/assets/library";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";
import { Tabs } from "../ui/Tabs";
import { cn } from "../ui/cn";
import { assetFileName } from "./asset-media";
import {
  assetsForTarget,
  pickerTitle,
  type PickerAiSuggestion
} from "./asset-picker";
import { PickerAudio, PickerImage, PickerVideo } from "./AssetThumb";
import { hasDraggedFiles } from "../assets/project-asset-import";

export { assetsForTarget, pickerTitle };

type PickerSource = "project" | "library";

interface AssetPickerDialogProps {
  open: boolean;
  title: string;
  assets: Asset[];
  /** Assets saved in this project that fit the target. Omit to hide the tab. */
  projectAssets?: Asset[];
  selectedId?: string;
  /** Comedic moments the AI read in this comment. */
  aiBeats?: string[];
  /** The AI's ranked memes for this comment, shown above the library. */
  aiSuggestions?: PickerAiSuggestion[];
  onClose: () => void;
  onSelect: (asset: Asset) => void;
  onRemove?: () => void;
  /** Opens the file dialog and adds the files to the project. */
  onChooseProjectFiles?: () => void;
  /** Adds dropped files to the project. */
  onDropProjectFiles?: (files: File[]) => void;
}

function assetSearchText(asset: Asset): string {
  return [
    asset.category,
    asset.tags.join(" "),
    assetFileName(asset.file),
    asset.spec ?? "",
    asset.id
  ].join(" ").toLowerCase();
}

export function AssetPickerDialog({
  open,
  title,
  assets,
  projectAssets,
  selectedId,
  aiBeats = [],
  aiSuggestions = [],
  onClose,
  onSelect,
  onRemove,
  onChooseProjectFiles,
  onDropProjectFiles
}: AssetPickerDialogProps): React.ReactElement | null {
  const [playingId, setPlayingId] = useState<string>();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<PickerSource>("library");
  const [dragging, setDragging] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const showProjectTab = projectAssets !== undefined;
  const sourceAssets =
    showProjectTab && source === "project" ? projectAssets : assets;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleAssets = useMemo(
    () =>
      normalizedQuery
        ? sourceAssets.filter((asset) =>
          assetSearchText(asset).includes(normalizedQuery)
        )
        : sourceAssets,
    [sourceAssets, normalizedQuery]
  );

  useEffect(() => {
    setPlayingId(undefined);
    setQuery("");
    setDragging(false);
    if (open) {
      // Project first when it has something for this slot, or when the
      // current pick is one of its assets.
      const selectedInProject =
        !!selectedId && !!projectAssets?.some((asset) => asset.id === selectedId);
      const selectedInLibrary =
        !!selectedId && assets.some((asset) => asset.id === selectedId);
      setSource(
        showProjectTab &&
          (selectedInProject || (!selectedInLibrary && (projectAssets?.length ?? 0) > 0))
          ? "project"
          : "library"
      );
      searchRef.current?.focus();
    }
    // Only when the dialog opens for a new slot, not on every list refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, title]);

  function togglePlay(assetId: string): void {
    setPlayingId((current) =>
      current === assetId ? undefined : assetId
    );
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    if (!onDropProjectFiles || !hasDraggedFiles(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    setDragging(false);
    setSource("project");
    onDropProjectFiles(Array.from(event.dataTransfer.files));
  }

  const projectTab = showProjectTab && source === "project";
  const showAi =
    !projectTab && !normalizedQuery && aiSuggestions.length > 0;

  function renderCard(asset: Asset, ai?: PickerAiSuggestion): React.ReactElement {
    // A suggested asset is also in the full list: separate play state so
    // only the card that was clicked plays.
    const playKey = ai ? `ai:${asset.id}` : asset.id;
    const playing = playingId === playKey;
    return (
      <div
        key={playKey}
        className={cn(
          "rounded-lg border p-2.5",
          selectedId === asset.id
            ? "border-accent bg-accent/10"
            : "border-line bg-panel"
        )}
      >
        {asset.mediaKind === "video" ? (
          <PickerVideo
            asset={asset}
            playing={playing}
            onTogglePlay={() => togglePlay(playKey)}
          />
        ) : asset.mediaKind === "audio" ? (
          <PickerAudio
            asset={asset}
            playing={playing}
            onTogglePlay={() => togglePlay(playKey)}
          />
        ) : (
          <PickerImage asset={asset} />
        )}
        <div className="mt-2 flex items-center gap-1.5">
          <p className="min-w-0 flex-1 truncate text-[12px] text-ink">
            {projectTab
              ? assetFileName(asset.file)
              : `${asset.category} · ${assetFileName(asset.file)}`}
          </p>
          {ai ? (
            <span
              className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-accent"
              title="Điểm AI chấm cho comment này (0–10)"
            >
              {ai.score}/10
            </span>
          ) : null}
        </div>
        {ai?.reason ? (
          <p className="mt-1 text-[11px] leading-4 text-ink-2">{ai.reason}</p>
        ) : null}
        <Button
          variant="primary"
          size="sm"
          className="mt-2 w-full"
          onClick={() => onSelect(asset)}
        >
          Chọn
        </Button>
      </div>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      // Fixed height so switching Project/Chung tabs doesn't resize it.
      className="h-[min(720px,85vh)] max-h-[min(720px,85vh)] max-w-4xl"
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        onDragOver={(event) => {
          if (!onDropProjectFiles || !hasDraggedFiles(event.dataTransfer)) {
            return;
          }
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={handleDrop}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h3 className="text-sm font-medium text-ink">{title}</h3>
            <p className="mt-0.5 text-[12px] text-ink-3">
              Bấm Play để xem/nghe, sau đó bấm Chọn.
              {onDropProjectFiles ? " Kéo file vào đây để thêm vào project." : ""}
            </p>
          </div>
          <div className="flex gap-1.5">
            {onRemove ? (
              <Button variant="danger" size="sm" onClick={onRemove}>
                Gỡ khỏi timeline
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={onClose}>
              Đóng
            </Button>
          </div>
        </div>
        {showProjectTab ? (
          <div className="px-4 pt-2">
            <Tabs<PickerSource>
              items={[
                { id: "project", label: `Project (${projectAssets.length})` },
                { id: "library", label: `Chung (${assets.length})` }
              ]}
              value={source}
              onChange={(next) => {
                setSource(next);
                setPlayingId(undefined);
              }}
            />
          </div>
        ) : null}
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <Input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm theo tên file, category, tag..."
            />
            <p className="mt-1.5 text-[11px] text-ink-3">
              {visibleAssets.length}/{sourceAssets.length}
            </p>
          </div>
          {projectTab && onChooseProjectFiles ? (
            <Button size="sm" onClick={onChooseProjectFiles}>
              Thêm file
            </Button>
          ) : null}
        </div>
        <div
          data-picker-scroll
          className={cn(
            "relative min-h-0 flex-1 overflow-y-auto p-4",
            dragging && "bg-accent/5"
          )}
        >
          {dragging ? (
            <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-panel/80 text-[13px] text-ink">
              Thả để thêm vào project
            </div>
          ) : null}
          {sourceAssets.length === 0 ? (
            <p className="text-[13px] text-ink-2">
              {projectTab
                ? "Project chưa có asset phù hợp. Kéo thả file vào đây, Ctrl+V, hoặc bấm “Thêm file”."
                : "Chưa có asset phù hợp. Import trong Library."}
            </p>
          ) : visibleAssets.length === 0 ? (
            <p className="text-[13px] text-ink-2">
              Không thấy asset khớp “{query.trim()}”.
            </p>
          ) : (
            <>
              {showAi ? (
                <section className="mb-4" aria-label="AI gợi ý">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <h4 className="text-[12px] font-medium text-ink">
                      AI gợi ý cho comment này
                    </h4>
                    {aiBeats.map((beat) => (
                      <span
                        key={beat}
                        className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-2"
                      >
                        {beat}
                      </span>
                    ))}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {aiSuggestions.map((item) => renderCard(item.asset, item))}
                  </div>
                  <h4 className="mt-4 text-[12px] font-medium text-ink">
                    Tất cả
                  </h4>
                </section>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {visibleAssets.map((asset) => renderCard(asset))}
              </div>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
