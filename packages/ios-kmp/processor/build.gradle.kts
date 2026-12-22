// The KSP processor that writes the Swift module of a Kotlin Multiplatform app's shared module. Built by
// ../build.sh with the APP's Gradle and the app's own Kotlin and KSP versions: a processor compiled by another
// Kotlin may not load.
plugins { kotlin("jvm") version embeddedKotlinVersion }
// Built outside the package: each app its own (its Kotlin, its KSP).
findProperty("motu.build")?.let { layout.buildDirectory.set(file(it)) }
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
java { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
dependencies { compileOnly("com.google.devtools.ksp:symbol-processing-api:${property("motu.ksp")}") }
tasks.jar { archiveFileName.set("motu-kmp-processor.jar") }
