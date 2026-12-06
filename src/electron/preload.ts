import {
  contextBridge,
  ipcRenderer,
  webUtils
} from "electron";

import type {
  DesktopApi,
  CaptureCommentPayload,
  ImportCommentImagePayload,
  ImportAssetsPayload,
  ReplaceTimelineAssetPayload,
  SaveAssetAssignmentsPayload,
  UpdateTopicIntroPayload,
  UpdateAssetPayload,
  UpdateContentPayload,
  UpdateVoicePayload,
  AppSettings,
  ExportProgress,
  SuggestMemesProgress,
  UpdaterStatus
} from "./ipc-types.js";

const api: DesktopApi = {
  openLoginBrowser: () =>
    ipcRenderer.invoke("browser:open-login"),

  captureThread: (url, commentLimit, viewport) =>
    ipcRenderer.invoke(
      "capture:thread",
      url,
      commentLimit,
      viewport
    ),

  importCommentImage: (
    payload: ImportCommentImagePayload
  ) =>
    ipcRenderer.invoke(
      "capture:comment-image",
      payload
    ),

  captureComment: (
    payload: CaptureCommentPayload
  ) =>
    ipcRenderer.invoke(
      "capture:comment",
      payload
    ),

  curateComments: (projectId) =>
    ipcRenderer.invoke(
      "project:curate",
      projectId
    ),

  analyzeProject: (projectId) =>
    ipcRenderer.invoke(
      "project:analyze",
      projectId
    ),

  cleanCommentText: (payload) =>
    ipcRenderer.invoke(
      "project:clean-comment-text",
      payload
    ),

  suggestTopicTitles: (projectId) =>
    ipcRenderer.invoke(
      "project:suggest-topic-titles",
      projectId
    ),

  assignVoices: (projectId) =>
    ipcRenderer.invoke(
      "project:assign-voices",
      projectId
    ),

  suggestMemes: (projectId) =>
    ipcRenderer.invoke(
      "project:suggest-memes",
      projectId
    ),

  onSuggestMemesProgress: (callback) => {
    const listener = (
      _event: unknown,
      progress: SuggestMemesProgress
    ): void => {
      callback(progress);
    };
    ipcRenderer.on("project:suggest-memes-progress", listener);
    return () => {
      ipcRenderer.removeListener(
        "project:suggest-memes-progress",
        listener
      );
    };
  },

  cancelSuggestMemes: (projectId) =>
    ipcRenderer.invoke(
      "project:cancel-suggest-memes",
      projectId
    ),

  clearCommentMemes: (projectId) =>
    ipcRenderer.invoke(
      "project:clear-comment-memes",
      projectId
    ),

  saveTimelineProject: (payload) =>
    ipcRenderer.invoke(
      "project:save-timeline-project",
      payload
    ),

  autoFormatTimeline: (payload) =>
    ipcRenderer.invoke(
      "project:auto-format-timeline",
      payload
    ),

  addBeep: (payload) =>
    ipcRenderer.invoke(
      "project:add-beep",
      payload
    ),

  saveContentTopicTitle: (projectId, topicTitle) =>
    ipcRenderer.invoke(
      "project:save-content-topic-title",
      projectId,
      topicTitle
    ),

  generateAudio: (projectId) =>
    ipcRenderer.invoke(
      "project:generate-audio",
      projectId
    ),

  retryAudio: (projectId, target) =>
    ipcRenderer.invoke(
      "project:retry-audio",
      projectId,
      target
    ),

  updateVoice: (payload: UpdateVoicePayload) =>
    ipcRenderer.invoke(
      "project:update-voice",
      payload
    ),

  matchReactions: (projectId) =>
    ipcRenderer.invoke(
      "project:match-reactions",
      projectId
    ),

  createTimeline: (projectId) =>
    ipcRenderer.invoke(
      "project:create-timeline",
      projectId
    ),


  exportVideo: (projectId) =>
    ipcRenderer.invoke(
      "project:export-video",
      projectId
    ),

  onExportProgress: (callback) => {
    const listener = (
      _event: unknown,
      progress: ExportProgress
    ): void => {
      callback(progress);
    };
    ipcRenderer.on("export:progress", listener);
    return () => {
      ipcRenderer.removeListener(
        "export:progress",
        listener
      );
    };
  },

  getUpdaterStatus: () =>
    ipcRenderer.invoke("updater:get-status"),

  startUpdate: () =>
    ipcRenderer.invoke("updater:start"),

  onUpdaterStatus: (callback) => {
    const listener = (
      _event: unknown,
      status: UpdaterStatus
    ): void => {
      callback(status);
    };
    ipcRenderer.on("updater:status", listener);
    return () => {
      ipcRenderer.removeListener(
        "updater:status",
        listener
      );
    };
  },

  showItemInFolder: (targetPath) =>
    ipcRenderer.invoke(
      "shell:show-item",
      targetPath
    ),

  openPath: (targetPath) =>
    ipcRenderer.invoke(
      "shell:open-path",
      targetPath
    ),

  getCapCutBaseProject: () =>
    ipcRenderer.invoke(
      "capcut:get-base-project"
    ),

  chooseCapCutBaseProject: () =>
    ipcRenderer.invoke(
      "capcut:choose-base-project"
    ),

  getProjects: () =>
    ipcRenderer.invoke("projects:get-all"),

  getProject: (projectId) =>
    ipcRenderer.invoke(
      "projects:get",
      projectId
    ),

  deleteProject: (projectId) =>
    ipcRenderer.invoke(
      "projects:delete",
      projectId
    ),

  getProjectAsset: (projectId, relativePath) =>
    ipcRenderer.invoke(
      "project:get-asset",
      projectId,
      relativePath
    ),
  getPreviewAsset: (projectId, sourcePath) =>
    ipcRenderer.invoke(
      "project:get-preview-asset",
      projectId,
      sourcePath
    ),
  getBackgroundFilmstrip: (projectId, sourcePath, count) =>
    ipcRenderer.invoke(
      "project:background-filmstrip",
      projectId,
      sourcePath,
      count
    ),
  listAssets: () =>
    ipcRenderer.invoke("assets:list"),
  importAssets: (
    payload: ImportAssetsPayload
  ) =>
    ipcRenderer.invoke("assets:import", payload),
  updateAsset: (
    payload: UpdateAssetPayload
  ) =>
    ipcRenderer.invoke("assets:update", payload),
  draftAssetSpec: (assetId) =>
    ipcRenderer.invoke("assets:draft-spec", assetId),
  deleteAsset: (assetId) =>
    ipcRenderer.invoke("assets:delete", assetId),
  listProjectAssets: (projectId) =>
    ipcRenderer.invoke("project-assets:list", projectId),
  importProjectAssets: (payload) =>
    ipcRenderer.invoke("project-assets:import", payload),
  importProjectAssetBytes: (payload) =>
    ipcRenderer.invoke("project-assets:import-bytes", payload),
  deleteProjectAsset: (payload) =>
    ipcRenderer.invoke("project-assets:delete", payload),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
  getAssetPreview: (assetId) =>
    ipcRenderer.invoke("assets:preview", assetId),
  saveAssetAssignments: (
    payload: SaveAssetAssignmentsPayload
  ) =>
    ipcRenderer.invoke(
      "projects:save-asset-assignments",
      payload
    ),
  replaceTimelineAsset: (
    payload: ReplaceTimelineAssetPayload
  ) =>
    ipcRenderer.invoke(
      "project:replace-timeline-asset",
      payload
    ),

  updateTopicIntro: (
    payload: UpdateTopicIntroPayload
  ) =>
    ipcRenderer.invoke(
      "project:update-topic-intro",
      payload
    ),

  updateContent: (
    payload: UpdateContentPayload
  ) =>
    ipcRenderer.invoke(
      "project:update-content",
      payload
    ),

  resetContent: (projectId) =>
    ipcRenderer.invoke(
      "project:reset-content",
      projectId
    ),

  createProjectState: (projectId) =>
    ipcRenderer.invoke(
      "projects:create-state",
      projectId
    ),

  openProjectFolder: (projectId) =>
    ipcRenderer.invoke(
      "projects:open-folder",
      projectId
    ),

  getSettings: () =>
    ipcRenderer.invoke("settings:get"),

  saveSettings: (settings: AppSettings) =>
    ipcRenderer.invoke(
      "settings:save",
      settings
    ),

  getSpeechAbbreviations: () =>
    ipcRenderer.invoke("settings:get-abbreviations"),

  saveSpeechAbbreviations: (entries) =>
    ipcRenderer.invoke(
      "settings:save-abbreviations",
      entries
    ),

  listMemeCombos: () =>
    ipcRenderer.invoke("combos:list"),

  saveMemeCombo: (combo) =>
    ipcRenderer.invoke("combos:save", combo),

  deleteMemeCombo: (comboId) =>
    ipcRenderer.invoke("combos:delete", comboId),

  chooseSettingsDirectory: () =>
    ipcRenderer.invoke(
      "settings:choose-directory"
    )
};

contextBridge.exposeInMainWorld(
  "xamxixiu",
  api
);
