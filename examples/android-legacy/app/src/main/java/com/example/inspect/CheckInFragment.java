package com.example.inspect;

import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;

import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;

/** The check-in: proof the inspection happened on site. The Activity owns the location; this shows it. */
public class CheckInFragment extends Fragment {
    public interface OnCheckInListener {
        void onCheckIn();
    }

    private OnCheckInListener listener;
    private TextView status;
    private Button button;
    private CharSequence pendingStatus;
    private boolean pendingWarning;

    public void setOnCheckInListener(OnCheckInListener listener) {
        this.listener = listener;
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle savedInstanceState) {
        View v = inflater.inflate(R.layout.fragment_check_in, container, false);
        status = (TextView) v.findViewById(R.id.check_in_status);
        button = (Button) v.findViewById(R.id.check_in);
        button.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                if (listener != null) listener.onCheckIn();
            }
        });
        if (pendingStatus != null) setStatus(pendingStatus, pendingWarning);
        return v;
    }

    /** What the check-in says now: waiting, where it happened, or why it could not. */
    public void setStatus(CharSequence text, boolean warning) {
        pendingStatus = text;
        pendingWarning = warning;
        if (status == null) return;
        status.setText(text);
        status.setTextColor(ContextCompat.getColor(requireContext(), warning ? R.color.warn : R.color.muted));
    }

    public void setCheckedIn(boolean checkedIn) {
        if (button != null) button.setEnabled(!checkedIn);
    }
}
