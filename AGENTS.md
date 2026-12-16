# Yomi Release & OTA Update Workflow (`TemporaryAcount/yomi`)

Follow this mandatory release workflow whenever a user-requested change, fix, or new feature is completed and ready to release.

## 1. Version Synchronization (Current Baseline: `1.2.0`)
- Increment the semantic version number from the current version in `public/version.json` and `src/services/updater.ts` (e.g., `1.2.0` → `1.2.1` for patches/UI tweaks, `1.3.0` for major features).
- Update `version`, `buildDate` (current ISO date), and `releaseNotes` inside `public/version.json`.
- Keep `APP_VERSION` in `src/services/updater.ts` and `version` in `package.json` identical to `public/version.json`.
- Ensure `src/services/updater.ts` fetches `https://yomi.rashidirogers.workers.dev/version.json?t=${Date.now()}` with cache-busting and triggers a clean cache clear + reload when a newer version is detected.

## 2. Verification Before Push
- Always run `npm run build` first to verify zero TypeScript or Vite bundling errors before staging files.
- Never alter `wrangler.jsonc` (`directory: "./dist"`), `capacitor.config.ts` (`appId: "com.yomi.reader"`), or the hardcoded Keiyoushi repo URL unless explicitly requested.

## 3. Git Push to GitHub (Triggers Cloudflare Deploy)
- Stage all modified files: `git add .`
- Commit with a clear versioned message: `git commit -m "Release vX.Y.Z: <concise summary>"`
- Push directly to `origin main`: `git push origin main`
- Pushing to `origin main` automatically triggers Cloudflare Workers Static Assets (`yomi.rashidirogers.workers.dev`) to rebuild `dist/` and publish the updated `version.json` manifest for OTA updates.

## 4. Native Android APK Rebuild (Only When Native/Capacitor Files Change)
- If changes were only in `src/` or `public/`, no APK rebuild is needed—inform the user they can tap **Check for Updates → Update & Reload** in Yomi Settings once Cloudflare finishes deploying (~60s).
- If `capacitor.config.ts`, `android/`, or Capacitor plugins were modified, also run `npx cap sync android` and `cd android && .\gradlew.bat assembleDebug` (Windows) or `./gradlew assembleDebug` (Unix), and report the updated `app-debug.apk` path.
