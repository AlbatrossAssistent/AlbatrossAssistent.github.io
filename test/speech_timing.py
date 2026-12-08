import base64
import io
import sys
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "host"))
from speechtiming import measure


def recording(seconds):
    data = io.BytesIO()
    with wave.open(data, "wb") as w:
        w.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        w.writeframes(b"\x00\x10" * int(8000 * seconds))
    return data.getvalue()


def word(text, start, end):
    return SimpleNamespace(word=text, start=start, end=end)


class SpeechTimingTests(unittest.TestCase):
    def test_unmatched_words_have_no_seek_time(self):
        r = measure("Press the blue button.", recording(4),
                    [word("Press", .2, .5), word("button", 3.2, 3.6)])
        self.assertEqual(r["words"], [[.2, .5], None, None, [3.2, 3.6]])
        self.assertNotIn("wav", r)

    def test_trims_a_repeated_ending_but_keeps_scripted_repetitions(self):
        src = recording(4)
        heard = [word("Stop", .1, .6), word("stop", .8, 1.2), word("stop", 2.5, 2.8)]
        r = measure("Stop, stop.", src, heard)
        self.assertEqual(r["words"], [[.1, .6], [.8, 1.2]])
        with wave.open(io.BytesIO(base64.b64decode(r["wav"])), "rb") as trimmed:
            self.assertAlmostEqual(trimmed.getnframes() / trimmed.getframerate(), 1.32)
        self.assertNotIn("wav", measure("Stop, stop, stop.", src, heard))

    def test_preserves_an_unverified_audible_tail(self):
        self.assertNotIn("wav", measure("Ready.", recording(2), [word("ready", .1, .4)]))


if __name__ == "__main__":
    unittest.main()
