package com.jaaukya.app.data

import com.jaaukya.app.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Photo
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

val supportedLanguages = listOf(
    "en-IN" to "English",
    "hi-IN" to "हिन्दी",
    "bn-IN" to "বাংলা",
    "hinglish" to "Hinglish",
)

val spotCategories = listOf(
    "all" to "All",
    "hotel" to "Hotel",
    "monument" to "Monument",
    "restaurant" to "Restaurant",
    "cafe" to "Cafe",
    "nature" to "Nature",
    "spiritual" to "Spiritual",
    "market" to "Market",
)

val circleRelations = listOf("friend", "parent", "sibling", "guardian", "other")

@Serializable
data class UserProfile(
    val userSub: String = "",
    val displayName: String = "",
    val email: String = "",
    val role: String = "traveler",
    val accountStatus: String = "active",
    val homeCity: String = "",
    val homeRegionCode: String? = null,
    val preferredLanguage: String = "en-IN",
    val onboardingCompleted: Boolean = false,
    val avatarUrl: String? = null,
    val avatarMediaId: String? = null,
    val phoneHash: String? = null,
    val mobileVerified: Boolean = false,
    val updatedAt: String = "",
    val bio: String = "",
    val theme: String = "sunset",
) {
    val isParent: Boolean get() = role.equals("parent", ignoreCase = true)
    val isAdmin: Boolean get() = role.equals("admin", ignoreCase = true)
    val isSuspended: Boolean get() = accountStatus.equals("suspended", ignoreCase = true)
    val authorType: String get() = when {
        isAdmin -> "admin"
        isParent -> "parent"
        else -> "traveler"
    }
}

@Serializable
data class CircleContact(
    val closeFriend: Boolean = false,
    val connectionId: String = UUID.randomUUID().toString(),
    val ownerSub: String = "",
    val displayName: String,
    val email: String? = null,
    val phone: String? = null,
    val contactSub: String? = null,
    val avatarUrl: String? = null,
    val relation: String = "friend",
    val role: String = "traveler",
    val status: String = "active",
    val createdAt: String = now(),
)

@Serializable
data class Coordinates(
    val lat: Double,
    val lng: Double,
)

@Serializable
data class RegionVisualTheme(
    val skyHex: String,
    val hillBackHex: String,
    val hillFrontHex: String,
    val accentHex: String,
    val sunHex: String,
    val motif: String,
)

@Serializable
data class IndiaRegion(
    val code: String,
    val slug: String,
    val name: String,
    val type: String,
    val capital: String,
    val macroZone: String,
    val tagline: String,
    val bestMonths: String,
    val centroid: Coordinates,
    val highlights: List<String>,
    val artIndex: Int,
    val visualTheme: RegionVisualTheme,
    val customPosterMediaId: String? = null,
    val customPosterUrl: String? = null,
)

@Serializable
data class PredefinedTripTemplate(
    val templateId: String,
    val regionCode: String,
    val tagline: String,
    val trip: Trip,
)

@Serializable
data class Spot(
    val id: String = UUID.randomUUID().toString(),
    val regionCode: String,
    val name: String,
    val category: String = "other",
    val city: String = "",
    val address: String = "",
    val summary: String = "",
    val source: String = "community",
    val externalPlaceId: String? = null,
    val coordinates: Coordinates? = null,
    val averageRating: Double = 0.0,
    val ratingCount: Int = 0,
    val ratingSum: Int = 0,
    val highlightCount: Int = 0,
    val highlightedByUser: Boolean? = null,
    val tags: List<String> = emptyList(),
    val mediaIds: List<String> = emptyList(),
    val photoUrls: List<String> = emptyList(),
    val authorSub: String? = null,
    val authorName: String? = null,
    val isCuratedStarter: Boolean = false,
    val moderationStatus: String = "active",
    val mapUrl: String? = null,
    val reviewUrl: String? = null,
    val listingTier: String = "community",
    val createdAt: String = now(),
)

@Serializable
data class CreateSpotRequest(
    val regionCode: String,
    val name: String,
    val category: String,
    val city: String,
    val address: String = "",
    val summary: String,
    val tags: List<String> = emptyList(),
    val mediaIds: List<String> = emptyList(),
    val mapUrl: String? = null,
    val reviewUrl: String? = null,
)

