import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 37
    namespace = "to.vindex.mobile"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "to.vindex.mobile"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

// rustls-platform-verifier: die Kotlin-Support-Komponente (Maven-Artefakt
// rustls:rustls-platform-verifier) muss exakt zur Rust-Crate-Version passen. Die
// steht als `rustls-platform-verifier-android` in der Cargo-Lockfile (hier relativ
// zum app-Modul: ../../../Cargo.lock = src-tauri/Cargo.lock) — direkt auslesen und
// in den Dependency-String setzen, so bleibt sie beim Crate-Update synchron.
val rustlsVerifierVersion: String = run {
    val lines = file("../../../Cargo.lock").readLines()
    val i = lines.indexOfFirst { it.trim() == "name = \"rustls-platform-verifier-android\"" }
    require(i >= 0) { "rustls-platform-verifier-android fehlt in Cargo.lock" }
    lines.drop(i + 1).first { it.trimStart().startsWith("version = ") }
        .substringAfter('"').substringBefore('"')
}

dependencies {
    // Kotlin-Teil von rustls-platform-verifier; Version aus der Cargo-Lockfile.
    // Maven-Group ist org.rustls (Pfad .../maven/org/rustls/...), nicht "rustls".
    implementation("org.rustls:rustls-platform-verifier:$rustlsVerifierVersion")
    implementation("androidx.webkit:webkit:1.14.0")
    // Media3/ExoPlayer für die Wiedergabe (HLS + MP4). Die Stream-CDNs lösen per
    // System-DNS auf (nur die Portale sind ISP-geblockt), daher kein Proxy nötig.
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.media3:media3-ui:1.5.1")
    // SAF: eigener Download-Zielordner (ACTION_OPEN_DOCUMENT_TREE + DocumentFile).
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
