package com.jaaukya.app

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.jaaukya.app.ui.*
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.ceil

internal fun Location.snapshotText(nowNanos: Long, zone: ZoneId): String? {
    if (nowNanos - elapsedRealtimeNanos !in 0L..60_000_000_000L ||
        latitude !in -90.0..90.0 || longitude !in -180.0..180.0 ||
        !hasAccuracy() || !accuracy.isFinite() || accuracy <= 0 || time <= 0
    ) return null
    val point = String.format(Locale.ROOT, "%.5f,%.5f", latitude, longitude)
    val timestamp = DateTimeFormatter.ofPattern("dd MMM yyyy HH:mm:ss XXX", Locale.ENGLISH)
        .withZone(zone).format(Instant.ofEpochMilli(time))
    return "Location at $timestamp (±${ceil(accuracy).toInt()} m)\nhttps://maps.google.com/?q=$point"
}

internal fun emergencyMessage(trip: Trip, landmark: String, snapshot: String?, urgent: Boolean) = buildString {
    if (!urgent) {
        append("Trip check-in")
        if (landmark.isNotBlank()) append("\nMy note: ${landmark.trim()}")
        if (snapshot != null) append("\n$snapshot")
        return@buildString
    }
    appendLine("Please check on me. I may need help.")
    val route = listOf(trip.origin, trip.destination).filter(String::isNotBlank).joinToString(" → ")
    if (route.isNotBlank()) appendLine("Planned trip: $route")
    if (trip.dates.isNotBlank()) appendLine("Dates: ${trip.dates}")
    if (trip.plan.stay.isNotBlank()) appendLine("Planned stay: ${trip.plan.stay}")
    val ride = listOf(trip.plan.bus, trip.plan.departure).filter(String::isNotBlank).joinToString(" · ")
    if (ride.isNotBlank()) appendLine("Planned return: $ride")
    if (landmark.isNotBlank()) appendLine("My note: ${landmark.trim()}")
    if (snapshot != null) appendLine(snapshot)
    append("Emergency services in India: 112")
}

@Composable
internal fun EmergencyCard(trip: Trip) = key(trip.id) {
    val context = LocalContext.current
    var open by remember { mutableStateOf(false) }
    Panel(containerColor = JaauKyaColors.PastelCream) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Emergency card", fontWeight = FontWeight.Bold)
                Text("Share a one-time location or landmark.", style = MaterialTheme.typography.bodySmall)
            }
            TextButton({ AndroidIntegrations.openDialer(context, "112") }) { Text("Dial 112") }
        }
        Spacer(Modifier.height(8.dp))
        CoralPillButton("Prepare message", { open = true }, soft = true)
    }
    if (open) EmergencyEditor(trip) { open = false }
}

@Composable
private fun EmergencyEditor(trip: Trip, close: () -> Unit) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    // Keep the fix and note only for this sheet. Neither belongs in a synced Trip.
    var urgent by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    var snapshot by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf("") }
    var locating by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<String?>(null) }
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (it[ACCESS_COARSE_LOCATION] == true || it[ACCESS_FINE_LOCATION] == true) locating = true
        else notice = "Location permission declined. You can type a landmark below."
    }

    if (locating) {
        DisposableEffect(lifecycle) {
            val signal = CancellationSignal()
            val observer = LifecycleEventObserver { _, event ->
                // Permission results can arrive just before the activity resumes.
                if (event == Lifecycle.Event.ON_RESUME && !signal.isCanceled) {
                    requestFix(context, signal) { result ->
                        if (!signal.isCanceled && locating) {
                            snapshot = result
                            locating = false
                            if (result == null) notice = "No recent location available. Check location settings or type a landmark."
                        }
                    }
                } else if (event == Lifecycle.Event.ON_PAUSE) {
                    signal.cancel()
                    locating = false
                    notice = "Location request stopped. Try again or type a landmark."
                }
            }
            lifecycle.addObserver(observer)
            onDispose {
                signal.cancel()
                lifecycle.removeObserver(observer)
            }
        }
        LaunchedEffect(Unit) {
            delay(15_000)
            locating = false
            notice = "Location timed out. Try again or type a landmark."
        }
    }

    val message = preview
    if (message != null) {
        Editor("Preview", close, {
            AndroidIntegrations.shareSpotOrTrip(context, message, chooserTitle = "Choose a trusted recipient")
            close()
        }, "Choose recipient") {
            SelectionContainer { Text(message) }
            Text("Choose an app and a trusted recipient. Delivery depends on the app and your connection.")
            TextButton({ preview = null }) { Text("Edit message") }
        }
    } else {
        Editor("Check-in", close, {
            locating = false
            if (!urgent && note.isBlank() && snapshot == null) {
                notice = "Type a note or add your location first."
            } else preview = emergencyMessage(trip, note, snapshot, urgent)
        }, "Preview") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = urgent, onCheckedChange = { urgent = it })
                Text("Ask for help and include trip details")
            }
            if (urgent) Text("In immediate danger in India? Open the dialer and press call.")
            OutlinedButton({ AndroidIntegrations.openDialer(context, "112") }) { Text("Dial 112") }
            Text("Include one location reading if you wish. There’s no background tracking. You can also type a landmark offline.")
            snapshot?.let { Text(it) }
            when {
                locating -> TextButton({ locating = false }) { Text("Finding location… Cancel") }
                snapshot != null -> TextButton({ snapshot = null }) { Text("Remove location") }
                else -> OutlinedButton({
                    notice = ""
                    if (context.hasLocation(ACCESS_COARSE_LOCATION) || context.hasLocation(ACCESS_FINE_LOCATION)) {
                        locating = true
                    } else permissions.launch(arrayOf(ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION))
                }) { Text("Add my location once") }
            }
            if (notice.isNotBlank()) Text(notice)
            OutlinedTextField(note, { note = it.take(500) }, Modifier.fillMaxWidth(),
                label = { Text("Landmark or help needed (optional)") })
            if (urgent) Text("Preview includes your planned route, dates, stay and return when available.")
        }
    }
}

private fun Context.hasLocation(permission: String) =
    ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

private fun requestFix(context: Context, signal: CancellationSignal, done: (String?) -> Unit) {
    val manager = context.getSystemService(LocationManager::class.java) ?: return done(null)
    val precise = context.hasLocation(ACCESS_FINE_LOCATION)
    if (!precise && !context.hasLocation(ACCESS_COARSE_LOCATION)) return done(null)
    try {
        val provider = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                manager.isProviderEnabled(LocationManager.FUSED_PROVIDER) -> LocationManager.FUSED_PROVIDER
            manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            precise && manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            else -> return done(null)
        }
        LocationManagerCompat.getCurrentLocation(manager, provider, signal, ContextCompat.getMainExecutor(context)) {
            done(it?.snapshotText(SystemClock.elapsedRealtimeNanos(), ZoneId.systemDefault()))
        }
    } catch (_: SecurityException) {
        done(null)
    } catch (_: IllegalArgumentException) {
        done(null)
    }
}
