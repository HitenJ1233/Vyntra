# Local Trailers Folder

Drop any `.mp4`, `.mov`, `.mkv`, `.webm`, or `.m4v` trailer files into this folder to stream them 100% locally from your PC on **Vyntra** (no external video URLs needed).

## How to run trailers locally

1. Put one or more trailer video files in this folder (`Vyntra/server/uploads/trailers/`).
   - Tip: Naming a file to match a showcase trailer (e.g. `dune-part-two.mp4`, `oppenheimer.mp4`, `spider-verse.mp4`, `avatar-way-of-water.mp4`, `john-wick-4.mp4`, `interstellar.mp4`) replaces that trailer's remote stream with your local file while keeping its HD poster and analytics!
   - Any other filename (e.g. `my-teaser.mp4`) is added as a new video on Vyntra.

2. Transcode to multi-bitrate HLS and publish locally:
   ```bash
   cd Vyntra/server
   npm run seed:local
   ```

3. Or link direct `.mp4` playback without transcoding (faster):
   ```bash
   npm run seed:local -- --direct
   ```

> Files inside this folder (except this `README.md`) are git-ignored so large videos are never committed to Git.
