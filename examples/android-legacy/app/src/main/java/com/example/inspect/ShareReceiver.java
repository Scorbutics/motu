package com.example.inspect;

import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.widget.Toast;

/** Told which app the inspector picked in the share sheet (the chooser's callback): the office asks. */
public class ShareReceiver extends BroadcastReceiver {
    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent intent) {
        ComponentName chosen = intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT);
        if (chosen == null) return;
        String label = chosen.getPackageName();
        try {
            PackageManager pm = context.getPackageManager();
            label = pm.getApplicationLabel(pm.getApplicationInfo(chosen.getPackageName(), 0)).toString();
        } catch (PackageManager.NameNotFoundException ignored) {
            // an app the phone no longer has: its package name will do
        }
        context.getSharedPreferences("share", Context.MODE_PRIVATE).edit().putString("last_app", label).apply();
        Toast.makeText(context, "Report handed to " + label, Toast.LENGTH_SHORT).show();
    }
}
