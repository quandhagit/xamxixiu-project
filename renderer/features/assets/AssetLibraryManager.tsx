"use client";

import {
  useEffect,
  useMemo,
  useState
} from "react";
import type {
  Asset,
  AssetMediaKind,
  AssetType
} from "../../../src/assets/library";
import { type SpecDraftNote, specDraftNote } from "./spec-draft-note";
import { AssetPreview } from "./AssetPreview";
import { useErrorToast } from "../app/ErrorToast";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Textarea } from "../ui/Textarea";
import { cn } from "../ui/cn";

type LibraryTab =
  | "meme-image"
  | "meme-video"
  | "sfx"
  | "music"
  | "background";

const TABS: Array<{
  id: LibraryTab;
  label: string;
  type: AssetType;
  mediaKind?: AssetMediaKind;
}> = [
  { id: "meme-image", label: "Meme ảnh", type: "meme", mediaKind: "image" },
  { id: "meme-video", label: "Meme video", type: "meme", mediaKind: "video" },
  { id: "sfx", label: "SFX", type: "sfx" },
  { id: "music", label: "Music", type: "music" },
  { id: "background", label: "Background", type: "background" }
];

function FieldLabel({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium tracking-wide text-ink-3">
        {label}
      </span>
      {children}
    </label>
  );
}


function matchesTab(asset: Asset, tab: (typeof TABS)[number]): boolean {
  if (asset.type !== tab.type) {
    return false;
  }
  return tab.mediaKind ? asset.mediaKind === tab.mediaKind : true;
}

