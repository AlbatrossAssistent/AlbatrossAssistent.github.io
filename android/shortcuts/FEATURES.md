# Moonbase Shortcuts: feature list

The plan, compared with Tasker and with what Moonbase's own Shortcuts page can do. **Now** = built (1.9.0), **Later** = possible, not built yet, **No** = Android doesn't allow it to an ordinary app.

## When (triggers)
| | |
|---|---|
| Now | time on weekdays, date (once or yearly), every x minutes, sunrise/sunset, phone started |
| Now | arriving at / leaving a place (circle or area, drawn on the map or copied from Moonbase), arriving at / leaving a kind of place (OpenStreetMap) |
| Now | app opened / closed, notification arrives (app, title, text), call (rings, answered, ended, not answered; anybody, a contact, somebody unknown, or names and numbers), message (SMS, WhatsApp, Signal, Telegram and others; app, person, group, words), calendar event starts |
| Now | battery level, charger, Wi-Fi (by name), internet lost / back, Bluetooth device, headphones, flight mode, ring mode |
| Now | screen on / off / unlocked, shake, turned face down / up, brightness of the room, something close to the screen, steps today |
| Now | NFC tag, a secret link, text shared from another app, a variable changed |
| Now | by hand: app, quick tile, widget, home screen icon, button in a notification, pop-up or custom screen |
| Now | public holidays (skip / only, with own days off), walking / running / cycling / driving / still (worked out on the phone, no Google service), music started / stopped, Wi-Fi or Bluetooth nearby, a spoken sentence (after a tap on the microphone), conditions of Tasker plug-ins |
| Now | glucose, from Gluco: falls to / rises to a value, falls / rises fast, no new value, Gluco's alarm starts, every new value |
| Now | something goes on or off, or has been so for some minutes: Boost, Ease-off, Auto mode, pump, sensor, glucose low / in range / high, 25 things of the phone, PC online / locked |
| Now | new bolus, new meal, glucose preview goes below / above a value, sensor ends soon, little insulin or battery in the pump |
| Now | Moonbase Ski: a day begins or ends, a break, a run or lift ride begins, new top speed, metres downhill, number of runs |
| Now | an alarm clock rings, is stopped, is put off, rings soon, is set or changed; also timers and other alarm sounds (Gluco's alarms count only as "other") |
| Now | first unlock of the day, another time zone, volume, battery temperature, a notification goes away, the next song, any value or formula reaches something |
| Now | a new photo or screenshot, phone unused for hours (“Something goes on or off”: screen off for … minutes) |
| No | any other new file: Android shows apps only photos, videos and music of others |
| Later | listening for a word all the time |
| No | text copied to the clipboard in the background (since Android 10) |

## Only if (conditions)
| | |
|---|---|
| Now | time window, weekdays, at a place, any value compared with any other, a formula, public holiday, a plug-in, is something on (and for how long), between two numbers, an app is there or open, a shortcut runs or is switched on; all or any of them |

## Do (actions)
| | |
|---|---|
| Now, show | notification with buttons, custom pop-up, question (text, number, yes/no, list), live chip (Android 16 Live Update, or a floating chip), own screen (full, pop-up, floating), short message, speak |
| Now, phone | ring mode, Do not disturb, volumes, brightness, screen timeout, rotation, torch, vibrate, sounds, media keys, open app / web page / settings, alarm, timer, dial, text message (opened ready to send, or sent at once: at most ten in ten minutes), share, copy, any system setting, back / home / recents / lock / screenshot, tap a text or a spot on the screen, swipe, wallpaper, take a photo, record sound, actions of Tasker plug-ins, dismiss notifications, any Android intent |
| Now, data | position, address, web request, files of its own, variables, lists, formulas, text and JSON functions, contacts, speech to text, scripts (JavaScript, no internet, 15 seconds) |
| Now, order | if / else, repeat, for each, while, wait, wait until, stop, run another shortcut or a sub-shortcut (hand over values, get one back), local variables (this run, this shortcut or all), switch a shortcut on or off |
| Now, PC | everything Moonbase's shortcuts do on the PC: run a PC shortcut, open a program or page, media keys, volume, brightness, lock, sleep, shut down, speak, notify, cover the screen, tell Jarvis; also wake the PC |
| Now | Moonbase Ski: begin a day, take a break, go on, finish, open; its values (speed, runs, lifts, metres downhill, distance …) |
| Now | weather and rain soon (sends the position rounded to about 10 km to Open-Meteo), travel time by car without traffic (sends the position and the place to OSRM), calendar entries (one tap in the calendar saves them), stopwatch, QR codes, barcodes and text from photos, asking or translating with the AI on the PC, whether a program is open on the PC, Home Assistant |
| Later | video, free-hand gestures with several points |
| No | switching Wi-Fi, mobile data, Bluetooth, hotspot, location or flight mode by itself (it can open the switch), closing other apps, answering for the user in permission questions, showing anything over the lock screen except a full-screen page |

## Show it
| | |
|---|---|
| Now | custom screens out of texts, buttons, switches, sliders, inputs, pictures, bars, gauges, curves, maps and lists, in rows or placed freely, with up to nine pages; five widgets (one shortcut, all shortcuts, text, glucose, own screen); four quick tiles; home screen icons |
| Now | six styles (glass, outline, neon, paper, big blocks, simple), colour gradients and letters, any background and text colour, preview dots and marks on a curve, glucose text on a quick tile |
| Now | buttons in eight looks, five shapes and four sizes: a tap, a long press, hold until full (with vibration that goes on), or working while held and again when let go; plus and minus, choice, swipe pad; pop-ups with styles and held buttons |
| Now | English and German |
| Later | sliders and text fields that work inside a widget (Android widgets have none) |

### Movement, colour and sound (1.9.0)
| | |
|---|---|
| Now | ways to appear and to leave for pop-ups and screens, a transition from screen to screen and from page to page, parts that appear one after the other; calm when the phone is set to reduce movement |
| Now | rules on parts, pop-ups, screens, chips and tiles: colour, blend of two colours, movement or hidden, following any value; a value that isn't known fits no rule |
| Now | floating chip with ring, icon and clock, can be pushed around, opens to text and buttons |
| Now | short sounds of its own; off on silent, while an alarm rings, and in Settings |
| Now | folders that fold, tiles / small tiles / list, live text on tiles, what runs now and next, tick or cross after a run |

### Calls, messages, reading aloud, looks (1.10.0)
| | |
|---|---|
| Now | who calls or writes comes from the notification of the phone app or the messenger. Names and texts stay on the phone: not in the log, blanked when a shortcut is shared, and only sent to an AI if its step is allowed to |
| Now | reading aloud with a voice, language, speed and pitch, only with headphones, silent when the phone is silent or in a call unless allowed; never into an alarm of the clock or of Gluco |
| Now | pop-ups and screens: ten looks to start from, gradient, picture, border, corners, see-through, letters, size, nine places, darkness behind, buttons, movement in and out, closing by a cross or a tap beside, all with a preview |
| Now | lists and editors are no longer built anew while something runs; they stay where they were scrolled to |
| No | a chat that is muted or open on the screen gives no notification; Android 15 hides texts and numbers that look like a one-time code (the caller then counts as unknown); declined and missed calls look the same |

### Calm look (1.11.0)
The app's own pages follow C:/Burrow/Design/RULES.md (styles in calm.css; app.css stays the look of the user's pop-ups and screens).
- Three pages: Shortcuts (list, search, switches, "Edit" for menus, folders, tiles and the pause), Activity (now, what ran, glucose, places, variables, files, live values) and Looks (screens, pop-ups, the app). Settings open from every page.
- Shortcuts without a folder are grouped by what starts them. A tap opens a shortcut; the switch turns its trigger on or off; one without a trigger has a play button. As tiles a tap runs it.
- Editing has Cancel (puts everything back, asks first) and Done. Up to six steps show their settings as rows. A trigger, condition or step is removed on its own page.
- Light, dark or as the phone; an own colour for links and buttons.
- New pop-ups and screens start with the "Calm" look. What was made before is not touched; the colourful templates are still there.
- test/shortcuts-page.js tries the pages in Chrome with a made-up phone, also in German and on a very small phone.

