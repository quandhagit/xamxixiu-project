"use client";

import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from "react";
import { Redo2, Undo2 } from "lucide-react";
import type { Asset } from "../../../src/assets/library";
import type {
  ExportProgress,
  TimelineAssetTarget
} from "../../../src/electron/ipc-types";
import { canRemoveTimelineAsset } from "../../../src/timeline/replace-asset";
import { isBulkClearableOverlayClip } from "../../../src/timeline/comment-overlay-clips";
import {
  addCustomOverlay,
  customAddLabel,
  customKeepsSourceDuration,
  isCustomOverlay,
  replaceCustomOverlayFile
} from "../../../src/timeline/custom-overlay";
import type { ProjectState } from "../../../src/project/store";
import type { VideoTimeline } from "../../../src/types";
import type { CommentCaptureStyle } from "../../../src/capture-style";
import type { TopicTitleStyle } from "../../../src/topic-title-style";
import {
  IMAGE_EFFECT_LABELS,
  IMAGE_EFFECT_LIMITS,
  IMAGE_ENTRANCES,
  resolveClipImageEffect,
  type ImageEffectStyle
} from "../../../src/image-effect";
import type { WatermarkStyle } from "../../../src/watermark-style";
import type {
  TimelineClip,
  TimelineProject
} from "../../../src/timeline/project";
import {
  DEFAULT_AUTO_FORMAT
} from "../../../src/timeline/project";
import {
  applyComboToProject,
  clearComboOnProject,
  moveClip,
  removeClip,
  setClipAnimationDuration,
  /* setClipComboLocked, */
  setClipFades,
  setClipImageEffect,
  setClipVolume,
  setBackgroundStart,
  setClipPosition,
  setClipScale,
  setClipSfxOffset,
  /* splitClip, */
  trimClip
} from "./timeline-edit";
import {
  clipFlyUpDuration,
  clipHasTimedMotion
} from "../../../src/timeline/clip-motion";
import {
  BUILTIN_COMBOS,
  comboFromClip,
  CUSTOM_COMBO_ID,
  findCombo,
  isCustomCombo,
  type MemeCombo
} from "../../../src/timeline/meme-combo";
import { cloneTimelineProject } from "../../../src/timeline/project";
import {
  emptyTimelineHistory,
  pushHistory,
  redoHistory,
  timelineHotkey,
  timelineProjectsEqual,
  undoHistory,
  type TimelineHistory
} from "../../../src/timeline/history";
import {
  continueEditorBurst,
  EDITOR_BURST_MS,
  flushEditorBurst,
  type EditorBurst
} from "../../../src/timeline/persist";
import { HyperframesPlayer } from "./HyperframesPlayer";
import { computeWaveformPeaks } from "./waveform";
import {
  TOPIC_TITLE_MAX_LENGTH,
  TOPIC_TITLE_TRANSFORM_Y
} from "../../../src/timeline/topic-constants";
import {
  canMoveClipOnPreview,
  canResizeClipOnPreview,
  CLIP_SCALE_LIMITS
} from "../../../src/timeline/clip-position";
import {
  AssetPickerDialog
} from "./AssetPickerDialog";
import { BackgroundStartPicker } from "./BackgroundStartPicker";
import { ProjectAssetsPanel } from "../assets/ProjectAssetsPanel";
import { useProjectAssets } from "../assets/project-asset-import";
import { assetMediaSrc } from "./asset-media";
import {
  aiSuggestionsForTarget,
  assetsForTarget,
  customTrackForAsset,
  pickerTitle,
  projectAssetsForTarget,
  selectedAssetId
} from "./asset-picker";
import { probeMediaDuration } from "./media-duration";
import {
  clipCanRemove,
  clipChooseLabel,
  clipHasAssetPickerTarget,
  clipHasFadeControl,
  clipHasVolumeControl,
  findTrackClip,
  isAudioTrack,
  reactionAddLabel,
  reactionAddTargets,
  targetFromProjectClip,
  type TimelineTrackClip
} from "./timeline-tracks";
import { TimelineTracks } from "./TimelineTracks";
import { afterNextPaint, timelineBusyLabel } from "./timeline-ready";
import { useTimelinePreview } from "./use-timeline-preview";
import { useErrorToast } from "../app/ErrorToast";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { AiMemeProgressDialog } from "./AiMemeProgressDialog";
import { Textarea } from "../ui/Textarea";

const TIMELINE_PANE_MIN = 180;
const TIMELINE_PANE_DEFAULT = 300;
const PREVIEW_PANE_MIN = 140;
const TIMELINE_PANE_KEY = "xamxixiu.timelinePaneHeight";

function clampTimelinePaneHeight(
  height: number,
  layoutHeight: number
): number {
  const max = Math.max(TIMELINE_PANE_MIN, layoutHeight - PREVIEW_PANE_MIN);
  return Math.min(max, Math.max(TIMELINE_PANE_MIN, Math.round(height)));
}

interface TimelineWorkspaceProps {
  projectId: string;
  timeline?: VideoTimeline;
  timelineProject?: TimelineProject;
  previewAssets: Record<string, string>;
  captureStyle?: CommentCaptureStyle;
  titleStyle?: TopicTitleStyle;
  imageEffect?: ImageEffectStyle;
  watermarkStyle?: WatermarkStyle;
  analysis?: ProjectState["analysis"];
  reactions?: ProjectState["reactions"];
  visible?: boolean;
  loading: boolean;
  onProjectUpdated: (project: ProjectState) => Promise<void> | void;
  onTimelineProjectChange?: (
    project: TimelineProject
  ) => void | Promise<void>;
  onCreateTimeline: () => Promise<void>;
}

