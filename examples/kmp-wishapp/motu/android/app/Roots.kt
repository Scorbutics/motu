package dev.motu.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import ru.vitaliy.belyaev.wishapp.ui.theme.WishAppSpacing

/*
 * The regions' ROOTS. They are motu's, not the app's: WishApp's screens take their ViewModels and callbacks,
 * never composable places, so an arrangement with places has to be said here. Each says what of the app's
 * own screen it follows and what it does differently. The screen `app` (nativeApp) is the app itself.
 */

/**
 * The classic list — `ui/old/screens/wish_list/WishListScreen.kt`: a Scaffold, wishes above, WishListBottomBar
 * below. The app opens the labels and the sort order as modal sheets OVER the list, one at a time; here both
 * sheets' contents stand open under it, so that what one changes is seen in the others.
 */
@Composable
fun ClassicListRoot(wish: @Composable () -> Unit, tags: @Composable () -> Unit, sort: @Composable () -> Unit, bar: @Composable () -> Unit) {
    ClassicLook {
        Scaffold(contentWindowInsets = WindowInsets.safeDrawing, bottomBar = { bar() }) { padding ->
            Column(Modifier.padding(padding).verticalScroll(rememberScrollState())) {
                Box(Modifier.padding(vertical = WishAppSpacing.s3)) { wish() }
                HorizontalDivider()
                // A list of its own that scrolls: it needs a height to fill, as its sheet gives it. Room for
                // the demo's labels and the three entries under them.
                Box(Modifier.heightIn(max = 480.dp)) { tags() }
                HorizontalDivider()
                sort()
            }
        }
    }
}

/**
 * The new look's list — `ui/screens/wishlist/WishListScreen.kt` (WishListContent, WishGrid): cards two to a row
 * behind a floating dock. One wish here, as a card and as the row its "show as list" draws, one under the other.
 */
@Composable
fun WishesRoot(card: @Composable () -> Unit, row: @Composable () -> Unit, dock: @Composable () -> Unit) {
    NewLook {
        Box(Modifier.fillMaxSize().statusBarsPadding()) {
            Column(Modifier.fillMaxWidth().padding(WishAppSpacing.s3), verticalArrangement = Arrangement.spacedBy(WishAppSpacing.s2)) {
                Box(Modifier.fillMaxWidth(0.5f)) { card() }
                row()
            }
            Box(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(WishAppSpacing.s3)) { dock() }
        }
    }
}

/**
 * One wish — `ui/screens/wish/WishScreen.kt` (WishSheetBody, then BottomActions over it): its labels, its link,
 * and what can be done with it at the bottom. The photos and the text fields edited in place are the app's
 * editor's and are not part of this region.
 */
@Composable
fun WishRoot(tags: @Composable () -> Unit, link: @Composable () -> Unit, actions: @Composable () -> Unit) {
    NewLook {
        Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).padding(WishAppSpacing.s4)) {
            Column(verticalArrangement = Arrangement.spacedBy(WishAppSpacing.s4)) {
                tags()
                link()
            }
            Box(Modifier.align(Alignment.BottomCenter)) { actions() }
        }
    }
}
