# Moonbase: local AI chat for Ollama

Moonbase is a web chat for the Ollama on your own PC. You can also use that PC's AI from any other device by entering a 16-character code. Everything between that device and your PC is end-to-end encrypted.

```
 Other device (phone, laptop)  ──HTTPS──▶  Your server (server.js)  ◀──WebSocket──  Your PC (host.js) ──▶ Ollama
```

Your PC connects out to the server, so you don't need any port forwarding on your router. Your chats are stored only in the browser, never on the server.

**Live:**
- Server: https://burrow-72h3.onrender.com
- Web page: https://albatrossassistent.github.io/
- Repo: https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io

## 1. Put it on a server

You need any server with Node.js 18 or newer, like a small VPS, a Raspberry Pi or Render/Railway/Fly.io.

```bash
npm install
npm start               # runs on port 8080 (set PORT=... to change)
```

Put it behind HTTPS, for example with Caddy: `caddy reverse-proxy --from your-domain.com --to localhost:8080`. Caddy handles certificates and WebSockets automatically. Behind a proxy like that, set `TRUST_PROXY=1`, so the limits (wrong codes, wake-ups, searches) count each visitor by the address the proxy reports. Without it they count the connection's own address, which behind a proxy is the proxy's. On Render this is automatic.

## 2. Share your PC's AI

On the PC that has Ollama:

```bash
npm install
node host/host.js https://burrow-72h3.onrender.com
```

It prints your code, e.g. `K7QM-4XPT-9F2C-HW3D`, plus a link. Keep that window open while you want to share.

