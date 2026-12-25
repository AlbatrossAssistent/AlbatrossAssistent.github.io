# Moonbase Shortcuts: feature list

The plan, compared with Tasker and with what Moonbase's own Shortcuts page can do. **Now** = in the first version, **Later** = possible, not built yet, **No** = Android doesn't allow it to an ordinary app.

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
| Later | public holidays (skip / only), Google activity (walking, driving), music started, Wi-Fi or Bluetooth nearby, voice, plug-ins of other apps |
| No | text copied to the clipboard in the background (since Android 10) |

## Only if (conditions)
| | |
|---|---|
| Now | time window, weekdays, at a place, any value compared with any other, a formula; all or any of them |

## Do (actions)
| | |
|---|---|
| Now, show | notification with buttons, custom pop-up, question (text, number, yes/no, list), live chip (Android 16 Live Update, or a floating chip), own screen (full, pop-up, floating), short message, speak |
| Now, phone | ring mode, Do not disturb, volumes, brightness, screen timeout, rotation, torch, vibrate, sounds, media keys, open app / web page / settings, alarm, timer, dial, text message (opens it ready to send), share, copy, any system setting, back / home / recents / lock / screenshot, tap a text on the screen, dismiss notifications, any Android intent |
| Now, data | position, address, web request, files of its own, variables, lists, formulas, text and JSON functions |
| Now, order | if / else, repeat, for each, while, wait, wait until, stop, run another shortcut, switch a shortcut on or off |
| Now, PC | everything Moonbase's shortcuts do on the PC: run a PC shortcut, open a program or page, media keys, volume, brightness, lock, sleep, shut down, speak, notify, cover the screen, tell Jarvis; also wake the PC |
| Later | wallpaper, camera, recording, contacts, drawing gestures, scripts (JavaScript), sending SMS without a tap, app plug-ins |
| No | switching Wi-Fi, mobile data, Bluetooth, hotspot, location or flight mode by itself (it can open the switch), closing other apps, answering for the user in permission questions, showing anything over the lock screen except a full-screen page |

## Show it
| | |
|---|---|
| Now | custom screens out of texts, buttons, switches, sliders, inputs, pictures, bars, gauges and lists; three widgets; four quick tiles; home screen icons |
| Later | free placing by dragging, several pages, screens as widgets |

## Deliberately left out
- Changing the alarm volume and "total silence", and dismissing notifications of Gluco or CamAPS FX: they could silence a diabetes alarm.
- Reading text messages and the call log: Google Play Protect blocks apps from outside the store that ask for it. A message's notification works as a trigger instead.
