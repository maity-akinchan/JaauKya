package com.jaaukya.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.coroutines.resume
import kotlin.math.roundToInt

@Serializable
data class SafetyPosition(val latitude: Double, val longitude: Double, val accuracyMeters: Double? = null)

@Serializable
data class SafetySharing(
    val enabled: Boolean = false,
    val shareWithMembers: Boolean = false,
    val guardianSubs: List<String> = emptyList(),
    val expiresAt: String? = null,
)

@Serializable
data class SafetySharingRequest(
    val enabled: Boolean,
    val shareWithMembers: Boolean = false,
    val guardianSubs: List<String> = emptyList(),
    val durationMinutes: Int = 60,
)

@Serializable
data class SafetySharingEnvelope(val sharing: SafetySharing)

@Serializable
data class SharedPosition(
    val userSub: String,
    val displayName: String,
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Double? = null,
    val observedAt: String,
    val expiresAt: String,
) {
    val position get() = SafetyPosition(latitude, longitude, accuracyMeters)
}

@Serializable
data class SharedPositionEnvelope(val location: SharedPosition)

@Serializable
data class TripCheckIn(
    val id: String,
    val userSub: String,
    val displayName: String,
    val kind: String,
    val message: String,
    val waypointTitle: String? = null,
    val createdAt: String,
)

@Serializable
data class CheckInRequest(val kind: String, val message: String, val waypointTitle: String? = null, val guardianSubs: List<String> = emptyList())

@Serializable
data class CheckInEnvelope(val checkIn: TripCheckIn)

@Serializable
data class SafetyGuardian(val userSub: String, val displayName: String)

@Serializable
data class TripSafetyState(
    val locations: List<SharedPosition> = emptyList(),
    val sharing: SafetySharing = SafetySharing(),
    val checkIns: List<TripCheckIn> = emptyList(),
    val isMember: Boolean = false,
    val isOwner: Boolean = false,
    val availableGuardians: List<SafetyGuardian> = emptyList(),
)

@Serializable
data class SafetyRouteRequest(val origin: SafetyPosition, val destination: SafetyPosition)

@Serializable
data class TripRoute(val distanceMeters: Double, val durationSeconds: Double? = null, val source: String)

@Serializable
data class SafetyMapRequest(val points: List<SafetyPosition>)

@Serializable
data class TripMapImage(val imageBase64: String, val contentType: String)

internal data class SafetyWaypoint(val title: String, val detail: String, val point: SafetyPosition)

private fun position(latitude: Double?, longitude: Double?): SafetyPosition? =
    if (latitude != null && longitude != null && latitude.isFinite() && longitude.isFinite() &&
        latitude in -90.0..90.0 && longitude in -180.0..180.0) SafetyPosition(latitude, longitude) else null

internal fun safetyWaypoints(plan: Plan): List<SafetyWaypoint> = buildList {
    plan.itinerary.sortedWith(compareBy<Stop> { it.day }.thenBy { it.time.padStart(5, '0') }).forEach { stop ->
        position(stop.latitude, stop.longitude)?.let {
            add(SafetyWaypoint(stop.title, "Day ${stop.day} · ${stop.time}", it))
        }
    }
    plan.places.filter { it.category != "backup_stay" && it.category != "backup_route" && !it.isBackup }.forEach { place ->
        position(place.latitude, place.longitude)?.let {
            if (none { existing -> existing.point == it && existing.title == place.name })
                add(SafetyWaypoint(place.name, if (place.category == "stay") "Stay" else place.category.replace('_', ' '), it))
        }
    }
}

private fun isUnexpired(time: String?): Boolean = runCatching {
    time != null && Instant.parse(time).isAfter(Instant.now())
}.getOrDefault(false)

private fun friendlyTime(value: String?): String {
    if (value.isNullOrBlank()) return ""
    return runCatching {
        DateTimeFormatter.ofPattern("d MMM · HH:mm")
            .withZone(ZoneId.systemDefault()).format(Instant.parse(value))
    }.getOrDefault("")
}