export function AssetLibraryManager({
  visible = true
}: {
  visible?: boolean;
}): React.ReactElement {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [tabId, setTabId] = useState<LibraryTab>("meme-image");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  /** Assets whose spec the AI is writing right now. */
  const [drafting, setDrafting] = useState<Record<string, boolean>>({});
  /** After a draft: what the AI used, problems, and the spec it replaced. */
  const [draftNotes, setDraftNotes] = useState<Record<string, SpecDraftNote>>({});
  const setError = useErrorToast();
  const tab = TABS.find((item) => item.id === tabId) ?? TABS[0];

  async function refresh(): Promise<void> {
    setLoading(true);
    try {
      setAssets(await window.xamxixiu.listAssets());
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Không thể tải asset library.");
    } finally {
      setLoading(false);
    }
  }

  async function ensurePreview(id: string): Promise<void> {
    if (!id || previews[id]) {
      return;
    }
    try {
      const source = await window.xamxixiu.getAssetPreview(id);
      setPreviews((current) => (
        current[id] ? current : { ...current, [id]: source }
      ));
    } catch {
      // Preview is optional; metadata editing still works.
    }
  }

  useEffect(() => {
    if (!visible) {
      return;
    }
    void refresh();
  }, [visible]);

  const filtered = useMemo(() => assets.filter((asset) =>
    matchesTab(asset, tab) &&
    (!category || asset.category === category) &&
    (!query || `${asset.category} ${asset.tags.join(" ")} ${pathLabel(asset)}`
      .toLowerCase().includes(query.toLowerCase()))
  ), [assets, tab, category, query]);

  useEffect(() => {
    for (const asset of filtered) {
      if (asset.mediaKind !== "video") {
        void ensurePreview(asset.id);
      }
    }
  }, [filtered, previews]);

  const categories = [...new Set(
    assets.filter((asset) => matchesTab(asset, tab)).map((asset) => asset.category)
  )].sort();

  async function updateAsset(asset: Asset): Promise<void> {
    setError(undefined);
    try {
      await window.xamxixiu.updateAsset({
        id: asset.id,
        update: {
          category: asset.category,
          tags: asset.tags,
          intensity: asset.intensity,
          spec: asset.spec
        }
      });
      await refresh();
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Không thể cập nhật asset.");
    }
  }

  function setSpec(assetId: string, spec: string | undefined): void {
    setAssets((current) => current.map((item) =>
      item.id === assetId ? { ...item, spec } : item
    ));
  }

  async function draftSpec(asset: Asset): Promise<void> {
    setError(undefined);
    if (typeof window.xamxixiu.draftAssetSpec !== "function") {
      setError("Cần restart app để dùng AI viết spec.");
      return;
    }
    setDrafting((current) => ({ ...current, [asset.id]: true }));
    try {
      const draft = await window.xamxixiu.draftAssetSpec(asset.id);
      setSpec(asset.id, draft.spec);
      setDraftNotes((current) => ({
        ...current,
        [asset.id]: { ...specDraftNote(draft), previous: asset.spec }
      }));
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "AI không viết được spec.");
    } finally {
      setDrafting((current) => {
        const next = { ...current };
        delete next[asset.id];
        return next;
      });
    }
  }

  function clearDraftNote(assetId: string): void {
    setDraftNotes((current) => {
      const next = { ...current };
      delete next[assetId];
      return next;
    });
  }

  async function deleteAsset(asset: Asset): Promise<void> {
    setError(undefined);
    try {
      const result = await window.xamxixiu.deleteAsset(asset.id);
      if (!result.deleted) {
        setError(`Asset đang được dùng bởi: ${result.projectReferences.join(", ")}`);
        return;
      }
      await refresh();
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Không thể xóa asset.");
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-ink">Asset library</h2>
          <p className="mt-0.5 text-[12px] text-ink-3">
            Import, sửa metadata và xóa meme, SFX, music, background.
            Gán asset cho project bằng cách click clip trên Timeline.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={async () => {
            setError(undefined);
            try {
              await window.xamxixiu.importAssets({
                type: tab.type,
                category: category || undefined,
                mediaKind: tab.mediaKind
              });
              await refresh();
            } catch (reason: unknown) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Không thể import asset."
              );
            }
          }}
        >
          Import {tab.label}
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1 border-b border-line pb-2">
        {TABS.map((item) => {
          const count = assets.filter((asset) => matchesTab(asset, item)).length;
          const active = item.id === tabId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTabId(item.id);
                setCategory("");
              }}
              className={cn(
                "rounded-md px-2.5 py-1 text-[12px] transition",
                active
                  ? "bg-accent/15 text-ink"
                  : "text-ink-2 hover:bg-elevated hover:text-ink"
              )}
            >
              {item.label} ({count})
            </button>
          );
        })}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <FieldLabel label="Danh mục">
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Tất cả</option>
            {categories.map((item) => <option key={item}>{item}</option>)}
          </Select>
        </FieldLabel>
        <FieldLabel label="Tìm kiếm">
          <Input value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Tags hoặc tên file" />
        </FieldLabel>
      </div>
      {loading ? (
        <p className="mt-3 text-[13px] text-ink-2">Đang tải library...</p>
      ) : filtered.length === 0 ? (
        <p className="mt-3 text-[13px] text-ink-2">
          Chưa có asset trong tab này.
        </p>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {filtered.map((asset) => (
            <div key={asset.id} className="rounded-lg border border-line bg-panel p-3">
              <AssetPreview asset={asset} source={previews[asset.id]} />
              <p className="mt-2 truncate text-[12px] text-ink-3">{pathLabel(asset)}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <FieldLabel label="Danh mục">
                  <Input value={asset.category} onChange={(event) => setAssets((current) =>
                    current.map((item) => item.id === asset.id ? { ...item, category: event.target.value } : item)
                  )} />
                </FieldLabel>
                <FieldLabel label="Tags">
                  <Input value={asset.tags.join(", ")} onChange={(event) => setAssets((current) =>
                    current.map((item) => item.id === asset.id
                      ? { ...item, tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) }
                      : item)
                  )} placeholder="Ngăn cách bằng dấu phẩy" />
                </FieldLabel>
                <FieldLabel label="Cường độ (0–1)">
                  <Input type="number" min="0" max="1" step="0.1" value={asset.intensity}
                    onChange={(event) => setAssets((current) => current.map((item) =>
                      item.id === asset.id ? { ...item, intensity: Number(event.target.value) } : item
                    ))} />
                </FieldLabel>
              </div>
              {(asset.type === "meme" || asset.type === "sfx") && (
                <div className="mt-2">
                  <FieldLabel label="Spec">
                    <Textarea value={asset.spec ?? ""}
                      onChange={(event) => setAssets((current) => current.map((item) =>
                        item.id === asset.id ? { ...item, spec: event.target.value } : item
                      ))} className="min-h-40 font-mono text-[12px] leading-5" />
                  </FieldLabel>
                  {draftNotes[asset.id] ? (
                    <div
                      className={cn(
                        "mt-1.5 rounded-md border px-2.5 py-2 text-[12px] leading-5",
                        draftNotes[asset.id].problems.length > 0
                          ? "border-danger/30 bg-danger/5 text-ink"
                          : "border-line bg-elevated text-ink-2"
                      )}
                      role="status"
                    >
                      <p>{draftNotes[asset.id].summary}</p>
                      {draftNotes[asset.id].problems.length > 0 ? (
                        <p className="mt-1 text-danger">
                          Còn thiếu: {draftNotes[asset.id].problems.join("; ")}.
                        </p>
                      ) : null}
                      <p className="mt-1 text-ink-3">
                        Chưa lưu: kiểm tra lại rồi bấm Save metadata.
                      </p>
                      <button
                        type="button"
                        className="mt-1 text-[12px] text-accent hover:underline"
                        onClick={() => {
                          setSpec(asset.id, draftNotes[asset.id].previous);
                          clearDraftNote(asset.id);
                        }}
                      >
                        Hoàn tác về spec cũ
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
              <div className="mt-2 flex gap-1.5">
                <Button size="sm" onClick={() => {
                  clearDraftNote(asset.id);
                  void updateAsset(asset);
                }}>
                  Save metadata
                </Button>
                {asset.type === "meme" || asset.type === "sfx" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={Boolean(drafting[asset.id])}
                    onClick={() => void draftSpec(asset)}
                    title="AI xem hình/nghe tiếng rồi viết spec tiếng Việt. Bạn duyệt trước khi lưu."
                  >
                    {drafting[asset.id] ? (
                      <>
                        <span className="mr-1.5 h-3 w-3 animate-spin rounded-full border-2 border-ink-3 border-t-accent" />
                        Đang viết…
                      </>
                    ) : "AI viết spec"}
                  </Button>
                ) : null}
                <Button variant="danger" size="sm" onClick={() => void deleteAsset(asset)}>
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function pathLabel(asset: Asset): string {
  return asset.file.split(/[\\/]/).slice(-2).join("/");
}