@Serializable
data class RateSpotRequest(
    val rating: Int,
    val note: String? = null,
    val spot: Spot? = null,
)

@Serializable
data class HighlightSpotRequest(
    val spot: Spot? = null,
)

@Serializable
data class PresignMediaRequest(
    val scope: String,
    val targetId: String,
    val contentType: String = "image/jpeg",
    val fileSizeBytes: Int,
    val fileName: String? = null,
)

@Serializable
data class PresignMediaResponse(
    val mediaId: String,
    val objectKey: String,
    val uploadUrl: String,
    val previewUrl: String,
    val expiresAt: String,
)

@Serializable
data class MediaUrlResponse(
    val mediaId: String,
    val contentType: String,
    val url: String,
    val expiresAt: String,
)

@Serializable
data class CommunityThread(
    val id: String = UUID.randomUUID().toString(),
    val regionCode: String,
    val title: String,
    val body: String,
    val postType: String = "discussion",
    val authorSub: String = "",
    val authorName: String = "Traveler",
    val authorRole: String = "traveler",
    val authorType: String = "traveler",
    val isCuratedStarter: Boolean = false,
    val moderationStatus: String = "active",
    val spotId: String? = null,
    val spotName: String? = null,
    val mediaIds: List<String> = emptyList(),
    val photoUrls: List<String> = emptyList(),
    val mediaTypes: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val likeCount: Int = 0,
    val commentCount: Int = 0,
    val visibility: String = "public",
    val liked: Boolean = false,
    val taggedNames: List<String> = emptyList(),
    val authorAvatarUrl: String? = null,
    val tripHighlight: Boolean = false,
    val albumId: String? = null,
    val tripSummary: GalleryTrip? = null,
    val createdAt: String = now(),
)

@Serializable
data class CreateThreadRequest(
    val regionCode: String,
    val title: String,
    val body: String,
    val postType: String = "discussion",
    val spotId: String? = null,
    val spotName: String? = null,
    val mediaIds: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val visibility: String = "public",
    val audienceSubs: List<String>? = null,
    val taggedSubs: List<String>? = null,
    val tripId: String? = null,
)

@Serializable
data class GalleryTrip(val destination: String, val nights: Int, val stops: List<GalleryStop> = emptyList())

@Serializable
data class GalleryStop(val day: Int, val title: String)

@Serializable
data class GalleryPage(
    val threads: List<CommunityThread>,
    val nextCursor: String? = null,
)

@Serializable
data class CommunityComment(
    val id: String = UUID.randomUUID().toString(),
    val threadId: String,
    val regionCode: String,
    val body: String,
    val authorSub: String = "",
    val authorName: String = "Traveler",
    val authorRole: String = "traveler",
    val authorType: String = "traveler",
    val isCuratedStarter: Boolean = false,
    val createdAt: String = now(),
)

@Serializable
data class CreateCommentRequest(
    val body: String,
)

@Serializable
data class ExternalSearchResult(
    val title: String,
    val snippet: String = "",
    val url: String = "",
)

@Serializable
data class PlaceSearchSourcesUsed(
    val community: Boolean = true,
    val locationPlaces: Boolean = false,
    val webSearch: Boolean = false,
    val aiSynthesis: Boolean = false,
)

@Serializable
data class PlaceSearchResponse(
    val query: String,
    val regionCode: String? = null,
    val aiOverview: String = "",
    val spots: List<Spot> = emptyList(),
    val communityMentions: List<CommunityThread> = emptyList(),
    val externalResults: List<ExternalSearchResult> = emptyList(),
    val sourcesUsed: PlaceSearchSourcesUsed = PlaceSearchSourcesUsed(),
    val searchNotice: String? = null,
)

@Serializable
data class UpcomingEvent(
    val id: String,
    val regionCode: String,
    val title: String,
    val dateLabel: String,
    val venue: String,
    val category: String = "cultural",
    val summary: String,
    val sourceType: String = "curated_calendar",
    val sourceUrl: String? = null,
)

@Serializable
data class UpcomingEventsResponse(
    val regionCode: String,
    val regionName: String,
    val aiOverview: String = "",
    val events: List<UpcomingEvent> = emptyList(),
    val externalSearchConfigured: Boolean = false,
    val notice: String? = null,
)

