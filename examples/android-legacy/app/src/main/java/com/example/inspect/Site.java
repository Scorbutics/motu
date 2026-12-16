package com.example.inspect;

/** One rooftop installation to inspect. */
public class Site {
    public long id;
    public String reference;
    public String name;
    public String address;
    public double latitude;
    public double longitude;
    /** The tilt the panels were installed at, in degrees. */
    public int expectedTilt;
    /** yyyy-MM-dd, or null when it was never inspected. */
    public String lastInspected;
    /** One of {@link #STATUS_DUE}, {@link #STATUS_DONE}, {@link #STATUS_PENDING}. */
    public int status;

    public static final int STATUS_DUE = 0;
    public static final int STATUS_DONE = 1;
    public static final int STATUS_PENDING = 2;
}