- You get the same code every time. It's saved in `host/host-code.json`.
- Run `node host/host.js https://burrow-72h3.onrender.com --new` to get a fresh code. The old code stops working.
- Press Ctrl+C to stop sharing.
- A **control center** window opens (http://127.0.0.1:4747, only reachable from this PC). It shows the code in big letters, whether the server and Ollama are running, which models are in GPU memory, and every incoming message live. Add `--no-panel` to skip it.
- On Windows the PC **won't go to sleep** while the host runs. No power settings are changed; it's a request that ends when the host stops. The screen can still turn off, and closing a laptop lid still sleeps it.
- `burrow-host.bat` starts Ollama if it isn't running, then starts the host.
- **Host on this device** (Settings → Connection): on the PC that runs Moonbase, this switch connects the app to Moonbase on that same PC and puts it online, so your other devices reach it with its code. It's remembered: every start connects and goes online again. Switching it off takes the PC offline; connecting somewhere else with a code switches it off.

### Updates of the Windows app

Releases are made by GitHub Actions (`.github/workflows/desktop.yml`): when `desktop/package.json` gets a new version on `main`, the smoke test runs on Linux, then a Windows machine builds the installer and publishes it as a GitHub release. The installed apps find it by themselves and update: right away when Moonbase is only in the tray, otherwise from the **Update now** pop-up (the app closes, installs and opens again), **Restart to update** in the tray, or when you close the window. Inside the app, the website's "newer version" pop-up doesn't appear: the app's pages come with the app, so only a new app version updates them. To release, bump the version and push. A version that is already released is skipped; **Run workflow** on the Actions page starts it by hand.

### Start at boot (Windows)

Flip **Start at boot** in the control center, or double-click `autostart-on.bat`. Windows asks for admin rights and your account password (a Microsoft account's password, not your PIN). Windows Task Scheduler stores the password; Moonbase never sees it. From the next restart, Ollama and Moonbase start by themselves, even before you sign in. The PC stays locked; Moonbase just runs in the background.

- Run `burrow-host.bat` once first, so Moonbase knows your server.
- While Moonbase runs in the background, `burrow-host.bat` just opens the control center.
- The log is in `host/background.log`.
- To turn it off, use the switch or `autostart-off.bat`.

### Turn the PC on from the website (smart plug + Alexa)

When your PC is off, the website can show a **Turn on PC** button. It opens your own turn-on link, which switches the PC's smart plug on (for example through an Alexa routine). The PC boots by itself when it gets power, and Moonbase starts at boot.

1. **PC:** in the BIOS/UEFI, set *Restore on AC power loss* (sometimes called *AC Back* or *Power On after power failure*) to **Power On**. Plug the PC into a smart plug.
2. **Link:** create a routine that turns the plug **on** (only on, never off), started by a URL trigger from a service like [Voice Monkey](https://voicemonkey.io) or [Virtual Smart Home](https://www.virtualsmarthome.xyz). The service gives you a secret https link.
3. **Website:** paste that link in **Settings → Connection → Turn-on link**. It's saved on that device, and in your account encrypted with your passphrase if you're signed in. It never goes to the Moonbase server.
4. Turn on **Start at boot** (above), so Moonbase comes online after the PC boots.

When the PC is offline, press **Turn on PC** under the connection status. The page connects by itself once the PC is up, usually within 1 to 2 minutes.

- The button only shows while the PC is offline, so it never touches a running PC.
- Treat the link like a password: anyone who has it can switch the plug on.
- After you shut the PC down, switch the plug off (for example "Alexa, turn off PC plug"), so turning it on next time actually gives it power.

## 3. Connect from another device

Open `https://burrow-72h3.onrender.com` (or https://albatrossassistent.github.io/), go to **Connect with code**, enter the code and press **Connect**. Or open the link that host.js printed.

## Using it only on your own PC (no server)

Open `public/index.html` in your browser. It talks to `http://localhost:11434`. If it can't connect, allow the page's own address, e.g. `setx OLLAMA_ORIGINS "https://albatrossassistent.github.io"` (Windows), and restart Ollama. Don't use `*`: that lets every website you visit use your Ollama.

## Security

- **End-to-end encrypted.** The code has two halves. `K7QM-4XPT` tells the server which PC to connect to. `9F2C-HW3D` is an encryption key that never leaves the browser or your PC (in links it comes after `#`, which browsers never send to a server). Messages and answers are encrypted with AES-256-GCM, using a key made from it with PBKDF2 (600,000 rounds). The server only passes along data it can't read or change.
- Your PC only accepts encrypted requests, so knowing the first half isn't enough to use it. Each request can only be used once and expires after 10 minutes. Each piece of an answer is numbered, so a dropped, swapped or changed piece is detected.
- Anyone with the full code can chat with your PC's AI. Only share it with people you trust, and use `--new` to replace it.
- Open the website from GitHub Pages (https://albatrossassistent.github.io/) for the strongest protection. The page that does the encryption then doesn't come from the relay server.
- The relay only allows: list models, show model, chat, generate. It can't delete or download models.
- After 30 wrong codes, the server blocks that IP for 10 minutes.

## Thinking

Models that can reason, like `qwen3`, `deepseek-r1` and `gpt-oss`, show a live "Thinking…" panel that folds into "Thought for X seconds". Moonbase detects which models support this automatically. You can switch it off in Settings → Chat.

## Web search

Click the **Search** button next to the message box. The AI then decides by itself when to search, and you'll see the search bar, its query and the results.

To set it up, get a free API key at https://ollama.com/settings/keys and start the server with it:

```bash
OLLAMA_API_KEY=your_key npm start          # Linux/Mac
set OLLAMA_API_KEY=your_key && npm start   # Windows (cmd)
```

- Search only works with models that support tools, like `qwen3`, `llama3.1`, `gpt-oss` and `mistral`.
- For long web pages, set Settings → Model → Context length to 16384 or higher.
- The key stays on the server and is never sent to the browser. Each IP can make up to 60 searches per 10 minutes.
- Search needs the Moonbase server, so it doesn't work when you open `index.html` directly as a file.

## Image generation

**On macOS**, Ollama can make images itself: `ollama pull x/z-image-turbo` (or `x/flux2-klein`). Image models show up automatically in **Image** mode.

**On Windows (and Linux)**, Ollama can't make images yet, so the Moonbase host uses [ComfyUI](https://github.com/Comfy-Org/ComfyUI) instead:

1. Download `ComfyUI_windows_portable_nvidia.7z` from the [ComfyUI releases](https://github.com/Comfy-Org/ComfyUI/releases) and unpack it into a `ComfyUI` folder next to the Moonbase folder (for example `C:\Moonbase\app` and `C:\Moonbase\ComfyUI\ComfyUI_windows_portable`). Set `COMFY_DIR` if you put it somewhere else.
2. From [Comfy-Org/z_image_turbo](https://huggingface.co/Comfy-Org/z_image_turbo/tree/main/split_files), put these into `ComfyUI\models`:
   - `diffusion_models/z_image_turbo_nvfp4.safetensors` (4.5 GB, for RTX 50-series; use `z_image_turbo_int8_convrot.safetensors` on older cards and change its file name in `MODELS` in `host/comfy.js`)
   - `text_encoders/qwen_3_4b_fp8_mixed.safetensors` (5.6 GB)
   - `vae/ae.safetensors` (0.3 GB)
3. Restart the host. **z-image-turbo:comfyui** appears in Settings → Image on every device connected with your code, and on this PC itself. It stays end-to-end encrypted.

**OmniGen2 (edits pictures).** OmniGen2 can change an existing picture instead of starting over: attach a photo and say what to change, or follow up on a picture with something like "make it night". Moonbase sends those to OmniGen2 with the picture; new pictures still use the image model chosen in Settings → Image.

1. Install the [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF) add-on into `ComfyUI\custom_nodes` and its requirements (`python_embeded\python.exe -s -m pip install -r ComfyUI\custom_nodes\ComfyUI-GGUF\requirements.txt`).
2. Put `omnigen2-fp32-q8_0.gguf` (6.7 GB) into `ComfyUI\models\unet`, and `qwen_2.5_vl_fp16.safetensors` (7.5 GB, from [Comfy-Org/Omnigen2_ComfyUI_repackaged](https://huggingface.co/Comfy-Org/Omnigen2_ComfyUI_repackaged)) into `ComfyUI\models\text_encoders`. It uses the same `vae/ae.safetensors` as Z-Image.
3. That GGUF file is tagged with the architecture "pig", which ComfyUI-GGUF doesn't recognise as OmniGen2 yet. On this PC `custom_nodes\ComfyUI-GGUF\tools\convert.py` has a small added `ModelOmniGen2` entry (and `loader.py` lists "omnigen2"). Updating the add-on removes that change, so add it again after an update.
4. Restart the host. **omnigen2:comfyui** appears next to Z-Image.

**Adding a model file (Settings → Installed models → Add a model file).** Drop a model file into the box, choose one, or paste a Hugging Face link to the file (the PC downloads it itself). `host/modelsetup.js` reads the file's header, works out what it is, and sets it up:
- **A GGUF chat model** (it has a tokenizer) is added to Ollama under its file name. Ollama keeps its own copy, so the dropped copy is deleted. Ollama reads the chat template from the file.
- **A picture or video model** (`.safetensors`, or a GGUF made for ComfyUI-GGUF) goes into `ComfyUI\models`. It is recognised by the names and shapes of its tensors: FLUX.1 (dev or schnell), FLUX.2 klein 4B, Z-Image, Stable Diffusion 1.5 and XL (all-in-one checkpoints), Wan 2.2 TI2V 5B and Wan 2.1 / 2.2 text-to-video. The text encoder and VAE that the family needs are downloaded once from Comfy-Org's repackaged files on Hugging Face (Wan needs about 7–8 GB of those). Then the model shows up in the picture model lists (`<file name>:comfyui`). The list of added models is `%LOCALAPPDATA%\Albatross\custom-models.json`, and their workflows are in `host/comfyflows.js`.
- **A VAE, text encoder or LoRA on its own** is put into its folder, for the models that need it. LoRAs aren't used yet.
- `.ckpt`, `.pt` and `.bin` files are refused, because loading them can run code. The `.safetensors` version of the same model works.

From this PC the file goes straight to the host over 127.0.0.1 (`/models/upload`). From another device it goes in 4 MB pieces through the encrypted connection, which is slow for files of several GB. The setup's progress shows under the box.

**Video models.** A Wan model chosen as the picture model makes a short clip for every message instead of a picture: about 3 seconds, at most 832 pixels wide, 24 frames a second for Wan 2.2 5B. With Wan 2.2 5B, an attached picture becomes the first frame. The chat shows the clip as an animated WEBP, and the PC keeps a WebM video of it in Pictures. On a 12 GB graphics card a clip takes a few minutes.

Only one model is kept in GPU memory at a time: before a chat or image, the host unloads every other Ollama model. The host starts ComfyUI (only reachable from this PC) on the first image request. The first image after that takes a while to load; after that a 1024×1024 image takes about 15 seconds on an RTX 5070. ComfyUI's log is in `host/comfyui.log`.

**Keep loaded (Settings → Image).** The image model stays loaded for a time frame after the last picture (10 minutes by default; 2 minutes to 12 hours). Pictures inside it start drawing right away, with no restart in between. A chat model in between only moves the image model off the graphics card; it stays in ComfyUI's memory and is back on the card in seconds. Once nothing was drawn for longer than the time frame, the host shuts ComfyUI down completely (graphics memory and RAM are free again), and the next picture loads it fresh. Switching to another picture model, running out of memory, or a hang also restart it. **Free GPU memory** unloads ComfyUI's models right away.

## Monitor: pictures and videos on the PC's screen

**Monitor** in the sidebar shows a picture or a video full screen on the PC's own screen, from any device with the code:

- **What:** a picture or video on the PC (Moonbase pictures, received files, your Pictures, Videos and Downloads folders), the **newest generated picture** (it follows new ones, also from a List), a **YouTube** link (videos, Shorts, live; `&t=90` starts there), a picture or video address on the web, or a file **from this device** (saved in `Downloads\Albatross\Monitor`).
- **Layout:** fit, fill, stretch or original size; black, blurred, gray or white background; turn 0/90/180/270°; mirror; zoom.
- **Options:** sound and volume, loop, speed, a clock in a corner, a caption, and an info corner (name, size, display, time).
- **Videos:** play/pause, back/forward 10 s, from the start, and a position bar that follows the video.
- **Disable screen** (a switch at the top): the PC's monitors show "Under operation of Moonbase", white on black and drifting slowly, without remote desktop; the pointer hides too. Off with the switch or Ctrl+Alt+Shift+U on the PC. The Hub has it as a tile too (PC → Disable screen: a tap switches it on or off), and Shortcuts as a step (Disable screen: on or off). The cover keeps fitting its monitor: it checks every second and when Windows changes a display (another scaling, a new resolution, a monitor added or removed). Shown by the Windows app (`/pc/cover` → `desktop/rtc.js`).
- **Monitor data:** the PC's displays with resolution, refresh rate, colour depth, scaling, position, monitor and graphics card. Tap a display to show it there.

The window is Chrome or Edge in kiosk mode (no bars, own profile in `%LOCALAPPDATA%\Albatross\monitor-window`), started on the signed-in desktop by the desktop helper, so someone has to be signed in. **Close window** in the website closes it; on the PC, Alt+F4 does too. Videos play with sound by themselves. MP4 and WebM files work best; some YouTube videos don't allow being shown outside YouTube, and the Monitor then says so.

## Remote desktop: the PC's screen and mouse from any device

The viewer opens an interactive picture preview while live video connects. Auto and Fast adjust the video size when a slow upload or packet loss interferes with scrolling. Open **Options**, then tap the frame rate to see how many frames the PC captured and sent and how many the viewer decoded.

For networks that block direct WebRTC connections, the Windows host can use a TURN relay. Set `ALBATROSS_TURN_URLS` to the comma-separated URLs of your coturn server (for example `turn:relay.example.org:3478?transport=udp,turns:relay.example.org:443?transport=tcp`) and `ALBATROSS_TURN_SECRET` to its REST API shared secret in the host process environment. Restart the host after changing them. The viewer receives temporary credentials over the owner's encrypted connection. [coturn REST credentials](https://github.com/coturn/coturn/wiki/turnserver)

**Live video (like Chrome Remote Desktop):** with the Windows app open on the PC (also just in the tray), the screen comes as WebRTC video straight to your device: only what changes travels, 60 frames per second at up to 1920x1080 inside your own network (30 when it goes over the internet), and 120 when both screens can show it (the PC's monitor and your device's screen at 100 Hz or more, quality Auto or Fast; a new picture every 8 ms instead of 16, while something moves). If your device can't keep up with 120 (it drops or skips frames), it goes back to 60 by itself and stays at 60 on that device for 14 days; and mouse and keyboard go back over the same direct connection. Mouse moves go out the moment you make them. On a phone or tablet your fingers become real touch input on the PC (tap, drag to scroll, pinch, press and hold to right-click), as Chrome Remote Desktop does it, and Windows hides the mouse pointer while you touch, so it isn't in the picture. Only the setup goes through the Moonbase server (`/pc/rtc`, end-to-end encrypted; `desktop/rtc.js` captures the screen in a hidden window). When the two can't reach each other directly (some mobile networks) or the app isn't open, it falls back to the pictures by itself. The bar shows "Live · N fps · N ms delay" when it's on: the delay is how old the picture is when you see it, from the PC's screen to yours (hover for its parts: encoding on the PC, the network, decoding and showing on your device). The PC tells your device to show each frame the moment it's decoded, with no smoothing buffer (WebRTC playout delay 0, as game streaming does).

**Remote desktop** (Home → Your PC, or the Tools menu) shows the PC's screen live on your phone, tablet or another computer, and lets you use its mouse and keyboard. It goes end-to-end encrypted through your code, like everything else, and only the PC's owner can use it (never guests).

- **Mouse:** click, double-click, right-click, drag and scroll. **Touch:** tap to click, long press or two-finger tap to right-click, drag with one finger, scroll with two.
- **Keyboard:** click on the screen, then type: every key goes down and up on the PC, so shortcuts and held keys work. On a phone the keyboard button opens the on-screen keyboard. A row of buttons has Esc, Tab, Win, Alt+Tab, Ctrl+C/V/Z/A, Win+D, Alt+F4, Task Manager and the arrows.
- **Hide the PC's monitor** (the crossed-out screen in the bar, with live video): the PC's monitors show a plain white-on-black cover screen ("Under operation of Moonbase") while you still see and use the desktop. Windows leaves the cover out of the screen capture, and clicks and keys go through it. It's a screen saver: the face, the words, the time and the key to close it drift slowly across the black screen, so nothing burns into it. It stays on for next time, and goes 5 seconds after you leave remote desktop or with Ctrl+Alt+Shift+U on the PC. Windows' own Start menu and notifications can still show above it.
- **Light around the PC's monitor:** while a device is connected, a rainbow light runs slowly around the edge of the monitor it sees, so whoever is at the PC knows it's in use. It's only on the PC: Windows leaves it out of the screen capture (Windows 10 2004 or later; older ones get no light), and clicks go through it. It goes about 5 seconds after you leave (`desktop/ring.js`).
- **One pointer:** as soon as you use a mouse or trackpad (an iPad's, a laptop's), the PC hides its own pointer, on its monitor and in the video, so you only see your device's own pointer, which moves without delay. It's hidden behind the cover too. It comes back 5 seconds after you leave, 10 seconds after your device goes quiet (asleep, out of Wi-Fi), with Ctrl+Alt+Shift+U at the PC (that works whenever the pointer is hidden), or when the helper (`host/remotedesk.ps1`) ends in any way; signing out brings it back as well.
- **Fit to my screen** (the button with the four corners, live video): the PC's monitor switches to the resolution nearest your device's screen shape (an iPad's 4:3, a phone's wide screen), so the picture fills your screen without black bars. Only resolutions the monitor offers, never bigger than its own; temporary (Windows' setting stays), back 5 seconds after you leave, and also after a forced end the next time the helper starts. Remembered per device.
- **HDR off:** an HDR desktop looks washed out and blooming in the video, so HDR is switched off on the PC's monitors when a live session starts (the screens go dark for a moment) and back on 5 seconds after it ends (also if the app was closed during it, the next time the helper starts).
- **Quality:** Auto, Sharp, Normal or Fast (a smaller, quicker picture for slow connections). With several displays, pick which one. Full screen hides everything else.
- The picture is taken about 8 times a second by the desktop helper on the signed-in desktop (`host/remotedesk.ps1`, so someone has to be signed in); a still screen sends nothing. The PC's control center notes when someone starts and stops viewing.

## Notes and shopping lists

**Notes** (`public/notes.js`) are sticky notes with many kinds of lists, kept with your settings. **+ Shopping list** makes a list that sorts what you type by where it is in a shop (fruit and vegetables, bread, milk and cheese, meat and fish, pantry, frozen, drinks, snacks, household; English and German words). Ticking something off moves it to **In the basket**, and **Clear the basket** removes those. The AI writes into them too ("put milk on my shopping list" makes or fills a shopping list). A shortcut can show a list on the phone when you arrive somewhere (**Phone: show a list from Notes**), for example at any supermarket.

## Your own voice (voice cloning)

**Settings → Tools → Add-ons → Your own voice · Chatterbox** (`host/clone.js`, `host/clone.py`): answers read aloud in a voice from a short recording, in 23 languages including German. It uses [Chatterbox Multilingual](https://github.com/resemble-ai/chatterbox) by Resemble AI (MIT). **Download** installs into `%LOCALAPPDATA%\Albatross\voiceclone` (about 7 GB): [uv](https://github.com/astral-sh/uv), which brings its own Python 3.11; PyTorch 2.8 (CUDA 12.8 with an NVIDIA card, otherwise for the processor, which is slow); Chatterbox 0.1.7; and its model from Hugging Face.
- **Add a voice:** a name, the consent box (your own voice, or one whose owner agreed), then **Record** (up to 30 s) or **Upload a sound file**. The browser turns it into a 24 kHz mono WAV, cuts the silence at the ends and keeps at most 60 s. It is saved in `voiceclone\voices` on the PC. **How to make a good voice recording** explains it: 10–20 seconds, a quiet room, normal volume, speak the way it should sound, with a text to read in English and German.
- **Using it:** pick a voice, **Listen** in a language, **Read answers with it**, and **Expressive** (calm to lively). `host/voice.js` tries the chosen voice first, then Kokoro, then Piper, so a language it can't speak or a failure still gets an answer. The model stays loaded for 15 minutes after the last sentence.
- Everything it says carries Resemble AI's inaudible Perth watermark. Removing the add-on keeps the recordings; × on a voice deletes its recording.

## Designed voice (Qwen3-TTS)

**Settings → Tools → Add-ons → Designed voice · Qwen3-TTS** (`host/qwentts.js`): describe a voice ("a calm, deep male voice with a slight British accent") and answers are read in it, in English, German, French, Spanish, Italian, Portuguese, Russian, Chinese, Japanese and Korean. Qwen3-TTS VoiceDesign (Qwen, Apache-2.0) runs through [qwentts.cpp](https://github.com/ServeurpersoCom/qwentts.cpp) (MIT), which reads the GGUF files from [Serveurperso/Qwen3-TTS-GGUF](https://huggingface.co/Serveurperso/Qwen3-TTS-GGUF).
- **Install** into `%LOCALAPPDATA%\Albatross\qwentts`: qwentts.cpp for Windows (`bin\`, about 20 MB, Vulkan: NVIDIA, AMD and Intel cards, the processor otherwise), the sound decoder `qwen-tokenizer-12hz-Q8_0.gguf` (291 MB), and a VoiceDesign talker (`qwen-talker-1.7b-voicedesign-Q8_0.gguf`, 2 GB) unless one is already in `models\` or `Downloads\Albatross\Models` (the smallest one found is used). Dropping a Qwen3-TTS GGUF into Settings → Models puts it in `models\`.
- **Windows build:** qwentts.cpp has no Windows downloads, so `.github/workflows/qwentts.yml` builds it (pinned commit `QT_REF`, Vulkan SDK, MSVC, with Microsoft's C++ runtime DLLs) and publishes `qwentts-win.zip` in the `qwentts-win` release.
- **Voices:** a description makes a slightly different voice on every **Listen** (a new seed); **Keep this voice** saves the description and seed, so it always sounds the same. **How to describe a voice** in Settings explains it with examples. qwentts.cpp's own server (`tts-server.exe`, 127.0.0.1, a free port) runs while it is used and stops 15 minutes after the last sentence.
- `host/voice.js` order: your own voice, then the designed voice, then Kokoro, then Piper.

## Android app

`android/` is the Moonbase app for Android: the website in a window of its own (`MainActivity.kt`), plus what a website can't do in the background (`Engine.kt`, `Actions.kt`):
- **Noticing places:** Android's geofences wake the app near your places (an area's geofence is the circle around it), and location updates every minute or two check the exact circle or outline. Android sends fewer updates in the background, so it can take a few minutes. Kinds of places come from OpenStreetMap (see Shortcuts).
- **Running the phone steps** of the shortcut, and opening the place's (or kind's) link, so the PC runs its own steps.
- **What it knows:** the page hands it the places, the rules and the lists from Notes through `window.AlbatrossAndroid.setRules` (`androidSync` in `public/shortcuts.js`). This happens when Moonbase opens, when shortcuts or notes change, and every 15 minutes while it is open. Notifications show the lists as of then.
- **Settings → This phone** (only in the app, also without the PC) shows which permissions it has, with buttons to allow the missing ones: location all the time, notifications, ring mode and Do not disturb, brightness, and running in the background. In a phone's browser, that section links to the download.
- **Diabetes alarm** (`Glucose.kt`, `GlucoseListener.kt`, `AlarmActivity.kt`; **Settings → This phone**, only in the app, works without the PC): a backup for long highs and lows, from the glucose value in CamAPS FX's notification (read with notification access; CamAPS draws its own layout, so when the plain text has no number the layout is opened and its texts are read, like xDrip+ does; the unit comes from the text or from the app, `….mgdl` / `….mmoll`; *What it reads from CamAPS FX* shows the last notifications and the number found; only from `com.camdiab.*` apps; nothing leaves the phone). It rings when glucose has been above 250 mg/dL for 2 hours and hasn't come down by 27 mg/dL in the last 30 minutes: five rising notes twice and three vibrations, on the alarm sound (through silent mode; through Do not disturb when allowed), every 5 minutes, with a full-screen **Stop alarm** over the lock screen, in the notification, and as a pop-up when the app opens. After Stop: quiet for an hour; while glucose stays above 180 it counts as the same high (it rings again after the hour if still above 250), after being under 180 a new high needs 2 hours again. Under 250 while it rings, it stops by itself. No reading for 20 minutes gives a silent warning. **Lows too:** under 70 mg/dL for an hour rings the same way, and the full-screen page blinks red (over the lock screen); back at 70 it stops by itself; after Stop quiet for an hour, then again if still under 70. **Test the alarm** / **Test the low alarm** play it once. On Android 13+, an APK installed from a download needs **App info → ⋮ → Allow restricted settings** before notification access can be switched on. Not a medical device: CamAPS FX's own alerts stay on.
- **Camera and Google sign-in:** the page gets the camera (QR codes) and microphone after Android's own permission question. Google refuses sign-in inside app windows, so **Continue with Google** opens `public/signin-android.html` in the phone's browser; after signing in, its **Back to Moonbase** link (`intent://signin…`, only for this app's package) hands Google's token back with the app's one-time code, which the app checks before signing in (`signinBack` in `MainActivity.kt`, `albatrossAndroidSignin` in `public/account.js`).
- **The shopping list** is one list, not a note (`S.shop`, `shopFull` in `public/notes.js`): full screen on plain blue, a white circle per thing; tap ticks it off (it moves to the bottom, crossed out), hold a line to remove it, **Add** at the bottom, **Clear ticked**. Notes → 🛒 Shopping list opens it, *When Moonbase opens → show only the shopping list* opens it at start, and the AI adds to it ("put milk on my shopping list"). Shopping-list notes from before were merged into it once; their ids stay as aliases for shortcuts and phone notifications. The Shortcuts step **Phone: open a list full screen** opens it from a place (a full-screen notification: it opens when the phone is locked, one tap while it's in use).
- **Lists full screen:** tapping a list notification opens that list full screen on plain blue (`#list/<id>`, `listFull` in `public/notes.js`); **In Notes** opens Notes. Shopping lists are plain blue, with a full-screen button on the Notes page too.
- **Updates itself** (`Updater.kt`): when the app opens (at most every 6 hours) it reads `version.json` from the `android-app` release; when that version code is higher, it asks, downloads `albatross.apk` and hands it to Android's package installer, which asks once more. The first time, Android asks to allow Moonbase to install apps. **Shortcuts → This phone** shows the version, a **Look for updates** button and a switch for the automatic check. Version 1.0.1 and older can't update themselves: install the newest APK once by hand. `important=true` in `android/version.properties` marks a release as an important safety update (no "Skip this version").
- **Building:** `.github/workflows/android.yml` builds the APK on GitHub (no Android tools needed on the PC) whenever `android/` changes. A new version in `android/version.properties` is signed with the release key (secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEY_PASS`) and published as release `android-v<version>`, and as `albatross.apk` (with `version.json`) of the `android-app` release, whose address never changes. The key must stay the same, or updates can't install over the app. It isn't in the Play Store: open the APK on the phone and allow installing from the browser.

### Moonbase Ski

`android/ski` is an app of its own that records a day on skis. Download: `moonbase-ski.apk` in the `android-app` release; it updates itself.

- `Recorder.kt` writes one position a second (GPS speed, barometer height) to `days/<date>.trk`, also with the screen off. It ends by itself after four hours without moving.
- The map is Europe, with the most detail in the Alps. Lifts, slopes, huts, peaks, sights, tours and roads come as `europe.bin` from the branch `ski-data` (`tools/ski-data.js`, weekly by `ski-data.yml`, lifts and slopes from OpenSkiMap; without the download piece by piece from `eu/`). The ground comes from the release `ski-map`: `alps-1.bin`, `land-1.bin` (forests, water and houses of the Alps) and on demand `europe-1.bin` (all other ski areas of Europe with their forests). `World.kt` fetches the lifts and the Alps by itself over Wi-Fi and goes on where a download stopped. Recorded days outside Europe are shown with the old pieces of the whole world, over the internet. `world.bin`, `places.json.gz` and `rest-1.bin` stay online for versions before 1.19.
- Between the ski areas the map shows all of Europe as a relief from `europe.png` in the app (1.3 MB, `tools/ski-europe.js`); from far away the ground follows the Earth's curve.
- **What is real and what is drawn in** (`scenery.js`, `tools/ski-land.js`): forests, lakes and glaciers are ESA WorldCover 2021, the houses of the Alps and the outlines, storeys, roofs and materials of huts are OpenStreetMap; where it says nothing a hut looks as houses in the Alps do. Single trees (spruce, and from 1,500 m also larch and stone pine), windows, balconies, terraces, the shapes of pylons, cabins and stations, and the fine structure of rock are drawn in, always the same ones at the same place. All shapes are made in code; the detailed ones only stand near the middle of the picture, plainer ones further away. A phone that can't keep up gets fewer trees, then fewer pixels while the map moves; when it stands still it is drawn with every point of the screen.
- **Rock** (`ROCKS` in `ground.js`): rough regions give the stone its colour and how clearly it lies in layers (pale layered dolomite, light limestone, darker gneiss, granite). It follows the region, not each single wall.
- **A slope's page** (`slope.js`, tap a slope): pieces of the same name are joined, its side view and steepness are worked out every 10 m from Mapterhorn's fine terrain tiles (zoom 14, loaded for the opened slope only and kept on the phone; © Mapterhorn), over 30 m, in percent first, with the metres up to 25 %, 25 to 40 % and over 40 %. Without internet it uses the heights on the phone (every 20 m, steepest over 100 m), which makes short steep pieces look gentler, and says so. The lifts, slopes, huts and villages at its ends and along it say where it comes from and leads to.
- **Lifts and snow** (`conditions.js`): `lifts.json` (`tools/ski-lifts.js`, OpenStreetMap, run by hand) has people an hour, ride time, opening hours, covers and heated seats of about 7,400 lifts in Europe. Only some 360 have hours, so the others show those usual for the month, marked as such. Whether a lift runs today and the snow depth come from the ski areas' own reports (`live.js`, [LiftRadar](https://liftradar.eu/api), CC BY 4.0, read at most once an hour): a lift counts as found only when name, kind and length fit, and a report older than yesterday is ignored. There is no free source of live queues: the waiting time is estimated from the day, the hour and the lift's capacity, next to your own measured one. The snow is estimated from Open-Meteo's last 7 days at the slope's height and the way it faces (only a place rounded to about a kilometre and a height are sent); grooming and artificial snow aren't known.
- **Snow parks and race tracks**: parks are `uses: snow_park` in OpenSkiMap (`k` in Europe's pieces). There is no mark for race tracks, so `Area.race` knows them by words in their name, and some famous ones by name and place.
- **Places and tours** (`places.js`, `map.css`): peaks, viewpoints, sights, villages and huts have a page with their facts (OpenStreetMap, Wikidata) and *Route here*; nine known tours (`tools/ski-tours.js`, only those whose whole way is in OpenStreetMap). The second button on the map chooses what is shown, 2D or 3D, and shows everything.
- **2D map** (second button on the map > 2D): from straight above, north up, calm in both themes (light and dark): soft relief with thin height lines, forest as a quiet green, lifts as thin lines with a bar at each station, slope numbers in circles of their colour. Up close the 3D map shows single trees with soft shadows, and nearby ground in full detail. The forest is worked out in `ground.js` (alpha of the shading picture) from every 4th point of the fine tiles, so it doesn't change where a block in full detail meets one without.
- **Slopes as wide as they are:** nearby, the slopes are painted into a picture of their tile of ground (1024 points, about 5 m each) at their width (34 m for the easy ones down to 9 m for ski routes, as OpenStreetMap draws most as a line down their middle; slope areas are filled). Each colour is one layer, its edge first and then its fill, from the orange ski routes up to the green slopes: slopes of one colour flow into each other and one of another colour lies cleanly on top, so nothing overlaps twice or flickers. Further away they are lines again. All lifts have one colour; the 2D map also shows huts from further away and more labels, which never overlap.
- **Start by itself** (Today > Start by itself, `Auto.kt`): on from 08:00 to 17:00 unless set otherwise, the phone looks where it is every 2 minutes near the slopes (every 10 away from them, and at once when another app asks for the position) with the map on the phone, and starts today's recording within about 60 m of a lift or slope, with a short tune. Before that it looks at some seconds of the way, as a short service of its own (`Looker`, because Android gives an app in the background a position only about every 10 minutes), so a car on the road beside a slope should not start it, and standing near a lift counts at the second look a minute later. When a day finished because you left the ski area, it goes on by itself on the next lift or slope, there or in another area, as a new part; the time and the way in between count for nothing. After a day you finished yourself it waits until the phone was 1 km away from all lifts and slopes, and after the set hour or a low battery it waits for the next day. It needs the location allowed all the time; when Android doesn't let it start, a notification starts it with a tap.
- **Sounds** (`Sound.kt`, Settings > Sounds): a short tune when the day begins, and a message tone (or a fanfare) for a new top speed that waits for the next lift or stop. Made on the phone, played like a navigation voice; Settings > Listen plays them at once.
- **Car, bus and train** (`travel.js` for the page, `Travel.kt` while recording, both the same): whoever records is skiing until something else is clear. Every 5 seconds of a day are weighed: a mapped road or railway with the slope beside it speaks for a vehicle; a slope within 45 m, no road where the roads are known, steep ground and turns speak for skis. An engine (speed kept without losing height) counts only away from slopes, because wind on the barometer looks the same. Changing into a vehicle needs a stop or very much evidence, more so within 10 minutes of a lift's top; the stretch must last 100 s and 500 m, mostly on roads. What was driven is no run, no distance and no top speed. It stays a guess: unclear stretches say *Not sure*, and each one can be corrected (Skiing, or Car, bus, train), which is kept in the day's file as a `#k` line. The roads are `t` in the map's pieces (`[1 road or 2 railway, line]`); with pieces that don't have it, a drive close to slopes stays skiing. All tracks in the tests are made up.
- **Last slopes** (`ways.js` for the page, `Ways.kt` while recording, both the same): which slopes were skied one after the other, worked out from the recording, so earlier days have them too. Another slope counts only when it is clearly closer over some distance, so a crossing or a slope side by side changes nothing; then the change counts from where it began. The map's pieces of one slope (the same number or name) are one line, less than 80 m on a slope is none, and further than about 45 m from every slope is "Off the slopes". A lift, a part of the day or 10 minutes begin a new line. The numbers of a day still count runs.
- **Car and bus detection on Today**: while a day is recorded a row says whether the detection is active or waiting (break, no GPS) and what it takes this for (`detect()` in `app.js`). **Export this day** at the bottom of a day saves its track, and the sensors' readings if there are any, as one zip (`Raw.export` with a day).
- **Guides** (Settings > Guides, `guides.js`): six short animated guides, played by `guide.js` and `guide.css`, which are the same files as in Moonbase Shortcuts. The scenes show the words of the real pages and made-up things; `guides.css` adds a small drawn map, slope numbers and the lock screen. The sentences are German on a German phone (`guides-de.js`), the buttons in them keep the names they have in the app. Nothing moves when the phone removes animations. `test/ski-guides.js` looks the words up in the pages and plays every guide.
- **Motion sensors** (`Motion.kt`, only while recording and in the short looks near slopes): accelerometer and gyroscope, 25 readings a second in batches of 5 seconds, become a few numbers every two seconds in the day's file (`#m,<second>,<how rough>,<how much the phone tilts>,<turned per half second, four times>`, about 60 kB an hour; `Analyze.parse` and older versions skip lines they don't know). They are one more hint for skis or a vehicle in `travel.js` and `Travel.kt`, too weak to outweigh the map or a correction by hand, and they never keep a day from starting. From the gyroscope `analyze.js` counts turns to the left and right, shown as "about", and only where the signal is there nearly all the time and turns the way GPS does. All limits come from **made-up signals** (`test/ski-motion.js`), not from a real ski day.
- **Help improve detection** (Settings, off by default): keeps the sensors' own readings (50 a second) on the phone, out of the backup, at most 300 MB. Export puts them with those days' tracks into a zip the user saves where they like.
- **Look** (`ski.css`): groups of rows, one main button a page, colour only for slopes, state and links, light and dark as the phone is. Rows that follow each other become one group by themselves. The search on the map finds slopes by name or number, lifts, huts and sights within about 15 km of its middle, then ski areas.
- **Page over the lock screen** (`Front.kt`, Settings > When I take out the phone): lists what Android still needs with a button to each setting, tries it out and says what came of it. When the page can't open, the recording's notification shows the day on the lock screen.
- **Pages that keep still** (`morph.js`): a new version of a page is laid over the old one, only what changed is touched, and nothing while a finger is on it or it scrolls.
- **Guided by voice** (`Nav.kt`, a way on skis > Guide me by voice): the phone says each lift and slope when it begins and 150 m before, when you are off the way and when you are there, with left and right from the way's own line; what was announced is said short when it begins. With internet it uses the speech engine's online voices, which sound more natural (the sentence goes to their maker), otherwise the best one on the phone. With the screen off it goes on while a day is recorded.
- **Test** (Settings > Test): plays the sounds and the voice, checks starting and finishing by itself where you are (times, permissions, distance to the slopes), and sends each Moonbase Shortcuts trigger as a made-up event, so the shortcuts waiting for it run.
- **Ways at a level**: when the colour chosen has no way, harder slopes are used only where there is no other way and as little as possible (the least hard first), marked "no easier way".
- **Finishing by itself when leaving** is on by default: 8 minutes away from the lifts and slopes (by the map pieces, also by bus or car) ends the day, and the track after leaving (`#e`) doesn't count. Runs away from the slopes and as gentle as a road are not runs, and a stop of 90 seconds on the slope is a break (the run goes on with the same number).
- **Ski passes** (Settings > Ski passes, phones with NFC): hold a ski pass to the back of the phone and it shows the chip (type, maker, number, as hex and as a number), what of it can be read without a key, text and links on it, and keeps passes under a name (in the backup too). It only reads, never writes, and tries no keys but the factory ones. Ski passes keep the rides at the resort, not on the card, so the rides themselves are not shown: many resorts show them on their website with the chip number. Pass.kt reads the card, pass.js puts it in words.
- **Records:** each day shows where its top speed was (slope and time; tapping it opens the replay there), its longest, steepest and fastest runs, metres up by lift, waiting at lifts, the lowest point and the km on each colour of slope. **All time** in Days, after this season: totals, hours on skis, ski areas, the best days, the most ridden lift and the favourite slope. They come from the saved sums of each day (`VER` in `app.js`).
- **Route finder** (`route.js`): tap a lift or restaurant, then **Route here** or **Start here**. Offline it finds the way on slopes and lifts of the area (slopes only downhill, gondolas and cable cars also down), at the level you pick: green, blue, red or black. When you are online and the two places are more than 3 km apart, or no ski way joins them, it also asks for the way by car (FOSSGIS OSRM, `routing.openstreetmap.de`, no traffic) and by bus and train ([Transitous](https://transitous.org/sources/)). When skis alone don't get there, it combines them: on skis down to a valley, by car or bus to the next one, by lift up to the goal. Valleys are the bottoms of an area (valley stations, ends of slopes with nothing below); one table from the car routing tells which are near a road and which pair is quickest. Only the places where the car or bus starts and ends are sent.
- Black slopes are drawn black with a white edge, in both themes.
- The map's own data is made by hand now and then and put into the release `ski-map`, under a new name when old versions would trip over it: `tools/ski-places.js`, then `ski-roads.js`, then `ski-tours.js` (together `europe-places.json.gz`; QLever allows 10 minutes of work an hour), and forests and houses with the workflow `ski-map.yml`, packed by `tools/ski-pack.js`.
- `assets/analyze.js` turns the positions into rides, queues, runs, restaurant visits and breaks. It can run again at any time, so a map downloaded later still names the lifts of earlier days.
- `assets/map3d.js` draws the map from ground in three sizes (`ground.js`) around wherever the camera is, and builds every near lift from its type, seats, length and the ground below.
- **Link to Moonbase Shortcuts** (`Link.kt`): a provider that only apps with the same signature can open. It counts speed, runs and lifts roughly from the lines `Recorder.kt` has written, hands out the way of the day, and can pause, go on with or finish a day. A day begins through the activity `StartDay`. Tests: `gradle :ski:testDebugUnitTest`.
- Recordings stay on the phone, and so does the search, as long as it finds a ski area. Only a village it doesn't know is asked at Nominatim, and mountains that aren't downloaded are read from the release.
- Tests: `node --test test/ski.js test/ski-page.js test/ski-guides.js`, with made-up days from `test/ski-sim.js`, cars, trains and slopes from `test/ski-tracks.js`, several slopes in a run from `test/ski-ways.js`, motion signals from `test/ski-motion.js` (the Kotlin tests read the same tracks) and the page in a headless Chrome. A new version: raise `android/ski/version.properties` and push.

### Moonbase Shortcuts

`android/shortcuts` is an automation app of its own (like Tasker, plus a shortcuts app). Download: `moonbase-shortcuts.apk` in the `android-app` release; it updates itself. Everything it can do, what is planned and what Android doesn't allow is in [`android/shortcuts/FEATURES.md`](android/shortcuts/FEATURES.md).

- A shortcut is *when*, *only if* and *do*. `assets/catalog.js` lists every trigger, condition, step and screen part with its fields; the editor (`app.js`) is drawn from it. `Core.kt` runs the steps (variables, formulas, conditions, loops), `Phone.kt` does them, `Watcher.kt`, `Places.kt` and `Reads.kt` notice things. A new step needs a line in the catalog and a line in Kotlin; `test/shortcuts-app.js` fails when one is missing.
- Pop-ups, questions and your own screens are one page (`view.html`, `view.js`) in a window over the other apps. Live chips are Android 16's live notifications; on older phones a small floating chip takes their place.
- **What goes outside** (`Extra.kt`): weather (Open-Meteo, position rounded to 0.1°), travel time (OSRM), and the user's own Home Assistant (address and token only in the app's settings). The AI steps use the PC's model through the same encrypted way as the PC steps. QR codes hold the shortcut compressed (`Small` in `Core.kt`).
- **AI help** (`Ai.kt`, `ai.js`): a talk that builds and changes shortcuts and screens, with the user's own key (Anthropic, OpenAI, Gemini, OpenRouter, Mistral, Groq, xAI, DeepSeek or any address that speaks like OpenAI) or the PC's model. The key is encrypted by Android's key store, is never handed to the page and goes only to its service. The service gets what the user writes, the shortcut at hand and names; variables' values, phone numbers, headers and the ends of links are replaced by "(kept)" and put back afterwards. Answers are checked against the catalog (`sane`), nothing changes before a tap, and a changed shortcut with triggers is switched off. The answer is streamed, so the page shows what it is thinking and writing. Every draft is checked before the user sees it (`mistakes`, `rehearse`, `lookAt` in `ai.js`): names and formulas, a run in which no step does anything, and a picture of the screen or pop-up drawn behind the window with made-up values (`Look.kt`; `View.check` finds cut-off, overlapping and unreadable text). What was wrong goes back to the AI, at most twice; errors are sent without values of the phone. It can ask to look into another shortcut or screen, and the user sees that. It goes on in the background (`Work.kt`: a foreground service only while it works; pictures are then drawn on a display in memory). A model is chosen only once it has answered with the user's key; refused ones aren't listed again.
- **Pressing** (`press` in `view.js`, `Buzz` in `Look.kt`): tap, long press, hold until full, or while held. The vibration counts as touch vibration, so an alarm always goes first; holding rises without a gap (also in pitch where Android 16 and the motor can: `pitched`), and what has to run on letting go also runs if the window closes.
- **Map** (`map.js`, `Maps.kt`): OpenStreetMap's pictures through the app, kept for a week; the search (Nominatim) only when it is sent. OpenStreetMap sees the area looked at. Used for places (circle or area), the map page, and the part "Map" of a screen.
- **Moonbase Ski** (`Ski.kt`): values, triggers and steps through Ski's own link. The trigger *A ski area* (arriving or leaving, optionally only one whose name has some words) asks Ski's map on the phone where the position is (`where`), so nothing is sent anywhere. The Moonbase Ski trigger also has waiting at a lift, the top of a lift, the last lift (in time to get down before closing), a sudden stop (maybe a fall), faster than a speed on a run, a slope never skied, a break (standing still for some minutes), a long break, getting on and off a lift, onto and off a slope (by its colour and name) and arriving at or leaving a hut or restaurant: Ski works these out from its map while it records (`Spot` in `Link.kt`, a change counts when seen twice in a row). Ski says when something changes (`SkiReceiver`), so nothing has to ask all the time.
- **PC steps** go through the server like the website does, encrypted with the PC's code (`Pc.kt`), to `POST /pc/shortcuts` with `{action:"do", steps}`. Guests can't. The code stays in the app's own storage and out of its backup.
- **Diabetes alarms:** no step changes the alarm volume or offers total silence, and notifications of Gluco, Moonbase and CamAPS FX are never dismissed.
- Shortcuts, variables and the position stay on the phone. What asks outside says so: *A kind of place* (OpenStreetMap), *Address of where I am* (Google), holidays of other countries (date.nager.at gets the country and the year) and *Listen to me* (the phone's own speech recognition).
- **Is it on?** `States.kt` knows what is on or off (phone, PC, pump) and since when; a value that is not known counts as neither. Sub-shortcuts are ordinary shortcuts with `sub` and `of`; their own variables and those of their owner are kept in `own.json`.
- **Diabetes:** `Gluco.kt` reads Gluco's state over its signature-only provider, `Sugar.kt` turns it into values and triggers. Only the call "state" is allowed, a test checks that. Gluco keeps all alarms.
- **German:** `assets/de.js` (every text; read by the pages and by `Lang.kt`) and `assets/de-lines.js` (the sentences in the lists). The test names a text that is missing.
- Tests: `node --test test/shortcuts-app.js test/shortcuts-pc.js`, `gradle :shortcuts:testDebugUnitTest`, and `node test/shortcuts-pc.js --kotlin` lets the phone's own client talk to a real server. A new version: raise `android/shortcuts/version.properties` and push.

## Shortcuts: things your PC does by itself

**Shortcuts** (Home → This PC → Shortcuts, or the Tools menu) are a few steps your PC runs by itself. They run in the host on the PC (it runs from boot), so no browser has to be open. Kept in `host/shortcuts.json` (or the app's data folder).

- **Steps:** open a program or a website, a media key, set the volume or the brightness, lock, sleep, shut down (in a minute, cancel with `shutdown /a`), **say something out loud** (Windows' own voice; a German text gets a German voice if Windows has one), **call a link** (`https://…` is opened; `POST https://… {json}` sends that; also links in your home network, like a smart plug's), tell Jarvis, wait (`10s`, `5m`, `1h`). Steps that act on the desktop need someone signed in on the PC.
- **When:**
  - **a time** on chosen weekdays, also on holidays, **not on holidays**, or **only on holidays**. Up to 3 minutes late still counts (a busy or just-woken PC); a PC that's asleep or off at that time skips it.
  - **a date**, once or every year.
  - **sunrise or sunset** at one of your places, up to 2 hours before or after (worked out on the PC).
  - **every 5 minutes to 24 hours**, if wanted only between two times.
  - **when the PC starts** (a minute after Moonbase is up).
  - **arriving at or leaving a place** (see below).
  - **Alexa**: every shortcut with "Alexa can start it" (see below).
  - **its own link** (Copy link in the editor), and **Run now**.
- **Only if:** rules that hold a shortcut back when it's started by a time, a place or the PC starting: **only between two times** (also across midnight), **only if someone is (or nobody is) at a place** (from the devices that reported where they are within the last 12 hours). By hand, from Alexa or from a link it always runs.
- **More steps:** **show a notification on the PC** (Windows' own, in the corner) and **run another shortcut** (at most 3 inside each other).
- **Holidays:** Germany's are worked out on the PC for every state (pick yours: Fronleichnam, Allerheiligen and others are only in some states). Other countries come from [Nager.Date](https://date.nager.at), a free public-holiday service: the PC asks once per country and year (only the country and the year are sent) and keeps the answer in `holidays-<country>-<year>.json`. **Your own days off** (a vacation, a bridge day) count as holidays too.
- **Places:** a circle around a spot, shown on a map (OpenStreetMap, loaded when you open Places): drag a pin to move a place, click the map or find an address (OpenStreetMap's search; only what you type is sent) to set a red pin and add a place there, or add where you are now; pick each circle's size. Two ways for the PC to know you arrived or left:
  - **Report where this device is** (a switch per device): while Moonbase is open on it, the device tells the PC where it is (after moving 30 m, at most every 20 seconds, otherwise every 5 minutes). Browsers don't share the location of a closed page.
  - **In the background**, a phone automation opens the place's **Arrive** or **Leave** link. iPhone: Shortcuts app → Automation → Arrive/Leave → "Get Contents of URL" with the link. Android: an automation app (MacroDroid, Tasker) with a location trigger and an HTTP request.
  - Inside the circle counts as there, outside by more than the location's accuracy (at least 50 m) as gone, so standing at the edge doesn't flip back and forth. A device's first report only learns where it is. Two devices arriving together run it once (within 5 minutes).
  - **Areas of any shape:** **+ Draw an area**, then click the map at each corner (at least 3) and **Save the area**. Inside the outline counts as there; the same margin applies outside it.
  - **The Moonbase app for Android** (below) notices places and areas in the background by itself.
- **Kinds of places** (**+ Kind of place**): arriving at or leaving *any* supermarket, pharmacy, gym, train station and so on (28 kinds, `KINDS` in `host/shortcuts.js`). Only the Android app notices these. When the phone stands still somewhere new, it asks OpenStreetMap's Overpass service what is there: the building or area the phone is in, or a shop within 30 m. Only the position is sent. Leaving counts once the phone is 150 m away. The app then opens the PC's link `/hook/<code>/<key>/kind/<kind>/<arrive|leave>`.
- **Phone steps:** **Phone: show a notification**, **Phone: show a list from Notes** (what isn't ticked off yet, a shopping list grouped by aisle; tapping it opens Notes), **Phone: ring mode** (ring, vibrate, silent), **Phone: Do not disturb**, **Phone: media volume**, **Phone: screen brightness**. The Android app runs them on the phone that arrived or left, when a place, area or kind of place triggers the shortcut. The PC skips them and runs the other steps.
- **Alexa:** your own Alexa skill, only for your Amazon account (free, not published). The Shortcuts page walks you through it: create a Custom skill with "Provision your own", paste the interaction model (English or German), paste the endpoint, build, and switch testing to Development. Then "Alexa, ask Moonbase Home to start Good morning" (German: „Alexa, sag Albatros Zuhause, starte Guten Morgen“) runs the shortcut whose name matches best. Alexa routines can say that sentence too (action Customised). The first skill that calls the endpoint is linked to the PC; others are refused after that (Unlink the skill to set up a new one), and requests older than 150 seconds are refused. The other way round (Alexa says something or runs an Alexa routine): a Call a link step with a [Voice Monkey](https://voicemonkey.io) link.
- **Links and the server:** the links and Alexa reach the PC through the Moonbase server (`/hook/<the PC's code>/<key>/…` in `server.js`), not end-to-end encrypted: Alexa and phone automations can't encrypt like the website. A link carries only a secret key and which shortcut or place, never what it does. The PC checks the key; wrong keys count as wrong codes (30 in 10 minutes block that address), and each address may open 30 links a minute. The server waits up to 7 seconds for the PC (Alexa allows 8) and tells Alexa when the PC is offline. **Make new links** replaces the key; all old links stop working, the Alexa endpoint too.

## AI games: what an AI can see

**Party** (`public/party.js`): three small games just for fun. The *lie detector* moves its needle by movement, voice and luck (camera and microphone are optional, nothing is recorded or sent) and says itself that it can't detect lies. *Read my lips* is a guessing game for two teams. *Crack the code* finds a made-up code from your hints, like Mastermind. In *Moonbase reads lips* and *Guess my writing* (`public/motion.js`) you teach it a few words by mouthing or writing each three times while holding the button; then it guesses which one you do. Google's MediaPipe finds the lips or the hand in the browser (downloaded the first time from jsDelivr and Google), the picture never leaves the device, and the words are only kept until the page closes.

**AI games** on Home (`public/aigames.js`) runs an object detector in the browser (COCO-SSD with TensorFlow.js, loaded from jsDelivr the first time; "Fast AI" or "Precise AI"). Pictures never leave the device, and nothing here moves the real mouse.

- **Detect:** finds people and about 80 kinds of things (cars, dogs, cups, phones…) in the camera, a shared screen or window, a picture or a video, and draws a labelled box around each. Only people or everything, and how sure it has to be.
- **Teach it:** your own things to recognise (a banana, an apple, your cat…). Give each a name and example pictures: files, **a whole folder** per thing, **a folder of things** (one subfolder per thing, named after it, e.g. `fruit/banana`, `fruit/apple`; up to 80 pictures each, picked evenly from bigger folders), or pictures taken from the camera or screen. Then it finds the objects in a picture, the camera or the screen, draws a box around each and labels it ("probably Banana 86%"): the detector (COCO-SSD) finds the objects, MobileNet describes each one as numbers, and the most similar examples vote; it only uses your name when an object is really similar to your examples (otherwise the detector's own name, in a dashed box). The examples stay on the device (small copies in its storage).
- **Target range:** a little shooting-range game made for the detector. Cardboard people walk across three lanes and pop up behind crates. The AI sees only the game's picture (no crosshairs or boxes in it) and aims the game's own crosshair at the people it finds: at human speed, fast, or as fast as it can. Or you play by clicking, or a Duel of you against the AI. After a round: hits, shots, accuracy and how long it took from seeing someone to hitting them. In a test round the fast AI hit 14 of 14 shots, about 1.5 seconds per person, looking 43 times a second.

## Side panel: explain anything on the screen, or let the AI control the PC

The Windows app has a **side panel** that sits at the edge of the screen next to your other apps (Home → **Side panel**, the tray menu, or **Ctrl+Alt+Space**). It takes its strip of the screen like the taskbar does, so maximized windows end where it starts (Settings ⚙ in the panel: left or right side, or let it float over the other windows instead).

- **Explain:** press **Box** and drag a rectangle, or **Circle** and draw around something freehand. The AI explains what you picked (a chart, an error, a word, a button), or answers the question you typed first. Ask follow-up questions in the same box. The screen freezes while you pick (Esc cancels); the AI gets the part you picked, plus the whole screen small with that place marked, so it knows which app it's in. Needs a model that can see pictures (qwen3-vl, gemma3, gemma4).
- **Control my PC:** say what should happen ("open Notepad and write a shopping list"). The AI looks at the window in front (its picture and a numbered list of what can be clicked, from Windows' UI Automation), then clicks, types, presses keys, scrolls or opens programs, one step at a time, and looks again after each step, until it's done (at most 40 steps). Every step shows in the panel, with a short glow on the screen where it clicks. Needs a model that can use tools; one that can also see (qwen3-vl, gemma4) works much better.
  - **To stop it, just move your mouse**: as soon as the cursor goes anywhere the AI didn't put it, it stops at once (Stop and **Ctrl+Alt+X** work too). While the panel waits for your Allow or answer, moving the mouse doesn't count.
  - It can do everything a person at the PC can: click, double- and right-click, **hover**, **drag**, type, press and **hold** keys, scroll, open programs and web pages, **list and switch windows**, read and fill the **clipboard**, and look at the **whole screen** (taskbar, every window, notifications) instead of only the window in front. It can also **run PowerShell commands** and gets their output back; every command is shown to you and always waits for your **Allow**.
  - Steps that send, post, buy, pay or delete wait for your **Allow**. Tick **Ask before every step** to approve each click and key.
  - It never clicks on the panel itself, never types passwords (it asks you instead), and the panel never takes the keyboard while it works, so what it types goes to the app it works in.
- Everything stays on this PC: the pictures go to the AI on your own PC through the host, nothing to any server.

## List: several requests in a row

**List** (a tab of the side panel on the right, next to Browser, Agent and Code; the List button in the sidebar opens it) takes several requests at once and runs them **on the PC**, one after the other, for example a picture 3 times, then a text model writing about them. It keeps going when the website is closed or the phone sleeps. The results go into **the chat that is open** (they appear there as they come), or into a new chat if you pick *Into: a new chat*. While a list writes into a chat, that chat waits for it before you can write in it yourself. A chat kept only on this device gets a new chat on the PC instead.

- Each step is a **Picture** or **Text** step, with how many times (up to 20) and optionally its own model (otherwise the picture model from Settings → Image and the current chat model).
- Typing `image 3x: a red fox` or `text: write a story about it` sets the kind and the count by itself; pasting several such lines makes several steps.
- `{previous}` in a prompt is the last text answer, so a text step can write the prompt for a picture step.
- Text steps see the conversation so far (including what was in the chat before); a text model that can look at pictures also gets the pictures of the step before.
- Picture steps use your size, steps and style from Settings → Image; with a fixed seed every repeat gets the next seed, so they differ.
- The list shows progress, **Stop**, **Open chat** and **Edit again**. Only one list runs at a time; more wait their turn.

## Chrome extension: your own tools

The Moonbase extension (`extension/`, load it unpacked in chrome://extensions) puts the chat in Chrome's sidebar. **⋯ → My tools** lets you make tools for the AI:

- **Run JavaScript on the page**: the code is the body of an async function. The inputs the AI fills in are in `args`, and you `return` the answer (text or JSON). It runs on the page you're on (turn on *Follow my tab*) and stops after 30 seconds.
- **Give the AI a text to follow**: a prompt with `{{input}}` gaps; the filled-in text goes back to the AI.

Give a tool a name, say what it does (the AI reads that to decide when to use it) and list its inputs. **Test** runs it before you save. The AI sees each tool as `my_name`, uses it when your question fits, and each use shows as a small card in the chat. Start from an example, or **Export** your tools to a file and **Import** them elsewhere (you see the code before anything is added).

- Tools are stored in the extension (`chrome.storage.local`). The chat only gets the name, description and inputs, never the code; the extension looks the code up itself when the AI asks for a tool.
- A page tool can read and change the page, like a bookmarklet. Only add tools you wrote or trust.
- **The icon** opens a small menu (`popup.html`): the YouTube ad setting and **Open chat**, so the chat only shows when you want it. *The icon opens the chat directly* there goes back to opening the sidebar on click.
- **Detect** (the icon's menu, "Find people on this tab"): the AI finds the people on the page you're on (also in a browser game) and draws a box around each, with a small bar to switch to everything it knows or stop. The tab's picture goes to a hidden extension page (`detect-offscreen.html`, `chrome.tabCapture`) where the detector runs (TensorFlow.js core, converter and WebGL backend as separate files, because the all-in-one bundle uses eval, which extensions may not; and COCO-SSD; all in `extension/vendor`); `detect-overlay.js` draws the boxes. Frames come straight from the tab's video stream (MediaStreamTrackProcessor), and the bar shows each step and any error. It only looks: it never clicks, aims or types. It keeps looking in that tab, also on new pages and after reloads, until you press Stop or close the tab.
- **YouTube ads** (`extension/youtube.js`, `background.js`), three settings in the icon's menu or under **⋯ → YouTube ads** in the sidebar; a skipped ad shows a short "Ad skipped" note with the Moonbase face in the player:
  - *skip* (default): an ad is muted, sped through at 16x and skipped as soon as YouTube allows; the video goes on with your own sound and speed. Banner ads over the video are closed.
  - *watch ahead, swap*: the ads are watched, just not by you. A second copy of the video runs in a hidden, muted tab (collapsed group "Ads ahead") about a minute ahead of you and plays the ads it meets there. When your copy reaches an ad that the hidden copy is already past, you're switched to the hidden copy at the same second, with your volume and speed; your old copy plays its ad muted and becomes the one ahead. The ad at the very start of a video stays (both copies get one). Switching tabs ends fullscreen.
  - *leave them*: nothing.
  - **Jump to the next ad** (same menu): the video you watch jumps to 10 seconds before its next ad (the places come from YouTube's own page, `youtube-main.js`), to try the settings with and without. A few seconds after the place it says whether an ad really came and what the setting did with it: an ad place is only an offer, and YouTube often leaves it empty (right after a jump, or soon after another ad). After an update, press the reload arrow on the extension in chrome://extensions once (Chrome asks to allow it on youtube.com).
- The Minecraft redstone tool was taken out of the app on 2026-11-16 and is kept in `archive/redstone/` (see its README to put it back).

## Your own tools on the PC (and open-source tools)

Tools that live on your PC show up in the chat on any device connected to it (the website, the app, the Chrome sidebar), for you only: guests never get them. The AI sees them as `pc_name`, and every use shows as a small card in the chat.

- **Make one on the website:** Settings → Tools → **Your tools…**. A tool is a **text** for the AI to follow, or a **call to a web address** (a weather service, your own API, a webhook), with inputs the AI fills in. Test it before you save. Tools made here can only call public https addresses (never this PC or your home network) and can never run a program.
- **Programs go in a folder on the PC:** `host/my-tools/` (made on the first run; see `host/tools-examples/`). A `.json` file plus a `.js` file is a **script tool**; `mcp.json` connects **MCP servers**. Because only you can put files there, the website can't start a program on your PC. Changes are picked up by themselves.
- **Open-source tools:** MCP (Model Context Protocol) is the open standard most tool collections use: files, memory, git, databases, search and thousands more. Browse the [official MCP Registry](https://registry.modelcontextprotocol.io), the [reference servers](https://github.com/modelcontextprotocol/servers), [awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers) or [mcpservers.org](https://mcpservers.org), and add one to `mcp.json`. An MCP server is a program that runs on your PC with your rights: read what it does first, and give file servers only the folders they need.

## Accounts: your chats and lists stay yours

**Signing in is needed.** When Moonbase opens, it asks you to sign in (Google, or email and password) before anything else. A device that was signed in before opens straight away, and signing out brings the sign-in screen back. There's no opening animation anymore.

Chats live on the PC. While you're signed in (Settings → Account), your chats and lists are kept **per account**: in `%LOCALAPPDATA%\Albatross\Chats\accounts\<account>` on the PC, and under that account on each device. Signing in with the same account on another device shows the same chats; other accounts, and devices that aren't signed in, don't see them. Devices that aren't signed in share the chats directly in `Chats\`, as before.

- The website sends the account's sign-in token with chat and list requests, inside the end-to-end encryption. The PC checks it against Google's keys (signature, project, expiry) before it uses the account's folder; a token that doesn't check out is refused.
- The first time you sign in on a device that has chats from before, Moonbase offers to **move the shared chats into your account**. The button is also in Settings → Account. They are only removed from the shared space once they are safely in your account.
- Signing out shows the shared chats again; your account's chats stay with your account.

**Files are kept per account too.** Pictures the AI draws, the AI's own folder, code projects, sharper pictures and files you send with Beam go into the asker's own folder in `Downloads\Albatross`:

| Who | Where |
| --- | --- |
| A signed-in account (admin code) | `Accounts\<account>\` (Pictures, AI, Code, received files) |
| A signed-in guest (guest code) | `Guests\<account>\` |
| Guests without an account | `Guests\` |
| The owner without an account | `Downloads\Albatross\` itself, as before |

The PC files window and the AI only see the folder of whoever is asking. The owner's view leaves out the `Accounts` and `Guests` folders and can't reach into them. Guest chat summaries still include the guests' pictures. Files from before this change stay in the shared folder.

**Recycle bin and picture viewer.** Deleting in PC files moves the file into the app's own recycle bin (`Downloads\Albatross\.Recycle bin`, one per account, `host/bin.js`). Pictures from deleted chats go there too. A picture counts as belonging to a chat when some chat still holds the same image or names it as `Pictures/<name>`. The host checks a minute after it starts, every 6 hours, and shortly after a chat is deleted, and it leaves pictures younger than an hour alone. Nothing in the bin is listed anywhere else: not in PC files, not for the AI, not on the Monitor page. PC files → Recycle bin can put items back where they were, or "Delete for good", which hands them to the Windows Recycle Bin. Clicking a picture in PC files or in the bin opens it full screen; the arrows, the arrow keys or a swipe go through the other pictures, and Esc closes.

**Guest chat summaries look at the pictures.** When a guest chat made pictures, its summary is written by a model that can see them (the owner's chosen model if it can, otherwise a loaded one, otherwise any installed one), so it says what is really in them. The summary notes "looked at N pictures" when it did.

**Scan QR** (next to the code field in Settings → Connection): the camera reads the QR code another device shows (the browser's own barcode reader, or jsQR on iPhone, iPad and Firefox), fills in the code and connects. It outlines the code it sees (green when it's an Moonbase code) and zooms onto it before connecting. QR codes always link to a public address a phone can open (the website, or the installed app where the phone opens it), also when shown in the Windows app.

**E-mail when a new device connects** (Settings → Connection): the PC sends a short message from your own mail account (the Mail page) the first time a device connects with the admin code (with a hint to make a new code if it wasn't you), and, if you want, the first time a guest's device does. To your own address, or another one; **Send a test** tries it. Settings in `host/notify.json`, guests' devices remembered in `notify-guests.json` (`host/notify.js`).

**QR codes.** Settings → Connection, the PC page and the control center have a **QR code** button next to each link. Scan it with a phone's camera to open the link and connect. The admin QR code gives full access, so only scan it on your own phone.

### Website console

With your PC connected, open **Browser → Console** for recent messages and JavaScript errors from the selected tab. With browser tools enabled, you can also ask the Moonbase Agent to read that console. In your own Chrome, reload the updated Moonbase extension and open **F12 → Moonbase** to run JavaScript you type on the inspected page.

Choose **Website deployment** for the latest GitHub Pages run. A signed-in GitHub CLI on the host PC can read the run log. Choose **Render backend** for recent application logs. To enable that source, set `RENDER_API_KEY`, `RENDER_OWNER_ID` (workspace ID), and `RENDER_SERVICE_ID` in the host PC environment and restart the host.
