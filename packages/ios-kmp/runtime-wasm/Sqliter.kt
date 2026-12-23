@file:Suppress("unused", "ktlint")

package co.touchlab.sqliter

// What an iOS app says to SQLiter, the library under SQLDelight's iOS driver: NativeSqliteDriver.kt.

interface DatabaseConnection

data class DatabaseConfiguration(
    val name: String?,
    val version: Int,
    val create: (DatabaseConnection) -> Unit,
    val upgrade: (DatabaseConnection, Int, Int) -> Unit = { _, _, _ -> },
)
