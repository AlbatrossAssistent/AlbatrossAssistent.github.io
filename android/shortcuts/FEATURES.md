# Moonbase Shortcuts: feature list

The plan, compared with Tasker and with what Moonbase's own Shortcuts page can do. **Now** = built (1.1.0), **Later** = possible, not built yet, **No** = Android doesn't allow it to an ordinary app.

## When (triggers)
| | |
|---|---|
| Now | time on weekdays, date (once or yearly), every x minutes, sunrise/sunset, phone started |
| Now | arriving at / leaving a place (circle, or an area copied from Moonbase), arriving at / leaving a kind of place (OpenStreetMap) |
| Now | app opened / closed, notification arrives (app, title, text), incoming call / answered / ended, calendar event starts |
| Now | battery level, charger, Wi-Fi (by name), internet lost / back, Bluetooth device, headphones, flight mode, ring mode |
| Now | screen on / off / unlocked, shake, turned face down / up, brightness of the room, something close to the screen, steps today |
| Now | NFC tag, a secret link, text shared from another app, a variable changed |
| Now | by hand: app, quick tile, widget, home screen icon, button in a notification, pop-up or custom screen |
| Now | public holidays (skip / only, with own days off), walking / running / cycling / driving / still (worked out on the phone, no Google service), music started / stopped, Wi-Fi or Bluetooth nearby, a spoken sentence (after a tap on the microphone), conditions of Tasker plug-ins |
| Now | glucose, from Gluco: falls to / rises to a value, falls / rises fast, no new value, Gluco's alarm starts, every new value |
| Later | listening for a word all the time |
| No | text copied to the clipboard in the background (since Android 10) |

## Only if (conditions)
| | |
|---|---|
| Now | time window, weekdays, at a place, any value compared with any other, a formula, public holiday, a plug-in; all or any of them |

## Do (actions)
| | |
|---|---|
| Now, show | notification with buttons, custom pop-up, question (text, number, yes/no, list), live chip (Android 16 Live Update, or a floating chip), own screen (full, pop-up, floating), short message, speak |
| Now, phone | ring mode, Do not disturb, volumes, brightness, screen timeout, rotation, torch, vibrate, sounds, media keys, open app / web page / settings, alarm, timer, dial, text message (opened ready to send, or sent at once: at most ten in ten minutes), share, copy, any system setting, back / home / recents / lock / screenshot, tap a text or a spot on the screen, swipe, wallpaper, take a photo, record sound, actions of Tasker plug-ins, dismiss notifications, any Android intent |
| Now, data | position, address, web request, files of its own, variables, lists, formulas, text and JSON functions, contacts, speech to text, scripts (JavaScript, no internet, 15 seconds) |
| Now, order | if / else, repeat, for each, while, wait, wait until, stop, run another shortcut, switch a shortcut on or off |
| Now, PC | everything Moonbase's shortcuts do on the PC: run a PC shortcut, open a program or page, media keys, volume, brightness, lock, sleep, shut down, speak, notify, cover the screen, tell Jarvis; also wake the PC |
| Later | video, free-hand gestures with several points |
| No | switching Wi-Fi, mobile data, Bluetooth, hotspot, location or flight mode by itself (it can open the switch), closing other apps, answering for the user in permission questions, showing anything over the lock screen except a full-screen page |

## Show it
| | |
|---|---|
| Now | custom screens out of texts, buttons, switches, sliders, inputs, pictures, bars, gauges, curves and lists, in rows or placed freely, with up to nine pages; five widgets (one shortcut, all shortcuts, text, glucose, own screen); four quick tiles; home screen icons |
| Now | English and German |
| Later | sliders and text fields that work inside a widget (Android widgets have none) |

## Diabetes
- The values come from the Gluco app on the same phone (glucose, trend, time in range, insulin on board, rate, today, reservoir, pump, sensor, loop mode). Gluco lets only apps with the same signature in. Shortcuts asks for Gluco's state and nothing else (`Gluco.kt`); it can't change a setting or an alarm there.
- A value older than 15 minutes counts as no value. A trigger fires once when its line is crossed and again only after the value has clearly come back (8 mg/dL).
- These triggers are extras and may come minutes late. Gluco's alarms are the ones to rely on; the app says so where the trigger is set.
- Values leave the phone only if one of the user's own steps sends them.

## Deliberately left out
- Changing the alarm volume and "total silence", and dismissing notifications of Gluco or CamAPS FX: they could silence a diabetes alarm.
- Reading text messages and the call log: Google Play Protect blocks apps from outside the store that ask for it. A message's notification works as a trigger instead.
