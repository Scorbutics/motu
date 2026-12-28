// Napier for Linux, which its author does not publish: its own common sources (fetched by ../../build.sh) and
// these two actuals. What it logs goes to standard error, as the renderer's own notes do.
package io.github.aakira.napier

import kotlinx.cinterop.ExperimentalForeignApi
import platform.posix.fflush
import platform.posix.fputs
import platform.posix.stderr

actual class DebugAntilog actual constructor(private val defaultTag: String) : Antilog() {
    @OptIn(ExperimentalForeignApi::class)
    override fun performLog(priority: LogLevel, tag: String?, throwable: Throwable?, message: String?) {
        val text = listOfNotNull(message, throwable?.stackTraceToString()).joinToString("\n")
        fputs("$priority ${tag ?: defaultTag} - $text\n", stderr)
        fflush(stderr)
    }
}
