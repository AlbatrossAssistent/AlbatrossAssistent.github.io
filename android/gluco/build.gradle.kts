import java.util.Properties

// Gluco Albatross: a small companion app that only draws the glucose value on the always-on display. Albatross (app/) installs
// and updates it and sends it every reading (GlucoLink.kt there, LinkReceiver.kt here); nothing else talks to it.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ver = Properties().apply { file("version.properties").inputStream().use { load(it) } }

android {
    // the shared engine (android/glucose) lives in io.github.albatrossassistent.app and uses R from there
    namespace = "io.github.albatrossassistent.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.albatrossassistent.glucoapp"
        minSdk = 26
        targetSdk = 35
        versionCode = ver.getProperty("code").toInt()
        versionName = ver.getProperty("name")
    }
    // the same release key as Albatross: the link between the two apps only works between apps signed alike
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
    sourceSets["main"].java.srcDir("../glucose/src")
    sourceSets["main"].res.srcDir("../glucose/res")
    sourceSets["main"].java.srcDir("../common/src")
    sourceSets["main"].assets.srcDir("../../public/button-feedback")
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    implementation("androidx.core:core-ktx:1.13.1")
    // scanning the PC's code (Google's scanner: no camera permission needed)
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    // reading the labels of CamAPS's landscape graph on the phone (Google Play services' text recognition, no upload)
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
    // carbs from a photo: Claude, when the PC can't answer (Carbs.kt)
    implementation("com.anthropic:anthropic-java:3.19.0")
}
