"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  DEFAULT_CAPTURE_VIEWPORT,
  type AudioFailureTarget,
  type CaptureViewport,
  type ContentData
} from "../../../src/types";
import type {
  ProjectState,
  ProjectSummary
} from "../../../src/project/store";
import {
  TimelineWorkspace
} from "../preview/TimelineWorkspace";
import {
  useErrorToast
} from "../app/ErrorToast";
import {
  TOPIC_TITLE_CARD_FILE,
  isTopicTitleMissing,
  normalizeTopicTitle,
  resolveTopicTitleVoiceEnabled
} from "../../../src/timeline/topic-constants";
import {
  isStreamedPreviewFile,
  mergePreviewAssetMap,
  missingPreviewFiles,
  previewFilesChanged
} from "../../../src/timeline/persist";
import type { TimelineProject } from "../../../src/timeline/project";
import { projectMediaSrc } from "../preview/asset-media";
import { createDefaultAnalysis } from "../../../src/ai/default-analysis";
import type { SpeechTextDiff } from "../../../src/comments/clean-speech-text";
import { Button } from "../ui/Button";
import {
  formatProjectId,
  identityImageSlots,
  projectCaptureViewport,
  projectSourceUrl,
  withVoiceAssignment
} from "./project-helpers";
import {
  WORKFLOW_STEPS,
  type WorkflowStep
} from "./steps";
import { useCommentCaptureStyle } from "../custom/use-comment-capture-style";
import { useTopicTitleStyle } from "../custom/use-topic-title-style";
import { useImageEffect } from "../custom/use-image-effect";
import { useWatermarkStyle } from "../custom/use-watermark-style";
import { CaptureStep } from "./CaptureStep";
import { InputStep } from "./InputStep";
import {
  CAPTURE_COMMENT_TARGET
} from "../../../src/comments/comment-constants";
import { VoiceStep } from "./VoiceStep";
import { WorkflowFooter } from "./WorkflowFooter";
import { WorkflowSidebar } from "./WorkflowSidebar";

function cloneContent(
  content: ContentData
): ContentData {
  return JSON.parse(
    JSON.stringify(content)
  ) as ContentData;
}