### Ready-made screens, tones, news, later (1.15.0)
- Four more ready-made screens: Statistics (battery, screen time, unlocks, storage, most used apps), News, Alarm, Reminders. Two more ready-made shortcuts: "Wake up gently" and "Headlines in the morning".
- Play a sound: seven tones made in the app that go on without a gap until they are stopped (Rings.kt: marimba, kalimba, music box, bells, bowl, waves, old telephone), or any alarm tone, ringtone or notification tone of the phone, with a preview. "Begin quietly" grows louder over half a minute. Nothing plays into Gluco's alarm, and what plays stops when it begins.
- Get the news: the headlines of an RSS or Atom address (Feed.kt); only http and https links are kept.
- Run a shortcut later: in some minutes, at a time, or at a day and time, with values. It is kept over a restart and waits while everything is paused.
- Values: screen_time, unlocks, apps_today, screen_week (they need "usage access").

## Shortcuts as text, for any AI
"New shortcut" > "Write it with any AI". `lang.js` writes and reads the text, `text.js` has the pages.
- The language is made from catalog.js: a new trigger, condition, step or screen part can be written, is read and stands in the guide at once. First line `moonbase-shortcuts 1` (the version), one line for each thing, `end` closes a block. Shortcut, text, shortcut gives the same one (test/shortcuts-lang.js tries it for the whole catalog and every ready-made one).
- The guide is one text of about 25 000 characters to copy, share or save: rules, everything the app can do, examples, and what it can't do. Nothing of the user is in it.
- In: paste, open a file, scan, or share the text to the app. Sentences and code blocks around it don't matter.
- Before anything is saved, a preview shows it in plain words, its screens, the permissions it needs, and each step that sends, calls, opens links, reads private things, changes settings or runs a script, with its full texts and addresses. Pictures from the internet and maps aren't loaded there. Only the button "Take it over" keeps it, and it arrives switched off.
- Mistakes say the line, what is wrong and what would be right.
- The AI checks its text before it hands it over: `check.js` names the mistakes and plays the shortcut through with made-up values: each step in order, which way each "if" goes and why, what the variables hold, how pop-ups and screens look, and the permissions. Ways not taken are played on their own. Lines like `# try battery=12` play it with other values. Nothing is ever done for real, and scripts in it are not run.
- The same checker in three places: the file `public/moonbase-check.js` for AIs that can run code (`node moonbase-check.js shortcut.txt --picture out.html`), the page `public/shortcuts.html` (all in the browser, nothing is sent), and in the app "The check for the AI" with a copy button.
- After changing catalog.js, ready.js, lang.js, check.js, view.js, app.css or calm.css: `node android/shortcuts/make-check.js` (a test asks for it). Formulas and the order of steps exist twice, in Core.kt and check.js; test/shortcuts-check.json holds both to the same results.
- What is read is only data: known kinds and fields, checked values, at most 6000 lines, 1500 steps and 12 blocks inside each other. `Cat.RISK` has to name for every new step what it touches; a test asks for it.
- A shortcut's menu has "Copy as text for an AI", to have one changed. Names of other people in its triggers are left out.

