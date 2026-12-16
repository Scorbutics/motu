package com.example.inspect;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.fragment.app.Fragment;

import java.io.InputStream;
import java.util.ArrayList;

/** The photos taken for the report, as thumbnails. Taking one is the Activity's (the camera app). */
public class PhotosFragment extends Fragment {
    public interface OnTakePhotoListener {
        void onTakePhoto();
    }

    private static final String STATE_PHOTOS = "photos";

    private OnTakePhotoListener listener;
    private final ArrayList<Uri> photos = new ArrayList<Uri>();
    private LinearLayout thumbs;
    private TextView count;

    public void setOnTakePhotoListener(OnTakePhotoListener listener) {
        this.listener = listener;
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle savedInstanceState) {
        View v = inflater.inflate(R.layout.fragment_photos, container, false);
        thumbs = (LinearLayout) v.findViewById(R.id.thumbs);
        count = (TextView) v.findViewById(R.id.count);
        v.findViewById(R.id.take_photo).setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                if (listener != null) listener.onTakePhoto();
            }
        });
        if (savedInstanceState != null) {
            ArrayList<Uri> saved = savedInstanceState.getParcelableArrayList(STATE_PHOTOS);
            if (saved != null) photos.addAll(saved);
        }
        for (Uri uri : photos) addThumb(uri);
        showCount();
        return v;
    }

    @Override
    public void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putParcelableArrayList(STATE_PHOTOS, photos);
    }

    public void addPhoto(Uri uri) {
        photos.add(uri);
        if (thumbs != null) {
            addThumb(uri);
            showCount();
        }
    }

    public ArrayList<Uri> photos() {
        return photos;
    }

    private void addThumb(Uri uri) {
        ImageView image = new ImageView(getContext());
        int size = (int) (72 * getResources().getDisplayMetrics().density);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(size, size);
        lp.setMargins(0, 0, size / 9, 0);
        image.setLayoutParams(lp);
        image.setScaleType(ImageView.ScaleType.CENTER_CROP);
        image.setContentDescription("Photo " + (thumbs.getChildCount() + 1));
        Bitmap bitmap = decode(uri, size);
        if (bitmap != null) image.setImageBitmap(bitmap);
        else image.setBackgroundColor(0xFFE0E0E0);
        thumbs.addView(image);
    }

    private Bitmap decode(Uri uri, int size) {
        try {
            InputStream in = requireContext().getContentResolver().openInputStream(uri);
            if (in == null) return null;
            try {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inSampleSize = 4;
                return BitmapFactory.decodeStream(in, null, o);
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private void showCount() {
        count.setText(photos.isEmpty() ? getString(R.string.no_photos) : getString(R.string.photo_count, photos.size()));
    }
}