private fun permittedLocation(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

/** Request a fresh location only while a visible, opted-in screen asks for it. */
@Suppress("DEPRECATION")
private suspend fun freshPosition(context: Context): SafetyPosition? {
    if (!permittedLocation(context)) return null
    return withTimeoutOrNull(12_000) {
        suspendCancellableCoroutine<SafetyPosition?> { continuation ->
            val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
            if (manager == null) {
                continuation.resume(null)
                return@suspendCancellableCoroutine
            }
            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    runCatching { manager.removeUpdates(this) }
                    if (!continuation.isActive) return
                    continuation.resume(
                        position(location.latitude, location.longitude)?.copy(
                            accuracyMeters = if (location.hasAccuracy()) location.accuracy.toDouble() else null
                        )
                    )
                }
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                override fun onProviderEnabled(provider: String) {}
                override fun onProviderDisabled(provider: String) {}
            }
            continuation.invokeOnCancellation { runCatching { manager.removeUpdates(listener) } }
            val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            var requested = false
            providers.forEach { provider ->
                try {
                    if (manager.isProviderEnabled(provider)) {
                        manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
                        requested = true
                    }
                } catch (_: SecurityException) {
                    // Approximate permission may not permit a GPS fix; try the other provider.
                } catch (_: IllegalArgumentException) {
                    // Some devices have no network provider.
                }
            }
            if (!requested && continuation.isActive) continuation.resume(null)
        }
    }
}

private fun notificationsAllowed(context: Context): Boolean =
    Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

private fun notifyCheckIn(context: Context, tripId: String) {
    if (!notificationsAllowed(context)) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannel(NotificationChannel("travel_check_ins", "Trip check-ins", NotificationManager.IMPORTANCE_DEFAULT))
    }
    val notification = Notification.Builder(context, "travel_check_ins")
        .setSmallIcon(android.R.drawable.ic_dialog_info)
        .setContentTitle("New trip check-in")
        .setContentText("Open Jaau Kya? to view the update.")
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        .setAutoCancel(true)
        .build()
    runCatching { manager.notify(tripId.hashCode(), notification) }
}

