import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import {
  type Asset,
  type AssetType,
  atomicWriteJson,
  getMediaKind,
  safeSegment
} from "./library.js";

/**
 * Assets that belong to one project: copied into `<project>/assets/` and
 * listed in `<project>/project-assets.json`. They are plain `Asset`s (meme
 * for image/video, sfx for audio) so pickers, reactions and the timeline
 * builder use them like library assets. Ids start with `project:` so the
 * media protocol knows where to look them up.
 */

export const PROJECT_ASSET_PREFIX = "project:";
export const PROJECT_ASSET_CATEGORY = "project";
const CATALOG_FILE = "project-assets.json";
const ASSET_DIRECTORY = "assets";

export const PROJECT_ASSET_EXTENSIONS = [
  ".png", ".jpg", ".jpeg", ".webp", ".gif",
  ".mp4", ".mov", ".webm",
  ".mp3", ".wav", ".m4a"
] as const;

interface ProjectCatalogAsset extends Omit<Asset, "file"> {
  relativePath: string;
}

interface ProjectAssetCatalog {
  version: 1;
  assets: ProjectCatalogAsset[];
}

export interface ProjectAssetDeleteResult {
  deleted: boolean;
  /** How many places in the project still use the asset. */
  inUse: number;
}

export function isProjectAssetId(id: string): boolean {
  return id.startsWith(PROJECT_ASSET_PREFIX);
}

/** `project:<projectId>/<uuid>` → projectId, or undefined. */
export function projectIdFromAssetId(id: string): string | undefined {
  if (!isProjectAssetId(id)) {
    return undefined;
  }
  const rest = id.slice(PROJECT_ASSET_PREFIX.length);
  const slash = rest.lastIndexOf("/");
  return slash > 0 ? rest.slice(0, slash) : undefined;
}

export function isSupportedProjectAssetFile(file: string): boolean {
  return (PROJECT_ASSET_EXTENSIONS as readonly string[]).includes(
    path.extname(file).toLowerCase()
  );
}

function assetTypeFor(extension: string): AssetType {
  return getMediaKind(extension) === "audio" ? "sfx" : "meme";
}

// One write at a time per project, so parallel drops don't lose entries.
const writeQueues = new Map<string, Promise<unknown>>();

export class ProjectAssets {
  readonly directory: string;
  readonly projectId: string;
  private readonly catalogFile: string;
  private readonly assetDirectory: string;

  constructor(projectDirectory: string, projectId = path.basename(projectDirectory)) {
    this.directory = path.resolve(projectDirectory);
    this.projectId = projectId;
    this.catalogFile = path.join(this.directory, CATALOG_FILE);
    this.assetDirectory = path.join(this.directory, ASSET_DIRECTORY);
  }

  async list(): Promise<Asset[]> {
    const catalog = await this.readCatalog();
    const assets = await Promise.all(catalog.assets.map(async (entry) => {
      try {
        const asset = this.toAsset(entry);
        await fs.access(asset.file);
        return asset;
      } catch {
        return null;
      }
    }));
    return assets.filter((asset): asset is Asset => asset !== null);
  }

  async get(id: string): Promise<Asset | undefined> {
    const entry = (await this.readCatalog()).assets.find((asset) => asset.id === id);
    if (!entry) {
      return undefined;
    }
    try {
      const asset = this.toAsset(entry);
      await fs.access(asset.file);
      return asset;
    } catch {
      return undefined;
    }
  }

  /** Copies files from disk into the project. Unsupported files are skipped. */
  importFiles(files: string[]): Promise<Asset[]> {
    return this.serialize(async () => {
      const catalog = await this.readCatalog();
      const imported: Asset[] = [];
      for (const sourceValue of files) {
        if (typeof sourceValue !== "string" || !isSupportedProjectAssetFile(sourceValue)) {
          continue;
        }
        const source = await fs.realpath(path.resolve(sourceValue));
        const stat = await fs.stat(source);
        if (!stat.isFile()) {
          continue;
        }
        const destination = await this.freeDestination(path.basename(source));
        await fs.copyFile(source, destination);
        imported.push(this.addEntry(catalog, destination));
      }
      if (imported.length > 0) {
        await atomicWriteJson(this.catalogFile, catalog);
      }
      return imported;
    });
  }

  /** Saves raw bytes (a pasted screenshot, a file without a path). */
  importBytes(name: string, bytes: Uint8Array): Promise<Asset> {
    return this.serialize(async () => {
      if (!isSupportedProjectAssetFile(name)) {
        throw new Error(`Unsupported project asset: ${name}`);
      }
      const catalog = await this.readCatalog();
      const destination = await this.freeDestination(name);
      await fs.writeFile(destination, bytes);
      const asset = this.addEntry(catalog, destination);
      await atomicWriteJson(this.catalogFile, catalog);
      return asset;
    });
  }

