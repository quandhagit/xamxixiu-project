/**
 * One-off migration: rewrites meme/SFX specs into the Vietnamese template
 * (assets/memes/_template/spec.md) with the configured AI.
 *
 *   yarn vietnamize-specs --dry-run --limit 3   # preview, writes nothing
 *   yarn vietnamize-specs                       # all specs not yet Vietnamese
 *   yarn vietnamize-specs --ids a/b,c/d --force # redo chosen assets
 *
 * Close the app first: it writes the same catalog.json. A copy of the
 * catalog is saved as catalog.backup-<time>.json before anything changes.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { isDirectCli } from "../cli.js";
import {
  AssetLibrary,
  getAssetRoot,
  isSampleAsset,
  type Asset
} from "../assets/library.js";
import {
  isVietnameseSpec,
  MEME_BEATS,
  parseAssetSpec
} from "../assets/asset-spec.js";
import { generateJsonWithRetry, parseModelJson } from "./json.js";
import {
  MEME_TEMPLATE,
  SFX_TEMPLATE,
  validateVietnameseSpec
} from "./spec-template.js";

export { validateVietnameseSpec };

export interface VietnamizeOptions {
  root?: string;
  dryRun?: boolean;
  limit?: number;
  ids?: string[];
  force?: boolean;
  batchSize?: number;
  log?: (line: string) => void;
}

export interface VietnamizeSummary {
  backup?: string;
  selected: number;
  updated: string[];
  rejected: Array<{ id: string; problems: string[] }>;
  /** Dry run only: the specs that would be written. */
  preview: Array<{ id: string; spec: string }>;
}

export function buildVietnameseSpecPrompt(
  batch: Asset[],
  knownAssets: Asset[]
): string {
  const known = knownAssets
    .map((asset) => {
      const title = parseAssetSpec(asset.spec).title;
      return `${asset.id}${title ? ` — ${title}` : ""}`;
    })
    .join("\n");
  const items = batch
    .map((asset) => JSON.stringify({
      id: asset.id,
      type: asset.type,
      kind: asset.mediaKind,
      category: asset.category,
      tags: asset.tags,
      file: path.basename(asset.file),
      oldSpec: asset.spec ?? ""
    }))
    .join("\n");
  return `
You rewrite asset specs for a Vietnamese meme video editor. The app's AI
reads these specs to pick a meme for each viewer comment, so they must
describe the comedic use precisely, in natural Vietnamese.

Rewrite every asset below into Vietnamese using EXACTLY the matching
template (keep the "- Label:" lines and headings exactly as written).

MEME TEMPLATE (type "meme"):
${MEME_TEMPLATE}

SFX TEMPLATE (type "sfx"):
${SFX_TEMPLATE}

RULES:
- Keep the meaning of oldSpec. Do not invent visual details that oldSpec,
  the name or the file name do not support.
- Tên meme: a short Vietnamese name. Keep well-known names (Cheems, Pikachu,
  Arthur…). If the old name is already Vietnamese, keep it.
- Chữ/thoại trong meme: only when the file name or old name clearly is the
  meme's line (Vietnamese video titles usually are). Otherwise write: không
- Khoảnh khắc: 1–3 items, preferably from: ${MEME_BEATS.join(", ")}.
- Comment mẫu: 4–6 short comments a Vietnamese Threads/TikTok viewer would
  really type at this moment, with natural slang/teencode where it fits.
  Each in double quotes, separated by "; ".
- Phân biệt với: copy ids exactly from KNOWN ASSETS; keep the contrasts the
  old spec mentions.
- Độ mạnh: copy the old Intensity number.
- SFX gợi ý (memes only): copy the old Suggested SFX category, or "không"
  for video memes.
- Ghi chú chọn: from the old Selection guidance, in Vietnamese.

KNOWN ASSETS (id — name):
${known}

ASSETS TO REWRITE (one JSON per line):
${items}

Return JSON only:
{ "specs": [ { "id": "exact id", "spec": "full markdown spec" } ] }
`.trim();
}

function timestamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
}

/**
 * Keeps a spec.md next to the asset in step, but only when it holds exactly
 * the old spec: a folder spec.md shared by several assets is left alone.
 */
