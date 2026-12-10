# REVIEW: Friday night (25.0 s)

Checked: `check --json` ok (0 errors; warnings: film is silent, end line 2.0 s on screen). Frames read from the rendered MP4 at 1, 4, 5.5, 10.7, 14, 16.7, 20, 22, 24.5 and 24.97 s.

- Fixed: captions over busy UI (bottom and top bands now 97-98% solid under the type).
- Fixed: end card went dark (the intro clip fades out) and the tagline sat on the name; the clip now cuts at 3.2 s to a held frame, tagline under the name.
- Fixed: kickers under the 28 px phone floor (now 30 px); store names kicker on screen long enough to read.
- Known: no sound. No music source is signed in here; add a calm track as `<audio id="music" data-start="0" data-volume="0.5" src="assets/music.mp3">` in index.html, entering at the Home reveal (4.8 s).