export function TimelineWorkspace({
  projectId,
  timeline,
  timelineProject,
  previewAssets,
  captureStyle,
  titleStyle,
  imageEffect,
  watermarkStyle,
  analysis,
  reactions,
  visible = true,
  loading,
  onProjectUpdated,
  onTimelineProjectChange,
  onCreateTimeline
}: TimelineWorkspaceProps): React.ReactElement {
  const [library, setLibrary] = useState<Asset[]>([]);
  const projectAssets = useProjectAssets(projectId, visible);
  const [target, setTarget] = useState<TimelineAssetTarget>();
  const [customSlot, setCustomSlot] = useState<{
    trackId: "meme" | "video" | "sfx";
    commentIndex: number;
    start: number;
  }>();
  const [beepSlot, setBeepSlot] = useState<{ start: number }>();
  const [customPick, setCustomPick] = useState<{
    mode: "add" | "replace";
    trackId: "meme" | "video" | "sfx";
    commentIndex?: number;
    start?: number;
    clipId?: string;
  }>();
  const [editingTitle, setEditingTitle] = useState<string>();
  const [replacing, setReplacing] = useState(false);
  const [suggestingMemes, setSuggestingMemes] = useState(false);
  const [memeStep, setMemeStep] = useState<"plan" | "rank">();
  /** Bumped on cancel so a late answer from a cancelled run is ignored. */
  const memeSuggestRunRef = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [editorMounted, setEditorMounted] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [editorSession, setEditorSession] = useState(projectId);
  if (editorSession !== projectId) {
    setEditorSession(projectId);
    setEditorMounted(false);
    setEditorReady(false);
  }
  const [history, setHistory] = useState<TimelineHistory>(emptyTimelineHistory);
  const [selectedClipId, setSelectedClipId] = useState<string>();
  const [zoom, setZoom] = useState(64);
  const [paneHeight, setPaneHeight] = useState(TIMELINE_PANE_DEFAULT);
  const layoutRef = useRef<HTMLDivElement>(null);
  const paneResize = useRef<{
    pointerId: number;
    originY: number;
    originHeight: number;
  } | null>(null);
  const [waveformPeaks, setWaveformPeaks] = useState<Record<string, number[]>>(
    {}
  );
  const [formatOpen, setFormatOpen] = useState(false);
  const [sceneGap, setSceneGap] = useState(
    timelineProject?.settings.sceneGap ?? DEFAULT_AUTO_FORMAT.sceneGap
  );
  const [userCombos, setUserCombos] = useState<MemeCombo[]>([]);
  const [exportOutput, setExportOutput] =
    useState<string>();
  const [exportProgress, setExportProgress] =
    useState<ExportProgress>();
  const setError = useErrorToast();
  const hasTimeline = Boolean(timeline);
  const warming = hasTimeline && !editorReady;
  const busy = loading || replacing || exporting || warming;
  const overlayLabel = timelineBusyLabel({
    loading,
    replacing,
    warming
  });
  const [draft, setDraft] = useState<TimelineProject | undefined>(
    timelineProject
  );
  const draftRef = useRef(draft);
  const historyRef = useRef(history);
  const draggingRef = useRef(false);
  const historySnapshotRef = useRef<TimelineProject | undefined>(undefined);
  const burstRef = useRef<EditorBurst<TimelineProject> | undefined>(undefined);
  const burstTimerRef = useRef<number | undefined>(undefined);
  const saveQueueRef = useRef(Promise.resolve());
  const editorProject = draft ?? timelineProject;
  const preview = useTimelinePreview({
    duration: editorProject?.totalDuration ?? timeline?.totalDuration,
    active: visible
  });

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current) {
        window.clearTimeout(burstTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setHistory(emptyTimelineHistory());
    burstRef.current = undefined;
    if (burstTimerRef.current) {
      window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = undefined;
    }
  }, [projectId]);

  useEffect(() => {
    const raw = window.localStorage.getItem(TIMELINE_PANE_KEY);
    const value = Number(raw);
    if (Number.isFinite(value) && value >= TIMELINE_PANE_MIN) {
      setPaneHeight(value);
    }
  }, []);

  useEffect(() => {
    if (draggingRef.current) {
      return;
    }
    setDraft(timelineProject);
  }, [timelineProject]);

  const audioSignature = useMemo(() => {
    if (!editorProject) {
      return "";
    }
    return [
      ...new Set(
        editorProject.clips
          .filter((clip) => isAudioTrack(clip.trackId) && clip.file)
          .map((clip) => clip.file)
      )
    ].join("\0");
  }, [editorProject]);

  useEffect(() => {
    if (!visible || !audioSignature || !editorMounted) {
      return;
    }
    const audioFiles = audioSignature.split("\0").filter(Boolean);
    void Promise.all(
      audioFiles.map(async (file) => {
        const url = previewAssets[file];
        if (!url) {
          return [file, []] as const;
        }
        return [file, await computeWaveformPeaks(url)] as const;
      })
    ).then((entries) => {
      setWaveformPeaks(Object.fromEntries(entries));
    });
  }, [visible, audioSignature, previewAssets, editorMounted]);

  useEffect(() => {
    if (!visible || !editorMounted) {
      return;
    }
    void window.xamxixiu.listAssets().then(setLibrary).catch(() => {
      setLibrary([]);
    });
    if (typeof window.xamxixiu.listMemeCombos === "function") {
      void window.xamxixiu.listMemeCombos().then(setUserCombos).catch(() => {
        setUserCombos([]);
      });
    }
  }, [visible, editorMounted]);

  useEffect(() => {
    if (!visible || !hasTimeline || editorMounted) {
      return;
    }
    return afterNextPaint(() => {
      startTransition(() => {
        setEditorMounted(true);
      });
    });
  }, [visible, hasTimeline, editorMounted, projectId]);

  useEffect(() => {
    if (!editorMounted || editorReady) {
      return;
    }
    return afterNextPaint(() => {
      setEditorReady(true);
    });
  }, [editorMounted, editorReady]);

  const customPickerTarget: TimelineAssetTarget | undefined = customPick
    ? customPick.trackId === "sfx"
      ? { kind: "sfx", commentIndex: customPick.commentIndex ?? 0 }
      : customPick.trackId === "video"
        ? { kind: "video", commentIndex: customPick.commentIndex ?? 0 }
        : { kind: "meme", commentIndex: customPick.commentIndex ?? 0 }
    : undefined;
  const pickerTarget = customPickerTarget ?? target;
  const pickerAssets = useMemo(
    () => (pickerTarget ? assetsForTarget(library, pickerTarget) : []),
    [library, pickerTarget]
  );
  const pickerAi = useMemo(
    () =>
      aiSuggestionsForTarget(
        customPick ? undefined : pickerTarget,
        analysis,
        pickerAssets
      ),
    [customPick, pickerTarget, analysis, pickerAssets]
  );
  const pickerProjectAssets = useMemo(
    () =>
      pickerTarget
        ? projectAssetsForTarget(projectAssets.assets, pickerTarget)
        : [],
    [projectAssets.assets, pickerTarget]
  );
  const pickerShowsProject =
    !!pickerTarget &&
    pickerTarget.kind !== "background" &&
    pickerTarget.kind !== "music" &&
    pickerTarget.kind !== "topic-title";
  const selectedEditorClip = selectedClipId
    ? (draftRef.current ?? timelineProject)?.clips.find(
      (clip) => clip.id === selectedClipId
    )
    : undefined;

  /** What clicking a project asset does right now, if anything. */
  function projectAssetUse(asset: Asset):
    | { label: string; run: () => void }
    | undefined {
    const track = customTrackForAsset(asset);
    if (customSlot && !selectedClipId) {
      if (customSlot.trackId !== track) {
        return undefined;
      }
      return {
        label: "Thêm vào chỗ đã chọn",
        run: () =>
          void commitCustomAsset(asset, {
            mode: "add",
            trackId: track,
            commentIndex: customSlot.commentIndex,
            start: customSlot.start
          })
      };
    }
    const clip = selectedEditorClip;
    if (!clip) {
      return undefined;
    }
    if (isCustomOverlay(clip)) {
      if (clip.trackId !== track) {
        return undefined;
      }
      return {
        label: "Thay clip đang chọn",
        run: () =>
          void commitCustomAsset(asset, {
            mode: "replace",
            trackId: track,
            clipId: clip.id,
            commentIndex: clip.commentIndex ?? undefined
          })
      };
    }
    const clipTarget = targetFromProjectClip(clip);
    if (
      !clipTarget ||
      projectAssetsForTarget([asset], clipTarget).length === 0
    ) {
      return undefined;
    }
    return {
      label: "Thay clip đang chọn",
      run: () => void replaceAsset(clipTarget, asset.id)
    };
  }

  const panelUseLabel = customSlot && !selectedClipId
    ? "Thêm vào chỗ đã chọn"
    : selectedEditorClip
      ? "Thay clip đang chọn"
      : undefined;

  function dropProjectAsset(next: {
    assetId: string;
    time: number;
    commentIndex: number;
  }): void {
    const asset = projectAssets.assets.find((item) => item.id === next.assetId);
    if (!asset) {
      return;
    }
    setTarget(undefined);
    setCustomSlot(undefined);
    setBeepSlot(undefined);
    void commitCustomAsset(asset, {
      mode: "add",
      trackId: customTrackForAsset(asset),
      commentIndex: next.commentIndex,
      start: next.time
    });
  }

  async function updateTopicIntro(update: {
    topicTitle?: string;
    enabled?: boolean;
  }): Promise<void> {
    setEditingTitle(undefined);
    setReplacing(true);
    setError(undefined);
    try {
      if (typeof window.xamxixiu.updateTopicIntro !== "function") {
        throw new Error(
          "Cần restart app để sửa topic title trên timeline."
        );
      }
      const previous = draftRef.current ?? timelineProject;
      const project = await window.xamxixiu.updateTopicIntro({
        projectId,
        ...update
      });
      if (previous) {
        setHistory((current) => pushHistory(current, previous));
      }
      await onProjectUpdated(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể cập nhật topic title."
      );
    } finally {
      setReplacing(false);
    }
  }

  async function replaceAsset(
    selected: TimelineAssetTarget,
    assetId: string | null
  ): Promise<void> {
    setTarget(undefined);
    setReplacing(true);
    setError(undefined);
    try {
      const previous = draftRef.current ?? timelineProject;
      const project = await window.xamxixiu.replaceTimelineAsset({
        projectId,
        target: selected,
        assetId
      });
      if (previous) {
        setHistory((current) => pushHistory(current, previous));
      }
      await onProjectUpdated(project);
    } catch (reason: unknown) {
      if (assetId) {
        setTarget(selected);
      }
      setError(
        reason instanceof Error
          ? reason.message
          : assetId
            ? "Không thể đổi asset trên timeline."
            : "Không thể gỡ asset khỏi timeline."
      );
    } finally {
      setReplacing(false);
    }
  }

  async function exportVideo(): Promise<void> {
    setError(undefined);
    setExporting(true);
    const stopProgress =
      window.xamxixiu.onExportProgress(
        setExportProgress
      );
    try {
      const output = await window.xamxixiu.exportVideo(
        projectId
      );
      if (output) {
        setExportOutput(output);
      }
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Xuất video thất bại."
      );
    } finally {
      stopProgress();
      setExporting(false);
      setExportProgress(undefined);
    }
  }

  function applyDraft(next: TimelineProject): void {
    if (draftRef.current && timelineProjectsEqual(draftRef.current, next)) {
      return;
    }
    draftRef.current = next;
    setDraft(next);
  }

  function writeTimeline(next: TimelineProject): Promise<void> {
    const previewReady = Promise.resolve(
      onTimelineProjectChange?.(next)
    ).then(() => undefined);
    if (typeof window.xamxixiu.saveTimelineProject !== "function") {
      setError("Cần restart app để lưu timeline editor.");
      return previewReady;
    }
    saveQueueRef.current = saveQueueRef.current
      .then(async () => {
        const latest = draftRef.current ?? next;
        await window.xamxixiu.saveTimelineProject({
          projectId,
          timelineProject: latest
        });
      })
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error
            ? reason.message
            : "Không thể lưu timeline."
        );
      });
    return previewReady;
  }

  function commitBurstIfAny(): void {
    if (burstTimerRef.current) {
      window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = undefined;
    }
    const burst = flushEditorBurst(
      burstRef.current,
      timelineProjectsEqual
    );
    burstRef.current = undefined;
    if (!burst) {
      return;
    }
    const draft = draftRef.current;
    if (draft && !timelineProjectsEqual(draft, burst.latest)) {
      return;
    }
    setHistory((current) => pushHistory(current, burst.origin));
    writeTimeline(burst.latest);
  }

  function persistEditor(
    next: TimelineProject,
    recordHistory = true
  ): Promise<void> {
    commitBurstIfAny();
    const previous = draftRef.current ?? timelineProject;
    if (
      recordHistory &&
      previous &&
      timelineProjectsEqual(previous, next)
    ) {
      return Promise.resolve();
    }
    if (recordHistory && previous) {
      setHistory((current) => pushHistory(current, previous));
    }
    applyDraft(next);
    return writeTimeline(next);
  }

  async function commitCustomAsset(
    asset: Asset,
    pick: typeof customPick = customPick
  ): Promise<void> {
    const current = draftRef.current ?? timelineProject;
    setCustomPick(undefined);
    setCustomSlot(undefined);
    if (!pick || !current) {
      return;
    }
    setReplacing(true);
    try {
      const keep = customKeepsSourceDuration({
        origin: "custom",
        trackId: pick.trackId,
        file: asset.file
      });
      const duration = keep
        ? await probeMediaDuration(assetMediaSrc(asset.id))
        : undefined;
      if (
        pick.mode === "add" &&
        pick.commentIndex !== undefined &&
        pick.start !== undefined
      ) {
        await persistEditor(
          addCustomOverlay(current, {
            trackId: pick.trackId,
            file: asset.file,
            commentIndex: pick.commentIndex,
            start: pick.start,
            duration
          })
        );
        return;
      }
      if (pick.mode === "replace" && pick.clipId) {
        await persistEditor(
          replaceCustomOverlayFile(current, pick.clipId, asset.file, duration)
        );
      }
    } finally {
      setReplacing(false);
    }
  }

  function persistDraftBurst(next: TimelineProject): void {
    const origin =
      burstRef.current?.origin ?? draftRef.current ?? timelineProject;
    if (!origin) {
      return;
    }
    burstRef.current = continueEditorBurst(
      burstRef.current,
      origin,
      next
    );
    applyDraft(next);
    onTimelineProjectChange?.(next);
    if (burstTimerRef.current) {
      window.clearTimeout(burstTimerRef.current);
    }
    burstTimerRef.current = window.setTimeout(() => {
      commitBurstIfAny();
    }, EDITOR_BURST_MS);
  }

  function removeTrackClip(clip: TimelineTrackClip): void {
    if (selectedClipId === clip.id) {
      setSelectedClipId(undefined);
    }
    if (clip.trackId === "beep" || clip.origin === "custom") {
      const current = draftRef.current ?? timelineProject;
      if (!current) {
        return;
      }
      persistEditor(removeClip(current, clip.id));
      return;
    }
    if (!clip.target) {
      return;
    }
    if (clip.target.kind === "topic-title") {
      void updateTopicIntro({ enabled: false });
      return;
    }
    void replaceAsset(clip.target, null);
  }

  async function undoEdit(): Promise<void> {
    const current = draftRef.current ?? timelineProject;
    if (!current) {
      return;
    }
    const result = undoHistory(historyRef.current, current);
    if (!result) {
      return;
    }
    setHistory(result.history);
    persistEditor(result.present, false);
  }

  async function redoEdit(): Promise<void> {
    const current = draftRef.current ?? timelineProject;
    if (!current) {
      return;
    }
    const result = redoHistory(historyRef.current, current);
    if (!result) {
      return;
    }
    setHistory(result.history);
    persistEditor(result.present, false);
  }

  async function runAutoFormat(): Promise<void> {
    setReplacing(true);
    setError(undefined);
    try {
      const previous = draftRef.current ?? timelineProject;
      const project = await window.xamxixiu.autoFormatTimeline({
        projectId,
        settings: {
          ...(editorProject?.settings ?? DEFAULT_AUTO_FORMAT),
          sceneGap: Math.max(0, sceneGap)
        }
      });
      if (previous) {
        setHistory((current) => pushHistory(current, previous));
      }
      await onProjectUpdated(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : "Auto format thất bại."
      );
    } finally {
      setReplacing(false);
    }
  }

  async function addBeepAt(start: number): Promise<void> {
    setBeepSlot(undefined);
    setReplacing(true);
    setError(undefined);
    try {
      const previous = draftRef.current ?? timelineProject;
      const project = await window.xamxixiu.addBeep({
        projectId,
        start
      });
      if (previous) {
        setHistory((current) => pushHistory(current, previous));
      }
      await onProjectUpdated(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : "Không thêm được beep."
      );
    } finally {
      setReplacing(false);
    }
  }

  useEffect(() => {
    if (
      !suggestingMemes ||
      typeof window.xamxixiu.onSuggestMemesProgress !== "function"
    ) {
      return;
    }
    return window.xamxixiu.onSuggestMemesProgress((progress) => {
      if (progress.projectId === projectId) {
        setMemeStep(progress.step);
      }
    });
  }, [suggestingMemes, projectId]);

  async function suggestTimelineMemes(): Promise<void> {
    const run = memeSuggestRunRef.current + 1;
    memeSuggestRunRef.current = run;
    setReplacing(true);
    setMemeStep(undefined);
    setSuggestingMemes(true);
    setError(undefined);
    try {
      const previous = draftRef.current ?? timelineProject;
      const project = await window.xamxixiu.suggestMemes(projectId);
      if (run !== memeSuggestRunRef.current) {
        return;
      }
      if (previous) {
        setHistory((current) => pushHistory(current, previous));
      }
      await onProjectUpdated(project);
    } catch (reason: unknown) {
      if (run !== memeSuggestRunRef.current) {
        return;
      }
      setError(
        reason instanceof Error ? reason.message : "AI chọn meme thất bại."
      );
    } finally {
      if (run === memeSuggestRunRef.current) {
        setReplacing(false);
        setSuggestingMemes(false);
      }
    }
  }

  async function cancelTimelineMemes(): Promise<void> {
    const run = memeSuggestRunRef.current;
    let stopped = true;
    if (typeof window.xamxixiu.cancelSuggestMemes === "function") {
      // false: the AI already answered and the result is being saved, so
      // keep waiting for it rather than showing a timeline that is out of date.
      stopped = await window.xamxixiu
        .cancelSuggestMemes(projectId)
        .catch(() => true);
    }
    if (!stopped || run !== memeSuggestRunRef.current) {
      return;
    }
    memeSuggestRunRef.current = run + 1;
    setReplacing(false);
    setSuggestingMemes(false);
  }

  async function clearTimelineMemes(): Promise<void> {
    setReplacing(true);
    setError(undefined);
    try {
      if (typeof window.xamxixiu.clearCommentMemes !== "function") {
        throw new Error("Cần restart app để gỡ hết meme/SFX.");
      }
      const previous = draftRef.current ?? timelineProject;
      const project = await window.xamxixiu.clearCommentMemes(projectId);
      if (previous) {
        setHistory((current) => pushHistory(current, previous));
      }
      await onProjectUpdated(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : "Không gỡ được meme/SFX."
      );
    } finally {
      setReplacing(false);
    }
  }

  useEffect(() => {
    if (replacing || loading || warming) {
      preview.setPreviewPlaying(false);
    }
  }, [replacing, loading, warming]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    function onKeyDown(event: KeyboardEvent): void {
      const action = timelineHotkey(event);
      if (!action) {
        return;
      }
      event.preventDefault();
      if (busy) {
        return;
      }
      if (action === "undo") {
        void undoEdit();
        return;
      }
      if (action === "redo") {
        void redoEdit();
        return;
      }
      if (action !== "delete") {
        return;
      }
      const current = draftRef.current ?? timelineProject;
      if (!current || !selectedClipId) {
        return;
      }
      const clip = findTrackClip(current, selectedClipId);
      if (!clip || !clipCanRemove(clip)) {
        return;
      }
      removeTrackClip(clip);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, busy, projectId, history, timelineProject, selectedClipId]);

  function movePaneResize(event: PointerEvent): void {
    const current = paneResize.current;
    const layout = layoutRef.current;
    if (
      !current ||
      event.pointerId !== current.pointerId ||
      !layout
    ) {
      return;
    }
    setPaneHeight(
      clampTimelinePaneHeight(
        current.originHeight + (current.originY - event.clientY),
        layout.clientHeight
      )
    );
  }

  function endPaneResize(event: PointerEvent): void {
    const current = paneResize.current;
    if (!current || event.pointerId !== current.pointerId) {
      return;
    }
    const layout = layoutRef.current;
    const next = layout
      ? clampTimelinePaneHeight(
        current.originHeight + (current.originY - event.clientY),
        layout.clientHeight
      )
      : paneHeight;
    paneResize.current = null;
    window.removeEventListener("pointermove", movePaneResize, true);
    window.removeEventListener("pointerup", endPaneResize, true);
    window.removeEventListener("pointercancel", endPaneResize, true);
    setPaneHeight(next);
    window.localStorage.setItem(TIMELINE_PANE_KEY, String(next));
  }

  function beginPaneResize(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (event.button !== 0) {
      return;
    }
    const layout = layoutRef.current;
    if (!layout) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    paneResize.current = {
      pointerId: event.pointerId,
      originY: event.clientY,
      originHeight: paneHeight
    };
    window.addEventListener("pointermove", movePaneResize, true);
    window.addEventListener("pointerup", endPaneResize, true);
    window.addEventListener("pointercancel", endPaneResize, true);
  }

  const toolbar = (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-sidebar px-2 py-1">
      <button
        type="button"
        title="Undo (Ctrl+Z)"
        aria-label="Undo (Ctrl+Z)"
        disabled={busy || history.past.length === 0}
        onClick={() => void undoEdit()}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-elevated hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <Undo2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Redo (Ctrl+Y)"
        aria-label="Redo (Ctrl+Y)"
        disabled={busy || history.future.length === 0}
        onClick={() => void redoEdit()}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-elevated hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <Redo2 className="h-3.5 w-3.5" />
      </button>
      <span className="text-[11px] text-ink-3">Zoom</span>
      <input
        type="range"
        min={24}
        max={140}
        value={zoom}
        onChange={(event) => setZoom(Number(event.target.value))}
      />
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void suggestTimelineMemes()}
        >
          AI chọn meme
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={
            busy ||
            !editorProject?.clips.some((clip) =>
              isBulkClearableOverlayClip(clip)
            )
          }
          onClick={() => void clearTimelineMemes()}
        >
          Gỡ hết meme/SFX
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || !editorProject}
          onClick={() => setFormatOpen((open) => !open)}
        >
          Auto format
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void onCreateTimeline()}
        >
          {loading
            ? "Đang tạo..."
            : timeline
              ? "Tạo lại timeline"
              : "Create timeline"}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !timeline}
          onClick={() => void exportVideo()}
        >
          {exporting ? "Đang xuất..." : "Xuất video"}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {overlayLabel ? (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-app/70"
          aria-busy="true"
          aria-live="polite"
        >
          <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-[13px] text-ink">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink-3 border-t-accent" />
            {overlayLabel}
          </div>
        </div>
      ) : null}
      {exporting && exportProgress ? (
        <div className="shrink-0 border-b border-line px-2 py-1.5">
          <div className="h-1 overflow-hidden rounded-sm bg-elevated">
            <div
              className="h-full bg-accent transition-[width] duration-200"
              style={{
                width: `${Math.max(2, exportProgress.percent)}%`
              }}
            />
          </div>
          <p className="mt-1 text-[11px] text-ink-3">
            {exportProgress.phase === "preparing"
              ? "Đang chuẩn bị media..."
              : exportProgress.phase === "done"
                ? "Hoàn tất xuất video."
                : `Đang render ${exportProgress.percent}%${exportProgress.time !== undefined &&
                  exportProgress.duration
                  ? ` · ${exportProgress.time.toFixed(1)}s / ${exportProgress.duration.toFixed(1)}s`
                  : ""
                }`}
          </p>
        </div>
      ) : null}

      {timeline && editorMounted ? (
        <div
          ref={layoutRef}
          className="flex min-h-0 flex-1 flex-col gap-2 p-2"
        >
          <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
            <ProjectAssetsPanel
              state={projectAssets}
              active={visible}
              useLabel={panelUseLabel}
              canUse={(asset) => Boolean(projectAssetUse(asset))}
              onUse={(asset) => projectAssetUse(asset)?.run()}
            />
            <HyperframesPlayer
              project={editorProject}
              assets={previewAssets}
              currentTime={preview.previewTime}
              timeRef={preview.previewTimeRef}
              subscribeTime={preview.subscribePreview}
              playing={preview.previewPlaying}
              selectedClipId={selectedClipId}
              captureStyle={captureStyle}
              titleStyle={titleStyle}
              imageEffect={imageEffect}
              watermarkStyle={watermarkStyle}
              onToggle={preview.togglePreview}
              onSeek={preview.setPreviewTime}
              onScrubbingChange={preview.setPreviewScrubbing}
              onSelectClip={setSelectedClipId}
              onPositionCommit={(clipId, x, y) => {
                const current = draftRef.current ?? editorProject;
                if (!current) {
                  return;
                }
                persistEditor(setClipPosition(current, clipId, x, y));
              }}
              onScaleCommit={(clipId, scale) => {
                const current = draftRef.current ?? editorProject;
                if (!current) {
                  return;
                }
                persistEditor(setClipScale(current, clipId, scale));
              }}
            />
            <div className="min-w-0 flex-1 space-y-2 overflow-y-auto">
              {formatOpen ? (
                <div className="rounded-lg border border-line bg-panel p-2.5">
                  <p className="text-[12px] font-medium text-ink">Auto format</p>
                  <label className="mt-2 block text-[11px] text-ink-2">
                    Khoảng cách scene (s)
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={sceneGap}
                      disabled={busy}
                      className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
                      onChange={(event) =>
                        setSceneGap(Number(event.target.value))
                      }
                    />
                  </label>
                  <Button
                    size="sm"
                    className="mt-2"
                    disabled={busy || !editorProject}
                    onClick={() => void runAutoFormat()}
                  >
                    Áp dụng
                  </Button>
                </div>
              ) : null}
              {exportOutput && (
                <div className="rounded-lg border border-line bg-panel p-2.5">
                  <p className="text-[11px] text-ink-3">Video đã xuất</p>
                  <p className="mt-1 break-all text-[12px] text-ink">
                    {exportOutput}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    onClick={() =>
                      void window.xamxixiu.showItemInFolder(exportOutput)
                    }
                  >
                    Mở thư mục
                  </Button>
                </div>
              )}
              {customSlot && !selectedClipId ? (
                <div
                  data-keep-selection=""
                  className="rounded-lg border border-line bg-panel p-2.5"
                >
                  <p className="text-[12px] font-medium text-ink">Custom overlay</p>
                  <Button
                    size="sm"
                    className="mt-2"
                    disabled={busy}
                    onClick={() => {
                      setTarget(undefined);
                      setCustomPick({
                        mode: "add",
                        trackId: customSlot.trackId,
                        commentIndex: customSlot.commentIndex,
                        start: customSlot.start
                      });
                    }}
                  >
                    {customAddLabel(customSlot.trackId)}
                  </Button>
                </div>
              ) : null}
              {beepSlot && !selectedClipId ? (
                <div
                  data-keep-selection=""
                  className="rounded-lg border border-line bg-panel p-2.5"
                >
                  <p className="text-[12px] font-medium text-ink">Beep</p>
                  <Button
                    size="sm"
                    className="mt-2"
                    disabled={busy}
                    onClick={() => void addBeepAt(beepSlot.start)}
                  >
                    Thêm beep
                  </Button>
                </div>
              ) : null}
              {selectedClipId && editorProject ? (
                <ClipFadePanel
                  project={editorProject}
                  clipId={selectedClipId}
                  imageEffect={imageEffect}
                  disabled={busy}
                  userCombos={userCombos}
                  onCombosChange={setUserCombos}
                  onChange={(next) => persistEditor(next)}
                  onDraftChange={persistDraftBurst}
                  onFlushDraft={commitBurstIfAny}
                  projectId={projectId}
                  onShowBackgroundStart={() => preview.setPreviewTime(0)}
                  onChooseCustom={(clip) => {
                    if (
                      clip.trackId !== "meme" &&
                      clip.trackId !== "video" &&
                      clip.trackId !== "sfx"
                    ) {
                      return;
                    }
                    setTarget(undefined);
                    setCustomSlot(undefined);
                    setBeepSlot(undefined);
                    setCustomPick({
                      mode: "replace",
                      trackId: clip.trackId,
                      clipId: clip.id,
                      commentIndex: clip.commentIndex ?? undefined
                    });
                  }}
                  onChoose={(clipTarget) => {
                    if (clipTarget.kind !== "topic-title") {
                      setCustomSlot(undefined);
                      setBeepSlot(undefined);
                      setCustomPick(undefined);
                      setTarget(clipTarget);
                      return;
                    }
                    if (timeline?.topicIntro) {
                      setEditingTitle(
                        analysis?.topicTitle ?? timeline.topicIntro.title
                      );
                      return;
                    }
                    if (analysis?.topicTitle?.trim()) {
                      void updateTopicIntro({ enabled: true });
                      return;
                    }
                    setEditingTitle(analysis?.topicTitle ?? "");
                  }}
                  onRemove={removeTrackClip}
                /* onSplit={() => {
                  if (!editorProject) {
                    return;
                  }
                  persistEditor(
                    splitClip(editorProject, selectedClipId, preview.previewTime)
                  );
                }} */
                />
              ) : null}
            </div>
          </div>
          <div
            className="relative flex min-h-0 shrink-0 flex-col overflow-hidden rounded-lg border border-line"
            style={{ height: paneHeight }}
          >
            <button
              type="button"
              aria-label="Kéo để đổi chiều cao timeline"
              className="absolute inset-x-0 top-0 z-10 h-2 cursor-ns-resize bg-transparent"
              onPointerDown={beginPaneResize}
            />
            <div className="flex min-h-0 flex-1 flex-col gap-0.5">
              {toolbar}
              <TimelineTracks
                timeline={timeline}
                timelineProject={editorProject}
                previewTime={preview.previewTime}
                previewTimeRef={preview.previewTimeRef}
                subscribePreview={preview.subscribePreview}
                pixelsPerSecond={zoom}
                selectedClipId={selectedClipId}
                waveformPeaks={waveformPeaks}
                disabled={busy}
                onSeek={(time) => {
                  preview.setPreviewPlaying(false);
                  preview.setPreviewTime(time);
                }}
                onRemoveClip={removeTrackClip}
                onSelectClip={(clipId) => {
                  setSelectedClipId(clipId);
                  if (clipId) {
                    setCustomSlot(undefined);
                    setBeepSlot(undefined);
                  }
                }}
                customPending={Boolean(customSlot || beepSlot)}
                onClearCustom={() => {
                  setCustomSlot(undefined);
                  setBeepSlot(undefined);
                  setCustomPick((current) =>
                    current?.mode === "add" ? undefined : current
                  );
                }}
                onAddCustom={({ trackId, time, commentIndex }) => {
                  setTarget(undefined);
                  setCustomPick(undefined);
                  setSelectedClipId(undefined);
                  setBeepSlot(undefined);
                  setCustomSlot({
                    trackId,
                    start: time,
                    commentIndex
                  });
                }}
                onDropAsset={dropProjectAsset}
                onAddBeep={(time) => {
                  setTarget(undefined);
                  setCustomPick(undefined);
                  setSelectedClipId(undefined);
                  setCustomSlot(undefined);
                  setBeepSlot({ start: time });
                }}
                onDragStart={() => {
                  draggingRef.current = true;
                  preview.setPreviewPlaying(false);
                  const current = draftRef.current ?? timelineProject;
                  if (current) {
                    historySnapshotRef.current = cloneTimelineProject(current);
                  }
                }}
                onMoveClip={(clipId, start) => {
                  const current = draftRef.current ?? timelineProject;
                  if (!current) {
                    return;
                  }
                  applyDraft(moveClip(current, clipId, start));
                }}
                onTrimClip={(clipId, edge, time) => {
                  const current = draftRef.current ?? timelineProject;
                  if (!current) {
                    return;
                  }
                  applyDraft(trimClip(current, clipId, edge, time));
                }}
                framed={false}
                onDragEnd={() => {
                  draggingRef.current = false;
                  const snapshot = historySnapshotRef.current;
                  historySnapshotRef.current = undefined;
                  const next = draftRef.current;
                  if (!next) {
                    return;
                  }
                  if (snapshot && !timelineProjectsEqual(snapshot, next)) {
                    setHistory((current) => pushHistory(current, snapshot));
                  }
                  persistEditor(next, false);
                }}
              />
            </div>
          </div>
        </div>
      ) : timeline ? (
        <div className="min-h-0 flex-1" />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 p-2">
          <div className="overflow-hidden rounded-lg border border-line">
            {toolbar}
          </div>
          <p className="rounded-lg border border-dashed border-line bg-panel p-6 text-[13px] text-ink-3">
            Chưa có timeline. Bấm Create timeline sau khi voice đã sẵn sàng.
          </p>
        </div>
      )}

      <AiMemeProgressDialog
        open={suggestingMemes}
        commentCount={analysis?.reactions?.length}
        step={memeStep}
        onCancel={() => void cancelTimelineMemes()}
      />

      <Dialog
        open={editingTitle !== undefined}
        onClose={() => setEditingTitle(undefined)}
        className="max-w-lg p-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium text-ink">Topic title</h3>
          <span className="text-[11px] text-ink-3">
            {editingTitle?.length ?? 0}/{TOPIC_TITLE_MAX_LENGTH}
          </span>
        </div>
        <Textarea
          value={editingTitle ?? ""}
          maxLength={TOPIC_TITLE_MAX_LENGTH}
          autoFocus
          onChange={(event) => setEditingTitle(event.target.value)}
          className="mt-3 min-h-[96px] leading-5"
          placeholder="Nhập topic title..."
        />
        <p className="mt-2 text-[12px] text-ink-3">
          Nếu đã generate title voice, hãy generate lại ở bước Voice.
        </p>
        <div className="mt-4 flex justify-end gap-1.5">
          {timeline?.topicIntro ? (
            <Button
              variant="danger"
              size="sm"
              className="mr-auto"
              disabled={busy}
              onClick={() => void updateTopicIntro({ enabled: false })}
            >
              Gỡ khỏi timeline
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setEditingTitle(undefined)}
          >
            Hủy
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={busy || !editingTitle?.trim()}
            onClick={() =>
              void updateTopicIntro({
                topicTitle: editingTitle ?? "",
                enabled: true
              })
            }
          >
            Lưu
          </Button>
        </div>
      </Dialog>

      <AssetPickerDialog
        open={Boolean(pickerTarget)}
        title={pickerTarget ? pickerTitle(pickerTarget) : ""}
        assets={pickerAssets}
        aiBeats={pickerAi.beats}
        aiSuggestions={pickerAi.suggestions}
        projectAssets={pickerShowsProject ? pickerProjectAssets : undefined}
        onChooseProjectFiles={() => {
          const kind =
            pickerTarget?.kind === "sfx"
              ? "audio"
              : pickerTarget?.kind === "video"
                ? "video"
                : pickerTarget?.kind === "meme"
                  ? "image"
                  : undefined;
          void projectAssets.chooseFiles(kind);
        }}
        onDropProjectFiles={(files) => void projectAssets.importFiles(files)}
        selectedId={
          customPick
            ? undefined
            : target
              ? selectedAssetId(target, analysis, reactions, {
                clips: (draftRef.current ?? timelineProject)?.clips,
                assets: [...pickerAssets, ...pickerProjectAssets]
              })
              : undefined
        }
        onClose={() => {
          setTarget(undefined);
          setCustomPick(undefined);
        }}
        onSelect={(asset) => {
          if (customPick) {
            void commitCustomAsset(asset);
            return;
          }
          if (!target) {
            return;
          }
          void replaceAsset(target, asset.id);
        }}
        onRemove={
          !customPick &&
            target &&
            canRemoveTimelineAsset(target) &&
            selectedAssetId(target, analysis, reactions, {
              clips: (draftRef.current ?? timelineProject)?.clips,
              assets: [...pickerAssets, ...pickerProjectAssets]
            })
            ? () => void replaceAsset(target, null)
            : undefined
        }
      />
    </div>
  );
}

