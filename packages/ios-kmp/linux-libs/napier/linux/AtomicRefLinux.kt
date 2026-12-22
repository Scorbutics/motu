package io.github.aakira.napier.atomic

import kotlin.concurrent.Volatile

internal actual class AtomicRef<T> actual constructor(value: T) {
    @Volatile
    actual var value: T = value
}
