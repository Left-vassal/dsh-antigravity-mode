function asciiTag(bytes, offset) {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

/**
 * Validate a 16kHz mono PCM16 RIFF WAVE buffer before native inference.
 * Walks RIFF chunks cleanly so standard padding/metadata chunks (e.g. FLLR) are accepted.
 * @param {Uint8Array} bytes
 * @param {number} maxDurationSeconds
 * @returns {{ durationSeconds: number, dataOffset: number, dataSize: number }}
 */
export function validateWave(bytes, maxDurationSeconds = 128) {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error('音频数据无效。');
  }
  if (bytes.byteLength < 44) {
    throw new Error('音频文件过短或格式不完整。');
  }
  if (asciiTag(bytes, 0) !== 'RIFF' || asciiTag(bytes, 8) !== 'WAVE') {
    throw new Error('音频格式必须是 PCM WAV。');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let hasFmt = false;
  let dataOffset = -1;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= bytes.byteLength) {
    const id = asciiTag(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const payloadOffset = offset + 8;
    if (payloadOffset + size > bytes.byteLength) {
      throw new Error('WAV 数据块长度无效或已损坏。');
    }

    if (id === 'fmt ') {
      if (size < 16) throw new Error('WAV fmt 头信息不完整。');
      const audioFormat = view.getUint16(payloadOffset, true);
      const channels = view.getUint16(payloadOffset + 2, true);
      const sampleRate = view.getUint32(payloadOffset + 4, true);
      const byteRate = view.getUint32(payloadOffset + 8, true);
      const blockAlign = view.getUint16(payloadOffset + 12, true);
      const bitsPerSample = view.getUint16(payloadOffset + 14, true);
      if (
        audioFormat !== 1 ||
        channels !== 1 ||
        sampleRate !== 16000 ||
        byteRate !== 32000 ||
        blockAlign !== 2 ||
        bitsPerSample !== 16
      ) {
        throw new Error('仅支持 16kHz 单声道 16-bit PCM WAV 音频。');
      }
      hasFmt = true;
    } else if (id === 'data') {
      dataOffset = payloadOffset;
      dataSize = size;
      break;
    }

    offset = payloadOffset + size + (size % 2);
  }

  if (!hasFmt || dataOffset < 0) {
    throw new Error('WAV 数据块格式不支持。');
  }
  if (dataSize <= 0 || dataSize % 2 !== 0 || dataOffset + dataSize > bytes.byteLength) {
    throw new Error('WAV 数据长度无效或已损坏。');
  }
  const durationSeconds = dataSize / 32000;
  if (durationSeconds > maxDurationSeconds) {
    throw new Error(`单段语音不能超过 ${Math.floor(maxDurationSeconds)} 秒。`);
  }
  return { durationSeconds, dataOffset, dataSize };
}
