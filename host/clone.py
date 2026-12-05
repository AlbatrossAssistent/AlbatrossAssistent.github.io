# Your own voice for Albatross: Chatterbox Multilingual (Resemble AI, MIT) speaks any text in 23 languages in the voice of a short
# recording. Started by host/clone.js with the Python of its own folder (<LocalAppData>\Albatross\voiceclone\venv).
#   python clone.py --download          fetch the model (into HF_HOME, set by clone.js) and exit
#   python clone.py                      one JSON request per line on stdin, one JSON answer per line on stdout:
#     {"id", "op": "tts", "text", "lang": "de", "voice": <path of the recording>, "exaggeration": 0.5, "cfg": 0.5}
#        -> {"id", "wav": base64 (16-bit mono), "device"}
#     {"id", "op": "device"} -> {"id", "device": "cuda" | "cpu"}
# Everything it says carries Resemble AI's inaudible watermark (Perth), so it can be recognised as made by an AI.
import sys, os, json, base64, io, re, wave, threading

LANGS = {"ar", "da", "de", "el", "en", "es", "fi", "fr", "he", "hi", "it", "ja", "ko", "ms", "nl", "no", "pl", "pt", "ru", "sv", "sw", "tr", "zh"}
model, lock = None, threading.Lock()

def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n"); sys.stdout.flush()

def device():
    import torch
    return "cuda" if torch.cuda.is_available() else "cpu"

def load():
    global model
    if model is None:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
        model = ChatterboxMultilingualTTS.from_pretrained(device=device())
    return model

# Chatterbox speaks about 20 seconds at a time well; longer text is said sentence group by sentence group and joined
def pieces(text, most=260):
    parts, cur = [], ""
    for s in re.split(r"(?<=[.!?。！？;:])\s+|\n+", text):
        s = s.strip()
        if not s: continue
        while len(s) > most:                       # a very long sentence: cut at a comma or a space
            cut = max(s.rfind(",", 0, most), s.rfind(" ", 0, most))
            cut = cut if cut > most // 3 else most
            parts.append(s[:cut + 1].strip()); s = s[cut + 1:].strip()
        if cur and len(cur) + len(s) + 1 > most: parts.append(cur); cur = s
        else: cur = (cur + " " + s).strip()
    if cur: parts.append(cur)
    return parts[:40]

def tts(req):
    lang = (req.get("lang") or "en").split("-")[0].lower()
    if lang == "nb" or lang == "nn": lang = "no"
    if lang not in LANGS: return {"none": True}
    voice = req.get("voice") or ""
    if not os.path.isfile(voice): return {"error": "The voice recording is missing"}
    import numpy as np
    m = load()
    gap = np.zeros(int(m.sr * 0.18), dtype=np.float32)
    chunks = []
    for p in pieces(str(req.get("text") or "")[:4000]):
        w = m.generate(p, language_id=lang, audio_prompt_path=voice,
                       exaggeration=float(req.get("exaggeration") or 0.5), cfg_weight=float(req.get("cfg") if req.get("cfg") is not None else 0.5))
        chunks += [w.squeeze().detach().cpu().numpy().astype(np.float32), gap]
    if not chunks: return {"error": "Nothing to say"}
    samples = np.concatenate(chunks[:-1])
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    b = io.BytesIO(); w = wave.open(b, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(m.sr); w.writeframes(pcm); w.close()
    return {"wav": base64.b64encode(b.getvalue()).decode("ascii"), "engine": "chatterbox", "device": device()}

if "--download" in sys.argv:
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    print("ok"); sys.exit(0)

for line in sys.stdin:
    try: req = json.loads(line)
    except Exception: continue
    rid = req.get("id")
    try:
        with lock:
            if req.get("op") == "tts": res = tts(req)
            elif req.get("op") == "device": res = {"device": device()}
            else: res = {"error": "unknown op"}
    except Exception as e:
        res = {"error": "%s: %s" % (type(e).__name__, e)}
    res["id"] = rid; out(res)
