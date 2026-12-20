package com.jaaukya.app

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.network.LocationSearchPlace
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch
import kotlin.math.*

internal data class TripWaypoint(
    val id: String,
    val label: String,
    val kind: String,
    val coords: GeoCoords,
    val mapUrl: String,
)

private fun haversineMeters(a: GeoCoords, b: GeoCoords): Double {
    val r = 6_371_000.0
    val dLat = Math.toRadians(b.lat - a.lat)
    val dLng = Math.toRadians(b.lng - a.lng)
    val h = sin(dLat / 2).pow(2) +
        cos(Math.toRadians(a.lat)) * cos(Math.toRadians(b.lat)) * sin(dLng / 2).pow(2)
    return 2 * r * asin(min(1.0, sqrt(h)))
}

private fun formatEta(km: Double): String {
    val mins = max(1, ((km / 36.0) * 60.0).roundToInt())
    return if (mins < 60) "~$mins min" else "~${mins / 60}h ${mins % 60}m"
}

private fun googleMapsUrl(coords: GeoCoords, label: String? = null): String {
    val pt = "${coords.lat},${coords.lng}"
    return if (!label.isNullOrBlank()) {
        "https://maps.google.com/?q=${Uri.encode("${label.trim()}@$pt")}"
    } else {
        "https://maps.google.com/?q=$pt"
    }
}

/**
 * First-page Trip Map & Safety Check-in card:
 * - Shows saved origin, destination, stays, and itinerary checkpoints with coordinates
 * - Lets travelers search & pin places via AWS Location Service (saving lat/lng automatically)
 * - Opt-in live location check-in, distance & ETA to next checkpoint, and arrival updates
 */
