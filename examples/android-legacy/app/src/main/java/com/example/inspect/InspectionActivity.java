package com.example.inspect;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.Toolbar;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.fragment.app.Fragment;

import org.json.JSONArray;
import org.json.JSONException;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Locale;

/**
 * One inspection: the site, the check-in, the checklist, the panel's tilt and the photos, each a Fragment
 * in its own place of the layout. The Activity owns what the phone provides — location, the
 * accelerometer, the camera app, the share sheet, the vibrator, notifications — and tells the
 * Fragments what came back, the way this codebase has always done it.
 */
public class InspectionActivity extends AppCompatActivity implements CheckInFragment.OnCheckInListener,
        ChecklistFragment.OnChecklistChangedListener, PhotosFragment.OnTakePhotoListener, SensorEventListener,
        LocationListener {

    public static final String EXTRA_SITE_ID = "com.example.inspect.SITE_ID";

    private static final int REQUEST_LOCATION = 41;
    private static final int REQUEST_NOTIFICATIONS = 42;
    private static final int REQUEST_PHOTO = 43;
    private static final String STATE_PHOTO_FILE = "photoFile";
    private static final String CHANNEL_REPORTS = "reports";

    /** The checklist every rooftop install is inspected against: the office's form (res/raw/checklist.json). */
    private ArrayList<String> checklist;

    private Site site;
    private boolean[] checked;
    private String notes = "";
    private Location checkIn;
    private File photoFile;

    private SensorManager sensors;
    private Sensor accelerometer;
    private LocationManager locations;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        checklist = readChecklist();
        checked = new boolean[checklist.size()];
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_inspection);
        setSupportActionBar((Toolbar) findViewById(R.id.toolbar));
        SystemBarInsets.apply(this);
        site = InspectionDbHelper.get(this).site(getIntent().getLongExtra(EXTRA_SITE_ID, -1));
        if (site == null) {
            finish();
            return;
        }
        setTitle(site.reference);
        if (getSupportActionBar() != null) getSupportActionBar().setDisplayHomeAsUpEnabled(true);
        if (savedInstanceState == null) {
            getSupportFragmentManager().beginTransaction()
                    .add(R.id.site_info, SiteInfoFragment.newInstance(site.name, site.address, site.reference, site.lastInspected), "site_info")
                    .add(R.id.check_in, new CheckInFragment(), "check_in")
                    .add(R.id.checklist, ChecklistFragment.newInstance(checklist), "checklist")
                    .add(R.id.tilt, TiltFragment.newInstance(site.expectedTilt), "tilt")
                    .add(R.id.photos, new PhotosFragment(), "photos")
                    .commitNow();
        } else if (savedInstanceState.getString(STATE_PHOTO_FILE) != null) {
            photoFile = new File(savedInstanceState.getString(STATE_PHOTO_FILE));
        }
        findViewById(R.id.submit).setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                submit();
            }
        });
        sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        accelerometer = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        locations = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onAttachFragment(@NonNull Fragment fragment) {
        super.onAttachFragment(fragment);
        if (fragment instanceof CheckInFragment) ((CheckInFragment) fragment).setOnCheckInListener(this);
        else if (fragment instanceof ChecklistFragment) ((ChecklistFragment) fragment).setOnChecklistChangedListener(this);
        else if (fragment instanceof PhotosFragment) ((PhotosFragment) fragment).setOnTakePhotoListener(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (accelerometer != null) sensors.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_UI);
        else tilt().setNoSensor();
        showBattery();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (sensors != null) sensors.unregisterListener(this);
        if (locations != null) locations.removeUpdates(this);
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        if (photoFile != null) outState.putString(STATE_PHOTO_FILE, photoFile.getAbsolutePath());
    }

    // ---- the menu: share the report, open the site on a map

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        getMenuInflater().inflate(R.menu.inspection, menu);
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        int id = item.getItemId();
        if (id == android.R.id.home) {
            finish();
            return true;
        }
        if (id == R.id.action_share) {
            shareReport();
            return true;
        }
        if (id == R.id.action_map) {
            Uri geo = Uri.parse("geo:" + site.latitude + "," + site.longitude + "?q=" + site.latitude + "," + site.longitude
                    + "(" + Uri.encode(site.name) + ")");
            startActivity(new Intent(Intent.ACTION_VIEW, geo));
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    /** The report by email: to the office, with the photos attached. The sheet says which app took it. */
    private void shareReport() {
        ArrayList<Uri> photos = photos().photos();
        Intent send = new Intent(photos.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
        send.setType(photos.isEmpty() ? "message/rfc822" : "image/jpeg");
        send.putExtra(Intent.EXTRA_EMAIL, new String[] { "reports@rooftop-inspect.example" });
        send.putExtra(Intent.EXTRA_SUBJECT, getString(R.string.report_subject, site.name));
        send.putExtra(Intent.EXTRA_TEXT, reportText());
        if (photos.size() == 1) {
            send.putExtra(Intent.EXTRA_STREAM, photos.get(0));
        } else if (photos.size() > 1) {
            send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, photos);
        }
        if (!photos.isEmpty()) {
            ClipData clip = ClipData.newRawUri("photo", photos.get(0));
            for (int i = 1; i < photos.size(); i++) clip.addItem(new ClipData.Item(photos.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent chosen = PendingIntent.getBroadcast(this, 0, new Intent(this, ShareReceiver.class), flags);
        startActivity(Intent.createChooser(send, getString(R.string.share_chooser_title), chosen.getIntentSender()));
    }

    private String reportText() {
        StringBuilder b = new StringBuilder();
        b.append(site.name).append(" (").append(site.reference).append(")\n").append(site.address).append("\n\n");
        for (int i = 0; i < checklist.size(); i++) {
            b.append(checked[i] ? "[x] " : "[ ] ").append(checklist.get(i)).append('\n');
        }
        TiltFragment tilt = tilt();
        if (!Float.isNaN(tilt.angle())) {
            b.append(String.format(Locale.US, "\nTilt %.1f° (expected %d°)\n", tilt.angle(), site.expectedTilt));
        }
        if (checkIn != null) {
            b.append(String.format(Locale.US, "Checked in at %.5f, %.5f (±%.0f m)\n", checkIn.getLatitude(),
                    checkIn.getLongitude(), checkIn.getAccuracy()));
        }
        if (notes.length() > 0) b.append("\nNotes: ").append(notes).append('\n');
        return b.toString();
    }

    // ---- the check-in: a GPS fix, with the runtime permission it needs

    @Override
    public void onCheckIn() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            // Both: since Android 12 a request for precise location alone is ignored, and the person may
            // choose an approximate one instead.
            ActivityCompat.requestPermissions(this, new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, REQUEST_LOCATION);
            return;
        }
        startLocation();
    }

    @SuppressWarnings("MissingPermission")
    private void startLocation() {
        if (locations == null || !locations.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            checkInFragment().setStatus(getString(R.string.location_off), true);
            return;
        }
        checkInFragment().setStatus(getString(R.string.checking_in), false);
        locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this);
    }

    @Override
    public void onLocationChanged(@NonNull Location location) {
        locations.removeUpdates(this);
        checkIn = location;
        float[] distance = new float[1];
        Location.distanceBetween(location.getLatitude(), location.getLongitude(), site.latitude, site.longitude, distance);
        String time = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(location.getTime()));
        checkInFragment().setStatus(getString(R.string.checked_in, time, Math.round(distance[0]), Math.round(location.getAccuracy())), false);
        checkInFragment().setCheckedIn(true);
        Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator != null) vibrator.vibrate(new long[] { 0, 60, 80, 60 }, -1);
    }

    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(@NonNull String provider) {}

    @Override
    public void onProviderDisabled(@NonNull String provider) {
        if (checkIn == null) checkInFragment().setStatus(getString(R.string.location_off), true);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQUEST_LOCATION) {
            if (granted) startLocation();
            else checkInFragment().setStatus(getString(R.string.location_denied), true);
        } else if (requestCode == REQUEST_NOTIFICATIONS) {
            finishSubmit();
        }
    }

    // ---- the tilt: the accelerometer, the phone lying on the panel

    @Override
    public void onSensorChanged(SensorEvent event) {
        float x = event.values[0], y = event.values[1], z = event.values[2];
        double g = Math.sqrt(x * x + y * y + z * z);
        if (g < 1) return; // falling, or no reading yet
        float angle = (float) Math.toDegrees(Math.acos(Math.max(-1, Math.min(1, z / g))));
        tilt().setAngle(Math.round(angle * 10) / 10f);
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    // ---- photos: the phone's camera app writes into our file

    @Override
    public void onTakePhoto() {
        File dir = new File(getFilesDir(), "photos");
        if (!dir.exists() && !dir.mkdirs()) return;
        photoFile = new File(dir, "IMG_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date()) + ".jpg");
        Uri uri = FileProvider.getUriForFile(this, "com.example.inspect.fileprovider", photoFile);
        Intent capture = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        capture.putExtra(MediaStore.EXTRA_OUTPUT, uri);
        capture.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(capture, REQUEST_PHOTO);
        } catch (android.content.ActivityNotFoundException e) {
            Toast.makeText(this, "No camera app on this phone", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_PHOTO || photoFile == null) return;
        if (resultCode == RESULT_OK && photoFile.length() > 0) {
            photos().addPhoto(FileProvider.getUriForFile(this, "com.example.inspect.fileprovider", photoFile));
        } else {
            //noinspection ResultOfMethodCallIgnored
            photoFile.delete();
        }
        photoFile = null;
    }

    // ---- the checklist

    @Override
    public void onItemChecked(int index, boolean isChecked) {
        checked[index] = isChecked;
    }

    @Override
    public void onNotesChanged(String text) {
        notes = text;
    }

    // ---- submit: saved on the phone, sent at the next sync

    private void submit() {
        for (boolean b : checked) {
            if (!b) {
                Toast.makeText(this, R.string.report_incomplete, Toast.LENGTH_SHORT).show();
                return;
            }
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, REQUEST_NOTIFICATIONS);
            return;
        }
        finishSubmit();
    }

    private void finishSubmit() {
        int n = 0;
        for (boolean b : checked) if (b) n++;
        InspectionDbHelper.get(this).saveReport(site.id, n, checked.length, notes, tilt().angle(), photos().photos().size(),
                checkIn != null ? checkIn.getLatitude() : 0, checkIn != null ? checkIn.getLongitude() : 0);
        notifySaved();
        Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator != null) vibrator.vibrate(200);
        Toast.makeText(this, R.string.report_saved, Toast.LENGTH_SHORT).show();
        finish();
    }

    private void notifySaved() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL_REPORTS, getString(R.string.channel_reports),
                    NotificationManager.IMPORTANCE_DEFAULT));
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return; // the inspector said no: the list still shows it as waiting
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_REPORTS)
                .setSmallIcon(android.R.drawable.stat_sys_upload_done)
                .setContentTitle(getString(R.string.report_saved))
                .setContentText(getString(R.string.report_saved_text, site.name))
                .setAutoCancel(true);
        NotificationManagerCompat.from(this).notify((int) site.id, b.build());
    }

    // ---- the battery: a long inspection with a dying phone loses the photos

    private void showBattery() {
        Intent battery = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        TextView warning = (TextView) findViewById(R.id.battery_warning);
        if (battery == null) {
            warning.setVisibility(View.GONE);
            return;
        }
        int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        int plugged = battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
        int percent = level < 0 || scale <= 0 ? 100 : Math.round(level * 100f / scale);
        if (percent <= 20 && plugged == 0) {
            warning.setText(getString(R.string.battery_low, percent));
            warning.setVisibility(View.VISIBLE);
        } else {
            warning.setVisibility(View.GONE);
        }
    }

    private CheckInFragment checkInFragment() {
        return (CheckInFragment) getSupportFragmentManager().findFragmentByTag("check_in");
    }

    private TiltFragment tilt() {
        return (TiltFragment) getSupportFragmentManager().findFragmentByTag("tilt");
    }

    private PhotosFragment photos() {
        return (PhotosFragment) getSupportFragmentManager().findFragmentByTag("photos");
    }

    private ArrayList<String> readChecklist() {
        try {
            JSONArray items = new JSONArray(InspectionDbHelper.readRaw(this, R.raw.checklist));
            ArrayList<String> out = new ArrayList<String>();
            for (int i = 0; i < items.length(); i++) out.add(items.getString(i));
            return out;
        } catch (JSONException e) {
            throw new IllegalStateException("res/raw/checklist.json", e);
        }
    }
}
