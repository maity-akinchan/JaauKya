package com.jaaukya.app.platform

import com.jaaukya.app.*
import com.jaaukya.app.R
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File

data class PickedContact(
    val displayName: String,
    val phone: String? = null,
)

/**
 * Privacy-first native Android platform integrations.
 * Uses Android system pickers and standard intents so zero intrusive runtime permissions
 * (like READ_CONTACTS, CALL_PHONE, SEND_SMS, or WRITE_CALENDAR) are needed.
 */
object AndroidIntegrations {
    const val EXTRA_SHORTCUT = "jaaukya_shortcut"
    const val SHORTCUT_NEW_TRIP = "new_trip"
    const val SHORTCUT_EXPLORE = "explore"
    const val SHORTCUT_COMMUNITY = "community"
    private const val CHECKIN_CHANNEL_ID = "jaaukya_checkins"

    /** Uses Android's built-in Phone contact picker with temporary single-URI read access. */
    fun buildPickContactIntent(): Intent =
        Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI).apply {
            type = ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE
        }

    fun resolvePickedContact(context: Context, uri: Uri): PickedContact? {
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
        )
        runCatching {
            context.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                    val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx)?.trim().orEmpty() else ""
                    val phone = if (numIdx >= 0) cursor.getString(numIdx)?.trim()?.takeIf { it.isNotBlank() } else null
                    if (name.isNotBlank()) return PickedContact(displayName = name, phone = phone)
                }
            }
        }
        // Fallback for contacts URIs without phone column
        runCatching {
            context.contentResolver.query(
                uri,
                arrayOf(ContactsContract.Contacts.DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val name = cursor.getString(0)?.trim().orEmpty()
                    if (name.isNotBlank()) return PickedContact(displayName = name, phone = null)
                }
            }
        }
        return null
    }

    fun buildDialIntent(phone: String): Intent =
        Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(phone.trim())}"))

    fun buildSmsIntent(phone: String, body: String = ""): Intent =
        Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(phone.trim())}")).apply {
            if (body.isNotBlank()) putExtra("sms_body", body)
        }

    fun buildMapsIntent(label: String, coordinates: Coordinates? = null): Intent {
        val encoded = Uri.encode(label.trim())
        val geoUri = if (coordinates != null) {
            Uri.parse("geo:${coordinates.lat},${coordinates.lng}?q=${coordinates.lat},${coordinates.lng}($encoded)")
        } else {
            Uri.parse("geo:0,0?q=$encoded")
        }
        return Intent(Intent.ACTION_VIEW, geoUri)
    }

    fun buildCalendarEventIntent(
        title: String,
        location: String,
        description: String,
    ): Intent = Intent(Intent.ACTION_INSERT).apply {
        data = CalendarContract.Events.CONTENT_URI
        putExtra(CalendarContract.Events.TITLE, title.trim())
        putExtra(CalendarContract.Events.EVENT_LOCATION, location.trim())
        putExtra(CalendarContract.Events.DESCRIPTION, description.trim())
        putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true)
    }

    /**
     * Shares text along with a locally saved spot photo (via FileProvider) when available.
     */
    fun buildShareIntent(context: Context, text: String, localPhotoPath: String? = null): Intent {
        val photoFile = localPhotoPath
            ?.takeIf { it.isNotBlank() && !it.startsWith("http://") && !it.startsWith("https://") }
            ?.let { File(it) }
            ?.takeIf { it.exists() && it.isFile }

        if (photoFile != null) {
            val contentUri = runCatching {
                FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", photoFile)
            }.getOrNull()
            if (contentUri != null) {
                return Intent(Intent.ACTION_SEND).apply {
                    type = "image/*"
                    putExtra(Intent.EXTRA_STREAM, contentUri)
                    putExtra(Intent.EXTRA_TEXT, text)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
            }
        }
        return Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
    }

    fun openDialer(context: Context, phone: String) =
        safeStart(context, buildDialIntent(phone), "Unable to open phone dialer")

    fun openSms(context: Context, phone: String, body: String = "") =
        safeStart(context, buildSmsIntent(phone, body), "Unable to open messaging app")

    fun openInMaps(context: Context, label: String, coordinates: Coordinates? = null) =
        safeStart(context, buildMapsIntent(label, coordinates), "No maps app installed")

    fun addToCalendar(context: Context, title: String, location: String, description: String) =
        safeStart(
            context,
            buildCalendarEventIntent(title, location, description),
            "No calendar app installed",
        )

    // Only explicit circle invitations carry a redeemable credential.
    // Check-ins must still work offline, including when the APK has no web host.
    fun referralLink(invite: String? = null, region: String? = null, version: Version? = null): String {
        val base = BuildConfig.WEB_APP_URL.trim().trimEnd('/')
        val host = Uri.parse(base)
        if (host.scheme != "https" || host.host.isNullOrBlank()) return invite.orEmpty()
        val params = when {
            invite != null -> "invite=" + Uri.encode(invite)
            version != null -> "trip=" + Uri.encode(version.trip.id) + "&v=" + version.number
            region != null -> "region=" + Uri.encode(region)
            else -> "home=1"
        }
        return "$base/share#$params&ref=" + java.util.UUID.randomUUID()
    }

    fun withReferral(text: String, region: String? = null, version: Version? = null): String =
        listOf(text, referralLink(region = region, version = version)).filter { it.isNotBlank() }.joinToString("\n")

    fun shareSpotOrTrip(context: Context, text: String, localPhotoPath: String? = null, chooserTitle: String = "Share", region: String? = null) {
        val intent = buildShareIntent(context, withReferral(text, region), localPhotoPath)
        safeStart(context, Intent.createChooser(intent, chooserTitle), "No sharing app found")
    }

    fun postCheckInNotification(context: Context, title: String, body: String): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
        val channel = NotificationChannel(
            CHECKIN_CHANNEL_ID,
            "Trip Check-In Updates",
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = "Calm check-in and travel reminder updates from Jaau Kya?"
        }
        manager.createNotificationChannel(channel)
        val notification = NotificationCompat.Builder(context, CHECKIN_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .build()
        manager.notify((System.currentTimeMillis() and 0xFFFFFF).toInt(), notification)
        return true
    }

    private fun safeStart(context: Context, intent: Intent, fallbackMessage: String) {
        try {
            if (context !is Activity) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(context, fallbackMessage, Toast.LENGTH_SHORT).show()
        } catch (_: SecurityException) {
            Toast.makeText(context, fallbackMessage, Toast.LENGTH_SHORT).show()
        }
    }
}

/**
 * Reusable Compose hook for picking a contact from Android's system Contacts picker.
 */
@Composable
fun rememberContactPicker(onPicked: (PickedContact) -> Unit): () -> Unit {
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val uri = result.data?.data ?: return@rememberLauncherForActivityResult
            val picked = AndroidIntegrations.resolvePickedContact(context, uri)
            if (picked != null) {
                onPicked(picked)
            } else {
                Toast.makeText(context, "Couldn't read that contact", Toast.LENGTH_SHORT).show()
            }
        }
    }
    return {
        try {
            launcher.launch(AndroidIntegrations.buildPickContactIntent())
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(context, "Contacts app unavailable", Toast.LENGTH_SHORT).show()
        }
    }
}
