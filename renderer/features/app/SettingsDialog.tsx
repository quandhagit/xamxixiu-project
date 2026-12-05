"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { DEFAULT_COMMENT_CAPTURE_STYLE } from "../../../src/capture-style";
import { DEFAULT_TOPIC_TITLE_STYLE } from "../../../src/topic-title-style";
import {
  DEFAULT_MEME_STYLE,
  DEFAULT_VIDEO_MEME_STYLE
} from "../../../src/meme-style";
import { DEFAULT_IMAGE_EFFECT } from "../../../src/image-effect";
import { DEFAULT_WATERMARK_STYLE } from "../../../src/watermark-style";
import type {
  AiProvider,
  AppSettings
} from "../../../src/electron/ipc-types";
import {
  DEFAULT_SPEECH_ABBREVIATION_ENTRIES,
  MAX_ABBREVIATION_LENGTH,
  MAX_SPOKEN_LENGTH,
  entriesToTable,
  expandAbbreviations,
  getAbbreviationIssue
} from "../../../src/comments/speech-abbreviations";
import type {
  SpeechAbbreviationEntry
} from "../../../src/comments/speech-abbreviations";
import { Button } from "../ui/Button";
import { fieldClassName } from "../ui/Input";
import { Select } from "../ui/Select";
import { Textarea } from "../ui/Textarea";
import { cn } from "../ui/cn";
import { useErrorToast } from "./ErrorToast";

const EMPTY_SETTINGS: AppSettings = {
  aiProvider: "deepseek",
  deepseekApiKey: "",
  deepseekBaseUrl: "https://api.deepseek.com",
  deepseekModel: "deepseek-chat",
  geminiApiKey: "",
  geminiBaseUrl:
    "https://generativelanguage.googleapis.com/v1beta/openai/",
  geminiModel: "gemini-3.8-flash-high",
  vbeeAccessToken: "",
  vbeeAppId: "",
  vbeeWebhookPort: "3001",
  capcutDraftsDir: "",
  commentCapture: DEFAULT_COMMENT_CAPTURE_STYLE,
  topicTitle: DEFAULT_TOPIC_TITLE_STYLE,
  meme: DEFAULT_MEME_STYLE,
  videoMeme: DEFAULT_VIDEO_MEME_STYLE,
  imageEffect: DEFAULT_IMAGE_EFFECT,
  watermark: DEFAULT_WATERMARK_STYLE,
  backgroundRandomStart: true
};

type TabId =
  | "ai"
  | "vbee"
  | "threads"
  | "timeline"
  | "abbreviations";

const TABS: Array<{
  id: TabId;
  label: string;
  hint: string;
}> = [
  {
    id: "ai",
    label: "AI",
    hint: "Chọn nhà cung cấp, API key"
  },
  {
    id: "vbee",
    label: "Vbee",
    hint: "Voice, webhook"
  },
  {
    id: "threads",
    label: "Threads",
    hint: "Đăng nhập trình duyệt"
  },
  {
    id: "timeline",
    label: "Timeline",
    hint: "Background"
  },
  {
    id: "abbreviations",
    label: "Từ viết tắt",
    hint: "Cách đọc khi tạo voice"
  }
];

interface AbbreviationRow extends SpeechAbbreviationEntry {
  id: number;
}

const inputClassName = `mt-2 ${fieldClassName}`;

function entriesKey(
  entries: SpeechAbbreviationEntry[]
): string {
  return JSON.stringify(
    entries
      .filter(
        (entry) =>
          entry.abbreviation.trim() && entry.spoken.trim()
      )
      .map((entry) => [
        entry.abbreviation.trim().toLowerCase(),
        entry.spoken.trim()
      ])
  );
}

function Field({
  label,
  hint,
  children
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <label className="block">
      <span className="text-[13px] text-ink">{label}</span>
      {children}
      {hint ? (
        <span className="mt-1 block text-[12px] text-ink-3">{hint}</span>
      ) : null}
    </label>
  );
}

