import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The version is in version.properties (bump it to release: the workflow builds and publishes the APK when it changes).
val ver = Properties().apply { file("../version.properties").inputStream().use { load(it) } }

android {
    namespace = "io.github.albatrossassistent.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.albatrossassistent.app"
        minSdk = 26
        targetSdk = 35
        versionCode = ver.getProperty("code").toInt()
        versionName = ver.getProperty("name")
    }
    // the release key comes from the workflow (a GitHub secret); without it the APK is signed with the debug key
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
    // the diabetes alarm engine, shared with Gluco Albatross (android/glucose)
    sourceSets["main"].java.srcDir("../glucose/src")
    sourceSets["main"].res.srcDir("../glucose/res")
    sourceSets["main"].java.srcDir("../common/src")
    sourceSets["main"].java.srcDir("../ui/src")     // the update screen, shared with Ski and Shortcuts
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("com.google.android.gms:play-services-location:21.3.0")
}
