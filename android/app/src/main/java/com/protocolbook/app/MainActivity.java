package com.protocolbook.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Leaving ARC redraws the home-screen widget from the book the app just saved.
    @Override
    public void onPause() {
        super.onPause();
        ArcWidget.refreshAll(this);
    }
}
