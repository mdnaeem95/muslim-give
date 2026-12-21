// The app's entry point. The background task (spec 11.5) must be defined before the app renders,
// because the system can start the app in the background with no screen at all.
import './src/platform/background-task';
import 'expo-router/entry';