async function syncSpecFile(asset: Asset, oldSpec: string, newSpec: string): Promise<void> {
  const directory = path.dirname(asset.file);
  const candidates = [
    path.join(directory, `${path.basename(asset.file, path.extname(asset.file))}.spec.md`),
    path.join(directory, "spec.md")
  ];
  for (const file of candidates) {
    const current = await fs.readFile(file, "utf-8").catch(() => undefined);
    if (current === undefined) {
      continue;
    }
    if (current.trim() === oldSpec.trim()) {
      await fs.writeFile(file, `${newSpec.trim()}\n`, "utf-8");
    }
    return;
  }
}

export async function vietnamizeAssetSpecs(
  options: VietnamizeOptions = {}
): Promise<VietnamizeSummary> {
  const log = options.log ?? console.log;
  const root = path.resolve(options.root ?? getAssetRoot());
  const library = new AssetLibrary(root);
  const assets = await library.list();
  const usable = assets.filter(
    (asset) =>
      (asset.type === "meme" || asset.type === "sfx") &&
      !isSampleAsset(asset)
  );
  const wanted = options.ids ? new Set(options.ids) : undefined;
  let selected = usable.filter(
    (asset) =>
      Boolean(asset.spec?.trim()) &&
      (!wanted || wanted.has(asset.id)) &&
      (options.force || !isVietnameseSpec(asset.spec))
  );
  if (options.limit !== undefined) {
    selected = selected.slice(0, options.limit);
  }
  const summary: VietnamizeSummary = {
    selected: selected.length,
    updated: [],
    rejected: [],
    preview: []
  };
  if (selected.length === 0) {
    log("Không có spec nào cần chuyển.");
    return summary;
  }
  if (!options.dryRun) {
    const catalog = path.join(root, "catalog.json");
    summary.backup = path.join(root, `catalog.backup-${timestamp()}.json`);
    await fs.copyFile(catalog, summary.backup);
    log(`Đã sao lưu catalog: ${summary.backup}`);
  }

  const batchSize = Math.max(1, options.batchSize ?? 6);
  for (let start = 0; start < selected.length; start += batchSize) {
    const batch = selected.slice(start, start + batchSize);
    const knownAssets = usable.filter((asset) =>
      batch.some((item) => item.type === asset.type)
    );
    log(`Đang chuyển ${start + 1}–${start + batch.length}/${selected.length}...`);
    let specs: Array<{ id?: string; spec?: string }> = [];
    try {
      const parsed = parseModelJson<{ specs?: typeof specs }>(
        await generateJsonWithRetry(buildVietnameseSpecPrompt(batch, knownAssets))
      );
      specs = parsed.specs ?? [];
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      for (const asset of batch) {
        summary.rejected.push({ id: asset.id, problems: [`AI lỗi: ${message}`] });
      }
      log(`  Lỗi AI, bỏ qua lô này: ${message}`);
      continue;
    }
    for (const asset of batch) {
      const spec = specs.find((item) => item.id === asset.id)?.spec?.trim();
      const problems = spec
        ? validateVietnameseSpec(asset, spec)
        : ["AI không trả spec cho asset này"];
      if (!spec || problems.length > 0) {
        summary.rejected.push({ id: asset.id, problems });
        log(`  ✗ ${asset.id}: ${problems.join("; ")}`);
        continue;
      }
      if (options.dryRun) {
        summary.preview.push({ id: asset.id, spec });
        log(`\n===== ${asset.id}\n${spec}\n`);
        continue;
      }
      await library.update(asset.id, { spec });
      await syncSpecFile(asset, asset.spec ?? "", spec);
      summary.updated.push(asset.id);
      log(`  ✓ ${asset.id}`);
    }
  }
  log(
    `Xong: ${options.dryRun ? `${summary.preview.length} spec xem trước` : `${summary.updated.length} spec đã cập nhật`}, ` +
    `${summary.rejected.length} bị từ chối.`
  );
  return summary;
}

function readFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main(): Promise<void> {
  await import("dotenv/config");
  const args = process.argv.slice(2);
  const limit = readFlag(args, "--limit");
  const ids = readFlag(args, "--ids");
  const batch = readFlag(args, "--batch");
  const summary = await vietnamizeAssetSpecs({
    root: readFlag(args, "--root"),
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
    limit: limit ? Number(limit) : undefined,
    ids: ids ? ids.split(",").map((id) => id.trim()).filter(Boolean) : undefined,
    batchSize: batch ? Number(batch) : undefined
  });
  if (summary.rejected.length > 0) {
    process.exitCode = 1;
  }
}

if (isDirectCli(import.meta.url)) {
  await main();
}
