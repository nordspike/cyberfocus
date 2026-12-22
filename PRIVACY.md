# Privacy

Deep Focus is local-first by design.

## What stays on your computer

- the list of blocked sites and apps
- the record of where your time went (app / window / site)
- your notes and pictures
- your tasks cache (tasks are read from your task system; they are not written to disk)
- settings, theme, wallpaper

Data folder: `~/Library/Application Support/Deep Focus` (macOS) · `%LocalAppData%\Deep Focus` (Windows).

## What leaves your computer

**Nothing** in the Free/local mode. No account, no analytics, no ads, no crash reports.

- **Updates:** the app may ask GitHub Releases whether a newer signed version exists. No personal data is sent.
- **Tasks:** only if you connect a task system, the app calls the endpoint you configure with the key
  you paste; the key stays on your machine. Otherwise nothing is sent.
- **Optional paid sync (Pro, when offered):** your data is encrypted on your device with a key derived
  from your password before upload. The server stores opaque encrypted blobs and cannot read them.
  You can export or delete all data in one click. EU processing region.
- **On a firm's computer (company build):** the firm's privacy notice shows before anything is
  recorded, and the record does not start until it is read. Check-in screenshots start off and never
  leave the computer. Tasks talk only to the firm's own task system. The firm sees a report only when
  you save it and send it, and `Week` shows you that report field by field first.
- **Optional team reports (Team, when offered):** nothing is shared unless you explicitly share a report.

## What we never do

- We never sell data. There is no data to sell.
- We never read your activity, notes or tasks.
- We never use third-party analytics or advertising SDKs.

## Your rights

Export everything (JSON) and delete everything (button) at any time. For the paid service you can
request a copy or erasure by writing to privacy@nordspike.com.

*This file describes the current build and the planned paid tiers; the optional cloud has not
shipped yet — when it does, this page will be updated before release.*
