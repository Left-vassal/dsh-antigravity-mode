import base64
import json
import re
import struct
import sys
import time

import numpy as np
import sherpa_onnx

SUPPORTED_LANGUAGES = {'auto', 'zh', 'en'}
DISALLOWED_LANG_RE = re.compile(r'<\|\s*(?:ja|ko|yue)\s*\|>|^(?:ja|ko|yue)$', re.IGNORECASE)
DISALLOWED_SCRIPT_RE = re.compile(r'[\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af\u1100-\u11ff]')
SPECIAL_TAG_RE = re.compile(r'<\|[^|]+\|>')
CJK_SPACE_RE = re.compile(r'(?<=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])\s+(?=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])')
SHORT_MID_PERIOD_RE = re.compile(r'([\u4e00-\u9fffA-Za-z0-9]{1,8})。(?=[\u4e00-\u9fffA-Za-z0-9])')

recognizer = None
zh_fallback_recognizer = None
detector = None
config_state = None
current_language = 'auto'


def write_msg(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def clean_text(raw):
    return SPECIAL_TAG_RE.sub('', str(raw or '')).strip()


def join_segments(pieces):
    cleaned = [p.strip() for p in pieces if p and p.strip()]
    if not cleaned:
        return ''
    merged = []
    last_idx = len(cleaned) - 1
    for i, seg in enumerate(cleaned):
        # Soften premature periods inside a single chunk after very short clauses
        seg = SHORT_MID_PERIOD_RE.sub(r'\1，', seg)
        if i < last_idx and seg.endswith('。'):
            core_len = len(re.sub(r'[\s，。！？、,.!?]', '', seg))
            if core_len <= 14:
                seg = seg[:-1] + ('，' if core_len >= 4 else '')
        merged.append(seg)
    text = ' '.join(merged)
    text = CJK_SPACE_RE.sub('', text)
    text = re.sub(r'，{2,}', '，', text)
    text = re.sub(r'^[，、]+', '', text)
    return text.strip()


def validate_wave(audio, max_audio_bytes):
    if len(audio) > max_audio_bytes:
        raise ValueError('语音数据超过最大限制（4 MB）。')
    if len(audio) < 44:
        raise ValueError('音频文件过短或格式不完整。')
    if audio[0:4] != b'RIFF' or audio[8:12] != b'WAVE':
        raise ValueError('音频格式必须是 PCM WAV。')

    has_fmt = False
    data_offset = -1
    data_size = 0
    offset = 12
    total_len = len(audio)

    while offset + 8 <= total_len:
        chunk_id = audio[offset:offset + 4]
        (chunk_size,) = struct.unpack_from('<I', audio, offset + 4)
        payload = offset + 8
        if payload + chunk_size > total_len:
            raise ValueError('WAV 数据长度无效或已损坏。')

        if chunk_id == b'fmt ':
            if chunk_size < 16:
                raise ValueError('WAV fmt 头信息不完整。')
            audio_fmt, channels, sample_rate, byte_rate, block_align, bits_per_sample = struct.unpack_from(
                '<HHIIHH', audio, payload
            )
            if (
                audio_fmt != 1
                or channels != 1
                or sample_rate != 16000
                or byte_rate != 32000
                or block_align != 2
                or bits_per_sample != 16
            ):
                raise ValueError('仅支持 16kHz 单声道 16-bit PCM WAV 音频。')
            has_fmt = True
        elif chunk_id == b'data':
            data_offset = payload
            data_size = chunk_size
            break

        offset = payload + chunk_size + (chunk_size % 2)

    if not has_fmt or data_offset < 0:
        raise ValueError('WAV 数据块格式不支持。')
    if data_size <= 0 or data_size % 2 != 0 or data_offset + data_size > total_len:
        raise ValueError('WAV 数据长度无效或已损坏。')
    return data_size / 32000.0, data_offset, data_size


def build_recognizer(language):
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=config_state['model'],
        tokens=config_state['tokens'],
        num_threads=int(config_state.get('threads', 2)),
        sample_rate=16000,
        feature_dim=80,
        decoding_method='greedy_search',
        debug=False,
        provider='cpu',
        language=language,
        use_itn=True,
    )


