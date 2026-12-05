import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  AudioFailure,
  AudioFailureTarget,
  ContentData,
  ThreadAnalysis,
  ThreadData,
  VideoTimeline
} from "../types.js";
import {
  isKnownVoiceId
} from "../tts/voice-pool.js";
import type {
  MatchedReaction
} from "../assets/matcher.js";
import type { Asset } from "../assets/scanner.js";
import type { AssetAssignmentSelections } from "../timeline/replace-asset.js";
import { buildTimeline } from "../timeline/builder.js";
import { normalizeTopicTitle } from "../timeline/topic-constants.js";
import type { TimelineProject } from "../timeline/project.js";
import { videoTimelineToProject } from "../timeline/from-video-timeline.js";
import { overlayStyleDefaultsFromSettings } from "../meme-style.js";
import { loadSettings } from "../electron/settings.js";
import { stampComboFromClips } from "../timeline/meme-combo.js";
import { comboStampNeeded } from "../timeline/persist.js";
import {
  createDefaultAnalysis,
  emptyReaction
} from "../ai/default-analysis.js";

export interface ProjectSummary {
  id: string;
  directory: string;
  hasThread: boolean;
  hasAnalysis: boolean;
  hasTimeline: boolean;
  hasReactions: boolean;
  audioCount: number;
}

export interface ProjectState extends ProjectSummary {
  thread?: ThreadData;
  content?: ContentData;
  analysis?: ThreadAnalysis;
  reactions?: MatchedReaction[];
  timeline?: VideoTimeline;
  timelineProject?: TimelineProject;
  audioFiles: string[];
  audioFailures: AudioFailure[];
}

export interface CapCutBaseProject {
  directory: string;
  timelineId?: string;
}

interface ProjectStoreOptions {
  projectsDirectory: string;
  capCutSettingsFile?: string;
}

async function readJson<T>(
  file: string
): Promise<T | undefined> {
  try {
    const content = await fs.readFile(
      file,
      "utf-8"
    );
    return JSON.parse(content) as T;
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return undefined;
    }

    throw error;
  }
}

const jsonWriteChains = new Map<string, Promise<void>>();

async function atomicWriteJson(
  file: string,
  value: unknown
): Promise<void> {
  const previous = jsonWriteChains.get(file) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(
      temporary,
      JSON.stringify(value, null, 2),
      "utf-8"
    );
    try {
      await fs.rename(temporary, file);
    } catch {
      try {
        await fs.copyFile(temporary, file);
      } finally {
        await fs.rm(temporary, { force: true });
      }
    }
  });
  jsonWriteChains.set(file, next);
  try {
    await next;
  } finally {
    if (jsonWriteChains.get(file) === next) {
      jsonWriteChains.delete(file);
    }
  }
}

