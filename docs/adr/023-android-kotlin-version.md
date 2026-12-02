# ADR 023: Kotlin 2.4 for the Android build

- Status: accepted
- Date: 2026-12-02

## Context

The first Android release build on EAS (`staging` profile) failed in `:react-native-firebase_auth:compileReleaseKotlin`: `firebase-auth-25.0.0` has Kotlin metadata 2.4.0 and the build used Kotlin 2.2.x (the default of Expo SDK 58 and React Native 0.88). React Native Firebase 27 pulls Firebase Android BoM 35, and its migration guide names Kotlin 2.4 or later as the supported Android path.

## Decision

Set `android.kotlinVersion` to `2.4.0` through `expo-build-properties` in `app.config.ts`. Expo picks a matching KSP version for Kotlin 2.3 and later.

Rejected: pinning the Firebase BoM to 34.19.0 (documented override, but it needs a native `android/build.gradle` edit that a config plugin would have to write, and others report `@react-native-firebase/firestore` 27 then fails to compile against the older SDK).

## Consequences

- All Android builds (development, staging, production) use Kotlin 2.4.0. The first build downloads the compiler and may be slower.
- Revisit when Expo SDK moves to Kotlin 2.4 by default or React Native Firebase lowers its requirement; then remove the override.
- Not yet proven by a full build: the fix is checked when the `staging` build passes on EAS.
