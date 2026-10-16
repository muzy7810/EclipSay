"use client";

const TARGET_SAMPLE_RATE = 16_000;

type AudioContextConstructor = new () => AudioContext;

function getAudioContextConstructor() {
  const audioWindow = window as typeof window & { webkitAudioContext?: AudioContextConstructor };
  return window.AudioContext ?? audioWindow.webkitAudioContext;
}

function mixToMono(buffer: AudioBuffer) {
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < buffer.length; index += 1) {
      mono[index] += data[index] / buffer.numberOfChannels;
    }
  }
  return mono;
}

function resample(input: Float32Array, sourceRate: number) {
  if (sourceRate === TARGET_SAMPLE_RATE) return input;
  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  const output = new Float32Array(Math.max(1, Math.round(input.length / ratio)));
  for (let index = 0; index < output.length; index += 1) {
    const start = Math.floor(index * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((index + 1) * ratio)));
    let total = 0;
    for (let sourceIndex = start; sourceIndex < end; sourceIndex += 1) total += input[sourceIndex];
    output[index] = total / (end - start);
  }
  return output;
}

function writeText(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function encodeWav(samples: Float32Array) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  writeText(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeText(view, 8, "WAVE");
  writeText(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (const sample of samples) {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function supportsAudioConversion() {
  return typeof window !== "undefined" && Boolean(getAudioContextConstructor());
}

export async function convertAudioBlobToWav(audio: Blob, maxDurationSeconds?: number) {
  const AudioContextClass = getAudioContextConstructor();
  if (!AudioContextClass) throw new Error("当前浏览器无法处理录音格式，请使用最新版 Chrome 或 Edge。");

  const context = new AudioContextClass();
  let decodeTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const decoded = await Promise.race([
      audio.arrayBuffer().then((buffer) => context.decodeAudioData(buffer)),
      new Promise<never>((_, reject) => {
        decodeTimer = setTimeout(() => reject(new Error("Audio decoding timed out")), 20_000);
      }),
    ]);
    const mono = mixToMono(decoded);
    const capped = maxDurationSeconds === undefined
      ? mono
      : mono.subarray(0, Math.min(mono.length, Math.floor(maxDurationSeconds * decoded.sampleRate)));
    return encodeWav(resample(capped, decoded.sampleRate));
  } catch (error) {
    console.error("audio_conversion_failed", {
      mimeType: audio.type || "unknown",
      sizeBytes: audio.size,
      error: error instanceof Error ? error.message : "Unknown audio decode error",
    });
    throw new Error("录音文件处理失败，请重新录制。");
  } finally {
    clearTimeout(decodeTimer);
    void context.close().catch(() => undefined);
  }
}
