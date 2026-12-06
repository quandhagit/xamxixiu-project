export type CommentCurationKind =
  | "duplicate"
  | "off-topic"
  | "low-energy"
  | "too-long"
  | "spam";

export interface CommentCuration {
  source: "ai" | "user";
  reason?: string;
  kind?: CommentCurationKind;
}

export interface ThreadComment {
  author: string;
  text: string;
  /** Raw captured text, only set when `text` was rewritten (abbreviations expanded). */
  originalText?: string;
  likes: number;
  containerIndex: number;
  commentIndex?: number;
  parentCommentIndex?: number;
  /** Set when a reply is shown as a root; used to restore parentCommentIndex. */
  originalParentCommentIndex?: number;
  replies?: ThreadComment[];
  excluded?: boolean;
  curation?: CommentCuration;
}

export type CaptureViewport = "desktop" | "mobile";

export const DEFAULT_CAPTURE_VIEWPORT: CaptureViewport = "mobile";

export function parseCaptureViewport(value: unknown): CaptureViewport {
  return value === "desktop" ? "desktop" : "mobile";
}

export interface ThreadData {
  url: string;
  author: string;
  text: string;
  /** Viewport used when capturing this thread. */
  viewport?: CaptureViewport;
  /** Raw captured text, only set when `text` was rewritten (abbreviations expanded). */
  originalText?: string;
  /** User/AI title entered at capture; empty until the user fills it. */
  topicTitle?: string;
  likes: number;
  postContainerIndex: number;
  comments: ThreadComment[];
}

export type ContentData = ThreadData;

export type ReactionEmotion =
  | "happy"
  | "laughing"
  | "sad"
  | "angry"
  | "shocked"
  | "surprised"
  | "confused"
  | "shy"
  | "cringe"
  | "scared"
  | "agree"
  | "neutral";

export type ReactionAnimation =
  | "fade-in"
  | "zoom-1"
  | "rock-vertically"
  | "slide-down"
  | "slide-up"
  | "slide-right"
  | "slide-left"
  | "rotate"
  | "flame-risen"
  | "rotation-opening"
  | "retro-fadein-2"
  | "retro-fadein"
  | "screen-wipe"
  | "rgb-scanlines"
  | "zoom-2"
  | "zoom-out"
  | "zoom-in"
  | "shake-3"
  | "crt-bands"
  | "vibrating-panels"
  | "swing-top-right"
  | "anime-frame"
  | "rock-horizontally"
  | "gray-mask"
  | "shake-1"
  | "spin-up-2"
  | "whirl"
  | "mini-zoom"
  | "spin-up-1"
  | "swing-bottom"
  | "swing-right"
  | "swing-bottom-left"
  | "flip"
  | "shake-2"
  | "blinds"
  | "swing-bottom-right"
  | "puzzle"
  | "swing-top-left"
  | "shake-down"
  | "swing"
  | "wiper"
  | "roll-right"
  | "spin-left"
  | "none";

export interface ReactionEvent {
  commentIndex: number;

  voiceId?: string;

  emotion: ReactionEmotion;

  memeAssetId?: string | null;

  extraMemeAssetIds?: string[];

  memeCategory: string | null;

  sfxAssetId?: string | null;

  extraSfxAssetIds?: string[];

  sfxCategory: string | null;

  animation: ReactionAnimation;

  duration: number;

  comboId?: string;

  comboLocked?: boolean;

  /** Comedic moments the AI read in this comment ("cà khịa", "quê độ"…). */
  memeBeats?: string[];

  /** The AI's top memes for this comment, best first, with its reasons. */
  memeSuggestions?: MemeSuggestion[];
}

export interface MemeSuggestion {
  assetId: string;
  /** 0–10: how well the meme fits this comment. */
  score: number;
  /** One short Vietnamese sentence: why it fits. */
  reason: string;
}

export type TopicTitleVoiceMode = "auto" | "on" | "off";

export interface ThreadAnalysis {
  topicTitle?: string;
  topicIntroEnabled?: boolean;
  /** User toggle for reading the title. Missing or "auto" means off. */
  topicTitleVoiceMode?: TopicTitleVoiceMode;
  topicVoiceId?: string;
  topicTitleVoiceId?: string;
  topicMemeId?: string | null;
  /** Meme or video overlay placed immediately after the topic voice. */
  topicPostMemeId?: string | null;
  topicPostExtraMemeIds?: string[];
  /** SFX placed immediately after the topic voice. */
  topicPostSfxId?: string | null;
  topicPostExtraSfxIds?: string[];
  backgroundAssetId?: string | null;
  /** Saved background start in seconds; null/undefined means not chosen yet. */
  backgroundStart?: number | null;
  musicAssetId?: string | null;

  tone:
  | "serious"
  | "sarcastic"
  | "casual"
  | "dramatic"
  | "humorous";

  topicType:
  | "social"
  | "relationship"
  | "work"
  | "technology"
  | "news"
  | "entertainment"
  | "other";

  intensity: number;

  reactions: ReactionEvent[];

  musicType:
  | "funny"
  | "dramatic"
  | "chill"
  | "sad"
  | "neutral";
}

export type AudioFailureTarget =
  | "topic"
  | "topic-title"
  | `comment-${number}`;

export interface AudioFailure {
  target: AudioFailureTarget;
  message: string;
}

export type TimelineOverlayType =
  | "meme"
  | "sfx";

export interface TimelineOverlay {
  type: TimelineOverlayType;
  file: string;
  start: number;
  duration: number;
  animation?: ReactionAnimation;
  x?: number;
  y?: number;
  scale?: number;
  fadeIn?: number;
  animationDuration?: number;
  comboId?: string;
  sfxOffset?: number;
  comboLocked?: boolean;
}

export interface TimelineCommentBlock {
  commentIndex: number;
  imageFile: string;
  imageStart: number;
  imageDuration: number;
  sceneDuration?: number;
  imageScale?: number;
  imageX?: number;
  imageY?: number;
  audioFile: string;
  audioStart: number;
  audioDuration: number;
  overlays: TimelineOverlay[];
}

export interface TimelineScene {
  id: string;
  commentIndex: number | null;
  imageFile: string;
  imageStart: number;
  imageDuration: number;
  sceneDuration?: number;
  imageScale?: number;
  imageX?: number;
  imageY?: number;
  audioFile: string;
  audioStart: number;
  audioDuration: number;
  overlays: TimelineOverlay[];
  blocks?: TimelineCommentBlock[];
}

export interface TimelineTopicIntro {
  case: "long" | "short";
  title: string;
  titleVoiceFile?: string;
  titleVoiceDuration: number;
  openSfxFile?: string;
  openSfxDuration?: number;
  titleCardFile?: string;
  memeFile?: string;
  animationDuration: number;
  blocksDuration: number;
  captureStart: number;
}

export interface VideoTimeline {
  version: 1;
  canvas: {
    width: 1080;
    height: 1920;
    fps: 30;
  };
  totalDuration: number;
  backgroundFile?: string;
  backgroundStart?: number;
  /** Real length of the background video, used to bound the start picker. */
  backgroundSourceDuration?: number;
  musicFile?: string;
  topicIntro?: TimelineTopicIntro;
  scenes: TimelineScene[];
}