async function pathIsDirectory(
  directory: string
): Promise<boolean> {
  try {
    const stat = await fs.stat(directory);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function pathIsFile(
  file: string
): Promise<boolean> {
  try {
    const stat = await fs.stat(file);
    return stat.isFile();
  } catch {
    return false;
  }
}

export class ProjectStore {
  private readonly projectsDirectory: string;
  private readonly capCutSettingsFile: string;

  constructor(options: ProjectStoreOptions) {
    this.projectsDirectory =
      options.projectsDirectory;
    this.capCutSettingsFile =
      options.capCutSettingsFile ??
      path.join(
        this.projectsDirectory,
        "..",
        "capcut-settings.json"
      );
  }

  async getCapCutBaseProject(): Promise<
    CapCutBaseProject | undefined
  > {
    return readJson<CapCutBaseProject>(
      this.capCutSettingsFile
    );
  }

  async setCapCutBaseProject(
    project: CapCutBaseProject
  ): Promise<CapCutBaseProject> {
    await fs.writeFile(
      this.capCutSettingsFile,
      JSON.stringify(project, null, 2),
      "utf-8"
    );
    return project;
  }

  async getProjects(): Promise<ProjectSummary[]> {
    await fs.mkdir(
      this.projectsDirectory,
      { recursive: true }
    );

    const entries = await fs.readdir(
      this.projectsDirectory,
      { withFileTypes: true }
    );
    const projects: ProjectSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const id = entry.name;
      const directory = path.join(
        this.projectsDirectory,
        id
      );

      projects.push(
        await this.getSummary(id, directory)
      );
    }

    return projects.sort(
      (left, right) =>
        right.id.localeCompare(left.id)
    );
  }

  async getProject(
    projectId: string
  ): Promise<ProjectState | undefined> {
    const directory =
      this.getProjectDirectory(projectId);

    if (!(await pathIsDirectory(directory))) {
      return undefined;
    }

    const summary =
      await this.getSummary(projectId, directory);
    const audioFiles =
      await this.getAudioFiles(directory);
    const audioFailures =
      (await readJson<AudioFailure[]>(
        path.join(directory, "audio-failures.json")
      )) ?? [];

    return {
      ...summary,
      audioFiles,
      audioFailures,
      thread: await readJson<ThreadData>(
        path.join(directory, "thread.json")
      ),
      content: await readJson<ContentData>(
        path.join(directory, "content.json")
      ),
      analysis: await readJson<ThreadAnalysis>(
        path.join(directory, "analysis.json")
      ),
      reactions: await readJson<MatchedReaction[]>(
        path.join(directory, "reactions.json")
      ),
      timeline: await readJson<VideoTimeline>(
        path.join(directory, "timeline.json")
      ),
      timelineProject: await this.readTimelineProject(directory)
    };
  }

  async createProjectState(
    projectId: string
  ): Promise<ProjectState> {
    const directory =
      this.getProjectDirectory(projectId);

    await fs.mkdir(directory, {
      recursive: true
    });

    const project =
      await this.getProject(projectId);

    if (!project) {
      throw new Error(
        `Could not create project state: ${projectId}`
      );
    }

    return project;
  }

  async deleteProject(
    projectId: string
  ): Promise<void> {
    const directory = path.resolve(
      this.getProjectDirectory(projectId)
    );
    const root = path.resolve(
      this.projectsDirectory
    );

    if (
      directory === root ||
      !directory.startsWith(`${root}${path.sep}`)
    ) {
      throw new Error(
        `Invalid project id: ${projectId}`
      );
    }

    if (!(await pathIsDirectory(directory))) {
      throw new Error(
        `Project could not be loaded: ${projectId}`
      );
    }

    await fs.rm(directory, {
      recursive: true,
      force: true
    });
  }

  async ensureAnalysis(projectId: string): Promise<ThreadAnalysis> {
    const directory = this.getProjectDirectory(projectId);
    const analysisFile = path.join(directory, "analysis.json");
    const existing = await readJson<ThreadAnalysis>(analysisFile);
    const content =
      (await readJson<ContentData>(path.join(directory, "content.json"))) ??
      (await readJson<ThreadData>(path.join(directory, "thread.json")));
    if (!content) {
      throw new Error("Project content is missing");
    }
    const analysis = createDefaultAnalysis(content, existing ?? undefined);
    await atomicWriteJson(analysisFile, analysis);
    return analysis;
  }

  async saveVoiceAssignment(
    projectId: string,
    target: AudioFailureTarget,
    voiceId: string
  ): Promise<ProjectState> {
    if (!isKnownVoiceId(voiceId)) {
      throw new Error(`Unknown voice: ${voiceId}`);
    }

    const directory =
      this.getProjectDirectory(projectId);
    const analysisFile = path.join(
      directory,
      "analysis.json"
    );
    const analysis = await this.ensureAnalysis(projectId);

    if (target === "topic") {
      analysis.topicVoiceId = voiceId;
    } else if (target === "topic-title") {
      analysis.topicTitleVoiceId = voiceId;
    } else {
      const match = /^comment-(\d+)$/.exec(target);
      if (!match) {
        throw new Error(`Invalid voice target: ${target}`);
      }

      const commentIndex = Number(match[1]);
      const reaction = analysis.reactions.find(
        (item) => item.commentIndex === commentIndex
      );

      if (reaction) {
        reaction.voiceId = voiceId;
      } else {
        analysis.reactions.push({
          ...emptyReaction(commentIndex),
          voiceId
        });
        analysis.reactions.sort(
          (left, right) => left.commentIndex - right.commentIndex
        );
      }
    }

    await atomicWriteJson(analysisFile, analysis);
    const project = await this.getProject(projectId);

    if (!project) {
      throw new Error(
        `Project could not be loaded: ${projectId}`
      );
    }

    return project;
  }

  async saveReactions(
    projectId: string,
    reactions: MatchedReaction[],
    assets: Asset[],
    selections?: AssetAssignmentSelections
  ): Promise<ProjectState> {
    if (!Array.isArray(reactions)) {
      throw new Error("Reactions must be an array");
    }
    const assetIds = new Set(assets.map((asset) => asset.id));
    for (const reaction of reactions) {
      if (
        !Number.isInteger(reaction.commentIndex) ||
        !Number.isFinite(reaction.duration) ||
        reaction.duration < 0.25 ||
        reaction.duration > 10
      ) {
        throw new Error("Invalid reaction assignment");
      }
      if (reaction.meme && !assetIds.has(reaction.meme.id)) {
        throw new Error(`Unknown meme asset: ${reaction.meme.id}`);
      }
      if (reaction.sfx && !assetIds.has(reaction.sfx.id)) {
        throw new Error(`Unknown SFX asset: ${reaction.sfx.id}`);
      }
      for (const extra of reaction.extraMemes ?? []) {
        if (!assetIds.has(extra.id)) {
          throw new Error(`Unknown meme asset: ${extra.id}`);
        }
      }
      for (const extra of reaction.extraSfx ?? []) {
        if (!assetIds.has(extra.id)) {
          throw new Error(`Unknown SFX asset: ${extra.id}`);
        }
      }
      if (
        reaction.meme?.mediaKind === "video" &&
        reaction.animation !== "none"
      ) {
        throw new Error("Video memes cannot use animation");
      }
    }
    const directory = this.getProjectDirectory(projectId);
    const analysisFile = path.join(directory, "analysis.json");
    const analysis = await this.ensureAnalysis(projectId);
    if (selections) {
      for (const [key, type] of [
        ["backgroundAssetId", "background"],
        ["musicAssetId", "music"]
      ] as const) {
        if (!(key in selections)) {
          continue;
        }
        const id = selections[key];
        if (
          id &&
          !assets.some(
            (asset) => asset.id === id && asset.type === type
          )
        ) {
          throw new Error(`Unknown ${type} asset: ${id}`);
        }
        if (
          key === "backgroundAssetId" &&
          (analysis.backgroundAssetId ?? null) !== (id ?? null)
        ) {
          // A new background gets a fresh start on the next rebuild.
          analysis.backgroundStart = null;
        }
        analysis[key] = id ?? null;
      }
      if ("topicMemeId" in selections) {
        const id = selections.topicMemeId;
        if (
          id &&
          !assets.some(
            (asset) => asset.id === id && asset.type === "meme"
          )
        ) {
          throw new Error(`Unknown meme asset: ${id}`);
        }
        analysis.topicMemeId = id ?? null;
      }
      if ("topicPostMemeId" in selections) {
        const id = selections.topicPostMemeId;
        if (
          id &&
          !assets.some(
            (asset) => asset.id === id && asset.type === "meme"
          )
        ) {
          throw new Error(`Unknown meme asset: ${id}`);
        }
        analysis.topicPostMemeId = id ?? null;
      }
      if ("topicPostSfxId" in selections) {
        const id = selections.topicPostSfxId;
        if (
          id &&
          !assets.some(
            (asset) => asset.id === id && asset.type === "sfx"
          )
        ) {
          throw new Error(`Unknown sfx asset: ${id}`);
        }
        analysis.topicPostSfxId = id ?? null;
      }
      if ("topicPostExtraMemeIds" in selections) {
        const ids = selections.topicPostExtraMemeIds ?? [];
        for (const id of ids) {
          if (
            !assets.some(
              (asset) => asset.id === id && asset.type === "meme"
            )
          ) {
            throw new Error(`Unknown meme asset: ${id}`);
          }
        }
        analysis.topicPostExtraMemeIds = ids;
      }
      if ("topicPostExtraSfxIds" in selections) {
        const ids = selections.topicPostExtraSfxIds ?? [];
        for (const id of ids) {
          if (
            !assets.some(
              (asset) => asset.id === id && asset.type === "sfx"
            )
          ) {
            throw new Error(`Unknown sfx asset: ${id}`);
          }
        }
        analysis.topicPostExtraSfxIds = ids;
      }
      if ("topicIntroEnabled" in selections) {
        analysis.topicIntroEnabled =
          selections.topicIntroEnabled !== false;
      }
    }
    for (const reaction of reactions) {
      const event = analysis.reactions.find(
        (item) => item.commentIndex === reaction.commentIndex
      );
      if (!event) {
        continue;
      }
      event.extraMemeAssetIds = (reaction.extraMemes ?? []).map(
        (item) => item.id
      );
      event.extraSfxAssetIds = (reaction.extraSfx ?? []).map(
        (item) => item.id
      );
    }
    await atomicWriteJson(
      path.join(directory, "reactions.json"),
      reactions
    );
    await atomicWriteJson(analysisFile, analysis);
    await fs.rm(
      path.join(directory, "timeline.json"),
      { force: true }
    );
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project could not be loaded: ${projectId}`);
    }
    return project;
  }

  async writeReactions(
    projectId: string,
    reactions: MatchedReaction[]
  ): Promise<void> {
    await atomicWriteJson(
      path.join(this.getProjectDirectory(projectId), "reactions.json"),
      reactions
    );
  }

  async saveTopicIntro(
    projectId: string,
    update: {
      topicTitle?: string;
      enabled?: boolean;
      topicTitleVoiceMode?: ThreadAnalysis["topicTitleVoiceMode"];
    }
  ): Promise<ProjectState> {
    if (
      update.topicTitle === undefined &&
      update.enabled === undefined &&
      update.topicTitleVoiceMode === undefined
    ) {
      throw new Error("Invalid topic intro payload");
    }

    const directory = this.getProjectDirectory(projectId);
    const analysisFile = path.join(directory, "analysis.json");
    const analysis = await this.ensureAnalysis(projectId);

    if (update.topicTitle !== undefined) {
      if (typeof update.topicTitle !== "string") {
        throw new Error("Invalid topic title");
      }
      analysis.topicTitle = normalizeTopicTitle(update.topicTitle);
    }
    if (update.enabled !== undefined) {
      analysis.topicIntroEnabled = update.enabled;
    }
    if (update.topicTitleVoiceMode !== undefined) {
      analysis.topicTitleVoiceMode =
        update.topicTitleVoiceMode === "on" ? "on" : "off";
    }

    await atomicWriteJson(analysisFile, analysis);
    if (update.topicTitle !== undefined) {
      const contentFile = path.join(directory, "content.json");
      const content = await readJson<ContentData>(contentFile);
      if (content) {
        content.topicTitle = analysis.topicTitle;
        await atomicWriteJson(contentFile, content);
      }
    }
    if (await pathIsFile(path.join(directory, "timeline.json"))) {
      return this.rebuildTimeline(projectId);
    }

    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project could not be loaded: ${projectId}`);
    }
    return project;
  }

  async rebuildTimeline(
    projectId: string
  ): Promise<ProjectState> {
    await this.ensureAnalysis(projectId);
    const directory = this.getProjectDirectory(projectId);
    const settings = await loadSettings();
    const overlayDefaults = overlayStyleDefaultsFromSettings(settings);
    const timeline = await buildTimeline(directory, overlayDefaults, {
      randomBackgroundStart: settings.backgroundRandomStart
    });
    await this.lockBackgroundStart(directory, timeline);
    await atomicWriteJson(
      path.join(directory, "timeline.json"),
      timeline
    );
    const previous = await readJson<TimelineProject>(
      path.join(directory, "timeline-project.json")
    );
    await atomicWriteJson(
      path.join(directory, "timeline-project.json"),
      videoTimelineToProject(timeline, previous, overlayDefaults)
    );
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project could not be loaded: ${projectId}`);
    }
    return project;
  }

  /** Save the start picked on the first build so later rebuilds reuse it. */
  private async lockBackgroundStart(
    directory: string,
    timeline: VideoTimeline
  ): Promise<void> {
    if (!timeline.backgroundFile) {
      return;
    }
    const analysisFile = path.join(directory, "analysis.json");
    const analysis = await readJson<ThreadAnalysis>(analysisFile);
    if (!analysis || typeof analysis.backgroundStart === "number") {
      return;
    }
    analysis.backgroundStart = timeline.backgroundStart ?? 0;
    await atomicWriteJson(analysisFile, analysis);
  }

  private async saveBackgroundStart(
    directory: string,
    previous: TimelineProject | undefined,
    next: TimelineProject
  ): Promise<void> {
    const clip = next.clips.find((item) => item.trackId === "background");
    if (!clip) {
      return;
    }
    const prior = previous?.clips.find(
      (item) => item.trackId === "background"
    );
    if (prior && prior.trimIn === clip.trimIn) {
      return;
    }
    const analysisFile = path.join(directory, "analysis.json");
    const analysis = await readJson<ThreadAnalysis>(analysisFile);
    if (!analysis || analysis.backgroundStart === clip.trimIn) {
      return;
    }
    analysis.backgroundStart = clip.trimIn;
    await atomicWriteJson(analysisFile, analysis);
  }

  private async readTimelineProject(
    directory: string
  ): Promise<TimelineProject | undefined> {
    const saved = await readJson<TimelineProject>(
      path.join(directory, "timeline-project.json")
    );
    if (saved) {
      return saved;
    }
    const timeline = await readJson<VideoTimeline>(
      path.join(directory, "timeline.json")
    );
    if (!timeline) {
      return undefined;
    }
    return videoTimelineToProject(
      timeline,
      undefined,
      overlayStyleDefaultsFromSettings(await loadSettings())
    );
  }

  async saveTimelineProject(
    projectId: string,
    timelineProject: TimelineProject
  ): Promise<TimelineProject> {
    const directory = this.getProjectDirectory(projectId);
    const previous = await this.readTimelineProject(directory);
    await atomicWriteJson(
      path.join(directory, "timeline-project.json"),
      timelineProject
    );
    await this.saveBackgroundStart(directory, previous, timelineProject);
    if (comboStampNeeded(previous, timelineProject)) {
      const reactionsFile = path.join(directory, "reactions.json");
      const reactions = await readJson<MatchedReaction[]>(reactionsFile);
      if (Array.isArray(reactions)) {
        await atomicWriteJson(
          reactionsFile,
          stampComboFromClips(reactions, timelineProject.clips)
        );
      }
      const analysisFile = path.join(directory, "analysis.json");
      const analysis = await readJson<ThreadAnalysis>(analysisFile);
      if (analysis?.reactions) {
        analysis.reactions = stampComboFromClips(
          analysis.reactions,
          timelineProject.clips
        );
        await atomicWriteJson(analysisFile, analysis);
      }
    }
    return timelineProject;
  }

  async saveTimelineProjectAndLoad(
    projectId: string,
    timelineProject: TimelineProject
  ): Promise<ProjectState> {
    await this.saveTimelineProject(projectId, timelineProject);
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project could not be loaded: ${projectId}`);
    }
    return project;
  }

  async saveAnalysis(
    projectId: string,
    analysis: ThreadAnalysis
  ): Promise<ProjectState> {
    const directory = this.getProjectDirectory(projectId);
    await atomicWriteJson(
      path.join(directory, "analysis.json"),
      analysis
    );
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project could not be loaded: ${projectId}`);
    }
    return project;
  }

  async saveContentTopicTitle(
    projectId: string,
    topicTitle: string
  ): Promise<ProjectState> {
    const directory = this.getProjectDirectory(projectId);
    const contentFile = path.join(directory, "content.json");
    const content = await readJson<ContentData>(contentFile);
    if (!content) {
      throw new Error("Project content is missing");
    }
    content.topicTitle = normalizeTopicTitle(topicTitle);
    await atomicWriteJson(contentFile, content);
    const analysisFile = path.join(directory, "analysis.json");
    const analysis = await readJson<ThreadAnalysis>(analysisFile);
    if (analysis) {
      analysis.topicTitle = content.topicTitle;
      await atomicWriteJson(analysisFile, analysis);
    }
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project could not be loaded: ${projectId}`);
    }
    return project;
  }

  async getAssetReferences(
    assetId: string
  ): Promise<string[]> {
    const references: string[] = [];
    for (const project of await this.getProjects()) {
      const state = await this.getProject(project.id);
      if (
        state?.reactions?.some(
          (reaction) =>
            reaction.meme?.id === assetId ||
            reaction.sfx?.id === assetId
        ) ||
        state?.analysis?.topicMemeId === assetId ||
        state?.analysis?.backgroundAssetId === assetId ||
        state?.analysis?.musicAssetId === assetId
      ) {
        references.push(project.id);
      }
    }
    return references;
  }

  getProjectDirectory(
    projectId: string
  ): string {
    if (
      !projectId ||
      projectId.includes("..") ||
      path.basename(projectId) !== projectId
    ) {
      throw new Error(
        `Invalid project id: ${projectId}`
      );
    }

    return path.join(
      this.projectsDirectory,
      projectId
    );
  }

  private async getSummary(
    id: string,
    directory: string
  ): Promise<ProjectSummary> {
    return {
      id,
      directory,
      hasThread: await pathIsFile(
        path.join(directory, "thread.json")
      ),
      hasAnalysis: await pathIsFile(
        path.join(directory, "analysis.json")
      ),
      hasTimeline: await pathIsFile(
        path.join(directory, "timeline.json")
      ),
      hasReactions: await pathIsFile(
        path.join(directory, "reactions.json")
      ),
      audioCount: await this.getAudioFiles(
        directory
      ).then((files) => files.length)
    };
  }

  private async getAudioFiles(
    directory: string
  ): Promise<string[]> {
    const audioDirectory = path.join(
      directory,
      "audio"
    );

    try {
      const entries = await fs.readdir(
        audioDirectory,
        { withFileTypes: true }
      );

      return entries
        .filter(
          (entry) =>
            entry.isFile() &&
            entry.name.toLowerCase().endsWith(".mp3")
        )
        .map((entry) => entry.name)
        .sort();
    } catch {
      return [];
    }
  }
}