@Serializable
data class SeedsBundle(
    val version: String = "2.0.0",
    val regions: List<IndiaRegion> = emptyList(),
    val tripTemplates: List<PredefinedTripTemplate> = emptyList(),
    val spots: List<Spot> = emptyList(),
    val communityThreads: List<CommunityThread> = emptyList(),
    val events: List<UpcomingEvent> = emptyList(),
)

@Serializable
data class ModerationResult(
    val approved: Boolean,
    val reasonCode: String? = null,
    val consumerMessage: String? = null,
)

@Serializable
data class InboxProposal(
    val tripId: String,
    val latestVersion: Int = 1,
    val recipient: String = "Family",
    val date: String = "",
    val title: String = "",
    val destination: String = "",
    val origin: String = "",
    val dates: String = "",
    val art: Int = 0,
    val openQuestions: Int = 0,
    val travelerCount: Int = 1,
)

@Serializable
data class ContentReport(
    val reportId: String,
    val targetType: String,
    val targetId: String,
    val regionCode: String? = null,
    val reason: String,
    val details: String = "",
    val reporterSub: String = "",
    val reporterName: String = "",
    val status: String = "open",
    val resolutionNote: String? = null,
    val resolvedBySub: String? = null,
    val resolvedAt: String? = null,
    val createdAt: String = "",
)

@Serializable
data class CreateReportRequest(
    val targetType: String,
    val targetId: String,
    val regionCode: String? = null,
    val reason: String,
    val details: String = "",
)

@Serializable
data class AdminAuditEntry(
    val auditId: String,
    val actorSub: String,
    val actorEmail: String = "",
    val actorName: String,
    val action: String,
    val targetType: String,
    val targetId: String,
    val reason: String,
    val createdAt: String = "",
)

@Serializable
data class AdminMetrics(
    val totalUsers: Int = 0,
    val activeUsers: Int = 0,
    val suspendedUsers: Int = 0,
    val adminUsers: Int = 0,
    val totalTrips: Int = 0,
    val totalSpots: Int = 0,
    val hiddenSpots: Int = 0,
    val totalThreads: Int = 0,
    val hiddenThreads: Int = 0,
    val openReports: Int = 0,
)

@Serializable
data class AdminOverviewResponse(
    val metrics: AdminMetrics = AdminMetrics(),
    val recentAudit: List<AdminAuditEntry> = emptyList(),
)

@Serializable
data class AdminModerationResponse(
    val reports: List<ContentReport> = emptyList(),
    val spots: List<Spot> = emptyList(),
    val threads: List<CommunityThread> = emptyList(),
)

@Serializable
data class AdminUpdateUserRequest(
    val role: String? = null,
    val accountStatus: String? = null,
    val reason: String,
)

@Serializable
data class AdminModerateContentRequest(
    val action: String,
    val reason: String,
)

@Serializable
data class AdminCurateSpotRequest(
    val regionCode: String,
    val name: String,
    val category: String,
    val city: String,
    val address: String = "",
    val summary: String,
    val tags: List<String> = emptyList(),
)

@Serializable
data class ChatPollOption(
    val id: String,
    val label: String,
    val votes: List<String> = emptyList(),
)

@Serializable
data class ChatToolPayload(
    val type: String, // stay_proposal | route_proposal | spot_drop | poll | check_assign | expense_split | map_location
    val role: String? = null, // primary | backup
    val name: String? = null,
    val title: String? = null,
    val city: String? = null,
    val mode: String? = null,
    val summary: String? = null,
    val label: String? = null,
    val departure: String? = null,
    val question: String? = null,
    val kind: String? = null,
    val notes: String? = null,
    val amountPaise: Long? = null,
    val totalPaise: Long? = null,
    val travelers: Int? = null,
    val mapUrl: String? = null,
    val reviewUrl: String? = null,
    val options: List<ChatPollOption> = emptyList(),
    val linkedItem: String? = null,
) {
    val displayTitle: String
        get() = question?.takeIf { it.isNotBlank() }
            ?: title?.takeIf { it.isNotBlank() }
            ?: label?.takeIf { it.isNotBlank() }
            ?: name?.takeIf { it.isNotBlank() }
            ?: summary?.takeIf { it.isNotBlank() }
            ?: ""
    val isBackup: Boolean get() = role.equals("backup", ignoreCase = true)
}

@Serializable
data class EnrichPlaceRequest(
    val name: String,
    val city: String = "",
    val regionCode: String? = null,
    val kind: String = "stay",
)

