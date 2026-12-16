package com.example.inspect;

import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.CheckBox;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.fragment.app.Fragment;

import java.util.ArrayList;

/** The checklist the office sets for every rooftop install, and the inspector's notes. */
public class ChecklistFragment extends Fragment {
    public interface OnChecklistChangedListener {
        void onItemChecked(int index, boolean checked);
        void onNotesChanged(String notes);
    }

    private static final String ARG_ITEMS = "items";
    private static final String STATE_CHECKED = "checked";

    private OnChecklistChangedListener listener;
    private boolean[] checked;
    private TextView progress;

    public static ChecklistFragment newInstance(ArrayList<String> items) {
        ChecklistFragment f = new ChecklistFragment();
        Bundle args = new Bundle();
        args.putStringArrayList(ARG_ITEMS, items);
        f.setArguments(args);
        return f;
    }

    public void setOnChecklistChangedListener(OnChecklistChangedListener listener) {
        this.listener = listener;
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle savedInstanceState) {
        View v = inflater.inflate(R.layout.fragment_checklist, container, false);
        ArrayList<String> items = getArguments() != null ? getArguments().getStringArrayList(ARG_ITEMS) : null;
        if (items == null) items = new ArrayList<String>();
        checked = savedInstanceState != null && savedInstanceState.getBooleanArray(STATE_CHECKED) != null
                ? savedInstanceState.getBooleanArray(STATE_CHECKED) : new boolean[items.size()];
        progress = (TextView) v.findViewById(R.id.progress);
        LinearLayout list = (LinearLayout) v.findViewById(R.id.items);
        for (int i = 0; i < items.size(); i++) {
            final int index = i;
            CheckBox box = new CheckBox(getContext());
            box.setText(items.get(i));
            box.setChecked(checked[i]);
            box.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
                @Override
                public void onCheckedChanged(CompoundButton button, boolean isChecked) {
                    checked[index] = isChecked;
                    showProgress();
                    if (listener != null) listener.onItemChecked(index, isChecked);
                }
            });
            list.addView(box);
        }
        EditText notes = (EditText) v.findViewById(R.id.notes);
        notes.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override
            public void afterTextChanged(Editable s) {
                if (listener != null) listener.onNotesChanged(s.toString());
            }
        });
        showProgress();
        return v;
    }

    @Override
    public void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBooleanArray(STATE_CHECKED, checked);
    }

    private void showProgress() {
        int n = 0;
        for (boolean b : checked) if (b) n++;
        progress.setText(getString(R.string.checklist_progress, n, checked.length));
    }
}
