package com.example.inspect;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.View;

/** A half-dial: the measured tilt as a needle, the tolerance as a green band. Drawn by hand, as in 2014. */
public class TiltGaugeView extends View {
    private final Paint dial = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint band = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint needle = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF oval = new RectF();
    private float angle = Float.NaN;
    private int expected = 30;

    public TiltGaugeView(Context context) {
        this(context, null);
    }

    public TiltGaugeView(Context context, AttributeSet attrs) {
        super(context, attrs);
        float d = getResources().getDisplayMetrics().density;
        dial.setStyle(Paint.Style.STROKE);
        dial.setStrokeWidth(6 * d);
        dial.setColor(0xFFE0E0E0);
        band.setStyle(Paint.Style.STROKE);
        band.setStrokeWidth(6 * d);
        band.setColor(0xFF66BB6A);
        needle.setStrokeWidth(3 * d);
        needle.setStrokeCap(Paint.Cap.ROUND);
        needle.setColor(0xFF212121);
    }

    /** The measured tilt in degrees (0 = flat, 90 = upright), or NaN when nothing is measured. */
    public void setAngle(float angle) {
        this.angle = angle;
        setContentDescription(Float.isNaN(angle) ? null : String.format(java.util.Locale.US, "Tilt gauge, %.1f degrees", angle));
        invalidate();
    }

    public void setExpected(int expected) {
        this.expected = expected;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float pad = dial.getStrokeWidth();
        float w = getWidth() - 2 * pad;
        float r = Math.min(w / 2f, getHeight() - 2 * pad);
        float cx = getWidth() / 2f;
        float cy = pad + r;
        oval.set(cx - r, cy - r, cx + r, cy + r);
        canvas.drawArc(oval, 180, 180, false, dial);
        // 0° on the left, 90° straight up: the dial maps 0..90 onto its left quarter-and-a-bit.
        canvas.drawArc(oval, 180 + (expected - 3) * 2, 12, false, band);
        if (!Float.isNaN(angle)) {
            double a = Math.toRadians(180 + Math.max(0, Math.min(90, angle)) * 2);
            canvas.drawLine(cx, cy, cx + (float) (Math.cos(a) * r * 0.9), cy + (float) (Math.sin(a) * r * 0.9), needle);
        }
    }
}
