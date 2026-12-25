import java.util.Properties

// Moonbase Shortcuts: automation on the phone (see FEATURES.md). The engine is Kotlin (Core.kt has no Android in it and is tested on
// the PC), the editor and the custom screens are the pages in src/main/assets.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ver = Properties().apply { file("version.properties").inputStream().use { load(it) } }

android {
    namespace = "io.github.albatrossassistent.shortcuts"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.albatrossassistent.shortcuts"
        minSdk = 26
        targetSdk = 35
        versionCode = ver.getProperty("code").toInt()
        versionName = ver.getProperty("name")
    }
    val ks = System.getenv("ALB_KEYSTORE")
    signingConfigs {
        if (ks != null && file(ks).exists()) create("release") {
            storeFile = file(ks)
            storePassword = System.getenv("ALB_KEY_PASS")
            keyAlias = System.getenv("ALB_KEY_ALIAS") ?: "albatross"
            keyPassword = System.getenv("ALB_KEY_PASS")
            storeType = "pkcs12"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].java.srcDir("../ui/src")     // the update screen, shared with Albatross
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    // scanning a code or a text: both on the phone, by Google Play services
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
    // drawing a QR code for sharing a shortcut
    implementation("com.google.zxing:core:3.5.3")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
