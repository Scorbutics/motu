pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
plugins {
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}
dependencyResolutionManagement {
    repositories {
        google(); mavenCentral()
        // PSDK's engine (litergss-everywhere's rgss-runtime and litergss-host), published on GitHub Packages, which asks
        // for a GitHub token even to read: gpr.user and gpr.token in ~/.gradle/gradle.properties, or GITHUB_USERNAME and
        // GITHUB_TOKEN.
        maven {
            url = uri("https://maven.pkg.github.com/Scorbutics/litergss-everywhere")
            credentials {
                username = providers.gradleProperty("gpr.user").orElse(providers.environmentVariable("GITHUB_USERNAME")).orNull
                password = providers.gradleProperty("gpr.token").orElse(providers.environmentVariable("GITHUB_TOKEN")).orNull
            }
        }
    }
}
rootProject.name = "psdk-engine"
include(":app")
