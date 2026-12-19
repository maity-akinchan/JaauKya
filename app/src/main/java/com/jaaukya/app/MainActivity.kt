package com.jaaukya.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val shortcut = intent?.getStringExtra(AndroidIntegrations.EXTRA_SHORTCUT)
        val initialHomeTab = when (shortcut) {
            AndroidIntegrations.SHORTCUT_EXPLORE -> 1
            AndroidIntegrations.SHORTCUT_COMMUNITY -> 2
            else -> 0
        }
        val openNewTrip = shortcut == AndroidIntegrations.SHORTCUT_NEW_TRIP
        setContent {
            JaauKya(
                initialHomeTab = initialHomeTab,
                openNewTripOnStart = openNewTrip,
            )
        }
    }
}
