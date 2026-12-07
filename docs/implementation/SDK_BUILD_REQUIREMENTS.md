# ADMOST / QORVYNTARA Mobile & Web SDK Build Requirements

## 1. Web SDK (`packages/web-sdk`)
- **Toolchain**: Node.js 20+ & TypeScript (`tsc`)
- **Build Command**:
  ```bash
  npm run build --workspace=packages/web-sdk
  ```
- **Current Host Status**: **Verified** (builds cleanly).

## 2. Android SDK (`packages/android-sdk` & `sdk/android`)
- **Required Toolchain**:
  - Java 17+ (`OpenJDK 17.0.21.1` — **Present**)
  - Gradle 8.5+ / 9.x (`Gradle 9.8.0` — **Present**)
  - Android SDK (`platforms;android-35`, `build-tools;35.0.0`, `platform-tools`) — **Missing on this host**
- **Setup**:
  1. Install Android Studio or Android Command Line Tools and set `ANDROID_HOME` (e.g. `C:\Users\ADMIN\AppData\Local\Android\Sdk`).
  2. Install SDK platform 35 (`sdkmanager "platforms;android-35" "build-tools;35.0.0"`).
  3. Build & test:
     ```bash
     gradle -p packages/android-sdk assembleRelease
     gradle -p sdk/android :admost-sdk:assembleRelease :demo-app:assembleDebug
     ```

## 3. iOS SDK (`packages/ios-sdk`)
- **Required Toolchain**: macOS + Xcode 15+ + Swift 5.9+ toolchain — **Missing (Windows host)**
- **Build & Test Command (on macOS)**:
  ```bash
  cd packages/ios-sdk
  swift build
  swift test
  ```

## 4. Unity SDK (`packages/unity-sdk`)
- **Required Toolchain**: Unity Editor 2022.3 LTS+ (or Unity CLI) with `UnityEngine` / `UnityEngine.Networking` assemblies — **Missing on this host**
- **Verification**:
  - Import `packages/unity-sdk` as a UPM package or copy `Runtime/QorvyntaraAds.cs` into a Unity project's `Assets/Plugins/QorvyntaraAds/` folder and compile for Android/iOS/Standalone targets.

## 5. Flutter SDK (`packages/flutter-sdk`)
- **Required Toolchain**: Flutter SDK 3.19+ & Dart 3.3+ (plus Android SDK / Xcode for device builds) — **Missing on this host**
- **Build & Test Command**:
  ```bash
  cd packages/flutter-sdk
  flutter pub get
  flutter analyze
  flutter test
  ```
