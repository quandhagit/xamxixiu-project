import type {
  CaptureViewport,
  ContentData,
  ThreadComment,
  TopicTitleVoiceMode
} from "../types.js";
import type { SpeechTextDiff } from "../comments/clean-speech-text.js";
import type {
  AutoFormatSettings,
  TimelineProject
} from "../timeline/project.js";
import type { MemeCombo } from "../timeline/meme-combo.js";
import type {
  SpeechAbbreviationEntry
} from "../comments/speech-abbreviations.js";
import type {
  AudioFailureTarget
} from "../types.js";
import type {
  ProjectState,
  ProjectSummary
} from "../project/store.js";
import type {
  CapCutBaseProject
} from "../project/store.js";
import type {
  Asset,
  AssetMediaKind,
  AssetType,
  AssetUpdate
} from "../assets/library.js";
import type { CommentCaptureStyle } from "../capture-style.js";
import type { TopicTitleStyle } from "../topic-title-style.js";
import type { MemeDefaultStyle } from "../meme-style.js";
import type { ImageEffectStyle } from "../image-effect.js";
import type { WatermarkStyle } from "../watermark-style.js";
import type {
  MatchedReaction
} from "../assets/matcher.js";
import type {
  TimelineAssetTarget
} from "../timeline/replace-asset.js";

export type { TimelineAssetTarget };
import type { AssetSpecDraft } from "../ai/draft-asset-spec.js";
export type { AssetSpecDraft };

export interface UpdateContentPayload {
  projectId: string;
  content: ContentData;
  imageOrder?: number[];
}

export interface UpdateVoicePayload {
  projectId: string;
  target: AudioFailureTarget;
  voiceId: string;
}

export interface ImportCommentImagePayload {
  projectId: string;
  imageIndex: number;
  bytes: Uint8Array;
}

export interface CaptureCommentPayload {
  projectId: string;
  url: string;
  imageIndex: number;
}

export interface ImportAssetsPayload {
  type: AssetType;
  category?: string;
  mediaKind?: AssetMediaKind;
}

export interface ImportProjectAssetsPayload {
  projectId: string;
  /** Files on disk to copy. Omit to open a file dialog. */
  paths?: string[];
  /** Limits the file dialog to one media kind. */
  mediaKind?: AssetMediaKind;
}

export interface ImportProjectAssetBytesPayload {
  projectId: string;
  name: string;
  bytes: Uint8Array;
}

export interface DeleteProjectAssetPayload {
  projectId: string;
  assetId: string;
  force?: boolean;
}

export interface DeleteProjectAssetResult {
  deleted: boolean;
  inUse: number;
}

export interface UpdateAssetPayload {
  id: string;
  update: AssetUpdate;
}

export interface SaveAssetAssignmentsPayload {
  projectId: string;
  reactions: MatchedReaction[];
  backgroundAssetId?: string | null;
  musicAssetId?: string | null;
  topicMemeId?: string | null;
}

export interface ReplaceTimelineAssetPayload {
  projectId: string;
  target: TimelineAssetTarget;
  assetId: string | null;
}

export interface UpdateTopicIntroPayload {
  projectId: string;
  topicTitle?: string;
  enabled?: boolean;
  topicTitleVoiceMode?: TopicTitleVoiceMode;
}

export interface SaveTimelineProjectPayload {
  projectId: string;
  timelineProject: TimelineProject;
}

export interface AutoFormatTimelinePayload {
  projectId: string;
  settings?: AutoFormatSettings;
}

export interface AddBeepPayload {
  projectId: string;
  start: number;
  duration?: number;
}

export interface CleanCommentTextPayload {
  projectId: string;
  texts: string[];
}

export interface DeleteAssetResult {
  deleted: boolean;
  projectReferences: string[];
}

export type AiProvider = "deepseek" | "gemini";

export interface AppSettings {
  aiProvider: AiProvider;
  deepseekApiKey: string;
  deepseekBaseUrl: string;
  deepseekModel: string;
  geminiApiKey: string;
  geminiBaseUrl: string;
  geminiModel: string;
  vbeeAccessToken: string;
  vbeeAppId: string;
  vbeeWebhookPort: string;
  capcutDraftsDir: string;
  commentCapture: CommentCaptureStyle;
  topicTitle: TopicTitleStyle;
  meme: MemeDefaultStyle;
  /** Default layout for video memes (track "video"). */
  videoMeme: MemeDefaultStyle;
  imageEffect: ImageEffectStyle;
  watermark: WatermarkStyle;
  /** Pick a random part of the background video for a new timeline. */
  backgroundRandomStart: boolean;
}

export interface SaveSettingsResult {
  settings: AppSettings;
  tunnelRestarted: boolean;
  tunnelError?: string;
}

export interface SuggestMemesProgress {
  projectId: string;
  /** plan: reading the comments; rank: scoring memes. */
  step: "plan" | "rank";
}

export interface ExportProgress {
  phase: "preparing" | "rendering" | "done";
  percent: number;
  time?: number;
  duration?: number;
}

export type UpdaterStatus =
  | {
      state: "available";
      version: string;
    }
  | {
      state: "downloading";
      version: string;
      percent: number;
    }
  | {
      state: "ready";
      version: string;
    }
  | {
      state: "error";
      message: string;
    };

