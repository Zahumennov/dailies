# Changelog

## v1.1.4

- Fixed: clicking "Restart to update" briefly showed "The backend stopped (code 130)". The app had closed its own backend on purpose, which is not an error. The version label now says "Restarting…" instead.

## v1.1.3

- Playback speed: a button next to the timecode steps through 1×, 1.5× and 2×.

## v1.1.2

- The window can be as narrow as half a laptop screen. Below 1000 pixels the drafts column shrinks to thumbnails and the notes move under the frame, so the picture keeps the full width.
- `--place left` and `--place right` open the window on one half of the screen, for showing two copies side by side.
- After an update the first window says in one line what changed.

## v1.1.1

- Fixed: after "Restart to update" the app could open to an empty window saying "File descriptor could not be locked". The new copy started before the old one had let go of the data. Now the old copy waits for its background process to exit before relaunching, and the new copy keeps trying to open the data until it is free.
- The window says what it is doing while it starts, and explains itself if another copy of Dailies holds the data.

## v1.1.0

- Reviewers can give a verdict on a draft: "Approve" or "Needs changes". The host sees it on the draft and above the notes. The terminal client has `approve` and `changes`.
- A room made in 1.0.0 opens in 1.1.0 with everything in it.
- An operation written by a newer version is skipped instead of stopping the room.

## v1.0.0

- First version: private review rooms for video drafts.