  /**
   * Deletes the asset unless the project still uses it (unless `force`).
   */
  delete(id: string, force = false): Promise<ProjectAssetDeleteResult> {
    return this.serialize(async () => {
      const catalog = await this.readCatalog();
      const index = catalog.assets.findIndex((asset) => asset.id === id);
      if (index < 0) {
        return { deleted: false, inUse: 0 };
      }
      const asset = this.toAsset(catalog.assets[index]!);
      const inUse = await this.usageCount(asset);
      if (inUse > 0 && !force) {
        return { deleted: false, inUse };
      }
      catalog.assets.splice(index, 1);
      await atomicWriteJson(this.catalogFile, catalog);
      await fs.rm(asset.file, { force: true });
      return { deleted: true, inUse };
    });
  }

  /** Places in reactions, analysis and the edited timeline that use it. */
  async usageCount(asset: Asset): Promise<number> {
    const normalized = (value: string): string =>
      path.resolve(this.directory, value).toLowerCase();
    const file = normalized(asset.file);
    let count = 0;
    const reactions = await readJson<Array<{
      meme?: { id?: string } | null;
      sfx?: { id?: string } | null;
      extraMemes?: Array<{ id?: string }>;
      extraSfx?: Array<{ id?: string }>;
    }>>(path.join(this.directory, "reactions.json"));
    for (const reaction of reactions ?? []) {
      const ids = [
        reaction.meme?.id,
        reaction.sfx?.id,
        ...(reaction.extraMemes ?? []).map((item) => item.id),
        ...(reaction.extraSfx ?? []).map((item) => item.id)
      ];
      count += ids.filter((id) => id === asset.id).length;
    }
    const analysis = await readJson<Record<string, unknown>>(
      path.join(this.directory, "analysis.json")
    );
    for (const value of Object.values(analysis ?? {})) {
      if (value === asset.id) {
        count += 1;
      } else if (Array.isArray(value)) {
        count += value.filter((item) => item === asset.id).length;
      }
    }
    const timeline = await readJson<{ clips?: Array<{ file?: string }> }>(
      path.join(this.directory, "timeline-project.json")
    );
    for (const clip of timeline?.clips ?? []) {
      if (typeof clip.file === "string" && normalized(clip.file) === file) {
        count += 1;
      }
    }
    return count;
  }

  private addEntry(catalog: ProjectAssetCatalog, destination: string): Asset {
    const extension = path.extname(destination).toLowerCase();
    const now = new Date().toISOString();
    const entry: ProjectCatalogAsset = {
      id: `${PROJECT_ASSET_PREFIX}${this.projectId}/${crypto.randomUUID()}`,
      relativePath: path.relative(this.directory, destination).replaceAll("\\", "/"),
      type: assetTypeFor(extension),
      category: PROJECT_ASSET_CATEGORY,
      tags: [PROJECT_ASSET_CATEGORY],
      intensity: 0.5,
      mediaKind: getMediaKind(extension),
      createdAt: now,
      updatedAt: now
    };
    catalog.assets.push(entry);
    return this.toAsset(entry);
  }

  private async freeDestination(fileName: string): Promise<string> {
    await fs.mkdir(this.assetDirectory, { recursive: true });
    const extension = path.extname(fileName).toLowerCase();
    const basename = safeSegment(path.basename(fileName, path.extname(fileName)), "asset");
    let destination = path.join(this.assetDirectory, `${basename}${extension}`);
    let suffix = 2;
    while (await fs.access(destination).then(() => true).catch(() => false)) {
      destination = path.join(this.assetDirectory, `${basename}-${suffix}${extension}`);
      suffix += 1;
    }
    return destination;
  }

  private async readCatalog(): Promise<ProjectAssetCatalog> {
    const parsed = await readJson<ProjectAssetCatalog>(this.catalogFile);
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.assets)) {
      return { version: 1, assets: [] };
    }
    return parsed;
  }

  private toAsset(entry: ProjectCatalogAsset): Asset {
    const { relativePath, ...asset } = entry;
    const file = path.resolve(this.directory, relativePath);
    if (!file.startsWith(`${this.directory}${path.sep}`)) {
      throw new Error("Project asset path escapes the project directory");
    }
    return { ...asset, file };
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const previous = writeQueues.get(this.directory) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    writeQueues.set(this.directory, next);
    void next.finally(() => {
      if (writeQueues.get(this.directory) === next) {
        writeQueues.delete(this.directory);
      }
    }).catch(() => undefined);
    return next;
  }
}

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, "utf-8")) as T;
  } catch {
    return undefined;
  }
}

export async function listProjectAssets(projectDirectory: string): Promise<Asset[]> {
  return new ProjectAssets(projectDirectory).list();
}
