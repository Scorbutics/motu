package com.example.inspect;

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Bundle;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ListView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.Toolbar;

/** Today's round: the sites to visit, what is done, what is waiting to be sent. */
public class SitesActivity extends AppCompatActivity {
    private SiteAdapter adapter;
    private View offlineBanner;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_sites);
        setSupportActionBar((Toolbar) findViewById(R.id.toolbar));
        SystemBarInsets.apply(this);
        setTitle(R.string.sites_title);
        offlineBanner = findViewById(R.id.offline_banner);
        ListView list = (ListView) findViewById(R.id.sites);
        adapter = new SiteAdapter(this);
        list.setAdapter(adapter);
        list.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override
            public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                Intent intent = new Intent(SitesActivity.this, InspectionActivity.class);
                intent.putExtra(InspectionActivity.EXTRA_SITE_ID, id);
                startActivity(intent);
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        adapter.setSites(InspectionDbHelper.get(this).sites());
        offlineBanner.setVisibility(isOnline() ? View.GONE : View.VISIBLE);
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        getMenuInflater().inflate(R.menu.sites, menu);
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == R.id.action_sync) {
            sync();
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    private void sync() {
        InspectionDbHelper db = InspectionDbHelper.get(this);
        int pending = db.pendingReports();
        if (!isOnline()) {
            offlineBanner.setVisibility(View.VISIBLE);
            Toast.makeText(this, getString(R.string.sync_offline, pending), Toast.LENGTH_LONG).show();
            return;
        }
        offlineBanner.setVisibility(View.GONE);
        if (pending == 0) {
            Toast.makeText(this, R.string.sync_nothing, Toast.LENGTH_SHORT).show();
            return;
        }
        int sent = db.markAllSent();
        Toast.makeText(this, getString(R.string.synced, sent), Toast.LENGTH_SHORT).show();
        adapter.setSites(db.sites());
    }

    @SuppressWarnings("deprecation")
    private boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkInfo info = cm == null ? null : cm.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }
}