@Serializable
data class EnrichPlaceResponse(
    val name: String,
    val summary: String = "",
    val mapUrl: String? = null,
    val reviewLinks: List<ExternalSearchResult> = emptyList(),
    val sourcesUsed: PlaceSearchSourcesUsed = PlaceSearchSourcesUsed(),
    val notice: String? = null,
)

@Serializable
data class AdminUpdateRegionPosterRequest(
    val posterMediaId: String? = null,
    val reason: String,
)

/**
 * Persists user profile, Family & Friends circle, custom spots, ratings/highlights,
 * and regional community threads/comments locally on-device for instant guest usage & restarts.
 */
class LocalProfileStore(context: Context) {
    private val prefs = context.getSharedPreferences("jaaukya_v2_community", Context.MODE_PRIVATE)
    private val json = Json { encodeDefaults = true; ignoreUnknownKeys = true }

    fun loadProfile(): UserProfile {
        val raw = prefs.getString("profile", null) ?: return UserProfile()
        return runCatching { json.decodeFromString<UserProfile>(raw) }.getOrDefault(UserProfile())
    }

    fun saveProfile(profile: UserProfile) {
        prefs.edit().putString("profile", json.encodeToString(profile)).apply()
    }

    fun loadCircle(): List<CircleContact> {
        val raw = prefs.getString("circle", null) ?: return defaultCircle()
        return runCatching { json.decodeFromString<List<CircleContact>>(raw) }.getOrDefault(defaultCircle())
    }

    fun saveCircle(contacts: List<CircleContact>) {
        prefs.edit().putString("circle", json.encodeToString(contacts)).apply()
    }

    private fun defaultCircle(): List<CircleContact> = listOf(
        CircleContact(
            connectionId = "circle-default-mum",
            displayName = "Mum",
            relation = "parent",
            role = "parent",
            status = "active",
        ),
        CircleContact(
            connectionId = "circle-default-riya",
            displayName = "Riya",
            relation = "friend",
            role = "traveler",
            status = "active",
        ),
    )

    fun loadLocalSpots(): List<Spot> {
        val raw = prefs.getString("local_spots", null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<Spot>>(raw) }.getOrDefault(emptyList())
    }

    fun saveLocalSpots(spots: List<Spot>) {
        prefs.edit().putString("local_spots", json.encodeToString(spots)).apply()
    }

    fun loadUserRatings(): Map<String, Int> {
        val raw = prefs.getString("spot_ratings", null) ?: return emptyMap()
        return runCatching { json.decodeFromString<Map<String, Int>>(raw) }.getOrDefault(emptyMap())
    }

    fun saveUserRating(spotId: String, rating: Int): Map<String, Int> {
        val next = loadUserRatings().toMutableMap().apply { put(spotId, rating.coerceIn(1, 5)) }
        prefs.edit().putString("spot_ratings", json.encodeToString(next)).apply()
        return next
    }

    fun loadUserHighlights(): Set<String> {
        return prefs.getStringSet("spot_highlights", emptySet())?.toSet() ?: emptySet()
    }

    fun toggleUserHighlight(spotId: String): Set<String> {
        val next = loadUserHighlights().toMutableSet()
        if (!next.add(spotId)) next.remove(spotId)
        prefs.edit().putStringSet("spot_highlights", next).apply()
        return next
    }

    fun loadLocalThreads(): List<CommunityThread> {
        val raw = prefs.getString("local_threads", null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<CommunityThread>>(raw) }.getOrDefault(emptyList())
    }

    fun saveLocalThreads(threads: List<CommunityThread>) {
        prefs.edit().putString("local_threads", json.encodeToString(threads)).apply()
    }

    fun loadLocalComments(): Map<String, List<CommunityComment>> {
        val raw = prefs.getString("local_comments", null) ?: return emptyMap()
        return runCatching { json.decodeFromString<Map<String, List<CommunityComment>>>(raw) }
            .getOrDefault(emptyMap())
    }

    fun addLocalComment(comment: CommunityComment): Map<String, List<CommunityComment>> {
        val current = loadLocalComments().toMutableMap()
        val list = (current[comment.threadId] ?: emptyList()) + comment
        current[comment.threadId] = list
        prefs.edit().putString("local_comments", json.encodeToString(current)).apply()
        return current
    }
}

