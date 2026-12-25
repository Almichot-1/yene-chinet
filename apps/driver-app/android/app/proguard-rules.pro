# Flutter engine + embedding classes are resolved via reflection by the engine.
-keep class io.flutter.** { *; }
-dontwarn io.flutter.**

# Firebase / Play Services classes are wired via google-services resources.
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }