package com.example.inspect;

import android.content.Context;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.TextView;

import androidx.core.content.ContextCompat;

import java.util.ArrayList;
import java.util.List;

public class SiteAdapter extends BaseAdapter {
    private final LayoutInflater inflater;
    private final Context context;
    private List<Site> sites = new ArrayList<Site>();

    public SiteAdapter(Context context) {
        this.context = context;
        this.inflater = LayoutInflater.from(context);
    }

    public void setSites(List<Site> sites) {
        this.sites = sites;
        notifyDataSetChanged();
    }

    @Override
    public int getCount() {
        return sites.size();
    }

    @Override
    public Site getItem(int position) {
        return sites.get(position);
    }

    @Override
    public long getItemId(int position) {
        return sites.get(position).id;
    }

    static class ViewHolder {
        TextView name;
        TextView address;
        TextView last;
        TextView status;
    }

    @Override
    public View getView(int position, View convertView, ViewGroup parent) {
        ViewHolder holder;
        if (convertView == null) {
            convertView = inflater.inflate(R.layout.item_site, parent, false);
            holder = new ViewHolder();
            holder.name = (TextView) convertView.findViewById(R.id.name);
            holder.address = (TextView) convertView.findViewById(R.id.address);
            holder.last = (TextView) convertView.findViewById(R.id.last);
            holder.status = (TextView) convertView.findViewById(R.id.status);
            convertView.setTag(holder);
        } else {
            holder = (ViewHolder) convertView.getTag();
        }
        Site site = getItem(position);
        holder.name.setText(site.name);
        holder.address.setText(site.address);
        holder.last.setText(site.lastInspected == null
                ? context.getString(R.string.never_inspected)
                : context.getString(R.string.last_inspected, site.lastInspected));
        switch (site.status) {
            case Site.STATUS_DONE:
                holder.status.setText(R.string.status_done);
                holder.status.setTextColor(ContextCompat.getColor(context, R.color.primary));
                break;
            case Site.STATUS_PENDING:
                holder.status.setText(R.string.status_pending);
                holder.status.setTextColor(ContextCompat.getColor(context, R.color.accent));
                break;
            default:
                holder.status.setText(R.string.status_due);
                holder.status.setTextColor(ContextCompat.getColor(context, R.color.warn));
        }
        return convertView;
    }
}
