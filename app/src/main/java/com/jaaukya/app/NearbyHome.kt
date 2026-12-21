package com.jaaukya.app

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.JaauKyaColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal data class HomeOption(val title: String, val point: GeoCoords, val region: String, val trip: Trip? = null)
internal data class HomeLocation(val city: String?, val status: String, val options: List<HomeOption>,
    val distances: Map<GeoCoords, String>, val refresh: () -> Unit)

@Composable
internal fun rememberHomeLocation(aws: AwsGatewayClient?, trips: List<Trip>): HomeLocation {
    val context = LocalContext.current
    fun allowed(permission: String) = ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    var attempt by remember { mutableIntStateOf(if (allowed(ACCESS_COARSE_LOCATION)) 1 else 0) }
    var fix by remember { mutableStateOf<GeoCoords?>(null) }
    var status by remember { mutableStateOf("Find trips near me") }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (it.values.any { granted -> granted }) attempt++ else status = "Location off · Try again"
    }
    LaunchedEffect(attempt) {
        if (attempt == 0) return@LaunchedEffect
        status = "Locating…"
        fix = null
        val signal = CancellationSignal()
        val unavailable = "Location unavailable · Retry"
        try {
            val manager = context.getSystemService(LocationManager::class.java) ?: error("No location service")
            val provider = when {
                Build.VERSION.SDK_INT >= 31 && manager.isProviderEnabled(LocationManager.FUSED_PROVIDER) -> LocationManager.FUSED_PROVIDER
                manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
                allowed(ACCESS_FINE_LOCATION) && manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
                else -> error("No provider")
            }
            LocationManagerCompat.getCurrentLocation(manager, provider, signal, ContextCompat.getMainExecutor(context)) { loc ->
                if (!signal.isCanceled) {
                    fix = loc?.let { GeoCoords(it.latitude, it.longitude) }
                    status = if (fix == null) unavailable else "From your location"
                }
            }
            delay(15000)
            if (fix == null) status = unavailable
        } catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (_: Exception) { status = unavailable }
        finally { signal.cancel() }
    }
    fun distance(point: GeoCoords): Float {
        val here = fix ?: return Float.MAX_VALUE
        val result = FloatArray(1)
        Location.distanceBetween(here.lat, here.lng, point.lat, point.lng, result)
        return result[0] / 1000
    }
    val spots = remember(fix) {
        if (fix == null) emptyList() else SeedRepository.load(context).spots.mapNotNull { spot ->
            spot.coordinates?.let { HomeOption(spot.name, GeoCoords(it.lat, it.lng), spot.regionCode) to spot.city }
        }.sortedBy { distance(it.first.point) }
    }
    val options = remember(fix, trips) {
        if (fix == null) emptyList() else (trips.mapNotNull { trip ->
            trip.destinationCoords?.let { HomeOption(trip.title, it, "", trip) }
        } + spots.map { it.first }).filter { distance(it.point) <= 250 }.sortedBy { distance(it.point) }.take(3)
    }
    val estimates = remember(fix) { mutableStateMapOf<GeoCoords, String>() }
    LaunchedEffect(fix, options) {
        val here = fix ?: return@LaunchedEffect
        options.forEach { option ->
            val point = option.point
            estimates[point] = "%.1f km straight line".format(distance(point))
            launch {
                aws?.estimateRoute(here, point, "car")?.onSuccess { route ->
                    estimates[point] = "${route.distanceKm} km · ${route.etaLabel}" + if (route.basis == "location_route") " drive" else " approx."
                }
            }
        }
    }
    return HomeLocation(spots.firstOrNull()?.takeIf { distance(it.first.point) <= 25 }?.second?.ifBlank { null }
        ?: if (fix != null) "Current location" else null,
        if (fix != null && options.isEmpty()) "No mapped trips within 250 km" else status, options, estimates) {
        if (allowed(ACCESS_COARSE_LOCATION)) attempt++ else ask.launch(arrayOf(ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION))
    }
}

@Composable
internal fun NearbyHomeRow(state: HomeLocation, open: (Trip) -> Unit, region: (String) -> Unit) {
    Column {
        TextButton(onClick = state.refresh) { Text(state.status, color = JaauKyaColors.CoralDeep) }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            state.options.forEach { option ->
                Surface(onClick = { option.trip?.let(open) ?: region(option.region) }, color = JaauKyaColors.PastelSky,
                    shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.widthIn(max = 230.dp).padding(14.dp)) {
                        Text(option.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold)
                        Text(state.distances[option.point].orEmpty(), fontSize = 12.sp)
                    }
                }
            }
        }
    }
}
