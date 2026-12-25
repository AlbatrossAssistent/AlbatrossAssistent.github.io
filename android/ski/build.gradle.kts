import java.util.Properties

// Moonbase Ski: records a day on skis (speed, lifts, runs, restaurants) and shows it on a 3D map that is downloaded once. The app
// only records positions and keeps files; everything else is the page in src/main/assets (tested by ../../test/ski.js).
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ver = Properties().apply { file("version.properties").inputStream().use { load(it) } }

android {
    namespace = "io.github.albatrossassistent.ski"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.albatrossassistent.ski"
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
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
