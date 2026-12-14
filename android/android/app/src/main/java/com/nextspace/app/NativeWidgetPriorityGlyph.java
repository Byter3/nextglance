package com.nextspace.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.util.LruCache;
import android.view.View;
import android.widget.RemoteViews;

/** The enclosing work item owns the priority icon's accessible description and action. */
final class NativeWidgetPriorityGlyph {
    private record Key(NativeWidgetPriority marker, int size, int ink) {}
    private static final LruCache<Key,Bitmap> bitmaps = new LruCache<>(12);

    static void bind(Context context, RemoteViews views, NativeWidgetPriority marker, int ink, boolean dark) {
        views.setViewVisibility(R.id.widget_priority, marker == null ? View.GONE : View.VISIBLE);
        if (marker == null) return;
        if (marker.cell() < 0) ink = NativeWidgetPriority.pennantInk(dark);
        int size = Math.max(12, Math.round(13 * context.getResources().getDisplayMetrics().density));
        Key key = new Key(marker, size, ink);
        Bitmap glyph = bitmaps.get(key);
        if (glyph == null) {
            glyph = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            draw(new Canvas(glyph), marker, 0, 0, size, ink);
            bitmaps.put(key,glyph);
        }
        views.setImageViewBitmap(R.id.widget_priority, glyph);
    }

    static void draw(Canvas canvas, NativeWidgetPriority marker, float x, float y, float side, int ink) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(ink);
        if (marker.cell() < 0) {
            float pole = x + side * .18f;
            float top = y + side * .09f;
            Path flag = new Path();
            flag.moveTo(pole, top);
            flag.lineTo(x + side * .92f, y + side * .32f);
            flag.lineTo(pole, y + side * .58f);
            flag.close();
            canvas.drawPath(flag, paint);
            paint.setStrokeWidth(side * .13f);
            paint.setStrokeCap(Paint.Cap.ROUND);
            canvas.drawLine(pole, top, pole, y + side * .9f, paint);
            return;
        }
        var grid = marker.grid(side);
        float cellSize = grid.center() - grid.edge();
        float radius = grid.edge();
        paint.setColor(marker.fill());
        canvas.drawRoundRect(x+grid.fillX(), y+grid.fillY(), x+grid.fillX()+cellSize, y+grid.fillY()+cellSize,
            .55f*radius, .55f*radius, paint);
        paint.setColor(ink);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(grid.stroke());
        canvas.drawRoundRect(x+grid.edge(), y+grid.edge(), x+grid.end(), y+grid.end(), radius, radius, paint);
        canvas.drawLine(x+grid.center(), y+grid.edge(), x+grid.center(), y+grid.end(), paint);
        canvas.drawLine(x+grid.edge(), y+grid.center(), x+grid.end(), y+grid.center(), paint);
    }
}