export function WorkflowWorkspace({
  visible,
  onProjectLabelChange
}: {
  visible: boolean;
  onProjectLabelChange: (label: string) => void;
}): React.ReactElement {
  const captureStyle = useCommentCaptureStyle(visible);
  const titleStyle = useTopicTitleStyle(visible);
  const imageEffect = useImageEffect(visible);
  const watermarkStyle = useWatermarkStyle(visible);
  const [currentStep, setCurrentStep] =
    useState<WorkflowStep>("INPUT");
  const [projects, setProjects] =
    useState<ProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] =
    useState<ProjectState>();
  const [draftContent, setDraftContent] =
    useState<ContentData>();
  const [imageSlots, setImageSlots] =
    useState<number[]>([]);
  const [addCommentLoading, setAddCommentLoading] =
    useState(false);
  const [captureAssets, setCaptureAssets] =
    useState<Record<string, string>>({});
  const [audioAssets, setAudioAssets] =
    useState<Record<string, string>>({});
  const [previewAssets, setPreviewAssets] =
    useState<Record<string, string>>({});
  const previewAssetsRef = useRef(previewAssets);
  previewAssetsRef.current = previewAssets;
  const [url, setUrl] = useState("");
  const [captureViewport, setCaptureViewport] =
    useState<CaptureViewport>(DEFAULT_CAPTURE_VIEWPORT);
  const [captureCount, setCaptureCount] =
    useState(CAPTURE_COMMENT_TARGET);
  const [loading, setLoading] =
    useState(true);
  const [captureLoading, setCaptureLoading] =
    useState(false);
  const [operationLoading, setOperationLoading] =
    useState(false);
  const [draftTopicTitle, setDraftTopicTitle] =
    useState("");
  const [titleMissing, setTitleMissing] =
    useState(false);
  const [titleInvalidNonce, setTitleInvalidNonce] =
    useState(0);
  const [titleSuggestions, setTitleSuggestions] =
    useState<string[]>([]);
  const [textDiffs, setTextDiffs] =
    useState<SpeechTextDiff[]>([]);
  const setError = useErrorToast();
  const pendingVoiceSave = useRef(
    Promise.resolve()
  );
  const pendingTopicTitleSave = useRef(
    Promise.resolve()
  );
  const pendingContentSave = useRef(
    Promise.resolve()
  );
  const contentSaveTimerRef = useRef<number | null>(
    null
  );
  const draftTopicTitleRef = useRef(draftTopicTitle);
  draftTopicTitleRef.current = draftTopicTitle;
  const selectedProjectRef = useRef(selectedProject);
  selectedProjectRef.current = selectedProject;
  const draftContentRef = useRef(draftContent);
  draftContentRef.current = draftContent;
  const imageSlotsRef = useRef(imageSlots);
  imageSlotsRef.current = imageSlots;
  const suppressAutoSaveRef = useRef(true);

  function suppressNextAutoSave(): void {
    suppressAutoSaveRef.current = true;
  }

  const currentIndex = WORKFLOW_STEPS.indexOf(
    currentStep
  );
  const canUseBridge =
    typeof window !== "undefined" &&
    Boolean(window.xamxixiu);

  useEffect(() => {
    setDraftTopicTitle(
      selectedProject?.content?.topicTitle ??
        selectedProject?.analysis?.topicTitle ??
        ""
    );
  }, [
    selectedProject?.id,
    selectedProject?.content?.topicTitle,
    selectedProject?.analysis?.topicTitle
  ]);

  const savedSourceUrl = projectSourceUrl(selectedProject);
  const savedCaptureViewport = projectCaptureViewport(selectedProject);

  useEffect(() => {
    if (currentStep !== "INPUT" || !savedSourceUrl) {
      return;
    }

    setUrl(savedSourceUrl);
  }, [currentStep, selectedProject?.id, savedSourceUrl]);

  useEffect(() => {
    if (currentStep !== "INPUT" || !selectedProject) {
      return;
    }

    setCaptureViewport(savedCaptureViewport);
  }, [currentStep, selectedProject?.id, savedCaptureViewport]);

  useEffect(() => {
    if (!canUseBridge) {
      setLoading(false);
      setError(
        "Electron bridge chưa sẵn sàng. Hãy chạy yarn dev để mở desktop app."
      );
      return;
    }

    void window.xamxixiu
      .getProjects()
      .then(setProjects)
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error
            ? reason.message
            : "Không thể tải project."
        );
      })
      .finally(() => setLoading(false));
  }, [canUseBridge]);

  const projectLabel = useMemo(
    () =>
      selectedProject
        ? formatProjectId(selectedProject)
        : "Chưa chọn project",
    [selectedProject]
  );

  useEffect(() => {
    onProjectLabelChange(projectLabel);
  }, [onProjectLabelChange, projectLabel]);

  async function loadCaptureAssets(
    project: ProjectState
  ): Promise<void> {
    const thread =
      project.content ?? project.thread;

    if (!thread) {
      return;
    }

    const entries = await Promise.all([
      window.xamxixiu
        .getProjectAsset(
          project.id,
          "processed/topic.png"
        )
        .then((url) => ["topic", url] as const),
      ...thread.comments.map(
        (_comment, index) =>
          window.xamxixiu
            .getProjectAsset(
              project.id,
              `processed/comment-${String(
                index + 1
              ).padStart(2, "0")}.png`
            )
            .then(
              (url) =>
                [`comment-${index}`, url] as const
            )
      )
    ]);

    setCaptureAssets(
      Object.fromEntries(entries)
    );
  }

  async function loadAudioAssets(
    project: ProjectState
  ): Promise<void> {
    const files = project.audioFiles;
    if (files.length === 0) {
      setAudioAssets({});
      return;
    }

    const entries = await Promise.all(
      files.map(async (file) => {
        try {
          return [
            file,
            await window.xamxixiu.getProjectAsset(
              project.id,
              `audio/${file}`
            )
          ] as const;
        } catch {
          return null;
        }
      })
    );

    setAudioAssets(
      Object.fromEntries(
        entries.filter(
          (entry): entry is readonly [string, string] =>
            entry !== null
        )
      )
    );
  }

  async function loadPreviewAssets(
    project: ProjectState
  ): Promise<void> {
    if (!project.timeline && !project.timelineProject) {
      setPreviewAssets({});
      return;
    }
    const sources = [
      project.timeline?.backgroundFile,
      project.timeline?.musicFile,
      project.timeline?.topicIntro?.case === "long"
        ? project.timeline.topicIntro.titleVoiceFile
        : undefined,
      project.timeline?.topicIntro?.openSfxFile,
      project.timeline?.topicIntro?.titleCardFile,
      project.timeline?.topicIntro?.memeFile,
      TOPIC_TITLE_CARD_FILE,
      ...project.timeline?.scenes.flatMap(
        (scene) =>
          (scene.blocks ?? [scene]).flatMap(
            (block) => [
              block.imageFile,
              block.audioFile,
              ...block.overlays.map(
                (overlay) => overlay.file
              )
            ]
          )
      ) ?? [],
      ...(project.timelineProject?.clips.map((clip) => clip.file) ?? [])
    ].filter(
      (source): source is string =>
        Boolean(source)
    );
    const uniqueSources = [...new Set(sources)];
    const current = previewAssetsRef.current;
    const missing = missingPreviewFiles(current, uniqueSources);
    if (missing.length === 0) {
      const merged = mergePreviewAssetMap(current, uniqueSources, []);
      if (previewFilesChanged(Object.keys(current), Object.keys(merged))) {
        setPreviewAssets(merged);
      }
      return;
    }
    const entries = await Promise.all(
      missing.map(async (source) => {
        if (isStreamedPreviewFile(source)) {
          return [source, projectMediaSrc(project.id, source)] as const;
        }
        try {
          const dataUrl =
            await window.xamxixiu.getPreviewAsset(
              project.id,
              source
            );
          if (!dataUrl) {
            return null;
          }
          return [source, dataUrl] as const;
        } catch {
          return null;
        }
      })
    );
    setPreviewAssets(
      mergePreviewAssetMap(
        current,
        uniqueSources,
        entries.filter(
          (entry): entry is readonly [string, string] =>
            entry !== null
        )
      )
    );
  }

  function clearSelectedProject(): void {
    setSelectedProject(undefined);
    setDraftContent(undefined);
    setImageSlots([]);
    setCaptureAssets({});
    setAudioAssets({});
    setPreviewAssets({});
    setCurrentStep("INPUT");
  }

  async function deleteProject(
    projectId: string
  ): Promise<void> {
    const label = projectId.replace(
      /-thread$/,
      ""
    );
    const confirmed = window.confirm(
      `Xóa project ${label}? Toàn bộ file trong thư mục project sẽ bị xóa và không thể hoàn tác.`
    );

    if (!confirmed) {
      return;
    }

    if (
      typeof window.xamxixiu.deleteProject !==
      "function"
    ) {
      setError(
        "Hãy khởi động lại desktop app để dùng chức năng xóa project."
      );
      return;
    }

    setError(undefined);
    setOperationLoading(true);

    try {
      await window.xamxixiu.deleteProject(
        projectId
      );
      setProjects(
        await window.xamxixiu.getProjects()
      );
      if (selectedProject?.id === projectId) {
        clearSelectedProject();
      }
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể xóa project."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function selectProject(
    projectId: string
  ): Promise<void> {
    setError(undefined);
    setLoading(true);

    try {
      const project =
        await window.xamxixiu.getProject(
          projectId
        );
      setSelectedProject(project);
      if (project) {
        suppressNextAutoSave();
        const content =
          project.content ?? project.thread;
        setDraftContent(content);
        setImageSlots(
          identityImageSlots(
            content?.comments.length ?? 0
          )
        );
        await loadCaptureAssets(project);
        await loadAudioAssets(project);
        await loadPreviewAssets(project);
        setCurrentStep("CAPTURE");
      }
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể mở project."
      );
    } finally {
      setLoading(false);
    }
  }

  async function capture(): Promise<void> {
    if (
      !url.trim() ||
      !Number.isInteger(captureCount) ||
      captureCount < 1
    ) {
      return;
    }

    setError(undefined);
    setCaptureLoading(true);

    try {
      const project =
        await window.xamxixiu.captureThread(
          url,
          captureCount,
          captureViewport
        );
      const content =
        project.content ?? project.thread;
      suppressNextAutoSave();
      setSelectedProject(project);
      setDraftContent(content);
      setImageSlots(
        identityImageSlots(
          content?.comments.length ?? 0
        )
      );
      await loadCaptureAssets(project);
      await loadAudioAssets(project);
      await loadPreviewAssets(project);
      setProjects(
        await window.xamxixiu.getProjects()
      );
      setCurrentStep("CAPTURE");
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Capture thất bại."
      );
    } finally {
      setCaptureLoading(false);
    }
  }

  async function persistTopicTitle(
    projectState = selectedProject
  ): Promise<
    ProjectState | undefined
  > {
    if (!projectState) {
      return undefined;
    }

    const next = normalizeTopicTitle(
      draftTopicTitleRef.current
    );
    const contentTitle = projectState.content?.topicTitle ?? "";
    const analysisTitle = projectState.analysis?.topicTitle ?? "";
    if (next === contentTitle && next === analysisTitle) {
      return projectState;
    }

    if (projectState.analysis) {
      if (typeof window.xamxixiu.updateTopicIntro !== "function") {
        setError("Cần restart app để sửa topic title.");
        return undefined;
      }
      const project = await window.xamxixiu.updateTopicIntro({
        projectId: projectState.id,
        topicTitle: next
      });
      setSelectedProject(project);
      setDraftTopicTitle(project.analysis?.topicTitle ?? next);
      if (project.timeline) {
        await loadPreviewAssets(project);
      }
      return project;
    }

    if (typeof window.xamxixiu.saveContentTopicTitle !== "function") {
      setError("Cần restart app để lưu topic title ở bước Capture.");
      return undefined;
    }
    const project = await window.xamxixiu.saveContentTopicTitle(
      projectState.id,
      next
    );
    setSelectedProject(project);
    setDraftTopicTitle(project.content?.topicTitle ?? next);
    return project;
  }

  function queueTopicTitleSave(): void {
    pendingTopicTitleSave.current =
      pendingTopicTitleSave.current
        .catch(() => undefined)
        .then(async () => {
          try {
            await persistTopicTitle();
          } catch (reason: unknown) {
            setError(
              reason instanceof Error
                ? reason.message
                : "Không lưu được topic title."
            );
          }
        });
  }

  async function persistDraft(): Promise<
    ProjectState | undefined
  > {
    const currentProject = selectedProjectRef.current;
    const currentContent = draftContentRef.current;
    const currentSlots = imageSlotsRef.current;

    if (!currentProject || !currentContent) {
      return undefined;
    }

    const reordered = currentSlots.some(
      (value, index) => value !== index
    );
    const project =
      await window.xamxixiu.updateContent({
        projectId: currentProject.id,
        content: {
          ...currentContent,
          topicTitle: normalizeTopicTitle(
            draftTopicTitleRef.current
          )
        },
        imageOrder: currentSlots
      });
    const saved =
      project.content ?? currentContent;

    if (reordered) {
      suppressNextAutoSave();
      setImageSlots(
        identityImageSlots(saved.comments.length)
      );
      await loadCaptureAssets(project);
    }

    return project;
  }

  useEffect(() => {
    if (
      currentStep !== "CAPTURE" ||
      !selectedProject ||
      !draftContent
    ) {
      return;
    }

    if (suppressAutoSaveRef.current) {
      suppressAutoSaveRef.current = false;
      return;
    }

    if (contentSaveTimerRef.current !== null) {
      window.clearTimeout(contentSaveTimerRef.current);
    }

    contentSaveTimerRef.current = window.setTimeout(() => {
      contentSaveTimerRef.current = null;
      pendingContentSave.current = pendingContentSave.current
        .catch(() => undefined)
        .then(async () => {
          try {
            await persistDraft();
          } catch (reason: unknown) {
            setError(
              reason instanceof Error
                ? reason.message
                : "Không thể lưu nội dung."
            );
          }
        });
    }, 450);

    return () => {
      if (contentSaveTimerRef.current !== null) {
        window.clearTimeout(contentSaveTimerRef.current);
        contentSaveTimerRef.current = null;
      }
    };
  }, [
    currentStep,
    selectedProject,
    draftContent,
    imageSlots,
    draftTopicTitle
  ]);

  async function resetContent(): Promise<void> {
    if (!selectedProject) {
      return;
    }

    const confirmed = window.confirm(
      "Reset về lúc mới capture? Mọi sửa, gộp, ẩn và comment thêm sẽ bị hủy."
    );

    if (!confirmed) {
      return;
    }

    setError(undefined);
    setOperationLoading(true);

    try {
      let project = selectedProject;
      if (
        typeof window.xamxixiu.resetContent ===
        "function"
      ) {
        project =
          await window.xamxixiu.resetContent(
            selectedProject.id
          );
      } else {
        project =
          (await window.xamxixiu.getProject(
            selectedProject.id
          )) ?? selectedProject;
      }
      const saved =
        project.content ?? project.thread;

      suppressNextAutoSave();
      setSelectedProject(project);
      setDraftContent(
        saved ? cloneContent(saved) : undefined
      );
      setImageSlots(
        identityImageSlots(
          saved?.comments.length ?? 0
        )
      );
      setDraftTopicTitle(saved?.topicTitle ?? "");
      setTextDiffs([]);
      await loadCaptureAssets(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể reset nội dung."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function attachAddedComment(
    projectId: string,
    imageIndex: number,
    comment: ContentData["comments"][number]
  ): Promise<void> {
    setDraftContent((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        comments: [
          ...current.comments,
          comment
        ]
      };
    });
    setImageSlots(
      (slots) => [...slots, imageIndex]
    );

    const assetUrl =
      await window.xamxixiu.getProjectAsset(
        projectId,
        `processed/comment-${String(
          imageIndex + 1
        ).padStart(2, "0")}.png`
      );

    setCaptureAssets((assets) => ({
      ...assets,
      [`comment-${imageIndex}`]: assetUrl
    }));
  }

  async function addCommentFromImage(
    bytes: Uint8Array,
    text: string
  ): Promise<void> {
    if (!selectedProject || !draftContent) {
      return;
    }

    const projectId = selectedProject.id;
    const imageIndex = draftContent.comments.length;

    setError(undefined);
    setAddCommentLoading(true);

    try {
      const comment =
        await window.xamxixiu.importCommentImage({
          projectId,
          imageIndex,
          bytes
        });
      await attachAddedComment(projectId, imageIndex, {
        ...comment,
        text
      });
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể thêm comment."
      );
    } finally {
      setAddCommentLoading(false);
    }
  }

  async function addCommentFromUrl(
    replyUrl: string
  ): Promise<void> {
    if (!selectedProject || !draftContent) {
      return;
    }

    const projectId = selectedProject.id;
    const imageIndex = draftContent.comments.length;

    setError(undefined);
    setAddCommentLoading(true);

    try {
      const comment =
        await window.xamxixiu.captureComment({
          projectId,
          url: replyUrl,
          imageIndex
        });
      await attachAddedComment(projectId, imageIndex, comment);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể thêm comment."
      );
    } finally {
      setAddCommentLoading(false);
    }
  }

  async function continueWorkflow(): Promise<void> {
    if (!selectedProject) {
      setError("Hãy capture hoặc chọn một project trước.");
      return;
    }

    setError(undefined);
    if (currentStep === "CAPTURE") {
      if (isTopicTitleMissing(draftTopicTitleRef.current)) {
        setTitleMissing(true);
        setTitleInvalidNonce((value) => value + 1);
        return;
      }
      setTitleMissing(false);
      setOperationLoading(true);
      try {
        if (contentSaveTimerRef.current !== null) {
          window.clearTimeout(contentSaveTimerRef.current);
          contentSaveTimerRef.current = null;
        }
        await pendingContentSave.current.catch(() => undefined);
        const saved = await persistDraft();
        if (!saved) {
          return;
        }
        suppressNextAutoSave();
        setSelectedProject(saved);
        setDraftContent(saved.content ?? draftContent);
        await persistTopicTitle(saved);
        setCurrentStep("VOICE");
      } catch (reason: unknown) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Không thể lưu capture."
        );
      } finally {
        setOperationLoading(false);
      }
      return;
    }
    setOperationLoading(true);

    try {
      if (currentStep === "VOICE") {
        await window.xamxixiu.matchReactions(
          selectedProject.id
        );
        const project =
          await window.xamxixiu.createTimeline(
            selectedProject.id
          );
        setSelectedProject(project);
        await loadPreviewAssets(project);
        setCurrentStep("TIMELINE");
      } else {
        nextStep();
      }
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể chạy bước tiếp theo."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function curateProject(): Promise<void> {
    if (!selectedProject) {
      return;
    }

    setError(undefined);
    setOperationLoading(true);

    try {
      if (draftContent) {
        await persistDraft();
      }

      const curated =
        await window.xamxixiu.curateComments(
          selectedProject.id
        );
      const content =
        curated.content ?? curated.thread;

      setSelectedProject(curated);

      if (content) {
        suppressNextAutoSave();
        setDraftContent(cloneContent(content));
        setImageSlots(
          identityImageSlots(content.comments.length)
        );
      }

      // Curate may reorder comments, which renames their image/audio files.
      await loadCaptureAssets(curated);
      await loadAudioAssets(curated);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "AI chọn comment thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function generateAllAudio(): Promise<void> {
    if (!selectedProject) {
      return;
    }

    setError(undefined);
    setOperationLoading(true);

    try {
      await pendingVoiceSave.current;
      await pendingTopicTitleSave.current;
      let project = selectedProject;
      if (draftContent) {
        const saved = await persistDraft();

        if (saved) {
          project = saved;
        }
      }
      const savedTitle = await persistTopicTitle();
      if (savedTitle) {
        project = savedTitle;
      }
      const generatedProject =
        await window.xamxixiu.generateAudio(
          project.id
        );
      setSelectedProject(generatedProject);
      await loadAudioAssets(generatedProject);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Generate voice thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function createTimeline(): Promise<void> {
    if (!selectedProject) {
      return;
    }

    setError(undefined);
    setOperationLoading(true);

    try {
      await pendingTopicTitleSave.current;
      await persistTopicTitle();
      const project =
        await window.xamxixiu.createTimeline(
          selectedProject.id
        );
      setSelectedProject(project);
      await loadPreviewAssets(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Tạo timeline thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function retryAudio(
    target: AudioFailureTarget
  ): Promise<void> {
    if (!selectedProject) {
      return;
    }

    setError(undefined);
    setOperationLoading(true);

    try {
      await pendingVoiceSave.current;
      await pendingTopicTitleSave.current;
      let project = selectedProject;
      if (draftContent) {
        const saved = await persistDraft();

        if (saved) {
          project = saved;
          setSelectedProject(project);
        }
      }
      const savedTitle = await persistTopicTitle();
      if (savedTitle) {
        project = savedTitle;
      }
      const generatedProject =
        await window.xamxixiu.retryAudio(
          project.id,
          target
        );
      setSelectedProject(generatedProject);
      await loadAudioAssets(generatedProject);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Retry voice thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  function updateVoice(
    target: AudioFailureTarget,
    voiceId: string
  ): void {
    const content =
      selectedProject?.content ??
      selectedProject?.thread ??
      draftContent;
    if (!selectedProject || !content) {
      setError(
        "Chưa có content. Hãy capture thread trước khi chọn voice."
      );
      return;
    }

    if (
      typeof window.xamxixiu.updateVoice !==
      "function"
    ) {
      setError(
        "Cần restart app để chọn lại voice."
      );
      return;
    }

    const projectId = selectedProject.id;
    setSelectedProject((current) => {
      if (!current) {
        return current;
      }

      const nextContent =
        current.content ?? current.thread ?? content;
      if (!nextContent) {
        return current;
      }

      return {
        ...current,
        analysis: withVoiceAssignment(
          createDefaultAnalysis(nextContent, current.analysis),
          target,
          voiceId
        )
      };
    });
    setError(undefined);

    const task = window.xamxixiu
      .updateVoice({
        projectId,
        target,
        voiceId
      })
      .catch(async (reason: unknown) => {
        try {
          const project =
            await window.xamxixiu.getProject(
              projectId
            );
          if (project) {
            setSelectedProject(project);
          }
        } catch {
          // Keep the optimistic value if reload fails.
        }
        setError(
          reason instanceof Error
            ? reason.message
            : "Không lưu được voice."
        );
      })
      .then(() => undefined);

    pendingVoiceSave.current =
      pendingVoiceSave.current.then(
        () => task,
        () => task
      );
  }

  function nextStep(): void {
    queueTopicTitleSave();
    const next = WORKFLOW_STEPS[currentIndex + 1];
    if (next) {
      setCurrentStep(next);
    }
  }

  function previousStep(): void {
    const previous = WORKFLOW_STEPS[currentIndex - 1];
    if (previous) {
      setCurrentStep(previous);
    }
  }

  async function cleanCommentText(): Promise<void> {
    if (!selectedProject || !draftContent) {
      return;
    }
    setOperationLoading(true);
    setError(undefined);
    try {
      const texts = [
        draftContent.text,
        ...draftContent.comments.map((comment) => comment.text)
      ];
      const diffs = await window.xamxixiu.cleanCommentText({
        projectId: selectedProject.id,
        texts
      });
      setTextDiffs(
        diffs.map((diff) => ({
          ...diff,
          index: diff.index - 1
        }))
      );
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Làm sạch text thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  function acceptTextDiff(index: number): void {
    if (!draftContent) {
      return;
    }
    const diff = textDiffs.find((item) => item.index === index);
    if (!diff) {
      return;
    }
    if (index === -1) {
      setDraftContent({ ...draftContent, text: diff.after });
    } else {
      setDraftContent({
        ...draftContent,
        comments: draftContent.comments.map((comment, commentIndex) =>
          commentIndex === index ? { ...comment, text: diff.after } : comment
        )
      });
    }
    setTextDiffs((current) => current.filter((item) => item.index !== index));
  }

  function rejectTextDiff(index: number): void {
    setTextDiffs((current) => current.filter((item) => item.index !== index));
  }

  async function suggestTitles(): Promise<void> {
    if (!selectedProject) {
      return;
    }
    setOperationLoading(true);
    setError(undefined);
    try {
      if (draftContent) {
        await persistDraft();
      }
      setTitleSuggestions(
        await window.xamxixiu.suggestTopicTitles(selectedProject.id)
      );
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Gợi ý title thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function assignProjectVoices(): Promise<void> {
    if (!selectedProject) {
      return;
    }
    setOperationLoading(true);
    setError(undefined);
    try {
      if (draftContent) {
        await persistDraft();
      }
      await persistTopicTitle();
      setSelectedProject(
        await window.xamxixiu.assignVoices(selectedProject.id)
      );
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "AI chọn voice thất bại."
      );
    } finally {
      setOperationLoading(false);
    }
  }

  async function updateTitleVoiceMode(
    mode: "auto" | "on" | "off"
  ): Promise<void> {
    if (!selectedProject) {
      return;
    }
    try {
      const project = await window.xamxixiu.updateTopicIntro({
        projectId: selectedProject.id,
        topicTitleVoiceMode: mode
      });
      setSelectedProject(project);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không lưu được tùy chọn title voice."
      );
    }
  }

  const skipTopicTitleVoice = !resolveTopicTitleVoiceEnabled(
    selectedProject?.analysis
  );
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
        <WorkflowSidebar
          steps={WORKFLOW_STEPS}
          currentStep={currentStep}
          currentIndex={currentIndex}
          onSelectStep={setCurrentStep}
          projects={projects}
          selectedProjectId={selectedProject?.id}
          onSelectProject={(projectId) => {
            void selectProject(projectId);
          }}
          onDeleteProject={(projectId) => {
            void deleteProject(projectId);
          }}
          projectBusy={operationLoading || captureLoading}
          formatProjectId={formatProjectId}
        />

        <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-app">
          <div
            className={
              currentStep === "TIMELINE"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "min-h-0 flex-1 overflow-y-auto p-4"
            }
          >
            {currentStep !== "TIMELINE" ? (
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-ink">
                  {currentStep}
                </h2>
                {selectedProject ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      void deleteProject(selectedProject.id)
                    }
                    disabled={operationLoading || captureLoading}
                  >
                    Xóa project
                  </Button>
                ) : null}
              </div>
            ) : null}

              {currentStep === "INPUT" ? (
                <InputStep
                  url={url}
                  captureCount={captureCount}
                  captureViewport={captureViewport}
                  captureLoading={captureLoading}
                  onUrlChange={setUrl}
                  onCaptureCountChange={setCaptureCount}
                  onCaptureViewportChange={setCaptureViewport}
                  onCapture={() => {
                    void capture();
                  }}
                />
              ) : currentStep === "CAPTURE" ? (
                <CaptureStep
                  draftContent={draftContent}
                  captureAssets={captureAssets}
                  captureStyle={captureStyle}
                  imageSlots={imageSlots}
                  addCommentLoading={addCommentLoading}
                  operationLoading={operationLoading}
                  hasProject={Boolean(selectedProject)}
                  draftTopicTitle={draftTopicTitle}
                  titleInvalid={titleMissing}
                  titleInvalidNonce={titleInvalidNonce}
                  titleSuggestions={titleSuggestions}
                  textDiffs={textDiffs}
                  onReset={() => {
                    void resetContent();
                  }}
                  onCurate={() => {
                    void curateProject();
                  }}
                  onTopicTextChange={(text) => {
                    if (!draftContent) {
                      return;
                    }
                    setDraftContent({
                      ...draftContent,
                      text
                    });
                  }}
                  onCommentsChange={(comments, slots) => {
                    if (!draftContent) {
                      return;
                    }
                    setDraftContent({
                      ...draftContent,
                      comments
                    });
                    setImageSlots(slots);
                  }}
                  onAddCommentImage={(bytes, text) => {
                    void addCommentFromImage(bytes, text);
                  }}
                  onAddCommentUrl={(commentUrl) => {
                    void addCommentFromUrl(commentUrl);
                  }}
                  onTopicTitleChange={(value) => {
                    setDraftTopicTitle(value);
                    if (!isTopicTitleMissing(value)) {
                      setTitleMissing(false);
                    }
                  }}
                  onCleanText={() => {
                    void cleanCommentText();
                  }}
                  onAcceptDiff={acceptTextDiff}
                  onRejectDiff={rejectTextDiff}
                  onSuggestTitles={() => {
                    void suggestTitles();
                  }}
                  onPickTitle={(title) => {
                    setDraftTopicTitle(title);
                    draftTopicTitleRef.current = title;
                    if (!isTopicTitleMissing(title)) {
                      setTitleMissing(false);
                    }
                    void persistTopicTitle();
                  }}
                />
              ) : currentStep === "VOICE" ? (
                <VoiceStep
                  project={selectedProject}
                  draftContent={draftContent}
                  draftTopicTitle={draftTopicTitle}
                  audioAssets={audioAssets}
                  skipTopicTitleVoice={skipTopicTitleVoice}
                  operationLoading={operationLoading}
                  onGenerateAll={() => {
                    void generateAllAudio();
                  }}
                  onTopicTitleChange={setDraftTopicTitle}
                  onTopicTitleBlur={queueTopicTitleSave}
                  onTopicTextChange={(text) => {
                    if (!draftContent) {
                      return;
                    }
                    setDraftContent({
                      ...draftContent,
                      text
                    });
                  }}
                  onCommentTextChange={(index, text) => {
                    if (!draftContent) {
                      return;
                    }
                    setDraftContent({
                      ...draftContent,
                      comments: draftContent.comments.map(
                        (item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, text }
                            : item
                      )
                    });
                  }}
                  onVoiceChange={updateVoice}
                  onRetryAudio={(target) => {
                    void retryAudio(target);
                  }}
                  onTitleVoiceModeChange={(mode) => {
                    void updateTitleVoiceMode(mode);
                  }}
                  onAssignVoices={() => {
                    void assignProjectVoices();
                  }}
                />
              ) : currentStep === "TIMELINE" ? (
                selectedProject ? (
                  <div className="flex min-h-0 flex-1 flex-col">
                    <TimelineWorkspace
                      projectId={selectedProject.id}
                      timeline={selectedProject.timeline}
                      timelineProject={selectedProject.timelineProject}
                      previewAssets={previewAssets}
                      captureStyle={captureStyle}
                      titleStyle={titleStyle}
                      imageEffect={imageEffect}
                      watermarkStyle={watermarkStyle}
                      analysis={selectedProject.analysis}
                      reactions={selectedProject.reactions}
                      visible={visible}
                      loading={operationLoading}
                      onProjectUpdated={async (project) => {
                        setSelectedProject(project);
                        await loadPreviewAssets(project);
                      }}
                      onTimelineProjectChange={(next: TimelineProject) => {
                        const current = selectedProjectRef.current;
                        if (!current) {
                          return;
                        }
                        const updated = {
                          ...current,
                          timelineProject: next
                        };
                        selectedProjectRef.current = updated;
                        setSelectedProject(updated);
                        return loadPreviewAssets(updated);
                      }}
                      onCreateTimeline={createTimeline}
                    />
                  </div>
                ) : null
              ) : (
                <p className="text-[13px] text-ink-3">
                  {currentStep} workspace
                </p>
              )}

              {loading && (
                <p className="mt-3 text-[12px] text-ink-3">
                  Đang tải project...
                </p>
              )}
          </div>

          {currentStep !== "TIMELINE" ? (
            <WorkflowFooter
              currentIndex={currentIndex}
              stepCount={WORKFLOW_STEPS.length}
              currentStep={currentStep}
              operationLoading={operationLoading}
              onBack={previousStep}
              onNext={() => {
                void continueWorkflow();
              }}
            />
          ) : null}
        </section>
      </div>
  );
}
