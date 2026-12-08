"""Match transcript words to measured audio times and remove verified trailing audio."""
import array
import base64
import difflib
import io
import re
import sys
import unicodedata
import wave


def normalized(word):
    return "".join(c for c in unicodedata.normalize("NFKC", word).casefold() if c.isalnum())


def measure(text, audio, transcript):
    words = re.findall(r"\S+", text)
    script = [(i, normalized(w)) for i, w in enumerate(words) if normalized(w)]
    heard = [w for w in transcript if normalized(w.word) and w.end > w.start >= 0]
    target = [x[1] for x in script]
    actual = [normalized(w.word) for w in heard]
    times = [None] * len(words)
    with wave.open(io.BytesIO(audio), "rb") as src:
        rate, frames = src.getframerate(), src.getnframes()
        duration = frames / rate
        matches = {}
        for start, hit, size in difflib.SequenceMatcher(None, target, actual, autojunk=False).get_matching_blocks():
            for n in range(size):
                w = heard[hit + n]
                if w.start < duration:
                    matches[start + n] = hit + n
                    times[script[start + n][0]] = [float(w.start), min(float(w.end), duration)]
        result = {"words": times}
        if not target or len(matches) != len(target) or src.getsampwidth() != 2:
            return result
        last = matches[len(target) - 1]
        end = heard[last].end
        if end >= duration - 0.3:
            return result
        tail = actual[last + 1:]
        repeated = bool(tail) and len(tail) <= len(target) and tail == target[-len(tail):]
        # A long quiet gap after the complete script can precede a whispered or repeated tail.
        start = min(frames, round((end + 0.10) * rate))
        src.setpos(start)
        window = array.array("h")
        window.frombytes(src.readframes(round(rate * 0.4)))
        if sys.byteorder != "little":
            window.byteswap()
        quiet = len(window) >= 0.39 * rate * src.getnchannels() and sum(s*s for s in window) / len(window) < 70**2
        if not quiet and not repeated:
            return result
        cut = end + 0.12
        if repeated:
            cut = min(cut, max(end, heard[last + 1].start))
        src.rewind()
        data = src.readframes(min(frames, round(cut * rate)))
        out = io.BytesIO()
        with wave.open(out, "wb") as dst:
            dst.setparams(src.getparams()); dst.writeframes(data)
        result["wav"] = base64.b64encode(out.getvalue()).decode("ascii")
        return result
