"use client";

import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  FolderOpen,
  Plus,
  Trash2
} from "lucide-react";
import type { Asset, AssetMediaKind } from "../../../src/assets/library";
import { cn } from "../ui/cn";
import { assetFileName } from "../preview/asset-media";
import {
  PickerAudio,
  PickerImage,
  PickerVideo
} from "../preview/AssetThumb";
import {
  ASSET_DRAG_MIME,
  filesFromClipboard,
  hasDraggedFiles,
  isTextEntryFocused,
  mediaKindLabel,
  type ProjectAssetsState
} from "./project-asset-import";

type KindFilter = "all" | AssetMediaKind;

const FILTERS: Array<{ id: KindFilter; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "image", label: "Ảnh" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Âm thanh" }
];

interface ProjectAssetsPanelProps {
  state: ProjectAssetsState;
  /** Listens for Ctrl+V only while true (the timeline screen is shown). */
  active: boolean;
  /** Label of the click action, e.g. "Thay clip đang chọn". Omit to disable. */
  useLabel?: string;
  canUse?: (asset: Asset) => boolean;
  onUse?: (asset: Asset) => void;
}

export function ProjectAssetsPanel({
  state,
  active,
  useLabel,
  canUse,
  onUse
}: ProjectAssetsPanelProps): React.ReactElement {
  const { assets, importing, importFiles, chooseFiles, remove } = state;
  const [filter, setFilter] = useState<KindFilter>("all");
  const [dragging, setDragging] = useState(false);
  const [playingId, setPlayingId] = useState<string>();

  useEffect(() => {
    if (!active) {
      return;
    }
    function handlePaste(event: ClipboardEvent): void {
      // Leave pastes into text fields and open dialogs alone.
      if (
        isTextEntryFocused() ||
        document.querySelector("[role='dialog']")
      ) {
        return;
      }
      const files = filesFromClipboard(event.clipboardData);
      if (files.length === 0) {
        return;
      }
      event.preventDefault();
      void importFiles(files);
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [active, importFiles]);

  const visible = useMemo(
    () =>
      filter === "all"
        ? assets
        : assets.filter((asset) => asset.mediaKind === filter),
    [assets, filter]
  );

  function handleDrop(event: DragEvent<HTMLElement>): void {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    setDragging(false);
    void importFiles(Array.from(event.dataTransfer.files));
  }

  const dropHandlers = {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!hasDraggedFiles(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDragging(true);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setDragging(false);
      }
    },
    onDrop: handleDrop
  };

  return (
    <aside
      {...dropHandlers}
      className={cn(
        "relative flex w-96 shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-panel",
        dragging && "border-accent"
      )}
    >
      <div className="flex items-center justify-between gap-1 border-b border-line px-2.5 py-2">
        <div className="min-w-0">
          <p className="text-[12px] font-medium text-ink">Project assets</p>
          <p className="text-[11px] text-ink-3">
            {importing ? "Đang thêm…" : `${assets.length} file · kéo thả / Ctrl+V`}
          </p>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <button
            type="button"
            title="Chọn file từ máy"
            disabled={importing}
            className="rounded-md p-1 text-ink-2 hover:bg-elevated hover:text-ink disabled:opacity-50"
            onClick={() => void chooseFiles()}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-line px-2 py-1.5">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={cn(
              "rounded px-1.5 py-0.5 text-[11px]",
              filter === item.id
                ? "bg-accent/15 text-ink"
                : "text-ink-3 hover:text-ink"
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div data-picker-scroll className="min-h-0 flex-1 overflow-y-auto p-2">
        {assets.length === 0 ? (
          <button
            type="button"
            onClick={() => void chooseFiles()}
            className="flex h-40 w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line px-3 text-center text-[12px] text-ink-3 hover:border-accent hover:text-ink"
          >
            <Plus size={18} />
            Kéo thả ảnh / video / âm thanh vào đây, Ctrl+V, hoặc bấm để chọn file
          </button>
        ) : visible.length === 0 ? (
          <p className="px-1 text-[12px] text-ink-3">Không có file loại này.</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {visible.map((asset) => {
              const usable = !!onUse && (canUse?.(asset) ?? true);
              return (
                <div
                  key={asset.id}
                  draggable
                  title={
                    `${assetFileName(asset.file)} · kéo lên timeline` +
                    (usable && useLabel ? ` · bấm để ${useLabel.toLowerCase()}` : "")
                  }
                  onDragStart={(event) => {
                    event.dataTransfer.setData(ASSET_DRAG_MIME, asset.id);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={(event) => {
                    if (
                      usable &&
                      !(event.target as HTMLElement).closest("button")
                    ) {
                      onUse?.(asset);
                    }
                  }}
                  className={cn(
                    "group relative cursor-grab rounded-md border border-line bg-app p-1 active:cursor-grabbing",
                    usable && "hover:border-accent"
                  )}
                >
                  {asset.mediaKind === "video" ? (
                    <PickerVideo
                      asset={asset}
                      className="h-20"
                      playing={playingId === asset.id}
                      onTogglePlay={() =>
                        setPlayingId((current) =>
                          current === asset.id ? undefined : asset.id
                        )
                      }
                    />
                  ) : asset.mediaKind === "audio" ? (
                    <PickerAudio
                      asset={asset}
                      className="h-20"
                      playing={playingId === asset.id}
                      onTogglePlay={() =>
                        setPlayingId((current) =>
                          current === asset.id ? undefined : asset.id
                        )
                      }
                    />
                  ) : (
                    <PickerImage asset={asset} className="h-20" />
                  )}
                  <p className="mt-1 truncate text-[10px] text-ink-2">
                    <span className="text-ink-3">{mediaKindLabel(asset.mediaKind)} · </span>
                    {assetFileName(asset.file)}
                  </p>
                  <div className="absolute right-1.5 top-1.5 hidden gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      title="Mở trong thư mục"
                      className="rounded bg-black/60 p-1 text-white hover:bg-black/80"
                      onClick={() => void window.xamxixiu.showItemInFolder(asset.file)}
                    >
                      <FolderOpen size={12} />
                    </button>
                    <button
                      type="button"
                      title="Xoá khỏi project"
                      className="rounded bg-black/60 p-1 text-white hover:bg-danger"
                      onClick={() => void remove(asset)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {useLabel && onUse ? (
        <p className="border-t border-line px-2.5 py-1.5 text-[11px] text-ink-3">
          Bấm asset để {useLabel.toLowerCase()} · kéo lên track để thêm
        </p>
      ) : (
        <p className="border-t border-line px-2.5 py-1.5 text-[11px] text-ink-3">
          Kéo asset lên track Meme / Video / SFX để thêm
        </p>
      )}
      {dragging ? (
        <div className="pointer-events-none absolute inset-1 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-panel/85 text-[12px] text-ink">
          Thả để thêm vào project
        </div>
      ) : null}
    </aside>
  );
}
