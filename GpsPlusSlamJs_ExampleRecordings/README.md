# Example recordings

Real-world RecorderApp session recordings, kept in-repo as shared example and test data.

- **Contents:** 8 session zips in the RecorderApp export format (GPS + SLAM pose streams, reference-point observations, periodic photogrammetry frame captures; loadable via the RecorderApp import/replay flow).
- **Origin:** student field-test sessions (outdoor campus walks), recorded on 2026-06-16 with the RecorderApp at <https://gps.csutil.com/recorder/> on a Google Pixel 6a (Chrome/Android, WebXR).
- **Storage:** plain git blobs, intentionally **no LFS**: the blobs are in the git history either way, so neither LFS nor moving them would shrink a clone. Revisit this only if the folder starts growing.
- **Not a package:** deliberately outside the pnpm workspace; data only, no build or test tooling.
