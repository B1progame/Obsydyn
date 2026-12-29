# Wallpapers

Obsydyn looks here every two hours and downloads what is new. No new version of the app is needed.

**A picture:** put a JPG, PNG or WebP into `pictures/` (on GitHub: Add file, Upload files). The file name is the name people see, so `Lake at night.jpg` becomes "Lake at night". Landscape format, best 3840 x 2160, at most 30 MB. Only use pictures you may share.

**A live landscape:** write `src/<id>.ts` like the ones there, add its name in ten languages to `src/names.json`, run `node app/tools/scenes.mjs <id>` and put a preview (`<id>.jpg`, 480 pixels wide) next to `live/<id>.js`.

A file that is deleted here also disappears from the app. Landscapes run in a closed-off frame without network and without access to the PC.
