package com.example.inspect;

import android.app.Activity;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/**
 * Keeps a screen's content clear of the status bar, the navigation bar and the keyboard.
 *
 * Since this app targets SDK 35, Android 15 draws it edge to edge: the window reaches under the system
 * bars, and the window no longer resizes for the keyboard (adjustResize). With AppCompat 1.5's own action
 * bar the content slid 24 dp under it (the site's name and the Offline banner were hidden) and the Submit
 * button sat under the gesture bar: that action bar consumes the top inset without moving the content.
 *
 * So the app bar is the layout's own Toolbar (R.id.toolbar), padded by the status bar so its colour
 * reaches under it, and the rest of the content is padded by the other bars and the keyboard. The sizes
 * are what the window is told, never assumed.
 */
final class SystemBarInsets {

    private SystemBarInsets() {}

    /** Call after setContentView. */
    static void apply(Activity activity) {
        View content = activity.findViewById(android.R.id.content);
        View toolbar = activity.findViewById(R.id.toolbar);
        int toolbarTop = toolbar.getPaddingTop();
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, 0, bars.right, Math.max(bars.bottom, keyboard.bottom));
            toolbar.setPadding(toolbar.getPaddingLeft(), toolbarTop + bars.top, toolbar.getPaddingRight(), toolbar.getPaddingBottom());
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