## Building and trying
| | |
|---|---|
| Now | test run with every step (for real, or only shown), try one step, what a text says right now, green / red dot on conditions, next times of clock triggers |
| Now | undo, folders, search, drag and select steps, the last ten versions, a copy of everything each day (seven days), pause all triggers, share as text or QR code, 58 ready-made shortcuts, AI help that builds, tests, looks at and corrects shortcuts and screens, and shows what it is doing (own key of any AI service, or the AI on the PC; a draft that stays off), when it would have started in the last 24 hours, a glucose report to print or save as a PDF, a preview of widgets, a larger glucose widget with colours out of range |
| Later | a watch app |

## Diabetes
- The values come from the Gluco app on the same phone (glucose, trend, time in range, insulin on board, rate, today, reservoir, pump, sensor, loop mode). Gluco lets only apps with the same signature in. Shortcuts asks for Gluco's state and nothing else (`Gluco.kt`); it can't change a setting or an alarm there.
- Boost, Ease-off and Auto mode are what Gluco last read on CamAPS FX's screen. Read too long ago, they are not known, never "off". The app can't switch them, on purpose.
- The preview, the last 12 hours and the daily numbers need Gluco 1.8. The preview is an estimate.
- A value older than 15 minutes counts as no value. A trigger fires once when its line is crossed and again only after the value has clearly come back (8 mg/dL).
- These triggers are extras and may come minutes late. Gluco's alarms are the ones to rely on; the app says so where the trigger is set.
- Values leave the phone only if one of the user's own steps sends them.

Data > "Values from Gluco" shows every value, how old it is, whether it came from the other phone, and why it is empty.

A pump value the other phone read more than 30 minutes ago comes from Gluco (from 1.10) without a number: texts, screens, widgets and tiles show "N/A". For triggers, conditions, formulas and colours it is unknown, like an empty value, and no older number is used instead.

## Deliberately left out
- Changing the alarm volume and "total silence", and dismissing notifications of Gluco or CamAPS FX: they could silence a diabetes alarm.
- Reading text messages and the call log: Google Play Protect blocks apps from outside the store that ask for it. A message's notification works as a trigger instead.

## Guides
Settings > "Guides" and "Write it with any AI" > "See how it works" open short animated guides (guide.js plays them, guides.js holds them). There are six: your first shortcut, triggers, conditions and repeats, pop-ups and full screens, calls and messages, and letting an AI write one. One sentence and one small scene a step, made-up things only, nothing runs. With "remove animations" each step shows how it ends. guide.js and guide.css know nothing about this app and are meant for every Moonbase app.
