plugins { id("com.android.application") }

// Julkaisuavain on vain julkaisijan koneella, ei repossa. Ilman sitä tulee allekirjoittamaton APK.
val keystore: String? = System.getenv("LEISKA_KEYSTORE")

android {
    namespace = "app.striimileiska"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        applicationId = "app.striimileiska"
        minSdk = 31
        targetSdk = 36
        versionCode = 10
        versionName = "0.1.9"
    }
    buildFeatures { buildConfig = true }
    if (keystore != null) {
        signingConfigs.create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("LEISKA_KEYSTORE_PASSWORD")
            keyAlias = "leiska"
            keyPassword = System.getenv("LEISKA_KEYSTORE_PASSWORD")
            enableV3Signing = true
        }
    }
    buildTypes {
        debug { applicationIdSuffix = ".testi" }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            vcsInfo.include = false
            if (keystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    dependenciesInfo { includeInApk = false; includeInBundle = false }
    lint { warningsAsErrors = true; disable += listOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi") }
}

dependencies {
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.10.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
