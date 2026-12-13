import java.util.Properties

// Moonbase Server: a phone at home (on Wi-Fi) that does what the Moonbase server on Render does for the PCs' connection codes
// (/relay and /host, see ../../server.js), so a home's traffic goes over its own internet instead of Render's. Reached over
// IPv6 with a Let's Encrypt certificate for a free DuckDNS name; when it can't be reached, everything goes through Render as before.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ver = Properties().apply { file("version.properties").inputStream().use { load(it) } }

android {
    namespace = "io.github.albatrossassistent.server"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.albatrossassistent.server"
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
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")   // Android's org.json is only a stub in unit tests
}