@Composable
internal fun TripSafetyPanel(
    trip: Trip,
    aws: AwsGatewayClient,
    userSub: String = "",
    allowPublishing: Boolean = true,
    onEditPlaces: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val waypoints = remember(trip.plan) { safetyWaypoints(trip.plan) }
    var state by remember(trip.id) { mutableStateOf<TripSafetyState?>(null) }
    var loading by remember(trip.id) { mutableStateOf(true) }
    var feedError by remember(trip.id) { mutableStateOf("") }
    var actionNotice by remember(trip.id) { mutableStateOf("") }
    var busy by remember(trip.id) { mutableStateOf(false) }
    var publishing by remember(trip.id) { mutableStateOf(false) }
    var localPosition by remember(trip.id) { mutableStateOf<SafetyPosition?>(null) }
    var shareDialog by remember(trip.id) { mutableStateOf(false) }
    var duration by remember(trip.id) { mutableIntStateOf(60) }
    var shareMembers by remember(trip.id) { mutableStateOf(false) }
    var selectedGuardians by remember(trip.id) { mutableStateOf<Set<String>>(emptySet()) }
    var selectedWaypoint by remember(trip.id) { mutableStateOf<String?>(null) }
    var checkInKind by remember(trip.id) { mutableStateOf("arrived") }
    var checkInMessage by remember(trip.id) { mutableStateOf("") }
    var checkInGuardians by remember(trip.id) { mutableStateOf<Set<String>>(emptySet()) }
    var alerts by remember(trip.id) { mutableStateOf(false) }
    val seen = remember(trip.id) { mutableSetOf<String>() }
    var initializedFeed by remember(trip.id) { mutableStateOf(false) }
    var foreground by remember { mutableStateOf(true) }

    DisposableEffect(context) {
        val lifecycle = (context as? LifecycleOwner)?.lifecycle
        foreground = lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) ?: true
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) {
                foreground = false
                // Do not keep stale local-only coordinates after the app leaves the foreground.
                localPosition = null
            } else if (event == Lifecycle.Event.ON_START) foreground = true
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer) }
    }

    suspend fun refresh() {
        aws.loadTripSafety(trip.id).onSuccess { next ->
            if (alerts && initializedFeed && next.checkIns.any { it.id !in seen && it.userSub != userSub }) {
                notifyCheckIn(context, trip.id)
            }
            seen.addAll(next.checkIns.map { it.id })
            initializedFeed = true
            state = next
            feedError = ""
            if (!next.sharing.enabled || !isUnexpired(next.sharing.expiresAt)) publishing = false
        }.onFailure {
            // Fail closed. Do not display previously authorized points after an access or network error.
            state = null
            publishing = false
            feedError = "Live updates unavailable. Try again when connected."
        }
        loading = false
    }

    LaunchedEffect(trip.id, foreground) {
        if (!foreground) return@LaunchedEffect
        while (true) {
            refresh()
            delay(20_000)
        }
    }

    val sharingEnabled = state?.sharing?.let { it.enabled && isUnexpired(it.expiresAt) } == true
    val canSend = allowPublishing && state?.isMember == true

    fun startSharing() {
        if (!foreground || !canSend) return
        if (!permittedLocation(context)) {
            actionNotice = "Location permission is needed. Sharing remains off."
            return
        }
        busy = true
        scope.launch {
            aws.setTripSharing(trip.id, SafetySharingRequest(true, shareMembers, selectedGuardians.toList(), duration))
                .onSuccess {
                    state = state?.copy(sharing = it)
                    publishing = true
                    shareDialog = false
                    actionNotice = "Sharing while this page is open and the app is active."
                }.onFailure {
                    actionNotice = "Couldn’t enable sharing. No location was sent."
                }
            busy = false
        }
    }

    fun locatePrivately() {
        if (!foreground || !canSend) return
        busy = true
        scope.launch {
            try {
                val fix = freshPosition(context)
                localPosition = fix
                actionNotice = if (fix == null) "No fresh location yet. Check phone location settings and try again."
                    else "Location ready for your map. It is not shared unless you enable sharing."
            } finally { busy = false }
        }
    }

    val sharePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (permittedLocation(context)) startSharing() else actionNotice = "Permission declined. Sharing remains off."
    }
    val privatePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (permittedLocation(context)) locatePrivately() else actionNotice = "Permission declined. Your location stays private."
    }
    val alertPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        alerts = notificationsAllowed(context)
    }
    val locationPermissions = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

    LaunchedEffect(trip.id, publishing, sharingEnabled, foreground) {
        if (!publishing || !sharingEnabled || !foreground) return@LaunchedEffect
        while (true) {
            val fix = freshPosition(context)
            if (fix != null) {
                localPosition = fix
                aws.sendTripPosition(trip.id, fix).onSuccess { shared ->
                    state = state?.let { it.copy(locations = it.locations.filterNot { point -> point.userSub == shared.userSub } + shared) }
                    actionNotice = "Location shared at ${friendlyTime(shared.observedAt)}."
                }.onFailure {
                    publishing = false
                    actionNotice = "Sharing paused. Try again before sending another location."
                }
            } else {
                actionNotice = "Waiting for a fresh phone location. No new location was sent."
            }
            delay(25_000)
        }
    }

    val visibleLocations = state?.locations.orEmpty().filter { isUnexpired(it.expiresAt) }
    val own = visibleLocations.firstOrNull { it.userSub == userSub }
    val current = if (allowPublishing) localPosition ?: own?.position else visibleLocations.maxByOrNull { it.observedAt }?.position
    val locationOwner = if (allowPublishing) "Your location" else visibleLocations.maxByOrNull { it.observedAt }?.displayName ?: "Shared location"
    val focusUser = if (allowPublishing) userSub else visibleLocations.maxByOrNull { it.observedAt }?.userSub
    val arrived = state?.checkIns.orEmpty().filter { it.userSub == focusUser && (it.kind == "arrived" || it.kind == "hotel_checkin") }
        .mapNotNull { it.waypointTitle }.toSet()
    val next = waypoints.firstOrNull { it.title == selectedWaypoint }
        ?: waypoints.firstOrNull { it.title !in arrived }
    var route by remember(trip.id) { mutableStateOf<TripRoute?>(null) }
    LaunchedEffect(trip.id, current, next, foreground) {
        route = null
        if (current != null && next != null && foreground) {
            route = aws.tripRoute(trip.id, current, next.point).getOrNull()
        }
    }

    // Include only visible (authorized) live positions plus the selected trip's saved plan.
    // A private phone position is processed for the requested map/ETA, never put into the shared feed.
    val planned = waypoints.map { it.point }
    val live = (visibleLocations.map { it.position } + listOfNotNull(localPosition)).distinct()
    val mapPoints = (listOfNotNull(current, next?.point) + live + planned).distinct().take(12)
    var mapImage by remember(trip.id) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(trip.id, mapPoints, foreground) {
        mapImage = null
        if (mapPoints.isEmpty() || !foreground) return@LaunchedEffect
        val response = aws.tripMap(trip.id, mapPoints).getOrNull()
        if (response != null && response.contentType in listOf("image/png", "image/jpeg", "image/webp")) {
            mapImage = withContext(Dispatchers.Default) {
                runCatching {
                    val bytes = Base64.decode(response.imageBase64, Base64.DEFAULT)
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                }.getOrNull()
            }
        }
    }

    Panel(containerColor = JaauKyaColors.PastelSky) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Trip map & updates", color = JaauKyaColors.Charcoal, fontWeight = FontWeight.ExtraBold, fontSize = 19.sp)
                Text(if (allowPublishing) "Know where to go next — stay connected on your terms."
                     else "Only the locations travelers have chosen to share.", color = JaauKyaColors.Muted, fontSize = 12.sp)
            }
            if (canSend) StatusPill(if (sharingEnabled) "Sharing on" else "Private", JaauKyaColors.SurfaceWhite, JaauKyaColors.Charcoal)
        }
        Spacer(Modifier.height(10.dp))
        if (mapPoints.isEmpty()) {
            Text("No pinned positions yet.", fontSize = 13.sp, color = JaauKyaColors.Charcoal)
            if (onEditPlaces != null) {
                TextButton(onClick = onEditPlaces) { Text("Pin a hotel or place in your plan") }
            }
        } else {
            val image = mapImage
            if (image != null) {
                Image(image, "Map of pinned stops and authorized shared locations",
                    Modifier.fillMaxWidth().height(190.dp).clip(RoundedCornerShape(18.dp)), contentScale = ContentScale.Fit)
            } else {
                CoordinatePlot(planned, live, current)
                Text("Plotted positions · not road directions", color = JaauKyaColors.Muted, fontSize = 10.sp)
            }
            Text("${waypoints.size} saved stops · ${visibleLocations.size} shared locations",
                color = JaauKyaColors.Muted, fontSize = 11.sp)
        }
        if (waypoints.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text("Next stop", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            if (next == null) Text("All pinned stops checked in.", fontSize = 13.sp, color = JaauKyaColors.Muted)
            else {
                Text(next.title, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal, fontSize = 16.sp)
                Text(next.detail, color = JaauKyaColors.Muted, fontSize = 12.sp)
                val estimate = route
                if (estimate != null) {
                    val distance = if (estimate.distanceMeters >= 1000) String.format(java.util.Locale.ROOT, "%.1f km", estimate.distanceMeters / 1000.0)
                        else "${estimate.distanceMeters.roundToInt()} m"
                    val durationSeconds = estimate.durationSeconds
                    val travelTime = if (estimate.source == "aws-location" && durationSeconds != null) {
                        val minutes = (durationSeconds / 60).roundToInt().coerceAtLeast(1)
                        " · approx. ${minutes / 60}h ${minutes % 60}m".replace("0h ", "")
                    } else if (estimate.source == "straight-line") " · straight-line distance" else ""
                    Text("$distance$travelTime from ${locationOwner.lowercase()}", fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                } else if (current == null) {
                    Text("A current location is needed to estimate distance.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
                TextButton(onClick = {
                    AndroidIntegrations.openInMaps(context, next.title, Coordinates(next.point.latitude, next.point.longitude))
                }) { Text("Open directions") }
            }
            if (allowPublishing) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                waypoints.forEach { waypoint ->
                    DarkFilterPill(waypoint.title, next == waypoint, { selectedWaypoint = waypoint.title })
                }
            }
        }
        visibleLocations.forEach { point ->
            HorizontalDivider(Modifier.padding(vertical = 7.dp), color = JaauKyaColors.Divider)
            val timestamp = friendlyTime(point.observedAt)
            Text(if (point.userSub == userSub) "You · shared location" else point.displayName,
                fontSize = 13.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Text("Updated $timestamp", fontSize = 11.sp, color = JaauKyaColors.Muted)
            point.accuracyMeters?.let { Text("Approx. accuracy ${it.roundToInt()} m", fontSize = 11.sp, color = JaauKyaColors.Muted) }
            TextButton(onClick = {
                AndroidIntegrations.openInMaps(context, point.displayName, Coordinates(point.latitude, point.longitude))
            }) { Text("View location") }
        }

        if (canSend) {
            Spacer(Modifier.height(8.dp))
            if (!sharingEnabled) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TextButton(enabled = !busy, onClick = {
                        if (permittedLocation(context)) locatePrivately() else privatePermission.launch(locationPermissions)
                    }) { Text("Find me privately") }
                    TextButton(enabled = !busy, onClick = {
                        selectedGuardians = emptySet()
                        shareMembers = false
                        shareDialog = true
                    }) { Text("Share location") }
                }
            } else {
                Text("Sharing expires ${friendlyTime(state?.sharing?.expiresAt)}. No background tracking.",
                    fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                Text(if (publishing && foreground) "Sending fresh positions while this page is open."
                    else "Updates paused on this device. You can resume or stop sharing.",
                    fontSize = 11.sp, color = JaauKyaColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!publishing) TextButton(enabled = !busy, onClick = {
                        shareMembers = state?.sharing?.shareWithMembers == true
                        selectedGuardians = state?.sharing?.guardianSubs.orEmpty().toSet()
                        shareDialog = true
                    }) { Text("Resume sharing") }
                    TextButton(enabled = !busy, onClick = {
                        publishing = false
                        busy = true
                        scope.launch {
                            aws.setTripSharing(trip.id, SafetySharingRequest(false)).onSuccess {
                                state = state?.copy(sharing = it, locations = state?.locations.orEmpty().filterNot { point -> point.userSub == userSub })
                                actionNotice = "Location sharing stopped."
                            }.onFailure {
                                actionNotice = "Publishing paused here, but stop could not sync. Earlier location may remain visible until it expires."
                            }
                            busy = false
                        }
                    }) { Text("Stop sharing", color = JaauKyaColors.StatusRed) }
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = JaauKyaColors.Divider)
            Text("Send a check-in", fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text("Check-ins go to trip participants and any loved ones you select below. No GPS needed.",
                fontSize = 11.sp, color = JaauKyaColors.Muted)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("departed" to "Departed", "arrived" to "Reached", "hotel_checkin" to "Hotel check-in", "custom" to "Update").forEach { (kind, label) ->
                    DarkFilterPill(label, checkInKind == kind, { checkInKind = kind })
                }
            }
            OutlinedTextField(
                value = checkInMessage, onValueChange = { checkInMessage = it.take(300) },
                label = { Text("Message (optional)") },
                modifier = Modifier.fillMaxWidth(), maxLines = 3,
            )
            if (next != null) {
                Text("Linked stop: ${next.title}", color = JaauKyaColors.Muted, fontSize = 11.sp)
                val localFix = localPosition
                if (localFix != null && (localFix.accuracyMeters ?: Double.MAX_VALUE) <= 100.0) {
                    val result = FloatArray(1)
                    Location.distanceBetween(localFix.latitude, localFix.longitude, next.point.latitude, next.point.longitude, result)
                    if (result[0] <= 200f) {
                        TextButton(onClick = {
                            checkInKind = "arrived"
                            checkInMessage = "Reached ${next.title}"
                        }) { Text("Near ${next.title}? Prepare a reached check-in") }
                    }
                }
            }
            state?.availableGuardians.orEmpty().forEach { guardian ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = guardian.userSub in checkInGuardians, onCheckedChange = { checked ->
                        checkInGuardians = if (checked) checkInGuardians + guardian.userSub else checkInGuardians - guardian.userSub
                    })
                    Text("Also tell ${guardian.displayName}", fontSize = 12.sp)
                }
            }
            Button(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                val kind = checkInKind
                val waypoint = next?.title
                val defaultMessage = when (kind) {
                    "departed" -> "Departed"
                    "arrived" -> "Reached"
                    "hotel_checkin" -> "Checked in at the stay"
                    else -> "Travel update"
                }
                val message = checkInMessage.trim().ifBlank { defaultMessage + (waypoint?.let { " · $it" } ?: "") }
                busy = true
                scope.launch {
                    aws.sendTripCheckIn(trip.id, CheckInRequest(kind, message, waypoint, checkInGuardians.toList())).onSuccess { result ->
                        seen.add(result.id)
                        state = state?.let { it.copy(checkIns = listOf(result) + it.checkIns.filterNot { old -> old.id == result.id }) }
                        checkInMessage = ""
                        checkInGuardians = emptySet()
                        if (kind == "arrived" || kind == "hotel_checkin") selectedWaypoint = null
                        actionNotice = "Check-in sent."
                    }.onFailure { actionNotice = "Check-in not sent. Try again when connected." }
                    busy = false
                }
            }) { Text("Send check-in") }
        }
        if (state != null) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.weight(1f)) {
                    Text("Check-in alerts", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                    Text("Notify me while this page is open.", fontSize = 11.sp, color = JaauKyaColors.Muted)
                }
                Switch(checked = alerts, onCheckedChange = { enabled ->
                    if (!enabled) alerts = false
                    else if (notificationsAllowed(context)) alerts = true
                    else if (Build.VERSION.SDK_INT >= 33) alertPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                })
            }
        }
        Spacer(Modifier.height(8.dp))
        Text("Recent check-ins", fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
        if (loading) Text("Loading updates…", fontSize = 12.sp, color = JaauKyaColors.Muted)
        else if (state?.checkIns.isNullOrEmpty()) Text("No shared check-ins yet.", fontSize = 12.sp, color = JaauKyaColors.Muted)
        state?.checkIns.orEmpty().sortedByDescending { it.createdAt }.take(6).forEach { checkIn ->
            HorizontalDivider(Modifier.padding(vertical = 6.dp), color = JaauKyaColors.Divider)
            Text("${checkIn.displayName} · ${friendlyTime(checkIn.createdAt)}", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
            Text(checkIn.message, color = JaauKyaColors.Charcoal, fontSize = 13.sp)
        }
        if (feedError.isNotBlank()) Text(feedError, color = JaauKyaColors.StatusAmber, fontSize = 12.sp)
        if (actionNotice.isNotBlank()) Text(actionNotice, color = JaauKyaColors.Charcoal, fontSize = 12.sp)
    }

    if (shareDialog && canSend) AlertDialog(
        onDismissRequest = { if (!busy) shareDialog = false },
        title = { Text("Who can see your location?") },
        text = {
            Column(Modifier.heightIn(max = 390.dp).verticalScroll(rememberScrollState())) {
                Text("Choose recipients and a time limit. Your phone sends fresh locations only while this page is open and the app is active. Stopping sharing removes your last shared position.")
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = shareMembers, onCheckedChange = { shareMembers = it })
                    Text("Current trip participants")
                }
                val guardians = state?.availableGuardians.orEmpty()
                if (guardians.isEmpty()) Text("To share with loved ones, first send them a trip proposal and choose them here.", fontSize = 12.sp)
                guardians.forEach { guardian ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = guardian.userSub in selectedGuardians, onCheckedChange = { selected ->
                            selectedGuardians = if (selected) selectedGuardians + guardian.userSub else selectedGuardians - guardian.userSub
                        })
                        Text(guardian.displayName)
                    }
                }
                Text("Share for", fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(15 to "15 min", 60 to "1 hr", 240 to "4 hrs").forEach { (value, label) ->
                        FilterChip(selected = duration == value, onClick = { duration = value }, label = { Text(label) })
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && (shareMembers || selectedGuardians.isNotEmpty()), onClick = {
                if (permittedLocation(context)) startSharing() else sharePermission.launch(locationPermissions)
            }) { Text("Start sharing") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = { shareDialog = false }) { Text("Cancel") } }
    )
}

