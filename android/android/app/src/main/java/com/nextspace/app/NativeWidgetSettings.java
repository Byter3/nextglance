package com.nextspace.app;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Local setup draft operations. Shared widget projection remains the authority on visibility. */
final class NativeWidgetSettings {
    record Source(String id, String label) {}
    record Palette(boolean dark, int canvas, int surface, int text, int muted, int border,
                   int accent, int onAccent, int error) {}

    static Set<String> ids(JsonArray values) {
        Set<String> result = new LinkedHashSet<>();
        for (JsonElement value : values) {
            if (value.isJsonPrimitive() && value.getAsJsonPrimitive().isString()) result.add(value.getAsString());
        }
        return result;
    }

    static boolean allSources(JsonObject config) {
        return !"selected".equals(NativeWidgetPolicy.text(config, "sourceMode", "all"))
            && NativeWidgetPolicy.array(config, "collectionIds").isEmpty();
    }

    static void setSources(JsonObject draft, boolean all, Set<String> selection) {
        JsonArray values = new JsonArray();
        if (!all) selection.forEach(values::add);
        draft.addProperty("sourceMode", all ? "all" : "selected");
        draft.add("collectionIds", values);
    }

    static List<Source> sources(JsonObject catalog, JsonObject config, String space) {
        Set<String> missing = ids(NativeWidgetPolicy.array(config, "collectionIds"));
        List<Source> choices = new ArrayList<>();
        for (JsonElement value : NativeWidgetPolicy.array(catalog, "sources")) {
            if (!value.isJsonObject()) continue;
            JsonObject source = value.getAsJsonObject();
            if (!"all".equals(space) && !ids(NativeWidgetPolicy.array(source, "scopeIds")).contains(space)) continue;
            String kind = switch (NativeWidgetPolicy.text(source, "kind", "")) {
                case "event" -> "Calendar";
                case "task" -> "Task list";
                case "card" -> "Deck board";
                case "note" -> "Notes folder";
                default -> "";
            };
            String id = NativeWidgetPolicy.text(source, "id", "");
            if (id.isEmpty() || kind.isEmpty()) continue;
            choices.add(new Source(id, kind + " · " + NativeWidgetPolicy.text(source, "title", kind)));
            missing.remove(id);
        }
        for (String id : missing) choices.add(new Source(id, "Unavailable source"));
        return choices;
    }

    static List<Source> notes(JsonObject catalog, JsonObject config, String space, String pinned) {
        List<Source> choices = new ArrayList<>();
        choices.add(new Source("", "Notes collection"));
        Set<String> collections = ids(NativeWidgetPolicy.array(config, "collectionIds"));
        boolean all = allSources(config), found = pinned.isEmpty();
        for (JsonElement value : NativeWidgetPolicy.array(catalog, "notes")) {
            if (!value.isJsonObject()) continue;
            JsonObject note = value.getAsJsonObject();
            String id = NativeWidgetPolicy.text(note, "id", "");
            if (id.isEmpty() || !ids(NativeWidgetPolicy.array(note, "scopeIds")).contains(space)
                    || !all && !collections.contains(NativeWidgetPolicy.text(note, "collectionId", ""))) continue;
            choices.add(new Source(id, NativeWidgetPolicy.text(note, "title", "Untitled note")));
            if (id.equals(pinned)) found = true;
        }
        if (!found) choices.add(new Source(pinned, "Unavailable note"));
        return choices;
    }

    static List<String> tagNames(JsonObject catalog, JsonArray selected, boolean notes) {
        Set<String> names = new LinkedHashSet<>(ids(selected));
        for (var entry : NativeWidgetPolicy.array(catalog, notes ? "noteTags" : "tags")) {
            if (entry.isJsonObject()) names.add(NativeWidgetPolicy.text(entry.getAsJsonObject(), "title", ""));
        }
        names.remove("");
        return List.copyOf(names);
    }

    static JsonArray chosenTags(List<String> checked, String typed) {
        var result = new JsonArray();
        var seen = new java.util.HashSet<String>();
        var candidates = new ArrayList<>(checked);
        candidates.add(typed);
        for (String value : candidates) {
            String name = value.strip();
            if (!name.isEmpty() && name.length() <= 500 && name.codePoints().noneMatch(Character::isISOControl)
                    && seen.add(name.toLowerCase(java.util.Locale.ROOT))) result.add(name);
        }
        return result;
    }

    static List<String> savedGroupNames(JsonObject config, JsonObject catalog) {
        Set<String> selected = ids(NativeWidgetPolicy.array(config, "projectIds"));
        List<String> names = new ArrayList<>();
        for (JsonElement value : NativeWidgetPolicy.array(catalog, "projects")) {
            if (value.isJsonObject() && selected.remove(NativeWidgetPolicy.text(value.getAsJsonObject(), "id", ""))) {
                names.add(NativeWidgetPolicy.text(value.getAsJsonObject(), "title", "Unavailable group"));
            }
        }
        for (String ignored : selected) names.add("Unavailable group");
        return names;
    }

    static Palette palette(JsonObject catalog, boolean systemDark) {
        JsonObject appearance = NativeWidgetPolicy.object(catalog, "appearance");
        boolean dark = switch (NativeWidgetPolicy.text(appearance, "mode", "system")) {
            case "dark" -> true;
            case "light" -> false;
            default -> systemDark;
        };
        JsonObject colors = NativeWidgetPolicy.object(appearance, dark ? "darkPalette" : "light");
        int surface = rgb(colors, "surfaceColor", dark ? 0xff171717 : 0xffffffff);
        int text = readable(rgb(colors, "textColor", dark ? 0xffebebeb : 0xff222222), surface);
        int muted = readable(rgb(colors, "mutedColor", dark ? 0xff999999 : 0xff6b6b6b), surface);
        int accent = rgb(colors, "primaryColor", rgb(appearance, "color", dark ? 0xff41b5f4 : 0xff0076b5));
        int onAccent = readable(rgb(colors, "primaryTextColor", dark ? 0xff101820 : 0xffffffff), accent);
        return new Palette(dark, surface, surface, text, muted,
            rgb(colors, "borderColor", dark ? 0xff292929 : 0xffededed),
            accent, onAccent, readable(dark ? 0xfff68a86 : 0xffa32824, surface));
    }

    static int readable(int text, int surface) {
        double a = luminance(text), b = luminance(surface);
        if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5) return text;
        return (b + .05) / .05 >= 1.05 / (b + .05) ? 0xff000000 : 0xffffffff;
    }

    private static int rgb(JsonObject values, String key, int fallback) {
        String color = NativeWidgetPolicy.text(values, key, "");
        return color.matches("#[0-9a-fA-F]{6}") ? 0xff000000 | Integer.parseInt(color.substring(1), 16) : fallback;
    }

    private static double luminance(int color) {
        return .2126 * linear(color >> 16) + .7152 * linear(color >> 8) + .0722 * linear(color);
    }

    private static double linear(int channel) {
        double normalized = (channel & 255) / 255.0;
        return normalized <= .04045 ? normalized / 12.92 : Math.pow((normalized + .055) / 1.055, 2.4);
    }
}
