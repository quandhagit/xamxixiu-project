"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Asset, AssetMediaKind } from "../../../src/assets/library";
import { showErrorToast } from "../app/ErrorToast";

/** dataTransfer type used when dragging a project asset onto the timeline. */
export const ASSET_DRAG_MIME = "application/x-xamxixiu-asset";

const SUPPORTED_EXTENSIONS = [
  "png", "jpg", "jpeg", "webp", "gif",
  "mp4", "mov", "webm",
  "mp3", "wav", "m4a"
];

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a"
};

export function hasDraggedFiles(data: DataTransfer | null | undefined): boolean {
  return !!data && Array.from(data.types).includes("Files");
}

export function hasDraggedAsset(data: DataTransfer | null | undefined): boolean {
  return !!data && Array.from(data.types).includes(ASSET_DRAG_MIME);
}

/**
 * A usable file name for an uploaded file: keeps a supported extension, or
 * derives one from the MIME type (pasted screenshots are often "image.png"
 * or have no name). Returns undefined for unsupported files.
 */
export function projectAssetFileName(
  name: string,
  mimeType: string,
  now = new Date()
): string | undefined {
  const match = /\.([a-z0-9]+)$/i.exec(name);
  const extension = match?.[1]?.toLowerCase();
  if (extension && SUPPORTED_EXTENSIONS.includes(extension)) {
    return name;
  }
  const fromMime = MIME_EXTENSIONS[mimeType.toLowerCase()];
  if (!fromMime) {
    return undefined;
  }
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const base = (match ? name.slice(0, -match[0].length) : name).trim() || `paste-${stamp}`;
  return `${base}.${fromMime}`;
}

export function mediaKindLabel(kind: AssetMediaKind): string {
  return kind === "video" ? "Video" : kind === "audio" ? "Âm thanh" : "Ảnh";
}

/** True when a paste should go to a text field instead of the asset box. */
export function isTextEntryFocused(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) {
    return false;
  }
  return active.isContentEditable ||
    active instanceof HTMLTextAreaElement ||
    (active instanceof HTMLInputElement &&
      !["button", "checkbox", "radio", "range", "file", "color"].includes(active.type));
}

export function filesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const files = Array.from(data.files);
  if (files.length > 0) {
    return files;
  }
  return Array.from(data.items)
    .map((item) => (item.kind === "file" ? item.getAsFile() : null))
    .filter((file): file is File => file !== null);
}

export interface ProjectAssetsState {
  assets: Asset[];
  importing: boolean;
  reload: () => Promise<void>;
  importFiles: (files: File[]) => Promise<Asset[]>;
  chooseFiles: (mediaKind?: AssetMediaKind) => Promise<Asset[]>;
  remove: (asset: Asset) => Promise<boolean>;
}

/** Loads and edits the assets saved in one project. */
export function useProjectAssets(
  projectId: string,
  enabled = true
): ProjectAssetsState {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [importing, setImporting] = useState(false);
  const projectRef = useRef(projectId);
  projectRef.current = projectId;

  const available =
    typeof window !== "undefined" &&
    typeof window.xamxixiu?.listProjectAssets === "function";

  const reload = useCallback(async () => {
    if (!available || !projectId) {
      setAssets([]);
      return;
    }
    try {
      const next = await window.xamxixiu.listProjectAssets(projectId);
      if (projectRef.current === projectId) {
        setAssets(next);
      }
    } catch {
      setAssets([]);
    }
  }, [available, projectId]);

  useEffect(() => {
    if (enabled) {
      void reload();
    }
  }, [enabled, reload]);

  const run = useCallback(
    async (task: () => Promise<Asset[]>): Promise<Asset[]> => {
      if (!available) {
        showErrorToast("Cần restart app để dùng project assets.");
        return [];
      }
      setImporting(true);
      try {
        const imported = await task();
        await reload();
        return imported;
      } catch (reason: unknown) {
        showErrorToast(
          reason instanceof Error ? reason.message : "Không thể thêm asset."
        );
        return [];
      } finally {
        setImporting(false);
      }
    },
    [available, reload]
  );

  const importFiles = useCallback(
    (files: File[]) =>
      run(async () => {
        const withPath: string[] = [];
        const imported: Asset[] = [];
        let skipped = 0;
        for (const file of files) {
          const name = projectAssetFileName(file.name, file.type);
          if (!name) {
            skipped += 1;
            continue;
          }
          const diskPath = window.xamxixiu.getPathForFile(file);
          if (diskPath) {
            withPath.push(diskPath);
            continue;
          }
          imported.push(
            await window.xamxixiu.importProjectAssetBytes({
              projectId,
              name,
              bytes: new Uint8Array(await file.arrayBuffer())
            })
          );
        }
        if (withPath.length > 0) {
          imported.push(
            ...await window.xamxixiu.importProjectAssets({
              projectId,
              paths: withPath
            })
          );
        }
        if (skipped > 0) {
          showErrorToast(
            `Bỏ qua ${skipped} file không hỗ trợ (chỉ nhận ảnh, video, mp3/wav/m4a).`
          );
        }
        return imported;
      }),
    [projectId, run]
  );

  const chooseFiles = useCallback(
    (mediaKind?: AssetMediaKind) =>
      run(() =>
        window.xamxixiu.importProjectAssets({ projectId, mediaKind })
      ),
    [projectId, run]
  );

  const remove = useCallback(
    async (asset: Asset): Promise<boolean> => {
      try {
        const result = await window.xamxixiu.deleteProjectAsset({
          projectId,
          assetId: asset.id
        });
        if (!result.deleted && result.inUse > 0) {
          showErrorToast(
            `Asset đang được dùng ở ${result.inUse} chỗ trên timeline. Gỡ khỏi timeline trước rồi xoá.`
          );
          return false;
        }
        await reload();
        return true;
      } catch (reason: unknown) {
        showErrorToast(
          reason instanceof Error ? reason.message : "Không thể xoá asset."
        );
        return false;
      }
    },
    [projectId, reload]
  );

  return { assets, importing, reload, importFiles, chooseFiles, remove };
}
