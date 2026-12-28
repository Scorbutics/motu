plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "dev.example.psdk"
    compileSdk = 37
    defaultConfig {
        applicationId = "dev.example.psdk"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        // The engine is built for arm64 only here: what the in-browser renderer translates.
        ndk { abiFilters += "arm64-v8a" }
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

java { toolchain { languageVersion.set(JavaLanguageVersion.of(17)) } }

// PSDK's engine: a Ruby VM (rgss_runtime, LiteRGSS on SFML and OpenGL ES) and the SurfaceView it draws on.
val litergss = "1.17.12"

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.08.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("com.scorbutics.rubyvm:rgss-runtime-android:$litergss-ruby3.0")
    implementation("com.scorbutics.litergss:litergss-host-android:$litergss")
}

apply(from = "../motu/node_modules/@motujs/android/motu.gradle")
