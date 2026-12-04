package com.protocolbook.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import java.util.List;

/** The home-screen widget: today's protocols, tap one to tick it, tap the title to open ARC. */
public class ArcWidget extends AppWidgetProvider {
    static final String TOGGLE = "com.protocolbook.app.WIDGET_TOGGLE";
    static final String EXTRA_PID = "pid";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, views(ctx, id));
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        if (TOGGLE.equals(intent.getAction())) {
            int pid = intent.getIntExtra(EXTRA_PID, -1);
            if (pid > 0) WidgetData.toggle(ctx, pid);
            refreshAll(ctx);
        }
    }

    /** Redraws every ARC widget, e.g. after a tick or when the app goes to the background. */
    static void refreshAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, ArcWidget.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) mgr.updateAppWidget(id, views(ctx, id));
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }

    private static RemoteViews views(Context ctx, int widgetId) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_arc);

        Intent list = new Intent(ctx, ArcWidgetService.class);
        list.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        list.setData(Uri.parse(list.toUri(Intent.URI_INTENT_SCHEME)));      // one adapter per widget
        v.setRemoteAdapter(R.id.widget_list, list);
        v.setEmptyView(R.id.widget_list, R.id.widget_empty);

        List<WidgetData.Item> items = WidgetData.todayItems(ctx);
        int done = 0;
        for (WidgetData.Item it : items) if (it.done) done++;
        v.setTextViewText(R.id.widget_count, items.isEmpty() ? "" : done + "/" + items.size());

        PendingIntent open = PendingIntent.getActivity(ctx, 0, new Intent(ctx, MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.widget_head, open);
        v.setOnClickPendingIntent(R.id.widget_empty, open);

        // Rows fill in their protocol id, so this template must be mutable.
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        Intent toggle = new Intent(ctx, ArcWidget.class).setAction(TOGGLE);
        v.setPendingIntentTemplate(R.id.widget_list, PendingIntent.getBroadcast(ctx, 1, toggle, flags));
        return v;
    }
}
