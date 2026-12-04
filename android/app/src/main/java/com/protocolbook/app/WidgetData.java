package com.protocolbook.app;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * What the home-screen widget knows. It reads the copy of the book the app keeps in its
 * Preferences, and never writes the book: a tick goes into a separate "widget ticks" entry
 * that the app applies to the book the next time it opens (see takeWidgetTicks in app.js).
 */
final class WidgetData {
    static final String STORE = "CapacitorStorage";              // the Preferences plugin's file
    static final String BOOK = "protocolBook.v1";                // the app's mirror of the book
    static final String TICKS = "protocolBook.widgetTicks";      // { "2026-12-04": { "270": true } }
    static final String PLAN_DAY = "protocolBook.planDay";       // the day the app last set reminders
    static final String PUBLISHER = "com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher";

    static final class Item {
        final int id;
        final String name;
        final String times;
        final boolean done;

        Item(int id, String name, String times, boolean done) {
            this.id = id;
            this.name = name;
            this.times = times;
            this.done = done;
        }
    }

    private WidgetData() {}

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static SharedPreferences store(Context ctx) {
        return ctx.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private static JSONObject ticks(SharedPreferences sp) {
        try {
            return new JSONObject(sp.getString(TICKS, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** Today's active protocols, by first reminder time, with ticks made on the widget applied. */
    static List<Item> todayItems(Context ctx) {
        SharedPreferences sp = store(ctx);
        String day = today();
        JSONObject overrides = ticks(sp).optJSONObject(day);
        List<Item> out = new ArrayList<>();
        try {
            JSONArray book = new JSONArray(sp.getString(BOOK, "[]"));
            for (int i = 0; i < book.length(); i++) {
                JSONObject p = book.optJSONObject(i);
                if (p == null || !"ACTIVE".equals(p.optString("status"))) continue;
                int id = p.optInt("id");
                boolean done = contains(p.optJSONArray("log"), day);
                String key = String.valueOf(id);
                if (overrides != null && overrides.has(key)) done = overrides.optBoolean(key, done);
                out.add(new Item(id, p.optString("name"), p.optString("remind").replace(" ", " · "), done));
            }
        } catch (JSONException e) {
            // An unreadable copy shows as an empty list; the app holds the real book and rewrites this copy.
        }
        out.sort((a, b) -> {
            String ta = a.times.isEmpty() ? "99" : a.times, tb = b.times.isEmpty() ? "99" : b.times;
            int c = ta.compareTo(tb);
            return c != 0 ? c : Integer.compare(a.id, b.id);
        });
        return out;
    }

    private static boolean contains(JSONArray log, String day) {
        if (log == null) return false;
        for (int i = 0; i < log.length(); i++) if (day.equals(log.optString(i))) return true;
        return false;
    }

    /** Flips protocol `pid` for today. Marking it done also stops today's remaining reminders. */
    static void toggle(Context ctx, int pid) {
        Boolean nowDone = null;
        for (Item it : todayItems(ctx)) if (it.id == pid) nowDone = !it.done;
        if (nowDone == null) return;
        SharedPreferences sp = store(ctx);
        String day = today();
        try {
            JSONObject all = ticks(sp);
            JSONObject forDay = all.optJSONObject(day);
            if (forDay == null) forDay = new JSONObject();
            forDay.put(String.valueOf(pid), nowDone.booleanValue());
            all.put(day, forDay);
            sp.edit().putString(TICKS, all.toString()).commit();
        } catch (JSONException e) {
            return;
        }
        if (nowDone) cancelToday(ctx, sp, pid);
    }

    // The app numbers alerts protocol id * 100 + time slot * 14 + day offset (99 is a Hold),
    // counting days from the day it last set them. Same intent as the plugin, so the same alarm.
    // shortcut: an undo on the widget does not bring today's reminders back; the app does when opened.
    private static void cancelToday(Context ctx, SharedPreferences sp, int pid) {
        int offset = daysBetween(sp.getString(PLAN_DAY, ""), today());
        if (offset < 0 || offset > 13) return;
        AlarmManager alarms = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        NotificationManager shown = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        int flags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        int[] ids = { pid * 100 + offset, pid * 100 + 14 + offset, pid * 100 + 28 + offset, pid * 100 + 99 };
        for (int id : ids) {
            Intent intent = new Intent().setComponent(new ComponentName(ctx, PUBLISHER));
            PendingIntent pi = PendingIntent.getBroadcast(ctx, id, intent, flags);
            if (pi != null) {
                alarms.cancel(pi);
                pi.cancel();
            }
            shown.cancel(id);
        }
    }

    static int daysBetween(String from, String to) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Calendar a = Calendar.getInstance(), b = Calendar.getInstance();
            a.setTime(f.parse(from));
            b.setTime(f.parse(to));
            return (int) Math.round((b.getTimeInMillis() - a.getTimeInMillis()) / 86400000.0);   // rounding absorbs DST hours
        } catch (ParseException | NullPointerException e) {
            return -1;
        }
    }
}
