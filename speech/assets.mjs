export const MODEL_ID = 'sensevoice-zh-en-ja-ko-yue-2024-07-17';

export const SUPPORTED_LANGUAGES = [
  { id: 'auto', label: '自动（中英混说）' },
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
  { id: 'yue', label: '粤语' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' }
];

export const MIRROR_ORIGINS = ['https://huggingface.co', 'https://hf-mirror.com'];

export const MODEL_ASSETS = [
  {
    name: 'model.int8.onnx',
    path: '/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/model.int8.onnx',
    size: 239233841,
    sha256: 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51'
  },
  {
    name: 'tokens.txt',
    path: '/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/tokens.txt',
    size: 315894,
    sha256: 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc'
  },
  {
    name: 'silero_vad.onnx',
    path: '/csukuangfj/vad/resolve/fba88cd2e921609e7675c3aaf51e0b9b295da4bc/silero_vad.onnx',
    size: 1807522,
    sha256: 'a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28'
  }
];

export const TOTAL_MODEL_BYTES = MODEL_ASSETS.reduce((sum, item) => sum + item.size, 0);

export const SPEECH_LIMITS = {
  maxAudioBytes: 4 * 1024 * 1024,
  maxDurationSeconds: 120,
  idleTimeoutMs: 300_000,
  threads: 2,
  vadThreshold: 0.5,
  minSilenceSeconds: 0.9,
  minSpeechSeconds: 0.2,
  segmentSeconds: 30,
  vadOnsetPaddingSeconds: 0.3
};
