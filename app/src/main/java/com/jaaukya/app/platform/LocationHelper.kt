package com.jaaukya.app.platform

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

internal object LocationHelper {
    fun hasPermission(context: Context, permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    fun hasAnyLocationPermission(context: Context): Boolean =
        hasPermission(context, ACCESS_FINE_LOCATION) || hasPermission(context, ACCESS_COARSE_LOCATION)

    fun bestProvider(context: Context, manager: LocationManager): String? {
        val hasFine = hasPermission(context, ACCESS_FINE_LOCATION)
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                runCatching { manager.isProviderEnabled(LocationManager.FUSED_PROVIDER) }.getOrDefault(false) ->
                LocationManager.FUSED_PROVIDER
            runCatching { manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false) ->
                LocationManager.NETWORK_PROVIDER
            hasFine &&
                runCatching { manager.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false) ->
                LocationManager.GPS_PROVIDER
            else -> null
        }
    }

    /**
     * Requests a single fresh location fix. Returns `false` if location permission
     * is missing or no enabled provider is available.
     */
    fun requestCurrentLocation(
        context: Context,
        signal: CancellationSignal = CancellationSignal(),
        onResult: (Location?) -> Unit,
    ): Boolean {
        val manager = context.getSystemService(LocationManager::class.java) ?: run {
            onResult(null)
            return false
        }
        if (!hasAnyLocationPermission(context)) {
            onResult(null)
            return false
        }
        val provider = bestProvider(context, manager) ?: run {
            onResult(null)
            return false
        }
        return runCatching {
            LocationManagerCompat.getCurrentLocation(
                manager,
                provider,
                signal,
                ContextCompat.getMainExecutor(context),
                onResult,
            )
            true
        }.getOrElse {
            onResult(null)
            false
        }
    }

    fun haversineMeters(a: GeoCoords, b: GeoCoords): Double {
        val r = 6_371_000.0
        val dLat = Math.toRadians(b.lat - a.lat)
        val dLng = Math.toRadians(b.lng - a.lng)
        val h = sin(dLat / 2).pow(2) +
            cos(Math.toRadians(a.lat)) * cos(Math.toRadians(b.lat)) * sin(dLng / 2).pow(2)
        return 2 * r * asin(min(1.0, sqrt(h)))
    }
}
