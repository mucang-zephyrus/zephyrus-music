import type { FileType, Picture } from 'taglib-wasm';
import { TagLib } from 'taglib-wasm';

import wasmUrl from '../../../node_modules/taglib-wasm/dist/taglib-web.wasm?url';

let engine: Promise<TagLib> | undefined;

const supportedFormats: Partial<Record<FileType, { ext: string; mime: string }>> = {
  MP3: { ext: 'mp3', mime: 'audio/mpeg' },
  MP4: { ext: 'm4a', mime: 'audio/mp4' },
  FLAC: { ext: 'flac', mime: 'audio/flac' },
  OGG: { ext: 'ogg', mime: 'audio/ogg' },
  OPUS: { ext: 'opus', mime: 'audio/ogg' },
  WAV: { ext: 'wav', mime: 'audio/wav' }
};

// A bare AAC stream can be mistaken for MP3 by TagLib, even after a leading ID3 header.
function adtsOffset(bytes: Uint8Array): number {
  let offset = 0;
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = bytes.subarray(6, 10).reduce((value, byte) => (value << 7) | (byte & 0x7f), 0);
    offset = 10 + size + (bytes[3] === 4 && bytes[5] & 0x10 ? 10 : 0);
  }
  return offset + 7 <= bytes.length && bytes[offset] === 0xff && (bytes[offset + 1] & 0xf6) === 0xf0
    ? offset
    : -1;
}

export async function writeDownloadAudioTags(
  input: Blob,
  ext: string,
  tags: Record<string, string>,
  cover?: Picture
): Promise<{ blob: Blob; ext: string; tagged: boolean }> {
  const bytes = new Uint8Array(await input.arrayBuffer());
  const aacOffset = adtsOffset(bytes);
  engine ??= TagLib.initialize({ wasmUrl, forceWasmType: 'emscripten' }).catch((error) => {
    engine = undefined;
    throw error;
  });
  const taglib = await engine;
  const file = await taglib.open(bytes);
  try {
    const fileType = file.getFormat();
    const format =
      fileType === 'MATROSKA' && (ext === 'webm' || /^(?:audio|video)\/webm\b/i.test(input.type))
        ? { ext: 'webm', mime: 'audio/webm' }
        : supportedFormats[fileType];
    if (!format || !file.isValid()) throw new Error('Unsupported audio container');
    for (const [key, value] of Object.entries(tags)) {
      if (!value.trim()) continue;
      if (key !== 'LYRICS') file.setProperty(key, value);
    }
    if (tags.LYRICS?.trim()) {
      if (fileType === 'MP3') file.removeId3v2Frames('SYLT');
      // TagLib exposes old ID3 lyric frames with descriptions as LYRICS:<description>.
      for (const key of Object.keys(file.properties())) {
        const isOldLyric =
          /^(?:LYRICS:.*|USLT|UNSYNCEDLYRICS|SYNCEDLYRICS|LYRICS_LRC|LYRICS_TRANSLATION)$/i.test(
            key
          );
        if (isOldLyric && !tags[key.toUpperCase()]) file.setProperty(key, '');
      }
      file.setLyrics([{ text: tags.LYRICS }]);
    }
    if (cover) {
      try {
        file.setPictures([
          cover,
          ...file.getPictures().filter((picture) => picture.type !== 'FrontCover')
        ]);
      } catch (error) {
        console.warn('Could not write download cover:', error);
      }
    }
    if (!file.save()) throw new Error('Could not save audio tags');
    const output = Uint8Array.from(file.getFileBuffer());
    if (!output.length) throw new Error('Empty tagged audio file');
    if (aacOffset >= 0) {
      // TagLib treats ADTS as MP3. Keep its ID3v2 header and the original AAC stream.
      const outputOffset = adtsOffset(output);
      if (outputOffset <= 0) throw new Error('Could not write AAC tags');
      return {
        blob: new Blob([output.subarray(0, outputOffset), input.slice(aacOffset)], {
          type: 'audio/aac'
        }),
        ext: 'aac',
        tagged: true
      };
    }
    return { blob: new Blob([output], { type: format.mime }), ext: format.ext, tagged: true };
  } finally {
    file.dispose();
  }
}
