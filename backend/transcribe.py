"""transcribe.py — audio file -> list of timed words, using faster-whisper."""
import subprocess
from typing import Callable, Optional

from profanity import Word

SAMPLE_RATE = 16000


def decode_audio(path: str, ffmpeg_exe: Optional[str] = None):
    """Any audio/video file -> mono 16 kHz float32 samples (what Whisper wants).

    We decode with FFmpeg ourselves instead of letting faster-whisper do it through PyAV,
    because PyAV versions and faster-whisper versions can disagree (and PyAV is hard to
    build on Windows). imageio-ffmpeg ships a ready-made FFmpeg binary as a normal wheel.
    """
    import numpy as np

    if ffmpeg_exe is None:
        import imageio_ffmpeg
        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    proc = subprocess.run(
        [ffmpeg_exe, "-nostdin", "-v", "error", "-i", path,
         "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"],
        capture_output=True,
    )
    if proc.returncode != 0:
        raise RuntimeError("FFmpeg couldn't read the audio: " + proc.stderr.decode(errors="replace")[-300:])
    return np.frombuffer(proc.stdout, dtype=np.float32)


class Transcriber:
    def __init__(self, model_name, device="cpu", compute_type="int8", language="en",
                 prompt=None, vad=False, threads=0):
        from faster_whisper import WhisperModel      # imported here so the other modules work without it
        self.model = WhisperModel(model_name, device=device, compute_type=compute_type, cpu_threads=threads)
        self.language, self.prompt, self.vad = language, prompt, vad

    def words(self, path: str, on_progress: Optional[Callable[[float, str], None]] = None):
        """Returns (words, duration_seconds)."""
        audio = decode_audio(path)
        duration = len(audio) / SAMPLE_RATE
        segments, _info = self.model.transcribe(
            audio,                               # samples, so faster-whisper never needs PyAV to decode
            language=self.language,
            word_timestamps=True,                # we need WHEN each word was said
            initial_prompt=self.prompt,
            vad_filter=self.vad,
            condition_on_previous_text=False,    # avoids repetition loops on long files
        )
        out = []
        for seg in segments:                     # a generator: audio is processed as we loop
            for w in seg.words or []:
                out.append(Word(start=w.start, end=w.end, text=w.word))
            if on_progress and duration:
                on_progress(min(1.0, seg.end / duration), "Transcribing")
        return out, float(duration)