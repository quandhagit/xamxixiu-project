export const WAVEFORM_BAR_PITCH_PX = 2;
export const WAVEFORM_PEAKS_PER_SECOND = 32;
export const WAVEFORM_PEAKS_MIN = 240;
export const WAVEFORM_PEAKS_MAX = 8192;
/** RMS that fills the waveform. Higher = shorter bars for typical speech/music. */
export const WAVEFORM_LOUDNESS_REF = 0.15;
export const WAVEFORM_BAR_MIN_PERCENT = 8;
export const WAVEFORM_BAR_RANGE_PERCENT = 72;

export function waveformBarCount(
  widthPx: number,
  pitchPx = WAVEFORM_BAR_PITCH_PX
): number {
  if (!Number.isFinite(widthPx) || widthPx <= 0 || pitchPx <= 0) {
    return 0;
  }
  return Math.max(1, Math.floor(widthPx / pitchPx));
}

export function waveformBucketCount(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return WAVEFORM_PEAKS_MIN;
  }
  return Math.min(
    WAVEFORM_PEAKS_MAX,
    Math.max(
      WAVEFORM_PEAKS_MIN,
      Math.ceil(durationSeconds * WAVEFORM_PEAKS_PER_SECOND)
    )
  );
}

export function sampleWaveformPeaks(
  peaks: number[],
  count: number
): number[] {
  if (peaks.length === 0 || count <= 0) {
    return [];
  }
  const bars = Math.min(count, peaks.length);
  if (bars === peaks.length) {
    return peaks.slice();
  }
  const sampled: number[] = [];
  for (let index = 0; index < bars; index += 1) {
    const start = Math.floor((index * peaks.length) / bars);
    const end = Math.max(
      start + 1,
      Math.floor(((index + 1) * peaks.length) / bars)
    );
    let peak = 0;
    for (let sample = start; sample < end && sample < peaks.length; sample += 1) {
      peak = Math.max(peak, peaks[sample] ?? 0);
    }
    sampled.push(peak);
  }
  return sampled;
}

export function waveformBarHeightPercent(peak: number, volume = 1): number {
  const gain = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
  if (gain <= 0) {
    return 0;
  }
  const value = Number.isFinite(peak) ? Math.max(0, peak) : 0;
  const effective = Math.min(1, (value * gain) / WAVEFORM_LOUDNESS_REF);
  return Math.round(
    (WAVEFORM_BAR_MIN_PERCENT + effective * WAVEFORM_BAR_RANGE_PERCENT) * 100
  ) / 100;
}

export function waveformPeaksFromSamples(
  data: ArrayLike<number>,
  count: number
): number[] {
  if (count <= 0 || data.length === 0) {
    return [];
  }
  const size = Math.max(1, Math.floor(data.length / count));
  const peaks: number[] = [];
  let sumSq = 0;
  let samples = 0;
  for (let index = 0; index < count; index += 1) {
    let peak = 0;
    const start = index * size;
    for (let sample = start; sample < start + size && sample < data.length; sample += 1) {
      const value = data[sample] ?? 0;
      peak = Math.max(peak, Math.abs(value));
      sumSq += value * value;
      samples += 1;
    }
    peaks.push(peak);
  }
  const rms = Math.min(1, Math.sqrt(sumSq / Math.max(1, samples)));
  const maxPeak = Math.max(...peaks, 0.0001);
  return peaks.map((peak) => (peak / maxPeak) * rms);
}

export async function computeWaveformPeaks(
  url: string,
  buckets?: number
): Promise<number[]> {
  if (!url || typeof AudioContext === "undefined") {
    return [];
  }
  const context = new AudioContext();
  try {
    const response = await fetch(url);
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    const data = buffer.getChannelData(0);
    const count = buckets ?? waveformBucketCount(buffer.duration);
    return waveformPeaksFromSamples(data, count);
  } catch {
    return [];
  } finally {
    void context.close();
  }
}
