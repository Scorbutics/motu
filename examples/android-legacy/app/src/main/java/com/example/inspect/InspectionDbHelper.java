package com.example.inspect;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;

/** The phone's copy of today's round, and the reports waiting to be sent. */
public class InspectionDbHelper extends SQLiteOpenHelper {
    private static final String DB_NAME = "inspect.db";
    private static final int DB_VERSION = 3;

    private static InspectionDbHelper instance;

    public static synchronized InspectionDbHelper get(Context context) {
        if (instance == null) instance = new InspectionDbHelper(context.getApplicationContext());
        return instance;
    }

    private final Context context;

    private InspectionDbHelper(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
        this.context = context;
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE sites (_id INTEGER PRIMARY KEY, reference TEXT, name TEXT, address TEXT,"
                + " latitude REAL, longitude REAL, expected_tilt INTEGER, last_inspected TEXT)");
        db.execSQL("CREATE TABLE reports (_id INTEGER PRIMARY KEY AUTOINCREMENT, site_id INTEGER, created TEXT,"
                + " checked INTEGER, total INTEGER, notes TEXT, tilt REAL, photos INTEGER,"
                + " latitude REAL, longitude REAL, sent INTEGER DEFAULT 0)");
        // Today's round, as the office sent it this morning (res/raw/todays_round.json, one row per site).
        try {
            JSONArray round = new JSONArray(readRaw(context, R.raw.todays_round));
            for (int i = 0; i < round.length(); i++) {
                JSONObject site = round.getJSONObject(i);
                ContentValues v = new ContentValues();
                for (Iterator<String> keys = site.keys(); keys.hasNext(); ) {
                    String key = keys.next();
                    Object value = site.get(key);
                    if (value == JSONObject.NULL) v.putNull(key);
                    else if (value instanceof Integer) v.put(key, (Integer) value);
                    else if (value instanceof Number) v.put(key, ((Number) value).doubleValue());
                    else v.put(key, value.toString());
                }
                db.insert("sites", null, v);
            }
        } catch (JSONException e) {
            throw new IllegalStateException("res/raw/todays_round.json", e);
        }
    }

    /** A raw resource as text (UTF-8). */
    static String readRaw(Context context, int id) {
        InputStream in = context.getResources().openRawResource(id);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } finally {
            try { in.close(); } catch (IOException ignored) { }
        }
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        db.execSQL("DROP TABLE IF EXISTS reports");
        db.execSQL("DROP TABLE IF EXISTS sites");
        onCreate(db);
    }

    public List<Site> sites() {
        List<Site> out = new ArrayList<Site>();
        Cursor c = getReadableDatabase().rawQuery("SELECT s.*,"
                + " (SELECT MIN(r.sent) FROM reports r WHERE r.site_id = s._id AND r.created = ?) AS today_sent"
                + " FROM sites s ORDER BY s._id", new String[] { today() });
        try {
            while (c.moveToNext()) out.add(fromCursor(c));
        } finally {
            c.close();
        }
        return out;
    }

    public Site site(long id) {
        Cursor c = getReadableDatabase().rawQuery("SELECT s.*,"
                + " (SELECT MIN(r.sent) FROM reports r WHERE r.site_id = s._id AND r.created = ?) AS today_sent"
                + " FROM sites s WHERE s._id = ?", new String[] { today(), String.valueOf(id) });
        try {
            return c.moveToFirst() ? fromCursor(c) : null;
        } finally {
            c.close();
        }
    }

    private static Site fromCursor(Cursor c) {
        Site s = new Site();
        s.id = c.getLong(c.getColumnIndexOrThrow("_id"));
        s.reference = c.getString(c.getColumnIndexOrThrow("reference"));
        s.name = c.getString(c.getColumnIndexOrThrow("name"));
        s.address = c.getString(c.getColumnIndexOrThrow("address"));
        s.latitude = c.getDouble(c.getColumnIndexOrThrow("latitude"));
        s.longitude = c.getDouble(c.getColumnIndexOrThrow("longitude"));
        s.expectedTilt = c.getInt(c.getColumnIndexOrThrow("expected_tilt"));
        int last = c.getColumnIndexOrThrow("last_inspected");
        s.lastInspected = c.isNull(last) ? null : c.getString(last);
        int sent = c.getColumnIndexOrThrow("today_sent");
        s.status = c.isNull(sent) ? Site.STATUS_DUE : c.getInt(sent) == 1 ? Site.STATUS_DONE : Site.STATUS_PENDING;
        return s;
    }

    public void saveReport(long siteId, int checked, int total, String notes, float tilt, int photos,
                           double latitude, double longitude) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues v = new ContentValues();
        v.put("site_id", siteId);
        v.put("created", today());
        v.put("checked", checked);
        v.put("total", total);
        v.put("notes", notes);
        v.put("tilt", tilt);
        v.put("photos", photos);
        v.put("latitude", latitude);
        v.put("longitude", longitude);
        db.insert("reports", null, v);
        ContentValues s = new ContentValues();
        s.put("last_inspected", today());
        db.update("sites", s, "_id = ?", new String[] { String.valueOf(siteId) });
    }

    public int pendingReports() {
        Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM reports WHERE sent = 0", null);
        try {
            return c.moveToFirst() ? c.getInt(0) : 0;
        } finally {
            c.close();
        }
    }

    /** The upload itself is the office's server; here the reports are marked as handed over. */
    public int markAllSent() {
        ContentValues v = new ContentValues();
        v.put("sent", 1);
        return getWritableDatabase().update("reports", v, "sent = 0", null);
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }
}