function SecretToggle({
  shown,
  onToggle
}: {
  shown: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="text-[12px] text-ink-2 underline-offset-2 hover:text-ink hover:underline"
    >
      {shown ? "Ẩn secret" : "Hiện secret"}
    </button>
  );
}

export function SettingsDialog({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}): React.ReactElement | null {
  const [activeTab, setActiveTab] =
    useState<TabId>("ai");
  const [settings, setSettings] = useState<AppSettings>(EMPTY_SETTINGS);
  const [showSecrets, setShowSecrets] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const setError = useErrorToast();
  const [status, setStatus] = useState<string>();
  const [rows, setRows] = useState<AbbreviationRow[]>([]);
  const [savedKey, setSavedKey] = useState(entriesKey([]));
  const [filter, setFilter] = useState("");
  const [newAbbreviation, setNewAbbreviation] = useState("");
  const [newSpoken, setNewSpoken] = useState("");
  const [addError, setAddError] = useState<string>();
  const [sample, setSample] = useState(
    "Ko biết dc ko, đọc cmt k hết luôn"
  );
  const nextRowId = useRef(0);

  function toRows(
    entries: SpeechAbbreviationEntry[]
  ): AbbreviationRow[] {
    return entries.map((entry) => {
      nextRowId.current += 1;

      return { id: nextRowId.current, ...entry };
    });
  }

  const entries = useMemo<SpeechAbbreviationEntry[]>(
    () =>
      rows.map(({ abbreviation, spoken }) => ({
        abbreviation,
        spoken
      })),
    [rows]
  );
  const issues = useMemo(
    () =>
      entries.map((_entry, index) =>
        getAbbreviationIssue(entries, index)
      ),
    [entries]
  );
  const abbreviationsDirty = entriesKey(entries) !== savedKey;
  const sampleResult = useMemo(
    () => expandAbbreviations(sample, entriesToTable(entries)),
    [sample, entries]
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setError(undefined);
    setStatus(undefined);
    setActiveTab("ai");

    if (!window.xamxixiu?.getSettings) {
      setSettings(EMPTY_SETTINGS);
      setError("Settings chỉ dùng trong app desktop.");
      setLoading(false);
      return;
    }

    setLoading(true);

    void Promise.all([
      window.xamxixiu.getSettings(),
      window.xamxixiu.getSpeechAbbreviations
        ? window.xamxixiu.getSpeechAbbreviations()
        : Promise.resolve(DEFAULT_SPEECH_ABBREVIATION_ENTRIES)
    ])
      .then(([loaded, loadedEntries]) => {
        if (!cancelled) {
          setSettings(loaded);
          setRows(toRows(loadedEntries));
          setSavedKey(entriesKey(loadedEntries));
          setFilter("");
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setSettings(EMPTY_SETTINGS);
          setError(
            reason instanceof Error
              ? reason.message
              : "Không đọc được settings."
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  function requestClose(): void {
    if (
      abbreviationsDirty &&
      !window.confirm(
        "Danh sách từ viết tắt chưa được lưu. Đóng và bỏ thay đổi?"
      )
    ) {
      return;
    }

    onClose();
  }

  useEffect(() => {
    if (!open) {
      return;
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape" && !saving) {
        requestClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, abbreviationsDirty]);

  if (!open) {
    return null;
  }

  function update<K extends keyof AppSettings>(
    field: K,
    value: AppSettings[K]
  ): void {
    setSettings((current) => ({
      ...current,
      [field]: value
    }));
  }

  async function openLogin(): Promise<void> {
    setLoginOpen(true);
    setError(undefined);
    try {
      await window.xamxixiu.openLoginBrowser();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không mở được trình duyệt đăng nhập."
      );
    } finally {
      setLoginOpen(false);
    }
  }

  function updateRow(
    id: number,
    field: "abbreviation" | "spoken",
    value: string
  ): void {
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, [field]: value } : row
      )
    );
  }

  function removeRow(id: number): void {
    setRows((current) =>
      current.filter((row) => row.id !== id)
    );
  }

  function addRow(): void {
    const abbreviation = newAbbreviation.trim();
    const spoken = newSpoken.trim();

    if (!abbreviation || !spoken) {
      setAddError("Nhập cả từ viết tắt và cách đọc.");
      return;
    }

    if (/\s/u.test(abbreviation)) {
      setAddError("Từ viết tắt không được chứa khoảng trắng.");
      return;
    }

    if (
      rows.some(
        (row) =>
          row.abbreviation.trim().toLowerCase() ===
          abbreviation.toLowerCase()
      )
    ) {
      setAddError("Từ viết tắt này đã có trong danh sách.");
      return;
    }

    setRows((current) => [
      ...toRows([{ abbreviation, spoken }]),
      ...current
    ]);
    setNewAbbreviation("");
    setNewSpoken("");
    setAddError(undefined);
    setFilter("");
  }

  function resetToDefaults(): void {
    if (
      !window.confirm(
        "Khôi phục danh sách mặc định? Các từ bạn đã thêm hoặc sửa sẽ mất (chỉ áp dụng sau khi bấm Lưu)."
      )
    ) {
      return;
    }

    setRows(toRows(DEFAULT_SPEECH_ABBREVIATION_ENTRIES));
  }

  async function onSubmit(
    event: React.FormEvent<HTMLFormElement>
  ): Promise<void> {
    event.preventDefault();
    setError(undefined);
    setStatus(undefined);

    const issueIndex = issues.findIndex(Boolean);
    if (issueIndex >= 0) {
      setActiveTab("abbreviations");
      setError(
        `Từ viết tắt dòng ${issueIndex + 1}: ${issues[issueIndex]}`
      );
      return;
    }

    setSaving(true);

    try {
      let abbreviationsSaved = false;

      if (abbreviationsDirty) {
        const saved =
          await window.xamxixiu.saveSpeechAbbreviations(entries);
        setRows(toRows(saved));
        setSavedKey(entriesKey(saved));
        abbreviationsSaved = true;
      }

      const result = await window.xamxixiu.saveSettings(settings);
      setSettings(result.settings);
      const abbreviationNote = abbreviationsSaved
        ? " Đã lưu từ viết tắt (áp dụng cho lần capture sau)."
        : "";

      if (result.tunnelError) {
        setError(
          `Đã lưu settings. Webhook chưa khởi động lại: ${result.tunnelError}${abbreviationNote}`
        );
        return;
      }
      setStatus(
        `${
          result.tunnelRestarted
            ? "Đã lưu. Webhook đã được khởi động lại."
            : "Đã lưu settings trên máy này."
        }${abbreviationNote}`
      );
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không lưu được settings."
      );
    } finally {
      setSaving(false);
    }
  }

  const secretType = showSecrets ? "text" : "password";
  const needle = filter.trim().toLowerCase();
  const visibleRows = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        !needle ||
        row.abbreviation.toLowerCase().includes(needle) ||
        row.spoken.toLowerCase().includes(needle)
    );
  const disabled = loading || saving;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onSubmit={(event) => void onSubmit(event)}
        className="flex max-h-[min(720px,90vh)] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-line bg-elevated"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
          <div>
            <h3 id="settings-title" className="text-sm font-medium text-ink">
              Settings
            </h3>
            <p className="mt-0.5 text-[12px] leading-5 text-ink-3">
              Giá trị đã lưu nằm trên máy này và được dùng thay cho file .env.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={requestClose}
            disabled={saving}
          >
            Đóng
          </Button>
        </div>

        <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Settings tabs"
            className="w-48 shrink-0 space-y-0.5 overflow-y-auto border-r border-line p-2"
          >
            {TABS.map((tab) => {
              const active = tab.id === activeTab;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "block w-full rounded-md px-2.5 py-1.5 text-left transition",
                    active
                      ? "bg-accent/15 text-ink"
                      : "text-ink-2 hover:bg-panel hover:text-ink"
                  )}
                >
                  <span className="flex items-center justify-between text-[13px] font-medium">
                    {tab.label}
                    {tab.id === "abbreviations" &&
                    abbreviationsDirty ? (
                      <span
                        title="Chưa lưu"
                        className="h-1.5 w-1.5 rounded-full bg-warning"
                      />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[11px] font-normal text-ink-3">
                    {tab.hint}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="min-w-0 flex-1 overflow-y-auto p-4">
            {activeTab === "ai" ? (
              <section className="mx-auto max-w-2xl space-y-4">
                <h4 className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
                  AI
                </h4>
                <Field label="AI sử dụng">
                  <Select
                    value={settings.aiProvider}
                    disabled={disabled}
                    className="mt-2"
                    onChange={(event) => {
                      const next: AiProvider =
                        event.target.value === "gemini"
                          ? "gemini"
                          : "deepseek";
                      update("aiProvider", next);
                    }}
                  >
                    <option value="deepseek">DeepSeek</option>
                    <option value="gemini">Gemini</option>
                  </Select>
                </Field>
                {settings.aiProvider === "gemini" ? (
                  <>
                    <Field label="API key">
                      <input
                        type={secretType}
                        autoComplete="off"
                        value={settings.geminiApiKey}
                        disabled={disabled}
                        onChange={(event) =>
                          update("geminiApiKey", event.target.value)
                        }
                        className={inputClassName}
                      />
                    </Field>
                    <Field
                      label="Base URL"
                      hint="Để trống khi lưu sẽ dùng https://generativelanguage.googleapis.com/v1beta/openai/."
                    >
                      <input
                        type="url"
                        value={settings.geminiBaseUrl}
                        disabled={disabled}
                        onChange={(event) =>
                          update("geminiBaseUrl", event.target.value)
                        }
                        className={inputClassName}
                      />
                    </Field>
                    <Field
                      label="Model"
                      hint="Mặc định gemini-3.8-flash-high."
                    >
                      <input
                        type="text"
                        value={settings.geminiModel}
                        disabled={disabled}
                        onChange={(event) =>
                          update("geminiModel", event.target.value)
                        }
                        className={inputClassName}
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="API key">
                      <input
                        type={secretType}
                        autoComplete="off"
                        value={settings.deepseekApiKey}
                        disabled={disabled}
                        onChange={(event) =>
                          update("deepseekApiKey", event.target.value)
                        }
                        className={inputClassName}
                      />
                    </Field>
                    <Field
                      label="Base URL"
                      hint="Để trống khi lưu sẽ dùng https://api.deepseek.com."
                    >
                      <input
                        type="url"
                        value={settings.deepseekBaseUrl}
                        disabled={disabled}
                        onChange={(event) =>
                          update("deepseekBaseUrl", event.target.value)
                        }
                        className={inputClassName}
                      />
                    </Field>
                    <Field label="Model" hint="Mặc định deepseek-chat.">
                      <input
                        type="text"
                        value={settings.deepseekModel}
                        disabled={disabled}
                        onChange={(event) =>
                          update("deepseekModel", event.target.value)
                        }
                        className={inputClassName}
                      />
                    </Field>
                  </>
                )}
                <SecretToggle
                  shown={showSecrets}
                  onToggle={() =>
                    setShowSecrets((current) => !current)
                  }
                />
              </section>
            ) : null}

            {activeTab === "vbee" ? (
              <section className="mx-auto max-w-2xl space-y-4">
                <h4 className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
                  Vbee
                </h4>
                <Field label="Access token">
                  <input
                    type={secretType}
                    autoComplete="off"
                    value={settings.vbeeAccessToken}
                    disabled={disabled}
                    onChange={(event) =>
                      update("vbeeAccessToken", event.target.value)
                    }
                    className={inputClassName}
                  />
                </Field>
                <Field label="App ID">
                  <input
                    type="text"
                    autoComplete="off"
                    value={settings.vbeeAppId}
                    disabled={disabled}
                    onChange={(event) =>
                      update("vbeeAppId", event.target.value)
                    }
                    className={inputClassName}
                  />
                </Field>
                <Field
                  label="Webhook port"
                  hint="App tự chạy cloudflared đi kèm và tạo URL webhook. Không cần cài cloudflared hay điền URL."
                >
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={settings.vbeeWebhookPort}
                    disabled={disabled}
                    onChange={(event) =>
                      update("vbeeWebhookPort", event.target.value)
                    }
                    className={inputClassName}
                  />
                </Field>
                <SecretToggle
                  shown={showSecrets}
                  onToggle={() =>
                    setShowSecrets((current) => !current)
                  }
                />
              </section>
            ) : null}

            {activeTab === "threads" ? (
              <section className="mx-auto max-w-2xl space-y-4">
                <h4 className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
                  Threads
                </h4>
                <p className="text-[13px] leading-5 text-ink-2">
                  Mở trình duyệt capture để đăng nhập Threads. Đăng nhập
                  xong hãy đóng cửa sổ trình duyệt; phiên đăng nhập được
                  lưu lại cho các lần capture sau. Không thể capture khi
                  cửa sổ này đang mở.
                </p>
                <Button
                  disabled={loginOpen}
                  onClick={() => void openLogin()}
                >
                  {loginOpen
                    ? "Đang mở... đóng cửa sổ trình duyệt khi đăng nhập xong"
                    : "Mở trình duyệt để đăng nhập"}
                </Button>
              </section>
            ) : null}

            {activeTab === "timeline" ? (
              <section className="mx-auto max-w-2xl space-y-4">
                <h4 className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
                  Background
                </h4>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-panel p-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-accent"
                    checked={settings.backgroundRandomStart}
                    onChange={(event) =>
                      setSettings((current) => ({
                        ...current,
                        backgroundRandomStart: event.target.checked
                      }))
                    }
                  />
                  <span>
                    <span className="block text-[13px] text-ink">
                      Chọn đoạn ngẫu nhiên trong background
                    </span>
                    <span className="mt-1 block text-[12px] leading-5 text-ink-3">
                      Bật: mỗi video lấy một đoạn ngẫu nhiên của background.
                      Tắt: luôn bắt đầu từ 0s. Chỉ áp dụng khi tạo timeline
                      lần đầu hoặc khi đổi background; đoạn đã chọn không bị
                      đổi khi dựng lại timeline. Bấm vào clip Background trên
                      timeline để tự chọn đoạn bắt đầu.
                    </span>
                  </span>
                </label>
              </section>
            ) : null}

            {activeTab === "abbreviations" ? (
              <section className="flex h-full min-h-0 flex-col gap-5">
                <div>
                  <h4 className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
                    Từ viết tắt
                  </h4>
                  <p className="mt-2 max-w-3xl text-[13px] leading-5 text-ink-2">
                    Khi capture, các từ viết tắt trong comment được đổi
                    thành cách đọc bên dưới (đó là chữ Vbee sẽ đọc). Chỉ
                    đổi khi từ đứng riêng, không phân biệt hoa thường; các
                    chuỗi như <code>50k</code>, <code>t12</code> hay{" "}
                    <code>K-pop</code> được giữ nguyên. Thay đổi chỉ áp
                    dụng cho lần capture sau, không đổi project đã có.
                  </p>
                </div>

                <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
                  <div className="flex min-h-0 flex-col gap-4">
                    <div className="flex flex-wrap items-start gap-2">
                      <input
                        type="text"
                        value={newAbbreviation}
                        maxLength={MAX_ABBREVIATION_LENGTH}
                        disabled={disabled}
                        placeholder="Viết tắt (vd: ko)"
                        onChange={(event) =>
                          setNewAbbreviation(event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addRow();
                          }
                        }}
                        className={`${fieldClassName} w-44 shrink-0`}
                      />
                      <input
                        type="text"
                        value={newSpoken}
                        maxLength={MAX_SPOKEN_LENGTH}
                        disabled={disabled}
                        placeholder="Đọc thành (vd: không)"
                        onChange={(event) =>
                          setNewSpoken(event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addRow();
                          }
                        }}
                        className={`${fieldClassName} min-w-48 flex-1`}
                      />
                      <Button
                        variant="primary"
                        disabled={disabled}
                        onClick={addRow}
                        className="shrink-0"
                      >
                        Thêm
                      </Button>
                    </div>
                    {addError ? (
                      <p className="-mt-2 text-[12px] text-danger">
                        {addError}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="search"
                        value={filter}
                        placeholder="Tìm trong danh sách..."
                        onChange={(event) =>
                          setFilter(event.target.value)
                        }
                        className={`${fieldClassName} max-w-xs`}
                      />
                      <span className="text-[12px] text-ink-3">
                        {needle
                          ? `${visibleRows.length}/${rows.length} từ`
                          : `${rows.length} từ`}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={resetToDefaults}
                        className="ml-auto"
                      >
                        Khôi phục mặc định
                      </Button>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-line">
                      {visibleRows.length === 0 ? (
                        <p className="px-3 py-8 text-center text-[13px] text-ink-3">
                          {rows.length === 0
                            ? "Chưa có từ viết tắt nào. Thêm ở ô phía trên."
                            : "Không có từ nào khớp."}
                        </p>
                      ) : (
                        <ul className="divide-y divide-line">
                          {visibleRows.map(({ row, index }) => {
                            const issue = issues[index];

                            return (
                              <li
                                key={row.id}
                                className="flex flex-wrap items-start gap-2 px-3 py-2"
                              >
                                <input
                                  type="text"
                                  value={row.abbreviation}
                                  maxLength={MAX_ABBREVIATION_LENGTH}
                                  disabled={disabled}
                                  aria-label="Từ viết tắt"
                                  onChange={(event) =>
                                    updateRow(
                                      row.id,
                                      "abbreviation",
                                      event.target.value
                                    )
                                  }
                                  className={`${fieldClassName} w-44 shrink-0 ${
                                    issue
                                      ? "border-danger"
                                      : ""
                                  }`}
                                />
                                <span
                                  aria-hidden
                                  className="py-2 text-ink-3"
                                >
                                  →
                                </span>
                                <input
                                  type="text"
                                  value={row.spoken}
                                  maxLength={MAX_SPOKEN_LENGTH}
                                  disabled={disabled}
                                  aria-label="Cách đọc"
                                  onChange={(event) =>
                                    updateRow(
                                      row.id,
                                      "spoken",
                                      event.target.value
                                    )
                                  }
                                  className={`${fieldClassName} min-w-48 flex-1 ${
                                    issue
                                      ? "border-danger"
                                      : ""
                                  }`}
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={disabled}
                                  onClick={() => removeRow(row.id)}
                                  className="shrink-0 text-ink-3 hover:text-danger"
                                >
                                  Xóa
                                </Button>
                                {issue ? (
                                  <p className="basis-full pl-1 text-[12px] text-danger">
                                    {issue}
                                  </p>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>

                  <aside className="space-y-2 rounded-lg border border-line bg-panel p-3">
                    <h5 className="text-sm font-medium text-ink">
                      Thử nhanh
                    </h5>
                    <p className="text-[12px] leading-5 text-ink-3">
                      Dùng danh sách đang sửa (kể cả chưa lưu) để xem
                      kết quả.
                    </p>
                    <Textarea
                      value={sample}
                      onChange={(event) =>
                        setSample(event.target.value)
                      }
                      rows={5}
                    />
                    <p className="text-[12px] text-ink-3">Kết quả</p>
                    <p className="min-h-[7rem] whitespace-pre-wrap break-words rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-5 text-ink">
                      {sampleResult}
                    </p>
                  </aside>
                </div>
              </section>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3">
          <div className="min-w-0 flex-1 text-[13px]">
            {status ? (
              <p className="rounded-md border border-success/30 bg-success/10 px-3 py-1.5 text-success">
                {status}
              </p>
            ) : null}
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={disabled}
            className="shrink-0"
          >
            {saving ? "Đang lưu..." : "Lưu"}
          </Button>
        </div>
      </form>
    </div>
  );
}
