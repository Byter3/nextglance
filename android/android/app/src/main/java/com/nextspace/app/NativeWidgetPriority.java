package com.nextspace.app;

import com.google.gson.JsonObject;
import java.util.regex.Pattern;

/** Presentation metadata supplied by the shared classifier. Old snapshots omit it. */
record NativeWidgetPriority(String label, int cell, int fill) {
    private static final Pattern RGB=Pattern.compile("#[a-fA-F0-9]{6}");
    private static final String HIGH_PRIORITY = "High Priority";

    /** A saved filter may predate the catalog color or outlive the tagged item. */
    static int tagAccent(String title) {
        return HIGH_PRIORITY.equals(title) ? 0xffd74a4a : 0;
    }

    static int pennantInk(boolean dark) {
        return dark ? 0xffff949b : 0xffac3342;
    }

    static float labelInset(NativeWidgetPriority marker, float fontScale) {
        return marker == null ? 0 : 13 * fontScale;
    }

    // Both chart and row glyphs use the same 16-unit square as the app.
    record Grid(float edge, float center, float end, float stroke, float fillX, float fillY) {}
    Grid grid(float side) {
        float unit = side / 16f;
        return new Grid(unit, 8 * unit, 15 * unit, .75f * unit,
            (cell % 2 == 0 ? 1 : 8) * unit, (cell < 2 ? 1 : 8) * unit);
    }

    static NativeWidgetPriority from(JsonObject row) {
        if (!row.has("priorityMarker")) return null;
        JsonObject marker = NativeWidgetPolicy.object(row, "priorityMarker");
        String label = NativeWidgetPolicy.text(marker, "label", "");
        if (!marker.has("cell")) return label.equals(HIGH_PRIORITY) ? new NativeWidgetPriority(label,-1,0) : null;
        int cell = NativeWidgetPolicy.number(marker, "cell", -1);
        String color = NativeWidgetPolicy.text(marker, "color", "");
        if (cell < 0 || cell > 3 || label.isBlank() || !RGB.matcher(color).matches()) return null;
        return new NativeWidgetPriority(label, cell, 0xff000000 | Integer.parseInt(color.substring(1),16));
    }
}
