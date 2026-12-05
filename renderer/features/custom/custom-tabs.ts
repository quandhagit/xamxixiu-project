export const CUSTOM_TABS = [
  {
    id: "comment-capture",
    label: "Comment Capture"
  },
  {
    id: "topic-title",
    label: "Topic Title"
  },
  {
    id: "meme",
    label: "Meme"
  },
  {
    id: "video",
    label: "Video"
  },
  {
    id: "watermark",
    label: "Watermark"
  }
] as const;

export type CustomTabId = (typeof CUSTOM_TABS)[number]["id"];