function ClipFadePanel({
  project,
  clipId,
  imageEffect,
  disabled,
  userCombos,
  onCombosChange,
  onChange,
  onDraftChange,
  onFlushDraft,
  projectId,
  onShowBackgroundStart,
  onChoose,
  onChooseCustom,
  onRemove
  /* , onSplit */
}: {
  project: TimelineProject;
  clipId: string;
  imageEffect?: ImageEffectStyle;
  disabled: boolean;
  userCombos: MemeCombo[];
  onCombosChange: (combos: MemeCombo[]) => void;
  onChange: (project: TimelineProject) => void;
  onDraftChange?: (project: TimelineProject) => void;
  onFlushDraft?: () => void;
  projectId: string;
  /** Jump the preview to where the background starts showing. */
  onShowBackgroundStart?: () => void;
  onChoose: (target: TimelineAssetTarget) => void;
  onChooseCustom?: (clip: TimelineClip) => void;
  onRemove: (clip: TimelineTrackClip) => void;
  /* onSplit: () => void; */
}): React.ReactElement | null {
  const trackClip = findTrackClip(project, clipId);
  const clip = project.clips.find((item) => item.id === clipId);
  const [comboName, setComboName] = useState("");
  const draftChange = onDraftChange ?? onChange;
  if (!trackClip && !clip) {
    return null;
  }
  const pickerTarget = trackClip?.target;
  const canChoose = Boolean(
    pickerTarget && trackClip && clipHasAssetPickerTarget(trackClip)
  );
  const removable = trackClip ? clipCanRemove(trackClip) : false;
  const addTargets = reactionAddTargets({
    trackId: clip?.trackId ?? trackClip?.trackId ?? "",
    commentIndex: clip?.commentIndex
  });

  if (!clip) {
    return (
      <div
        data-keep-selection=""
        className="rounded-lg border border-line bg-panel p-2.5"
      >
        <p className="text-[12px] font-medium text-ink">
          {trackClip?.label ?? "Clip"}
        </p>
        {trackClip?.target && clipHasAssetPickerTarget(trackClip) ? (
          <Button
            size="sm"
            className="mt-2"
            disabled={disabled}
            onClick={() => onChoose(trackClip.target!)}
          >
            {clipChooseLabel(trackClip.target)}
          </Button>
        ) : null}
        {addTargets.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {addTargets.map((target) => (
              <Button
                key={target.kind}
                size="sm"
                disabled={disabled}
                onClick={() => onChoose(target)}
              >
                {reactionAddLabel(target)}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  const imageMeme =
    clip.trackId === "meme" &&
    clip.kind !== "video" &&
    clip.commentIndex !== undefined &&
    clip.commentIndex !== null;
  const videoMeme = clip.trackId === "video";
  const commentImage = clip.trackId === "images";
  const clipImageEffect = commentImage
    ? resolveClipImageEffect(clip, imageEffect)
    : undefined;
  const customOverlay = isCustomOverlay(clip);
  const custom = isCustomCombo(clip, userCombos);
  const selectedComboId = custom
    ? CUSTOM_COMBO_ID
    : (clip.comboId ?? "none");
  const namedCombo = findCombo(clip.comboId, userCombos);
  const positionX = clip.x ?? 0;
  const positionY =
    clip.y ??
    (clip.trackId === "title-card" ? TOPIC_TITLE_TRANSFORM_Y : 0);

  async function saveCurrentCombo(): Promise<void> {
    if (!clip) {
      return;
    }
    const combo = comboFromClip(clip, comboName);
    if (!combo || typeof window.xamxixiu.saveMemeCombo !== "function") {
      return;
    }
    const next = await window.xamxixiu.saveMemeCombo(combo);
    onCombosChange(next);
    setComboName("");
    onChange(applyComboToProject(project, clipId, combo));
  }

  return (
    <div
      data-keep-selection=""
      className="rounded-lg border border-line bg-panel p-2.5"
    >
      <p className="text-[12px] font-medium text-ink">{clip.label}</p>
      {canChoose || customOverlay || removable || addTargets.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {canChoose && pickerTarget ? (
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => onChoose(pickerTarget)}
            >
              {clipChooseLabel(pickerTarget)}
            </Button>
          ) : null}
          {customOverlay && onChooseCustom ? (
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => onChooseCustom(clip)}
            >
              {clip.trackId === "sfx"
                ? "Chọn SFX"
                : clip.trackId === "video"
                  ? "Chọn video"
                  : "Chọn meme"}
            </Button>
          ) : null}
          {addTargets.map((target) => (
            <Button
              key={target.kind}
              size="sm"
              disabled={disabled}
              onClick={() => onChoose(target)}
            >
              {reactionAddLabel(target)}
            </Button>
          ))}
          {removable && trackClip ? (
            <Button
              variant="danger"
              size="sm"
              disabled={disabled}
              onClick={() => onRemove(trackClip)}
            >
              Gỡ
            </Button>
          ) : null}
        </div>
      ) : null}
      {clip.trackId === "background" && clip.kind === "video" ? (
        <BackgroundStartPicker
          projectId={projectId}
          file={clip.file}
          start={clip.trimIn}
          sourceDuration={clip.sourceDuration}
          timelineDuration={clip.duration}
          disabled={disabled}
          onCommit={(start, sourceDuration) => {
            draftChange(setBackgroundStart(project, start, sourceDuration));
            onFlushDraft?.();
            onShowBackgroundStart?.();
          }}
        />
      ) : null}
      {commentImage && clipImageEffect ? (
        <label className="mt-2 block text-[11px] text-ink-2">
          Effect
          <select
            id="clip-image-entrance"
            className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
            disabled={disabled}
            value={clipImageEffect.entrance}
            onChange={(event) =>
              onChange(
                setClipImageEffect(project, clipId, {
                  ...clipImageEffect,
                  entrance: event.target.value as ImageEffectStyle["entrance"]
                })
              )
            }
          >
            {IMAGE_ENTRANCES.map((entrance) => (
              <option key={entrance} value={entrance}>
                {IMAGE_EFFECT_LABELS[entrance]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {imageMeme || videoMeme ? (
        <label className="mt-2 block text-[11px] text-ink-2">
          Effect
          <select
            className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
            disabled={disabled || videoMeme}
            value={videoMeme ? "none" : selectedComboId}
            onChange={(event) => {
              const id = event.target.value;
              if (id === CUSTOM_COMBO_ID) {
                return;
              }
              const combo = findCombo(id, userCombos);
              if (combo) {
                onChange(applyComboToProject(project, clipId, combo));
              }
            }}
          >
            {custom ? (
              <option value={CUSTOM_COMBO_ID}>Tùy chỉnh</option>
            ) : null}
            {BUILTIN_COMBOS.map((combo) => (
              <option key={combo.id} value={combo.id}>
                {combo.name}
              </option>
            ))}
            {userCombos.map((combo) => (
              <option key={combo.id} value={combo.id}>
                {combo.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-ink-2">
        {clipHasFadeControl(clip) ? (
          <>
            <label>
              Fade in
              <input
                type="number"
                min={0}
                step={0.05}
                value={clip.fadeIn}
                disabled={disabled}
                className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
                onBlur={() => onFlushDraft?.()}
                onChange={(event) =>
                  draftChange(
                    setClipFades(
                      project,
                      clipId,
                      Number(event.target.value),
                      clip.fadeOut
                    )
                  )
                }
              />
            </label>
            <label>
              Fade out
              <input
                type="number"
                min={0}
                step={0.05}
                value={clip.fadeOut}
                disabled={disabled}
                className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
                onBlur={() => onFlushDraft?.()}
                onChange={(event) =>
                  draftChange(
                    setClipFades(
                      project,
                      clipId,
                      clip.fadeIn,
                      Number(event.target.value)
                    )
                  )
                }
              />
            </label>
          </>
        ) : null}
        {clipHasVolumeControl(clip) ? (
          <label className="col-span-2">
            Âm lượng
            <span className="mt-1 flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(clip.volume * 100)}
                disabled={disabled}
                className="w-full"
                onPointerUp={() => onFlushDraft?.()}
                onBlur={() => onFlushDraft?.()}
                onChange={(event) =>
                  draftChange(
                    setClipVolume(
                      project,
                      clipId,
                      Number(event.target.value) / 100
                    )
                  )
                }
              />
              <span className="w-10 shrink-0 text-right tabular-nums">
                {Math.round(clip.volume * 100)}%
              </span>
            </span>
          </label>
        ) : null}
        {commentImage && clipImageEffect ? (
          <label>
            Duration
            <input
              id="clip-image-duration"
              type="number"
              min={IMAGE_EFFECT_LIMITS.duration.min}
              max={IMAGE_EFFECT_LIMITS.duration.max}
              step={0.01}
              value={clipImageEffect.duration}
              disabled={disabled}
              className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
              onBlur={() => onFlushDraft?.()}
              onChange={(event) =>
                draftChange(
                  setClipImageEffect(project, clipId, {
                    ...clipImageEffect,
                    duration: Number(event.target.value)
                  })
                )
              }
            />
          </label>
        ) : null}
        {!commentImage && clipHasTimedMotion(clip) ? (
          <label>
            Animation
            <input
              type="number"
              min={0}
              step={0.05}
              value={clipFlyUpDuration(clip)}
              disabled={disabled}
              className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
              onBlur={() => onFlushDraft?.()}
              onChange={(event) =>
                draftChange(
                  setClipAnimationDuration(
                    project,
                    clipId,
                    Number(event.target.value)
                  )
                )
              }
            />
          </label>
        ) : null}
        {canMoveClipOnPreview(clip) ? (
          <>
            <label>
              X
              <input
                type="number"
                min={-1}
                max={1}
                step={0.05}
                value={positionX}
                disabled={disabled}
                className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
                onBlur={() => onFlushDraft?.()}
                onChange={(event) =>
                  draftChange(
                    setClipPosition(
                      project,
                      clipId,
                      Number(event.target.value),
                      positionY
                    )
                  )
                }
              />
            </label>
            <label>
              Y
              <input
                type="number"
                min={-1}
                max={1}
                step={0.05}
                value={positionY}
                disabled={disabled}
                className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
                onBlur={() => onFlushDraft?.()}
                onChange={(event) =>
                  draftChange(
                    setClipPosition(
                      project,
                      clipId,
                      positionX,
                      Number(event.target.value)
                    )
                  )
                }
              />
            </label>
          </>
        ) : null}
        {canResizeClipOnPreview(clip) ? (
          <label>
            Scale
            <input
              type="number"
              min={CLIP_SCALE_LIMITS.min}
              max={CLIP_SCALE_LIMITS.max}
              step={0.05}
              value={clip.scale ?? 1}
              disabled={disabled}
              className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
              onBlur={() => onFlushDraft?.()}
              onChange={(event) =>
                draftChange(
                  setClipScale(project, clipId, Number(event.target.value))
                )
              }
            />
          </label>
        ) : null}
        {imageMeme ? (
          <>
            <label>
              SFX offset
              <input
                type="number"
                min={0}
                step={0.05}
                value={clip.sfxOffset ?? 0}
                disabled={disabled}
                className="mt-1 w-full rounded-md border border-line bg-app px-2 py-1"
                onBlur={() => onFlushDraft?.()}
                onChange={(event) =>
                  draftChange(
                    setClipSfxOffset(
                      project,
                      clipId,
                      Number(event.target.value)
                    )
                  )
                }
              />
            </label>
          </>
        ) : null}
      </div>
      {imageMeme ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button
            size="sm"
            disabled={disabled || !namedCombo || !custom}
            onClick={() => {
              if (namedCombo) {
                onChange(applyComboToProject(project, clipId, namedCombo));
              }
            }}
          >
            Reset
          </Button>
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => onChange(clearComboOnProject(project, clipId))}
          >
            Gỡ effect
          </Button>
          {/*
          <label className="flex items-center gap-1 text-[11px] text-ink-2">
            <input
              type="checkbox"
              checked={Boolean(clip.comboLocked)}
              disabled={disabled}
              onChange={(event) =>
                onChange(
                  setClipComboLocked(project, clipId, event.target.checked)
                )
              }
            />
            Khóa effect
          </label>
          */}
        </div>
      ) : null}
      {imageMeme ? (
        <div className="mt-2 flex gap-1.5">
          <input
            value={comboName}
            disabled={disabled}
            placeholder="Tên effect"
            className="min-w-0 flex-1 rounded-md border border-line bg-app px-2 py-1 text-[11px]"
            onChange={(event) => setComboName(event.target.value)}
          />
          <Button
            size="sm"
            disabled={disabled || !comboName.trim()}
            onClick={() => void saveCurrentCombo()}
          >
            Lưu
          </Button>
        </div>
      ) : null}
      {/*
      <Button
        size="sm"
        className="mt-2"
        disabled={disabled}
        onClick={onSplit}
      >
        Split tại playhead
      </Button>
      */}
    </div>
  );
}
