export function assetMediaSrc(assetId: string): string {
  return `xammedia://library/?id=${encodeURIComponent(assetId)}`;
}

/** Streams a timeline file (project or library) with byte ranges. */
export function projectMediaSrc(projectId: string, file: string): string {
  return `xammedia://project/?project=${encodeURIComponent(projectId)}&file=${encodeURIComponent(file)}`;
}

export function assetFileName(file: string): string {
  return file.split(/[\\/]/).pop() ?? file;
}
