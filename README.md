# ZorabiHealth Companion — Android App

> Your personal physician in your pocket. Built with Expo React Native.

---

## 📋 Prerequisites

Make sure the following are installed before running any commands:

| Tool | Install |
|------|---------|
| Node.js 18+ | https://nodejs.org |
| Expo CLI | `npm install -g expo-cli` |
| EAS CLI | `npm install -g eas-cli` |
| GitHub CLI | `winget install --id GitHub.cli` |
| Android Studio (for emulator) | https://developer.android.com/studio |

---

## 🚀 Getting Started

```bash
# 1. Clone the repository
git clone https://github.com/ZorabiHealth/zorabihealth-mobileApp.git
cd zorabihealth-mobileApp

# 2. Install dependencies
npm install

# 3. Start the development server
npx expo start

# 4. Run on Android emulator
npx expo start --android

# 5. Run on iOS simulator (macOS only)
npx expo start --ios
```

---

## 📦 Build the APK (Local)

```bash
# Build a debug APK locally (fastest, for testing)
npx expo run:android

# Or build a release APK locally
npx expo run:android --variant release
```

> APK output: `android/app/build/outputs/apk/release/app-release.apk`

---

## ☁️ Build the APK (EAS Cloud Build)

EAS Build runs in the cloud — no Android Studio required.

```bash
# 1. Login to your Expo account
eas login

# 2. Configure EAS (first time only)
eas build:configure

# 3. Build APK for Android (production)
eas build --platform android --profile production

# 4. Build APK for Android (preview/testing)
eas build --platform android --profile preview
```

After the build finishes, EAS provides a direct download URL for the APK.

---

## 🏷️ Create a GitHub Release & Upload APK

### Using GitHub CLI (recommended)

```bash
# 1. Login to GitHub
gh auth login

# 2. Create a release and upload the APK
gh release create v1.0.0 ZorabiCompanion.apk \
  --repo ZorabiHealth/zorabihealth-mobileApp \
  --title "ZorabiHealth Companion v1.0.0" \
  --notes "First public release of ZorabiHealth Companion for Android."
```

### Updating an existing release

```bash
# Upload a new APK to an existing release tag
gh release upload v1.0.0 ZorabiCompanion.apk \
  --repo ZorabiHealth/zorabihealth-mobileApp \
  --clobber
```

### The direct download URL after upload

```
https://github.com/ZorabiHealth/zorabihealth-mobileApp/releases/download/v1.0.0/ZorabiCompanion.apk
```

---

## 🌐 Activate the Download Button on the Website

After uploading to GitHub Releases, open the web app and update:

```
zorabihealth/app/download/page.tsx
```

Change these two constants:

```ts
const APK_GITHUB_URL =
  "https://github.com/ZorabiHealth/zorabihealth-mobileApp/releases/download/v1.0.0/ZorabiCompanion.apk";

const APK_LIVE = true; // ← change false to true
```

---

## 🔄 Release Workflow (Future Updates)

```bash
# 1. Bump version in app.json
# 2. Build new APK
eas build --platform android --profile production

# 3. Download the APK from EAS dashboard

# 4. Upload to a new GitHub Release
gh release create v1.1.0 ZorabiCompanion.apk \
  --repo ZorabiHealth/zorabihealth-mobileApp \
  --title "ZorabiHealth Companion v1.1.0" \
  --notes "Changelog: bug fixes and new features."

# 5. Update APK_GITHUB_URL in the website download page
```

---

## 📁 Project Structure

```
zorabihealth-mobile/
├── app/                  # Expo Router screens
│   ├── (tabs)/           # Tab navigation screens
│   └── _layout.tsx       # Root layout
├── components/           # Reusable UI components
├── assets/               # Images, fonts, icons
├── constants/            # App-wide constants
├── ZorabiCompanion.apk   # Latest built APK (not tracked in git)
├── app.json              # Expo configuration
├── eas.json              # EAS Build profiles
└── package.json
```

---

## 📌 Notes

- The `.apk` file is **not committed to git** (too large for GitHub's 100 MB limit).
- Always distribute the APK via **GitHub Releases** — free, permanent, direct download links.
- Supports **Android 8.0+** (API level 26 and above).

---

## 🔗 Links

- **Live App Download**: https://zorabihealth.com/download
- **GitHub Repo**: https://github.com/ZorabiHealth/zorabihealth-mobileApp
- **Expo Docs**: https://docs.expo.dev
- **EAS Build Docs**: https://docs.expo.dev/build/introduction
