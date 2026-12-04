package com.protocolbook.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.util.ArrayList;
import java.util.List;

/** Supplies the widget's rows: one per active protocol, ticked when done today. */
public class ArcWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Rows(getApplicationContext());
    }

    static final class Rows implements RemoteViewsFactory {
        private final Context ctx;
        private List<WidgetData.Item> items = new ArrayList<>();

        Rows(Context ctx) { this.ctx = ctx; }

        @Override public void onCreate() {}
        @Override public void onDataSetChanged() { items = WidgetData.todayItems(ctx); }
        @Override public void onDestroy() { items.clear(); }
        @Override public int getCount() { return items.size(); }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position < items.size() ? items.get(position).id : position; }
        @Override public boolean hasStableIds() { return true; }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position >= items.size()) return null;
            WidgetData.Item it = items.get(position);
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_item);
            v.setTextViewText(R.id.item_name, it.name);
            v.setTextViewText(R.id.item_time, it.times.isEmpty() ? it.id + "" : it.id + "  ·  " + it.times);
            v.setTextColor(R.id.item_name, it.done ? 0xFF7FA3BD : 0xFFD8F3FF);
            v.setImageViewResource(R.id.item_tick, it.done ? R.drawable.widget_tick_on : R.drawable.widget_tick_off);
            v.setInt(R.id.widget_item, "setBackgroundResource", it.done ? R.drawable.widget_row_done : R.drawable.widget_row);
            v.setContentDescription(R.id.widget_item, it.name + (it.done ? ", done today. Tap to undo." : ", not done. Tap to mark done."));
            v.setOnClickFillInIntent(R.id.widget_item, new Intent().putExtra(ArcWidget.EXTRA_PID, it.id));
            return v;
        }
    }
}
