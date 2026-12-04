# Prep helper ("Make it playable")

Browsers can't play Dolby/DTS audio (AC3, E-AC3, DTS, TrueHD). The helper runs on the host's Mac,
takes jobs from the Nightjar queue and makes an English AAC stereo sidecar `<fileId>.en.m4a` in the
shared-drive folder **Nightjar Ready** (created if missing). The player plays the original video muted
plus this sidecar.

## Run

Needs Node 20+ and `ffmpeg`/`ffprobe` (`brew install ffmpeg`).

```sh
cp tools/prep.env.example tools/prep.env   # fill in the values
node tools/prep.mjs
```

Config comes from `tools/prep.env` (or `--env <file>`), then environment variables:
`NIGHTJAR_URL`, `PREP_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`,
`DRIVE_ID` (optional), `PREP_HOST` (optional, shown in the queue page).

Options: `--dev-vars .dev.vars` (load the Worker's local secrets), `--url http://localhost:8787`,
`--max-seconds 60` (test: only the first 60 s, uploaded as `<fileId>.en.test.m4a`), `--once`
(exit after one job).

Ctrl-C puts the running job back in the queue. Cancelling a job on the queue page stops the helper
at its next progress update. To keep it running in the background, copy
`tools/com.nightjar.prep.plist` to `~/Library/LaunchAgents/`, fix the paths, then
`launchctl load ~/Library/LaunchAgents/com.nightjar.prep.plist`.

## How long it takes

Almost all of the time is downloading the movie once to the Mac: **file size ÷ download speed**
(a 9 GB file at 50 Mbit/s ≈ 25 min). The transcode keeps up with the download, and the upload is only
the audio, about 150–250 MB for a feature film.

Track choice: English (not commentary, most channels, then the default track); with no English track,
the default or first track. The sidecar is shifted (padded or trimmed) so it starts in line with
the video's timeline at 0.