@Composable
internal fun TripMapCard(
    trip: Trip,
    aws: AwsGatewayClient,
    onUpdateTrip: (Trip) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val waypoints = remember(trip) {
        buildList {
            trip.originCoords?.let {
                add(TripWaypoint("origin", trip.origin.ifBlank { "Start" }, "origin", it, googleMapsUrl(it, trip.origin)))
            }
            trip.destinationCoords?.let {
                add(TripWaypoint("dest", trip.destination.ifBlank { trip.title }, "destination", it, googleMapsUrl(it, trip.destination)))
            }
            trip.plan.places.forEach { p ->
                if (p.latitude != null && p.longitude != null) {
                    val c = GeoCoords(p.latitude, p.longitude)
                    add(TripWaypoint(p.id, p.name, "stay", c, p.mapUrl.ifBlank { googleMapsUrl(c, p.name) }))
                }
            }
            trip.plan.itinerary.forEach { s ->
                if (s.latitude != null && s.longitude != null) {
                    val c = GeoCoords(s.latitude, s.longitude)
                    add(TripWaypoint("stop-${s.day}-${s.time}-${s.title}", s.title, "stop", c, s.mapUrl ?: googleMapsUrl(c, s.title)))
                }
            }
        }
    }

    var selectedWpId by remember(trip.id) { mutableStateOf("") }
    var showSearch by remember(trip.id) { mutableStateOf(false) }
    var query by remember(trip.id) { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var results by remember { mutableStateOf<List<LocationSearchPlace>>(emptyList()) }
    var statusMsg by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var autoCheckIn by remember(trip.id) { mutableStateOf(false) }
    var currentCoords by remember { mutableStateOf<GeoCoords?>(null) }
    var etaLine by remember { mutableStateOf("") }

    val activeWp = waypoints.find { it.id == selectedWpId } ?: waypoints.firstOrNull()

    fun fetchCurrentLocationAndUpdateEta() {
        val manager = context.getSystemService(LocationManager::class.java) ?: return
        val hasFine = ContextCompat.checkSelfPermission(context, ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(context, ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!hasFine && !hasCoarse) return
        val provider = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && manager.isProviderEnabled(LocationManager.FUSED_PROVIDER) -> LocationManager.FUSED_PROVIDER
            manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            hasFine && manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            else -> {
                statusMsg = "Turn on location to calculate live distance & ETA."
                return
            }
        }
        statusMsg = "Finding your current location…"
        runCatching {
            LocationManagerCompat.getCurrentLocation(
                manager,
                provider,
                CancellationSignal(),
                ContextCompat.getMainExecutor(context),
            ) { loc: Location? ->
                if (loc == null) {
                    statusMsg = "No recent GPS fix yet. Try again outside or type a note."
                    return@getCurrentLocation
                }
                val here = GeoCoords(loc.latitude, loc.longitude)
                currentCoords = here
                val nearest = waypoints.minByOrNull { haversineMeters(here, it.coords) }
                if (nearest != null) {
                    val straightMeters = haversineMeters(here, nearest.coords)
                    val roadKm = ((straightMeters / 1000.0) * 1.32 * 10).roundToInt() / 10.0
                    etaLine = "Next: ${nearest.label} · ${roadKm} km · ${formatEta(roadKm)}"
                    statusMsg = ""
                    scope.launch {
                        aws.estimateRoute(here, nearest.coords).onSuccess { est ->
                            etaLine = "Next: ${nearest.label} · ${est.distanceKm} km · ${est.etaLabel}"
                        }
                        if (autoCheckIn && straightMeters <= 250.0) {
                            aws.postRichQuickUpdate(
                                tripId = trip.id,
                                message = "Reached ${nearest.label}",
                                kind = "arrived",
                                coords = here,
                                accuracyMeters = if (loc.hasAccuracy()) loc.accuracy.toDouble() else null,
                                checkpointName = nearest.label,
                                autoDetected = true,
                            ).onSuccess { statusMsg = "Auto check-in sent: Reached ${nearest.label}" }
                        }
                    }
                } else {
                    statusMsg = "Location updated. Pin a stay or stop to see distance & ETA."
                }
            }
        }.onFailure {
            statusMsg = "Location permission required for live distance & ETA."
        }
    }

    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        if (res[ACCESS_FINE_LOCATION] == true || res[ACCESS_COARSE_LOCATION] == true) {
            fetchCurrentLocationAndUpdateEta()
        } else {
            statusMsg = "Location permission declined. Manual check-ins still work."
        }
    }

    fun sendQuickCheckIn(kind: String, message: String, checkpoint: String? = null) {
        if (sending) return
        sending = true
        statusMsg = ""
        scope.launch {
            aws.postRichQuickUpdate(
                tripId = trip.id,
                message = message,
                kind = kind,
                coords = currentCoords,
                checkpointName = checkpoint,
            ).onSuccess {
                statusMsg = "Sent to your dear ones."
            }.onFailure {
                statusMsg = it.message ?: "Couldn’t send update right now."
            }
            sending = false
        }
    }

    Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 24.dp, padding = 14.dp, modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier.size(36.dp).clip(CircleShape).background(JaauKyaColors.PastelSky),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Rounded.Map, null, tint = JaauKyaColors.Charcoal, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("Trip Map & Check-ins", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
                Text(
                    if (waypoints.isEmpty()) "Pin stays & stops for live ETA" else "${waypoints.size} saved place${if (waypoints.size == 1) "" else "s"}",
                    fontSize = 11.sp,
                    color = JaauKyaColors.Muted,
                )
            }
            DarkFilterPill("+ Place", showSearch, { showSearch = !showSearch })
        }

        if (showSearch) {
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Search stay or checkpoint…", fontSize = 12.sp) },
                    singleLine = true,
                    shape = CircleShape,
                    modifier = Modifier.weight(1f),
                )
                CoralPillButton(
                    text = if (searching) "…" else "Find",
                    onClick = {
                        if (query.trim().length < 2 || searching) return@CoralPillButton
                        searching = true
                        statusMsg = ""
                        scope.launch {
                            aws.searchLocationPlaces(query.trim(), trip.regionCode)
                                .onSuccess {
                                    results = it
                                    if (it.isEmpty()) statusMsg = "No places found. Try a broader name."
                                }
                                .onFailure { statusMsg = "Couldn’t search places right now." }
                            searching = false
                        }
                    },
                )
            }
            if (results.isNotEmpty()) {
                Spacer(Modifier.height(6.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    results.forEach { place ->
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = JaauKyaColors.Canvas,
                            modifier = Modifier.fillMaxWidth().clickable {
                                val attachment = PlaceAttachment(
                                    id = "pl-${newId()}",
                                    name = place.name.take(120),
                                    kind = if (place.category == "hotel") "stay" else "activity",
                                    address = place.address.ifBlank { place.city }.take(200),
                                    mapUrl = place.mapUrl,
                                    latitude = place.latitude,
                                    longitude = place.longitude,
                                    notes = place.address.take(200),
                                )
                                val nextPlan = trip.plan.copy(places = trip.plan.places + attachment)
                                val nextTrip = trip.withPlan(nextPlan).copy(
                                    destinationCoords = trip.destinationCoords ?: GeoCoords(place.latitude, place.longitude),
                                )
                                onUpdateTrip(nextTrip)
                                showSearch = false
                                query = ""
                                results = emptyList()
                                statusMsg = "Saved ${place.name} on your trip map."
                            },
                        ) {
                            Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.LocationOn, null, tint = JaauKyaColors.Coral, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(place.name, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(place.address.ifBlank { place.city }, fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Text("Save", fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.CoralDeep)
                            }
                        }
                    }
                }
            }
        }

        if (waypoints.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                waypoints.forEach { wp ->
                    DarkFilterPill(wp.label, activeWp?.id == wp.id, { selectedWpId = wp.id })
                }
            }
            activeWp?.let { wp ->
                Spacer(Modifier.height(8.dp))
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = JaauKyaColors.PastelSky,
                    border = BorderStroke(1.dp, JaauKyaColors.Divider),
                    modifier = Modifier.fillMaxWidth().clickable {
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(wp.mapUrl))) }
                    },
                ) {
                    Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Navigation, null, tint = JaauKyaColors.Charcoal, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(wp.label, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                            Text("Tap to open in maps (${String.format("%.3f", wp.coords.lat)}, ${String.format("%.3f", wp.coords.lng)})", fontSize = 11.sp, color = JaauKyaColors.Muted)
                        }
                    }
                }
            }
        }

        if (etaLine.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Surface(shape = RoundedCornerShape(14.dp), color = JaauKyaColors.PastelMint, modifier = Modifier.fillMaxWidth()) {
                Text(etaLine, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.StatusGreen, modifier = Modifier.padding(10.dp))
            }
        }

        Spacer(Modifier.height(10.dp))
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CoralPillButton(
                text = "Check live ETA",
                leadingIcon = Icons.Rounded.MyLocation,
                onClick = {
                    val hasFine = ContextCompat.checkSelfPermission(context, ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    val hasCoarse = ContextCompat.checkSelfPermission(context, ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    if (hasFine || hasCoarse) fetchCurrentLocationAndUpdateEta()
                    else permLauncher.launch(arrayOf(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION))
                },
            )
            DarkFilterPill("Auto reach", autoCheckIn, { autoCheckIn = !autoCheckIn })
            DarkFilterPill("Departed", false, {
                sendQuickCheckIn("departed", "Departed from ${trip.origin.ifBlank { "start" }}")
            })
            DarkFilterPill("Reached ${activeWp?.label ?: "stop"}", false, {
                val placeLabel = activeWp?.label ?: trip.destination.ifBlank { "stop" }
                sendQuickCheckIn("arrived", "Reached $placeLabel", placeLabel)
            })
            DarkFilterPill("At stay", false, {
                sendQuickCheckIn("hotel_checkin", "Checked in at ${trip.plan.stay.ifBlank { "stay" }}", trip.plan.stay.ifBlank { null })
            })
        }

        if (statusMsg.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(statusMsg, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.CoralDeep)
        }
    }
}
