package com.example.inspect;

import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;

/** The panel's tilt, measured with the phone laid on the panel (the Activity reads the accelerometer). */
public class TiltFragment extends Fragment {
    private static final String ARG_EXPECTED = "expected";

    private TiltGaugeView gauge;
    private TextView angleText;
    private TextView verdict;
    private float angle = Float.NaN;
    private boolean noSensor;

    public static TiltFragment newInstance(int expected) {
        TiltFragment f = new TiltFragment();
        Bundle args = new Bundle();
        args.putInt(ARG_EXPECTED, expected);
        f.setArguments(args);
        return f;
    }

    private int expected() {
        return getArguments() != null ? getArguments().getInt(ARG_EXPECTED, 30) : 30;
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle savedInstanceState) {
        View v = inflater.inflate(R.layout.fragment_tilt, container, false);
        gauge = (TiltGaugeView) v.findViewById(R.id.gauge);
        angleText = (TextView) v.findViewById(R.id.angle);
        verdict = (TextView) v.findViewById(R.id.verdict);
        gauge.setExpected(expected());
        ((TextView) v.findViewById(R.id.expected)).setText(getString(R.string.tilt_expected, expected()));
        show();
        return v;
    }

    public void setAngle(float angle) {
        this.angle = angle;
        show();
    }

    public void setNoSensor() {
        noSensor = true;
        show();
    }

    public boolean withinTolerance() {
        return !Float.isNaN(angle) && Math.abs(angle - expected()) <= 3f;
    }

    public float angle() {
        return angle;
    }

    private void show() {
        if (gauge == null) return;
        gauge.setAngle(angle);
        if (noSensor) {
            angleText.setText(R.string.tilt_no_sensor);
            verdict.setText("");
            return;
        }
        if (Float.isNaN(angle)) {
            angleText.setText(R.string.tilt_hint);
            verdict.setText("");
            return;
        }
        angleText.setText(getString(R.string.tilt_value, angle));
        boolean ok = withinTolerance();
        verdict.setText(ok ? R.string.tilt_ok : R.string.tilt_off);
        verdict.setTextColor(ContextCompat.getColor(requireContext(), ok ? R.color.primary : R.color.warn));
    }
}
