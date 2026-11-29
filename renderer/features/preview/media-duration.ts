export async function probeMediaDuration(
  src: string
): Promise<number | undefined> {
  if (!src || typeof document === "undefined") {
    return undefined;
  }
  return await new Promise((resolve) => {
    const media = document.createElement("video");
    const timer = window.setTimeout(() => finish(undefined), 8000);

    function finish(duration: number | undefined): void {
      window.clearTimeout(timer);
      media.removeAttribute("src");
      media.load();
      resolve(duration);
    }

    media.preload = "metadata";
    media.onloadedmetadata = () => {
      const duration = media.duration;
      finish(
        Number.isFinite(duration) && duration > 0 ? duration : undefined
      );
    };
    media.onerror = () => finish(undefined);
    media.src = src;
  });
}