/**
 * Copies picked device photos into app-private storage (`filesDir/photos/<uuid>.jpg`)
 * so previews remain valid across process restarts without external dependencies.
 */
object PhotoPersistenceHelper {
    private const val MAX_BYTES = 5 * 1024 * 1024

    fun photosDir(context: Context): File =
        File(context.filesDir, "photos").apply { mkdirs() }

    fun saveStreamToLocalPhoto(context: Context, bytes: ByteArray): Result<File> = runCatching {
        require(bytes.isNotEmpty()) { "Please choose a valid photo." }
        require(bytes.size <= MAX_BYTES) { "Please pick an image smaller than 5 MB." }
        val file = File(photosDir(context), "${UUID.randomUUID()}.jpg")
        file.writeBytes(bytes)
        file
    }

    fun copyPickedUri(context: Context, uri: Uri): Result<Pair<File, ByteArray>> = runCatching {
        val stream = context.contentResolver.openInputStream(uri)
            ?: error("Unable to open the selected photo.")
        val rawBytes = stream.use { input ->
            val buffer = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            var total = 0
            while (true) {
                val read = input.read(chunk)
                if (read <= 0) break
                total += read
                if (total > MAX_BYTES) {
                    error("Please pick an image smaller than 5 MB.")
                }
                buffer.write(chunk, 0, read)
            }
            buffer.toByteArray()
        }
        val file = saveStreamToLocalPhoto(context, rawBytes).getOrThrow()
        file to rawBytes
    }
}

@Composable
fun AsyncLocalOrRemoteImage(
    pathOrUrl: String,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
) {
    val context = LocalContext.current
    var bitmap by remember(pathOrUrl) { mutableStateOf<ImageBitmap?>(null) }

    LaunchedEffect(pathOrUrl) {
        bitmap = withContext(Dispatchers.IO) {
            runCatching {
                when {
                    pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://") -> {
                        val conn = (URL(pathOrUrl).openConnection() as HttpURLConnection).apply {
                            connectTimeout = 5000
                            readTimeout = 8000
                        }
                        conn.inputStream.use { stream ->
                            BitmapFactory.decodeStream(stream)?.asImageBitmap()
                        }
                    }
                    pathOrUrl.startsWith("file://") -> {
                        val file = File(Uri.parse(pathOrUrl).path.orEmpty())
                        if (file.exists()) BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap() else null
                    }
                    pathOrUrl.startsWith("/") -> {
                        val file = File(pathOrUrl)
                        if (file.exists()) BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap() else null
                    }
                    else -> {
                        val file = File(context.filesDir, pathOrUrl)
                        if (file.exists()) BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap() else null
                    }
                }
            }.getOrNull()
        }
    }

    val loaded = bitmap
    if (loaded != null) {
        Image(
            bitmap = loaded,
            contentDescription = contentDescription,
            contentScale = contentScale,
            modifier = modifier,
        )
    } else {
        Box(
            modifier = modifier.background(JaauKyaColors.PastelSky),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Rounded.Photo,
                contentDescription = contentDescription,
                tint = JaauKyaColors.Muted,
                modifier = Modifier.fillMaxSize(0.45f),
            )
        }
    }
}

@Serializable
data class MatchContactsRequest(val hashes: List<String>)

@Serializable
data class MatchedContact(
    val userSub: String,
    val displayName: String,
    val avatarUrl: String? = null,
    val phoneHash: String,
)

@Serializable
data class MatchContactsEnvelope(val matches: List<MatchedContact> = emptyList())

/** Normalizes an Indian mobile number to uniform +91XXXXXXXXXX format, or null if invalid. */
fun normalizeIndianPhone(raw: String): String? {
    val digits = raw.replace(Regex("[\\s\\-()]"), "")
    val match = Regex("^(?:\\+91|91|0)?([6-9]\\d{9})$").matchEntire(digits) ?: return null
    return "+91${match.groupValues[1]}"
}

/** Salted SHA-256 hash of a normalized +91XXXXXXXXXX phone number for privacy-preserving matching. */
fun hashIndianPhone(e164: String): String {
    val digest = java.security.MessageDigest.getInstance("SHA-256")
        .digest("jaaukya-in-v1:$e164".toByteArray(Charsets.UTF_8))
    return digest.joinToString("") { "%02x".format(it) }
}
