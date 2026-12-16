package com.example.inspect;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import android.widget.Toast;

import androidx.fragment.app.Fragment;

/** The site being inspected. A long press on the reference copies it (the office asks for it on the phone). */
public class SiteInfoFragment extends Fragment {
    private static final String ARG_NAME = "name";
    private static final String ARG_ADDRESS = "address";
    private static final String ARG_REFERENCE = "reference";
    private static final String ARG_LAST = "lastInspected";

    public static SiteInfoFragment newInstance(String name, String address, String reference, String lastInspected) {
        SiteInfoFragment f = new SiteInfoFragment();
        Bundle args = new Bundle();
        args.putString(ARG_NAME, name);
        args.putString(ARG_ADDRESS, address);
        args.putString(ARG_REFERENCE, reference);
        args.putString(ARG_LAST, lastInspected);
        f.setArguments(args);
        return f;
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle savedInstanceState) {
        View v = inflater.inflate(R.layout.fragment_site_info, container, false);
        Bundle args = getArguments() != null ? getArguments() : new Bundle();
        ((TextView) v.findViewById(R.id.name)).setText(args.getString(ARG_NAME, ""));
        ((TextView) v.findViewById(R.id.address)).setText(args.getString(ARG_ADDRESS, ""));
        final String reference = args.getString(ARG_REFERENCE, "");
        TextView ref = (TextView) v.findViewById(R.id.reference);
        ref.setText(getString(R.string.site_reference, reference));
        ref.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View view) {
                ClipboardManager cm = (ClipboardManager) requireContext().getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("Site reference", reference));
                Toast.makeText(getContext(), R.string.reference_copied, Toast.LENGTH_SHORT).show();
                return true;
            }
        });
        String last = args.getString(ARG_LAST);
        ((TextView) v.findViewById(R.id.last)).setText(last == null
                ? getString(R.string.never_inspected) : getString(R.string.last_inspected, last));
        return v;
    }
}