def init_engine(msg):
    global recognizer, zh_fallback_recognizer, detector, config_state, current_language
    config_state = msg
    current_language = 'auto'
    recognizer = build_recognizer(current_language)
    zh_fallback_recognizer = None

    silero = sherpa_onnx.SileroVadModelConfig(
        model=msg['vad'],
        threshold=float(msg.get('vadThreshold', 0.5)),
        min_silence_duration=float(msg.get('minSilenceSeconds', 0.4)),
        min_speech_duration=float(msg.get('minSpeechSeconds', 0.2)),
        window_size=512,
        max_speech_duration=float(msg.get('segmentSeconds', 30)),
    )
    vad_cfg = sherpa_onnx.VadModelConfig(
        silero_vad=silero,
        sample_rate=16000,
        num_threads=int(msg.get('threads', 2)),
        provider='cpu',
        debug=False,
    )
    buf_secs = float(msg.get('segmentSeconds', 30)) + float(msg.get('minSilenceSeconds', 0.4)) + 1.0
    detector = sherpa_onnx.VoiceActivityDetector(vad_cfg, buffer_size_in_seconds=buf_secs)


def is_disallowed_language(result, raw_text, cleaned_text):
    detected_lang = str(getattr(result, 'lang', '') or '').strip()
    if detected_lang and DISALLOWED_LANG_RE.search(detected_lang):
        return True
    if raw_text and DISALLOWED_LANG_RE.search(raw_text):
        return True
    if cleaned_text and DISALLOWED_SCRIPT_RE.search(cleaned_text):
        return True
    return False


def get_zh_fallback_recognizer():
    global zh_fallback_recognizer
    if zh_fallback_recognizer is None:
        zh_fallback_recognizer = build_recognizer('zh')
    return zh_fallback_recognizer


def run_transcribe(audio_b64, language):
    global recognizer, current_language
    if recognizer is None or detector is None or config_state is None:
        raise RuntimeError('语音识别引擎尚未初始化。')

    lang = language if language in SUPPORTED_LANGUAGES else 'auto'
    if lang != current_language:
        recognizer = build_recognizer(lang)
        current_language = lang

    audio = base64.b64decode(audio_b64 or '')
    max_bytes = int(config_state.get('maxAudioBytes', 4 * 1024 * 1024))
    duration_seconds, data_offset, data_size = validate_wave(audio, max_bytes)

    samples = np.frombuffer(audio, dtype='<i2', offset=data_offset, count=data_size // 2).astype(np.float32) / 32768.0
    detector.reset()

    started = time.perf_counter()
    texts = []
    onset_padding = round(float(config_state.get('vadOnsetPaddingSeconds', 0.3)) * 16000)
    is_first = True

    def decode_samples(chunk):
        stream = recognizer.create_stream()
        stream.accept_waveform(16000, chunk)
        recognizer.decode_stream(stream)
        raw_text = str(stream.result.text or '')
        piece = clean_text(raw_text)
        # Restrict auto mode to Mandarin + English: re-decode with Mandarin if SenseVoice drifts to ja/ko/yue
        if lang == 'auto' and is_disallowed_language(stream.result, raw_text, piece):
            zh_rec = get_zh_fallback_recognizer()
            zh_stream = zh_rec.create_stream()
            zh_stream.accept_waveform(16000, chunk)
            zh_rec.decode_stream(zh_stream)
            piece = clean_text(zh_stream.result.text)
        if piece:
            texts.append(piece)

    def drain():
        nonlocal is_first
        while not detector.empty():
            seg = detector.front
            speech = np.asarray(seg.samples, dtype=np.float32)
            start = int(seg.start)
            if is_first:
                is_first = False
                frm = max(0, start - onset_padding)
                if frm < start:
                    speech = np.concatenate((samples[frm:start], speech))
            decode_samples(speech)
            detector.pop()

    for offset in range(0, len(samples), 512):
        detector.accept_waveform(samples[offset:offset + 512])
        drain()
    detector.flush()
    drain()

    segment_seconds = float(config_state.get('segmentSeconds', 30))
    if not texts and 0.2 <= duration_seconds <= segment_seconds and len(samples) > 0:
        rms = float(np.sqrt(np.mean(samples * samples)))
        if rms > 0.002:
            decode_samples(samples)

    return {
        'text': join_segments(texts),
        'audioSeconds': duration_seconds,
        'inferenceSeconds': time.perf_counter() - started,
    }


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception as exc:
            write_msg({'type': 'error', 'error': str(exc)})
            continue

        msg_type = msg.get('type')
        if msg_type == 'init':
            try:
                init_engine(msg)
                write_msg({'type': 'ready'})
            except Exception as exc:
                write_msg({'type': 'init_error', 'error': str(exc)})
                sys.exit(1)
        elif msg_type == 'transcribe':
            try:
                result = run_transcribe(msg.get('audioBase64', ''), msg.get('language', 'auto'))
                write_msg({'type': 'result', 'id': msg.get('id'), 'ok': True, **result})
            except Exception as exc:
                write_msg({'type': 'result', 'id': msg.get('id'), 'ok': False, 'error': str(exc)})
        elif msg_type == 'shutdown':
            sys.exit(0)


if __name__ == '__main__':
    main()
