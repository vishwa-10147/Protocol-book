PROTOCOL BOOK  (desktop app)
============================

One codebase. It builds a Windows app, a Mac app and a Linux app.

GET THE APPS
  Option A (easiest, no setup on your computer):
    1. Put this folder in a GitHub repository.
    2. Open the Actions tab > "Build desktop apps" > Run workflow.
    3. After a few minutes, download the three files from the run:
         Windows : Protocol Book Setup 1.0.0.exe  (installer)
                   Protocol Book 1.0.0.exe        (portable, no install)
         Mac     : Protocol Book-1.0.0.dmg  (Intel) and -arm64.dmg (Apple Silicon)
         Linux   : Protocol Book-1.0.0.AppImage

  Option B (build on the computer you are using):
    Install Node.js (nodejs.org), then in this folder:
      npm install
      npm start            run it right now, no build
      npm run dist         build the app for THIS computer's system
    The result appears in the dist folder.
    (Windows apps are built on Windows, Mac apps on a Mac, Linux on Linux.)

FIRST LAUNCH WARNINGS (the app is not code-signed)
  Windows : "Windows protected your PC" > More info > Run anyway.
  Mac     : right-click the app > Open > Open. If it says "damaged", run:
              xattr -cr "/Applications/Protocol Book.app"
  Linux   : right-click the AppImage > Properties > allow executing, then
            double-click. (Or: chmod +x "Protocol Book-1.0.0.AppImage")
  A school/work computer with an administrator block can still refuse it.
  That is a policy, and IT has to allow it.

YOUR DATA  (one file, rewritten after every action)
  Windows : %APPDATA%\Protocol Book\protocol-book.json
  Mac     : ~/Library/Application Support/Protocol Book/protocol-book.json
  Linux   : ~/.config/Protocol Book/protocol-book.json
  In the app: File > Show data file in folder.
  A backup of the previous version sits beside it (.bak).
  To move to a new computer, copy that file to the same place there.
  Coming from the browser/server version? Use Import JSON once.

  Safety: if the file is ever damaged the app will NOT overwrite it. It tells
  you, and you can fix it or restore the .bak.

FILES
  main.js preload.js store.js   the desktop shell (file access, window, menu)
  index.html style.css app.js   the page (shared by every version)
  build/icon.png                the app icon (used for all three systems)
  test/store.test.js            npm test
  .github/workflows/build.yml   builds all three apps on GitHub

OPTIONAL: no-install browser version
  server.py + start.bat / start.sh still work (needs Python). Same page, same
  JSON format. You do not need them for the desktop app.

IDS
  id = SHA-256(NAME) mod 900 + 100  -> always 3 digits, 100 to 999
  Names: one word or abbreviation, letters and numbers only, stored UPPERCASE.
  Collision: 3 suggested names, or type your own. Edit > rename re-hashes the id.
