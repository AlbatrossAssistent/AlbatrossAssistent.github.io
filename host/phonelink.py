# Your phone as the PC's speaker and microphone (host/phonelink.js starts this with the Python of its own folder,
# <LocalAppData>\Albatross\phonelink\venv, which has soundcard and numpy).
#   python phonelink.py speaker   what Windows plays (WASAPI loopback of the default speakers), as 24 kHz mono 16-bit on stdout
#   python phonelink.py mic       16 kHz mono 16-bit from stdin, played into VB-CABLE's "CABLE Input": every app that picks
#                                 "CABLE Output" as its microphone hears the phone
#   python phonelink.py check     {"loopback": bool, "cable": bool, "speaker": name} on stdout
# Errors go to stderr; the process ends when stdin closes (mic) or stdout breaks (speaker).
import sys, json, warnings

warnings.simplefilter("ignore")   # soundcard warns about discontinuities on every gap; that's normal here
import numpy as np
import soundcard as sc

OUT_RATE, IN_RATE = 24000, 16000


def cable():
    return next((s for s in sc.all_speakers() if "CABLE Input" in s.name), None)


def speaker():
    spk = sc.default_speaker()
    mic = sc.get_microphone(id=str(spk.name), include_loopback=True)
    out = sys.stdout.buffer
    sys.stderr.write("speaker: %s\n" % spk.name); sys.stderr.flush()
    with mic.recorder(samplerate=OUT_RATE, channels=1, blocksize=OUT_RATE // 50) as r:
        while True:
            d = r.record(numframes=OUT_RATE // 10)                # 100 ms
            pcm = (np.clip(d[:, 0] if d.ndim > 1 else d, -1, 1) * 32767).astype("<i2").tobytes()
            out.write(pcm); out.flush()


def mic():
    c = cable()
    if c is None:
        sys.stderr.write("no CABLE Input: install VB-CABLE first\n"); sys.exit(3)
    inp = sys.stdin.buffer
    with c.player(samplerate=IN_RATE, channels=1, blocksize=IN_RATE // 50) as p:
        while True:
            b = inp.read(IN_RATE // 10 * 2)                      # 100 ms
            if not b:
                break
            p.play(np.frombuffer(b[: len(b) - len(b) % 2], dtype="<i2").astype(np.float32) / 32768.0)


def check():
    res = {"loopback": False, "cable": cable() is not None, "speaker": ""}
    try:
        spk = sc.default_speaker(); res["speaker"] = spk.name
        sc.get_microphone(id=str(spk.name), include_loopback=True); res["loopback"] = True
    except Exception as e:
        res["error"] = str(e)
    print(json.dumps(res))


if __name__ == "__main__":
    {"speaker": speaker, "mic": mic, "check": check}[sys.argv[1] if len(sys.argv) > 1 else "check"]()
