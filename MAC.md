# CYBERFOCUS on your Mac

The Mac app is built and lies at `preview/CYBERFOCUS.app` in this folder (Apple Silicon, built 22 Dec 2026).
It opens the panel as a tab in your default browser at `http://127.0.0.1:47800/`.

## Once

1. Put it in Applications. In Finder, open `~/Nordspike/_shared/life-system-2026-12/lock/preview` and drag
   `CYBERFOCUS.app` into Applications. (Or in Terminal:
   `cp -R ~/Nordspike/_shared/life-system-2026-12/lock/preview/Deep\ Focus.app /Applications/`)
2. Open it: Applications, double-click CYBERFOCUS. The panel opens in your browser. The small server behind it
   stays until you log out; a second double-click only opens the panel again.
3. Pin it to the Dock: drag CYBERFOCUS from Applications onto the Dock, left of the divider. (It shows no Dock
   icon while it runs, so "Keep in Dock" is not offered: drag it.)
4. Start at login: press `7` (Settings), switch Start at login on. Do this after step 1, because it starts
   the copy from where it lies.
5. Your tasks: in the CRM (crm.example.com), Settings, APIs & Webhooks (switch on Advanced mode at the foot
   of the Settings menu if it is not there), create a key of your own. In CYBERFOCUS press `6` (Tasks), paste
   the key, press Connect, then press your own name. The key stays in
   `~/Library/Application Support/Deep Focus/crm.json` and goes to the CRM only. Your tasks show nearest date
   first; a press opens one to tick steps, add a note or mark it done, all written to the CRM.

## Blocking on the Mac

- Sites close through the CYBERFOCUS extension, once per browser (Brave, Chrome, Edge): press `3` (Blocking)
  and follow its three steps. `Cmd` `Shift` `G` in the file window takes the pasted folder path.
- Apps on the list are asked to quit while the list is closed. Safari and Firefox take no extension: list them
  as apps.
- Closing sites in every browser without the extension (the gate) is Windows only for now. No admin rights or
  system proxy are used on the Mac.

## Good to know

- The check-in's screen pictures show other apps only once CYBERFOCUS is allowed under System Settings,
  Privacy & Security, Screen Recording. A Mac that ran CYBERFOCUS before keeps its pictures on and is told
  so once ("Turn them off" or "Keep them on"); a new one starts with them off.
- To change the code, branch from `deep-focus-music` and see "Work on it" in `README.md`
  (`npm run check` holds the own-code ceiling, 7,100 lines, and the team code's, 1,500).
- The Mac copy does not update itself. After a rebuild (`cd panel && npm run app`), drag the new
  `preview/CYBERFOCUS.app` into Applications again and replace the old one; the next double-click takes over
  from the server that still runs.
- To stop it before logging out: Activity Monitor, search `deepfocus`, Quit.
- Your data lives in `~/Library/Application Support/Deep Focus` (notes, record, list). Alex's Windows copy is
  separate and unchanged.
