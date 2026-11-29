buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("com.android.tools.build:gradle:9.3.1")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.10")
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
        // Kotlin-Support-Komponente von rustls-platform-verifier (JNI-Bruecke zum
        // Android-Trust-Store). reqwest nutzt sie fuer die TLS-Cert-Pruefung; ohne
        // die .aar fliegt zur Laufzeit ClassNotFoundException CertificateVerifier.
        maven {
            url = uri("https://github.com/rustls/rustls-platform-verifier/raw/maven-archive/android-release-support/maven/")
        }
    }
}

tasks.register("clean").configure {
    delete("build")
}