export interface DesktopApi {
  captureThread(
    url: string,
    commentLimit?: number,
    viewport?: CaptureViewport
  ): Promise<ProjectState>;
  importCommentImage(
    payload: ImportCommentImagePayload
  ): Promise<ThreadComment>;
  captureComment(
    payload: CaptureCommentPayload
  ): Promise<ThreadComment>;
  curateComments(
    projectId: string
  ): Promise<ProjectState>;
  analyzeProject(
    projectId: string
  ): Promise<ProjectState>;
  cleanCommentText(
    payload: CleanCommentTextPayload
  ): Promise<SpeechTextDiff[]>;
  suggestTopicTitles(
    projectId: string
  ): Promise<string[]>;
  assignVoices(
    projectId: string
  ): Promise<ProjectState>;
  suggestMemes(
    projectId: string
  ): Promise<ProjectState>;
  /** Which AI step of suggestMemes is running. */
  onSuggestMemesProgress(
    callback: (progress: SuggestMemesProgress) => void
  ): () => void;
  /** Stops a running suggestMemes; false when none was running. */
  cancelSuggestMemes(
    projectId: string
  ): Promise<boolean>;
  clearCommentMemes(
    projectId: string
  ): Promise<ProjectState>;
  saveTimelineProject(
    payload: SaveTimelineProjectPayload
  ): Promise<TimelineProject>;
  autoFormatTimeline(
    payload: AutoFormatTimelinePayload
  ): Promise<ProjectState>;
  addBeep(
    payload: AddBeepPayload
  ): Promise<ProjectState>;
  saveContentTopicTitle(
    projectId: string,
    topicTitle: string
  ): Promise<ProjectState>;
  generateAudio(
    projectId: string
  ): Promise<ProjectState>;
  retryAudio(
    projectId: string,
    target: AudioFailureTarget
  ): Promise<ProjectState>;
  updateVoice(
    payload: UpdateVoicePayload
  ): Promise<ProjectState>;
  matchReactions(
    projectId: string
  ): Promise<ProjectState>;
  createTimeline(
    projectId: string
  ): Promise<ProjectState>;
  createCapCutProject?(
    projectId: string
  ): Promise<string>;
  exportVideo(
    projectId: string
  ): Promise<string | null>;
  onExportProgress(
    callback: (progress: ExportProgress) => void
  ): () => void;
  getUpdaterStatus(): Promise<UpdaterStatus | null>;
  startUpdate(): Promise<void>;
  onUpdaterStatus(
    callback: (status: UpdaterStatus) => void
  ): () => void;
  showItemInFolder(
    targetPath: string
  ): Promise<void>;
  openPath(targetPath: string): Promise<void>;
  getCapCutBaseProject(): Promise<
    CapCutBaseProject | undefined
  >;
  chooseCapCutBaseProject(): Promise<
    CapCutBaseProject | undefined
  >;
  getProjects(): Promise<ProjectSummary[]>;
  getProject(
    projectId: string
  ): Promise<ProjectState | undefined>;
  deleteProject(
    projectId: string
  ): Promise<void>;
  getProjectAsset(
    projectId: string,
    relativePath: string
  ): Promise<string>;
  getPreviewAsset(
    projectId: string,
    sourcePath: string
  ): Promise<string>;
  /** Small JPEG strip of evenly spaced frames, made with FFmpeg and cached. */
  getBackgroundFilmstrip(
    projectId: string,
    sourcePath: string,
    count: number
  ): Promise<{ image: string; count: number; duration: number }>;
  listAssets(): Promise<Asset[]>;
  importAssets(
    payload: ImportAssetsPayload
  ): Promise<Asset[]>;
  updateAsset(
    payload: UpdateAssetPayload
  ): Promise<Asset>;
  /** AI drafts a Vietnamese spec for a meme/SFX. Not saved. */
  draftAssetSpec(
    assetId: string
  ): Promise<AssetSpecDraft>;
  deleteAsset(
    assetId: string
  ): Promise<DeleteAssetResult>;
  listProjectAssets(projectId: string): Promise<Asset[]>;
  importProjectAssets(
    payload: ImportProjectAssetsPayload
  ): Promise<Asset[]>;
  importProjectAssetBytes(
    payload: ImportProjectAssetBytesPayload
  ): Promise<Asset>;
  deleteProjectAsset(
    payload: DeleteProjectAssetPayload
  ): Promise<DeleteProjectAssetResult>;
  /** Disk path of a dropped/pasted File, or "" when it has none. */
  getPathForFile(file: File): string;
  getAssetPreview(
    assetId: string
  ): Promise<string>;
  saveAssetAssignments(
    payload: SaveAssetAssignmentsPayload
  ): Promise<ProjectState>;
  replaceTimelineAsset(
    payload: ReplaceTimelineAssetPayload
  ): Promise<ProjectState>;
  updateTopicIntro(
    payload: UpdateTopicIntroPayload
  ): Promise<ProjectState>;
  updateContent(
    payload: UpdateContentPayload
  ): Promise<ProjectState>;
  resetContent(
    projectId: string
  ): Promise<ProjectState>;
  createProjectState(
    projectId: string
  ): Promise<ProjectState>;
  openProjectFolder(
    projectId: string
  ): Promise<void>;
  getSettings(): Promise<AppSettings>;
  saveSettings(
    settings: AppSettings
  ): Promise<SaveSettingsResult>;
  getSpeechAbbreviations(): Promise<
    SpeechAbbreviationEntry[]
  >;
  saveSpeechAbbreviations(
    entries: SpeechAbbreviationEntry[]
  ): Promise<SpeechAbbreviationEntry[]>;
  listMemeCombos(): Promise<MemeCombo[]>;
  saveMemeCombo(combo: Partial<MemeCombo>): Promise<MemeCombo[]>;
  deleteMemeCombo(comboId: string): Promise<MemeCombo[]>;
  chooseSettingsDirectory(): Promise<string | null>;
  /** Opens Chromium on the Threads login page; resolves when the user closes it. */
  openLoginBrowser(): Promise<void>;
}