@Composable
private fun CoordinatePlot(planned: List<SafetyPosition>, live: List<SafetyPosition>, current: SafetyPosition?) {
    val all = (planned + live + listOfNotNull(current)).distinct()
    if (all.isEmpty()) return
    val minLat = all.minOf { it.latitude }
    val maxLat = all.maxOf { it.latitude }
    val minLng = all.minOf { it.longitude }
    val maxLng = all.maxOf { it.longitude }
    Canvas(Modifier.fillMaxWidth().height(170.dp).clip(RoundedCornerShape(18.dp)).background(JaauKyaColors.SurfaceWhite)) {
        val padding = 20.dp.toPx()
        fun project(point: SafetyPosition): Offset {
            val x = if (maxLng == minLng) .5 else (point.longitude - minLng) / (maxLng - minLng)
            val y = if (maxLat == minLat) .5 else (maxLat - point.latitude) / (maxLat - minLat)
            return Offset(padding + x.toFloat() * (size.width - padding * 2), padding + y.toFloat() * (size.height - padding * 2))
        }
        planned.zipWithNext().forEach { (a, b) ->
            drawLine(JaauKyaColors.Coral, project(a), project(b), strokeWidth = 2.dp.toPx(),
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(9f, 6f)))
        }
        planned.forEach { drawCircle(JaauKyaColors.Coral, 5.dp.toPx(), project(it)) }
        live.forEach { drawCircle(JaauKyaColors.StatusGreen, 6.dp.toPx(), project(it)) }
        current?.let {
            drawCircle(JaauKyaColors.Charcoal, 8.dp.toPx(), project(it))
            drawCircle(JaauKyaColors.SurfaceWhite, 4.dp.toPx(), project(it))
        }
    }
}
