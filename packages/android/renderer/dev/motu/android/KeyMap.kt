package dev.motu.android

import android.view.KeyCharacterMap
import android.view.KeyEvent
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowKeyCharacterMap

/**
 * Robolectric's key map, with one thing a device's has: a key held with Ctrl, Alt or Meta types no
 * character. Android's own map (`Virtual.kcm`) declares `ctrl, alt, meta: none` for the letter and
 * digit keys; Robolectric's stand-in looks a character up by key code and Shift alone, so Ctrl+A typed
 * an "a" into a text field instead of being the shortcut a text field takes it for (Compose decides
 * "typed or shortcut" by `KeyEvent.getUnicodeChar()`). Everything else is Robolectric's.
 */
@Implements(KeyCharacterMap::class)
class KeyMap : ShadowKeyCharacterMap() {
    companion object {
        private const val NO_CHARACTER = KeyEvent.META_CTRL_ON or KeyEvent.META_ALT_ON or KeyEvent.META_META_ON

        private val robolectric by lazy {
            ShadowKeyCharacterMap::class.java.getDeclaredMethod("nativeGetCharacter", Long::class.java, Int::class.java, Int::class.java)
                .apply { isAccessible = true }
        }

        // Named apart (Kotlin will not hide the inherited Java static of the same signature); Robolectric
        // binds it to the framework's native by `methodName`.
        @JvmStatic
        @Implementation(methodName = "nativeGetCharacter")
        protected fun characterWithModifiers(ptr: Long, keyCode: Int, metaState: Int): Char =
            if (metaState and NO_CHARACTER != 0) 0.toChar() else robolectric.invoke(null, ptr, keyCode, metaState) as Char
    }
}
