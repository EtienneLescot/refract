package org.refract.sample;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowInsetsController;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private static int background(int degrees) {
        if (degrees < 10) return Color.rgb(201, 227, 255);
        if (degrees < 22) return Color.rgb(196, 240, 222);
        return Color.rgb(255, 214, 184);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String city = getIntent().getStringExtra("city");
        int degrees = getIntent().getIntExtra("degrees", 18);
        int color = background(degrees);

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setBackgroundColor(color);
        panel.setPadding(dp(24), 0, dp(24), 0);
        label(panel, "Refract · test fixture", 17, 500, 0);
        label(panel, city == null ? "Paris" : city, 44, 600, 28);
        label(panel, degrees + "°C", 108, 700, 6);
        setContentView(panel);

        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars != null) bars.setSystemBarsAppearance(lightBars, lightBars);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void label(LinearLayout panel, String text, int size, int weight, int margin) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setGravity(Gravity.CENTER);
        view.setTextColor(Color.rgb(15, 38, 59));
        view.setTypeface(Typeface.create(Typeface.DEFAULT, weight, false));
        view.setMaxLines(1);
        view.setIncludeFontPadding(false);
        view.setAutoSizeTextTypeUniformWithConfiguration(14, size, 1, TypedValue.COMPLEX_UNIT_SP);
        LinearLayout.LayoutParams row = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(Math.round(size * 1.35f)));
        row.topMargin = dp(margin);
        panel.addView(view, row);
    }
}
