package dev.motu.android

import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import ru.vitaliy.belyaev.wishapp.domain.model.Theme
import ru.vitaliy.belyaev.wishapp.ui.old.theme.WishAppTheme
import ru.vitaliy.belyaev.wishapp.ui.theme.AppTheme

/**
 * What every island of THIS app renders inside when it is shown alone: the app's own theme, called —
 * never copied. The app has two looks, each with its own (AppRoot.kt: OldLookRoot, NewLookRoot), and the
 * classic look's composables all live under `ui.old`: the island's name says which one it belongs to.
 */
@Composable
fun MotuProviders(content: @Composable () -> Unit) {
    if (".ui.old." in LocalIslandTarget.current) ClassicLook(content) else NewLook(content)
}

/** As a first launch has it: the system's light or dark, the app's own colours rather than the wallpaper's. */
@Composable
internal fun NewLook(content: @Composable () -> Unit) {
    AppTheme(selectedTheme = Theme.SYSTEM, useWallpaperColors = false) { Surface { content() } }
}

@Composable
internal fun ClassicLook(content: @Composable () -> Unit) {
    WishAppTheme(selectedTheme = Theme.SYSTEM) { Surface { content() } }
}
