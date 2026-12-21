package com.jaaukya.app

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.jaaukya.app.network.AwsGatewayClient

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val shortcut = intent?.getStringExtra(AndroidIntegrations.EXTRA_SHORTCUT)
        val initialHomeTab = if (intent?.getBooleanExtra("updates",false)==true) 4 else when (shortcut) {
            AndroidIntegrations.SHORTCUT_EXPLORE -> 1
            AndroidIntegrations.SHORTCUT_COMMUNITY -> 2
            else -> 0
        }
        val openNewTrip = shortcut == AndroidIntegrations.SHORTCUT_NEW_TRIP
        val injectedGateway = testGatewayFactory?.invoke(this)
        setContent {
            JaauKya(
                initialHomeTab = initialHomeTab,
                openNewTripOnStart = openNewTrip,
                gatewayOverride = injectedGateway,
            )
        }
    }

    companion object {
        @Volatile
        internal var testGatewayFactory: ((Context) -> AwsGatewayClient)? = null
    }
}
