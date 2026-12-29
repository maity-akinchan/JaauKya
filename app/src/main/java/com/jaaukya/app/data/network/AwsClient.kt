package com.jaaukya.app.data.network

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.content.Context
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class ConsumerApiException(
    message: String,
    val statusCode: Int = 0,
    val errorCode: String? = null,
) : IllegalStateException(message)

@Serializable
data class AwsSession(
    val idToken: String,
    val accessToken: String,
    val refreshToken: String? = null,
    val sub: String = "",
    val email: String,
    val name: String,
    val groups: List<String> = emptyList(),
    val expiresAtEpochSec: Long = 0L,
) {
    val isAdmin: Boolean get() = groups.any { it.equals("admin", ignoreCase = true) }
    val isParentGroup: Boolean get() = groups.any { it.equals("parent", ignoreCase = true) }

    fun isExpired(skewSeconds: Long = 30L): Boolean {
        if (expiresAtEpochSec <= 0L) return false
        return (System.currentTimeMillis() / 1000L) >= (expiresAtEpochSec - skewSeconds)
    }
}

@Serializable
data class TripChatMessage(
    val id: String,
    val author: String,
    val topic: String,
    val text: String,
    val sentAt: String,
    val moderationStatus: String = "active",
    val toolPayload: ChatToolPayload? = null,
    val tags: List<String> = emptyList(),
    val mediaId: String? = null,
    val mediaType: String? = null,
    val viewOnce: Boolean = false,
    val viewedBy: List<String> = emptyList(),
    val reactions: Map<String, List<String>> = emptyMap(),
)

@Serializable
data class TripChatMember(val userSub: String, val name: String)

@Serializable
data class TripChatRoom(
    val messages: List<TripChatMessage>,
    val owner: Boolean = false,
    val members: List<TripChatMember> = emptyList(),
)

@Serializable
private data class SentChat(val message: TripChatMessage, val answer: TripChatMessage? = null)

@Serializable
internal data class RegionPopularity(val regionCode: String, val plannersAtLeast: Long? = null)

@Serializable
private data class TripsEnvelope(val trips: List<Trip> = emptyList())

@Serializable
private data class TripEnvelope(val trip: Trip)

@Serializable
private data class ProposalsEnvelope(val proposals: List<InboxProposal> = emptyList())

@Serializable
private data class VersionsEnvelope(val versions: List<Version>)

@Serializable
private data class FeedbackEnvelope(val feedback: Feedback)

@Serializable
private data class PublishPayload(
    val expectedRevision: Int,
    val recipient: String,
    val recipientSub: String,
    val recipientEmail: String?,
    val note: String,
    val promise: String,
    val names: Boolean,
    val costs: Boolean,
)

@Serializable
private data class UpdateTripPayload(val expectedRevision: Int, val trip: Trip)

@Serializable
private data class AskRequestPayload(
    val allowTripEdits: Boolean = false,
    val question: String,
    val language: String,
    val versionNumber: Int? = null,
    val resetConversation: Boolean = false,
)

@Serializable
private data class AskResponseEnvelope(val analysis: ConcernAnalysis)

@Serializable
internal data class FamilyUpdate(val message: String, val createdAt: String, val kind: String,
    val nextUpdateAtIso: String? = null, val mediaId: String? = null)

@Serializable
private data class FamilyUpdates(val updates: List<FamilyUpdate> = emptyList())

@Serializable
private data class QuickUpdatePayload(
    val message: String,
    val kind: String = "custom",
    val nextUpdateAtIso: String? = null,
)

@Serializable
private data class ProfileEnvelope(val profile: UserProfile)

@Serializable
private data class UpdateProfilePayload(
    val displayName: String,
    val email: String,
    val role: String,
    val homeCity: String,
    val homeRegionCode: String? = null,
    val preferredLanguage: String,
    val bio: String,
    val theme: String,
    val onboardingCompleted: Boolean,
    val avatarUrl: String? = null,
    val avatarMediaId: String? = null,
)

@Serializable
private data class CircleEnvelope(val connections: List<CircleContact> = emptyList())

@Serializable
private data class SingleCircleEnvelope(val connection: CircleContact)

@Serializable
private data class CreateCirclePayload(
    val displayName: String,
    val email: String? = null,
    val phone: String? = null,
    val relation: String,
    val role: String,
)

@Serializable
private data class SpotsEnvelope(val spots: List<Spot> = emptyList())

@Serializable
private data class SingleSpotEnvelope(val spot: Spot)

@Serializable
private data class ThreadsEnvelope(val threads: List<CommunityThread> = emptyList())

@Serializable
private data class SingleThreadEnvelope(val thread: CommunityThread)

@Serializable
private data class CommentsEnvelope(val comments: List<CommunityComment> = emptyList())

@Serializable
private data class SingleCommentEnvelope(val comment: CommunityComment)

@Serializable
private data class SingleReportEnvelope(val report: ContentReport)

@Serializable
private data class SearchPlacesPayload(
    val query: String,
    val regionCode: String? = null,
    val category: String? = null,
)

@Serializable
private data class AdminUsersEnvelope(val users: List<UserProfile> = emptyList())

@Serializable
private data class AdminSingleUserEnvelope(val user: UserProfile)

@Serializable
private data class PostTripChatPayload(
    val topic: String,
    val text: String,
    val tags: List<String>? = null,
    val toolPayload: ChatToolPayload? = null,
    val mediaId: String? = null,
    val mediaType: String? = null,
)

@Serializable
data class LocationSearchPlace(
    val placeId: String,
    val name: String,
    val city: String = "",
    val address: String = "",
    val latitude: Double,
    val longitude: Double,
    val mapUrl: String = "",
    val category: String = "other",
)

@Serializable
private data class LocationSearchEnvelope(val places: List<LocationSearchPlace> = emptyList())

@Serializable
data class RouteEstimateResponse(
    val distanceKm: Double,
    val estimatedMinutes: Int,
    val etaLabel: String,
    val basis: String = "estimated_road",
)

@Serializable
private data class RouteEstimateRequest(
    val from: GeoCoords,
    val to: GeoCoords,
    val mode: String? = null,
)

@Serializable
private data class RichQuickUpdatePayload(
    val message: String,
    val kind: String = "custom",
    val nextUpdateAtIso: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val accuracyMeters: Double? = null,
    val checkpointName: String? = null,
    val autoDetected: Boolean? = null,
)

@Serializable
private data class ReactMessagePayload(val reaction: String)

@Serializable
private data class RegionsEnvelope(val regions: List<IndiaRegion> = emptyList())

@Serializable
private data class VotePollPayload(val optionId: String)

@Serializable
private data class SingleMessageEnvelope(val message: TripChatMessage)

@Serializable
private data class HelpfulThreadResponse(
    val thread: CommunityThread,
    val helpful: Boolean,
)

@Serializable
private data class AdminAuditEnvelope(val audits: List<AdminAuditEntry> = emptyList())

/**
 * Strictly backend-enforced API and account authentication client for Jaau Kya?.
 * Zero guest mode, zero offline write fallbacks: every request requires a configured backend
 * and a valid, non-expired JWT session.
 */
class AwsGatewayClient(
    context: Context,
    private val apiBaseUrlOverride: String? = null,
    private val cognitoClientIdOverride: String? = null,
    private val awsRegionOverride: String? = null,
    httpClient: OkHttpClient? = null,
) {
    private val prefs = context.getSharedPreferences("jaaukya_auth_session_v2", Context.MODE_PRIVATE)
    internal val json: Json = createApiJson()
    private val http: OkHttpClient = httpClient ?: OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val idpMedia = "application/x-amz-json-1.1".toMediaType()

    val apiBaseUrl: String get() = (apiBaseUrlOverride ?: BuildConfig.API_BASE_URL).trim().trimEnd('/')
    val awsRegion: String get() = (awsRegionOverride ?: BuildConfig.AWS_REGION).trim().ifBlank { "ap-south-1" }
    val cognitoClientId: String get() = (cognitoClientIdOverride ?: BuildConfig.COGNITO_CLIENT_ID).trim()

    val isConfigured: Boolean
        get() = apiBaseUrl.isNotBlank() && cognitoClientId.isNotBlank()

    fun currentSession(): AwsSession? {
        val raw = prefs.getString("session", null) ?: return null
        val decoded = runCatching { json.decodeFromString<AwsSession>(raw) }.getOrNull() ?: return null
        if (decoded.idToken.isBlank() || decoded.isExpired()) {
            signOut()
            return null
        }
        return decoded
    }

    internal fun lastEmail() = prefs.getString("lastEmail", "").orEmpty()
    internal fun forgetEmail() { prefs.edit().remove("lastEmail").apply() }

    internal fun saveSession(session: AwsSession) {
        if (!session.isAdmin) prefs.edit().putString("lastEmail", session.email).apply()
        prefs.edit().putString("session", json.encodeToString(session)).apply()
    }

    fun signOut() {
        prefs.edit().remove("session").apply()
    }

    private fun idpEndpoint(): String = "https://cognito-idp.$awsRegion.amazonaws.com/"

    private fun idpTarget(action: String): String =
        "AWSCognitoIdentityProviderService.$action"

    private suspend inline fun <T> runSafeCall(
        fallback: String,
        crossinline block: () -> T,
    ): Result<T> = withContext(Dispatchers.IO) {
        try {
            Result.success(block())
        } catch (e: ConsumerApiException) {
            android.util.Log.e("AwsGatewayClient", "API error (${e.statusCode}/${e.errorCode}): $fallback", e)
            Result.failure(
                ConsumerApiException(
                    message = mapNetworkError(e, fallback),
                    statusCode = e.statusCode,
                    errorCode = e.errorCode,
                )
            )
        } catch (t: Throwable) {
            android.util.Log.e("AwsGatewayClient", "Unexpected error: $fallback", t)
            Result.failure(ConsumerApiException(mapNetworkError(t, fallback)))
        }
    }

    private fun requireConfiguredToken(): String {
        if (!isConfigured) {
            throw ConsumerApiException(
                "Jaau Kya? is currently unavailable. Please try again later.",
                statusCode = 503,
                errorCode = "BACKEND_UNAVAILABLE",
            )
        }
        val session = currentSession()
        if (session == null || session.idToken.isBlank()) {
            throw ConsumerApiException(
                "Please sign in to continue.",
                statusCode = 401,
                errorCode = "UNAUTHORIZED",
            )
        }
        return session.idToken
    }

    private fun throwForStatus(statusCode: Int, body: String, fallback: String): Nothing {
        if (statusCode == 401) {
            signOut()
            throw ConsumerApiException("Please sign in to continue.", statusCode = 401, errorCode = "UNAUTHORIZED")
        }
        val parsedCode = parseErrorCode(body)
        val message = parseConsumerError(statusCode, body, fallback)
        throw ConsumerApiException(message, statusCode = statusCode, errorCode = parsedCode)
    }

    // ---- Account Auth (Strictly Requires Configured Backend) ----

    suspend fun signInCognito(email: String, password: String): Result<AwsSession> =
        runSafeCall("Unable to sign in. Please check your email and password.") {
            if (!isConfigured) {
                throw ConsumerApiException(
                    "Jaau Kya? is currently unavailable. Please try again later.",
                    statusCode = 503,
                    errorCode = "BACKEND_UNAVAILABLE",
                )
            }
            val normalizedEmail = email.trim().lowercase()
            val payload = buildJsonObject {
                put("AuthFlow", "USER_PASSWORD_AUTH")
                put("ClientId", cognitoClientId)
                put("AuthParameters", buildJsonObject {
                    put("USERNAME", normalizedEmail)
                    put("PASSWORD", password)
                })
            }
            val req = Request.Builder()
                .url(idpEndpoint())
                .addHeader("X-Amz-Target", idpTarget("InitiateAuth"))
                .post(payload.toString().toRequestBody(idpMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        mapAuthError(body, "Unable to sign in. Please check your email and password."),
                        statusCode = res.code,
                    )
                }
                val obj = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull()
                    ?: throw ConsumerApiException("Unable to sign in. Please check your email and password.")
                val auth = obj["AuthenticationResult"]?.jsonObject
                    ?: throw ConsumerApiException("Unable to sign in. Please check your email and password.")
                val idToken = auth["IdToken"]?.jsonPrimitive?.content.orEmpty()
                if (idToken.isBlank()) {
                    throw ConsumerApiException("Unable to sign in. Please check your email and password.")
                }
                val session = buildSessionFromTokens(
                    idToken = idToken,
                    accessToken = auth["AccessToken"]?.jsonPrimitive?.content.orEmpty(),
                    refreshToken = auth["RefreshToken"]?.jsonPrimitive?.content,
                    emailFallback = normalizedEmail,
                )
                saveSession(session)
                session
            }
        }

    suspend fun signUpCognito(
        email: String,
        password: String,
        displayName: String,
    ): Result<Boolean> = runSafeCall("Unable to create your account right now. Please try again.") {
        if (!isConfigured) {
            throw ConsumerApiException(
                "Jaau Kya? is currently unavailable. Please try again later.",
                statusCode = 503,
                errorCode = "BACKEND_UNAVAILABLE",
            )
        }
        val normalizedEmail = email.trim().lowercase()
        val payload = buildJsonObject {
            put("ClientId", cognitoClientId)
            put("Username", normalizedEmail)
            put("Password", password)
            put(
                "UserAttributes",
                buildJsonArray {
                    add(buildJsonObject {
                        put("Name", "email")
                        put("Value", normalizedEmail)
                    })
                    if (displayName.isNotBlank()) {
                        add(buildJsonObject {
                            put("Name", "name")
                            put("Value", displayName.trim())
                        })
                    }
                },
            )
        }
        val req = Request.Builder()
            .url(idpEndpoint())
            .addHeader("X-Amz-Target", idpTarget("SignUp"))
            .post(payload.toString().toRequestBody(idpMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(
                    mapAuthError(body, "Unable to create your account right now. Please try again."),
                    statusCode = res.code,
                )
            }
            val obj = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull()
            obj?.get("UserConfirmed")?.jsonPrimitive?.content?.toBooleanStrictOrNull() ?: false
        }
    }

    suspend fun confirmSignUpCognito(email: String, code: String): Result<Boolean> =
        runSafeCall("Verification code didn't match or expired. Please try again.") {
            if (!isConfigured) {
                throw ConsumerApiException(
                    "Jaau Kya? is currently unavailable. Please try again later.",
                    statusCode = 503,
                    errorCode = "BACKEND_UNAVAILABLE",
                )
            }
            val payload = buildJsonObject {
                put("ClientId", cognitoClientId)
                put("Username", email.trim().lowercase())
                put("ConfirmationCode", code.trim())
            }
            val req = Request.Builder()
                .url(idpEndpoint())
                .addHeader("X-Amz-Target", idpTarget("ConfirmSignUp"))
                .post(payload.toString().toRequestBody(idpMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        mapAuthError(body, "Verification code didn't match or expired. Please try again."),
                        statusCode = res.code,
                    )
                }
                true
            }
        }

    suspend fun resendConfirmationCodeCognito(email: String): Result<Boolean> =
        runSafeCall("Unable to resend verification code right now. Try again later.") {
            if (!isConfigured) {
                throw ConsumerApiException("Jaau Kya? is currently unavailable. Please try again later.", 503)
            }
            val payload = buildJsonObject {
                put("ClientId", cognitoClientId)
                put("Username", email.trim().lowercase())
            }
            val req = Request.Builder()
                .url(idpEndpoint())
                .addHeader("X-Amz-Target", idpTarget("ResendConfirmationCode"))
                .post(payload.toString().toRequestBody(idpMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        mapAuthError(body, "Unable to resend verification code right now. Try again later."),
                        statusCode = res.code,
                    )
                }
                true
            }
        }

    // ---- Trips & Family Proposals (Strictly Backend-Enforced) ----

    suspend fun fetchTrips(): Result<List<Trip>> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken()
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/trips")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
            json.decodeFromString<TripsEnvelope>(body).trips
        }
    }

    private fun tripRequest(path: String, payload: String? = null, delete: Boolean = false): String =
        authenticatedRequest("trips/$path", payload, delete)

    private fun authenticatedRequest(path: String, payload: String? = null, delete: Boolean = false): String {
        val builder = Request.Builder()
            .url("$apiBaseUrl/v1/$path")
            .addHeader("Authorization", "Bearer ${requireConfiguredToken()}")
        if (payload != null) builder.post(payload.toRequestBody(jsonMedia))
        if (delete) builder.delete()
        return http.newCall(builder.build()).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn’t complete this request. Please retry.")
            body
        }
    }

    internal suspend fun verifyMobile(phone: String, code: String?): Result<Boolean> =
        runSafeCall("Couldn’t verify your mobile.") {
            val session = currentSession() ?: error("Sign in again to verify your mobile.")
            val body = org.json.JSONObject().put("phone", phone).put("accessToken", session.accessToken)
            if (code != null) body.put("code", code)
            org.json.JSONObject(authenticatedRequest("profile/mobile", body.toString())).getBoolean("verified")
        }

    internal suspend fun pushToken(token: String?) = runSafeCall("Cannot update push notifications.") {
        authenticatedRequest("profile/push",org.json.JSONObject().put("token",token ?: org.json.JSONObject.NULL).toString())
    }

    internal suspend fun circleActivity(action: String, fields: Map<String,String> = emptyMap()) =
        runSafeCall("Couldn’t update My Circle.") {
            val body = org.json.JSONObject(fields).put("action",action)
            json.decodeFromString<com.jaaukya.app.ui.components.CircleActivity>(authenticatedRequest("circle/activity",body.toString()))
        }

    internal suspend fun matchContacts(hashes: List<String>): Result<List<MatchedContact>> =
        runSafeCall("Couldn’t match contacts.") {
            if (hashes.isEmpty()) return@runSafeCall emptyList()
            val body = json.encodeToString(MatchContactsRequest(hashes.distinct().take(1)))
            json.decodeFromString<MatchContactsEnvelope>(authenticatedRequest("circle/contacts/match", body)).matches
        }

    internal suspend fun createCircleInvite() = runSafeCall("Couldn’t create invite.") {
        org.json.JSONObject(authenticatedRequest("circle/invites", "{}")).getString("code")
    }

    internal suspend fun redeemCircleInvite(code: String) = runSafeCall("This invite is invalid, expired or already used.") {
        json.decodeFromString<SingleCircleEnvelope>(authenticatedRequest("circle/invites/redeem", org.json.JSONObject().put("code", code).toString())).connection
    }

    internal suspend fun liveVoiceTicket(language: String, tripId: String?, versionNumber: Int?) = runSafeCall("Live voice is unavailable.") {
        val request = org.json.JSONObject().put("language", language)
        if (tripId != null) request.put("tripId", tripId)
        if (versionNumber != null) request.put("versionNumber", versionNumber)
        org.json.JSONObject(authenticatedRequest("voice/live", request.toString()))
    }

    internal suspend fun socialRooms() = runSafeCall("Couldn’t load chats.") {
        json.decodeFromString<SocialInbox>(authenticatedRequest("social")).rooms
    }

    internal suspend fun createSocialRoom(room: NewRoom) = runSafeCall("Couldn’t start this chat.") {
        require(room.valid)
        json.decodeFromString<CreatedRoom>(authenticatedRequest("social", json.encodeToString(room))).room
    }

    internal suspend fun socialMessages(id: String) = runSafeCall("Couldn’t load messages.") {
        json.decodeFromString<SocialHistory>(authenticatedRequest("social/${android.net.Uri.encode(id)}"))
    }

    internal suspend fun socialAction(id: String, action: SocialAction): Result<SocialMessage?> = runSafeCall("Couldn’t save this change.") {
        val raw = authenticatedRequest("social/${android.net.Uri.encode(id)}", json.encodeToString(action))
        runCatching { json.decodeFromString<SocialActionResponse>(raw).message }.getOrNull()
    }

    internal suspend fun socialMediaUrl(id: String) = runSafeCall("Couldn’t load this attachment.") {
        json.decodeFromString<MediaUrlResponse>(authenticatedRequest("media/${android.net.Uri.encode(id)}"))
    }

    suspend fun fetchTrip(id: String): Result<Trip> = runSafeCall("Couldn’t refresh the trip.") {
        json.decodeFromString<TripEnvelope>(tripRequest(id)).trip
    }

    suspend fun tripChat(id: String): Result<TripChatRoom> = runSafeCall("Couldn’t load messages.") {
        json.decodeFromString<TripChatRoom>(tripRequest("$id/messages"))
    }

    suspend fun postTripChat(
        id: String,
        topic: String,
        text: String,
        toolPayload: ChatToolPayload? = null,
        tags: List<String>? = null,
        mediaId: String? = null,
        mediaType: String? = null,
    ): Result<List<TripChatMessage>> =
        runSafeCall("Couldn’t send your message.") {
            val payload = PostTripChatPayload(
                topic = topic,
                text = text.trim(),
                tags = tags?.takeIf { it.isNotEmpty() },
                toolPayload = toolPayload,
                mediaId = mediaId,
                mediaType = mediaType,
            )
            val result = json.decodeFromString<SentChat>(tripRequest("$id/messages", json.encodeToString(payload)))
            listOfNotNull(result.message, result.answer)
        }

    suspend fun reactTripMessage(tripId: String, messageId: String, reaction: String): Result<TripChatMessage> =
        runSafeCall("Couldn’t update reaction right now.") {
            val raw = tripRequest("$tripId/messages/$messageId/react", json.encodeToString(ReactMessagePayload(reaction)))
            json.decodeFromString<SingleMessageEnvelope>(raw).message
        }

    internal suspend fun nearbyLandmarks(point: GeoCoords) = runSafeCall("Couldn’t find nearby landmarks.") {
        val raw = authenticatedRequest("location/nearby", json.encodeToString(point))
        val places = org.json.JSONObject(raw).getJSONArray("places")
        buildList {
            for (i in 0 until places.length()) {
                val place = places.getJSONObject(i)
                val name = place.optString("name").trim().take(120)
                val lat = place.optDouble("lat")
                val lng = place.optDouble("lng")
                if (name.isNotEmpty() && lat in -90.0..90.0 && lng in -180.0..180.0) {
                    add(name to GeoCoords(lat, lng))
                }
            }
        }
    }

    suspend fun searchLocationPlaces(query: String, regionCode: String? = null): Result<List<LocationSearchPlace>> =
        runSafeCall("Couldn’t search places right now.") {
            if (query.trim().length < 2) return@runSafeCall emptyList()
            val encodedQ = android.net.Uri.encode(query.trim())
            val path = buildString {
                append("location/search?q=").append(encodedQ)
                if (!regionCode.isNullOrBlank()) append("&regionCode=").append(android.net.Uri.encode(regionCode))
            }
            val raw = authenticatedRequest(path)
            json.decodeFromString<LocationSearchEnvelope>(raw).places
        }

    suspend fun estimateRoute(from: GeoCoords, to: GeoCoords, mode: String? = null): Result<RouteEstimateResponse> =
        runSafeCall("Couldn’t estimate route right now.") {
            val raw = authenticatedRequest(
                "location/route",
                json.encodeToString(RouteEstimateRequest(from, to, mode)),
            )
            json.decodeFromString<RouteEstimateResponse>(raw)
        }

    suspend fun postRichQuickUpdate(
        tripId: String,
        message: String,
        kind: String,
        coords: GeoCoords? = null,
        accuracyMeters: Double? = null,
        checkpointName: String? = null,
        autoDetected: Boolean? = null,
    ): Result<Unit> = runSafeCall("Couldn’t send update right now.") {
        tripRequest(
            "$tripId/updates",
            json.encodeToString(
                RichQuickUpdatePayload(
                    message = message,
                    kind = kind,
                    latitude = coords?.lat,
                    longitude = coords?.lng,
                    accuracyMeters = accuracyMeters,
                    checkpointName = checkpointName,
                    autoDetected = autoDetected,
                ),
            ),
        )
        Unit
    }

    suspend fun voteTripPoll(tripId: String, messageId: String, optionId: String): Result<TripChatMessage> =
        runSafeCall("Couldn’t record your vote right now.") {
            val raw = tripRequest("$tripId/messages/$messageId/vote", json.encodeToString(VotePollPayload(optionId)))
            json.decodeFromString<SingleMessageEnvelope>(raw).message
        }

    suspend fun changeTripAccess(id: String, member: TripChatMember, add: Boolean): Result<Unit> =
        runSafeCall("Couldn’t update trip access.") {
            require(member.userSub.isNotBlank())
            if (add) {
                tripRequest("$id/members", json.encodeToString(member))
            } else {
                val sub = android.net.Uri.encode(member.userSub)
                tripRequest("$id/members?userSub=$sub", delete = true)
            }
            Unit
        }

    suspend fun fetchPlannerCount(regionCode: String): Result<Long?> = runSafeCall("Couldn’t check interest.") {
        val url = requireNotNull("$apiBaseUrl/v1/planner-counts".toHttpUrlOrNull())
            .newBuilder().addQueryParameter("regionCode", regionCode).build()
        val request = Request.Builder().url(url)
            .addHeader("Authorization", "Bearer ${requireConfiguredToken()}").build()
        http.newCall(request).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) throwForStatus(response.code, raw, "Couldn’t check interest.")
            val count = json.decodeFromString<RegionPopularity>(raw)
            count.plannersAtLeast?.takeIf { count.regionCode == regionCode && it >= 100 }
        }
    }

    suspend fun fetchFamilyVersions(id: String): Result<List<Version>> = runSafeCall("Couldn’t load history.") {
        json.decodeFromString<VersionsEnvelope>(tripRequest("$id/versions")).versions
    }

    suspend fun fetchFamilyVersion(id: String, number: Int): Result<FamilyReview> = runSafeCall("Couldn’t open this deck.") {
        json.decodeFromString<FamilyReview>(tripRequest("$id/versions/$number"))
    }

    suspend fun publishFamilyVersion(
        trip: Trip, contact: CircleContact, note: String, promise: String, names: Boolean, costs: Boolean,
    ): Result<Version> = runSafeCall("Couldn’t publish this deck.") {
        require(trip.id.isNotBlank() && trip.revision > 0)
        require(contact.status == "active" && !contact.contactSub.isNullOrBlank())
        val payload = PublishPayload(
            trip.revision, contact.displayName, contact.contactSub, contact.email?.takeIf { it.isNotBlank() },
            note.trim(), promise.trim(), names, costs,
        )
        val response = tripRequest("${trip.id}/versions", json.encodeToString(payload))
        json.decodeFromString<FamilyReview>(response).version
    }

    suspend fun revokeFamilyVersion(id: String, number: Int): Result<Unit> = runSafeCall("Couldn’t revoke access.") {
        tripRequest("$id/versions/$number", delete = true)
        Unit
    }

    suspend fun acceptFamilyRequest(
        trip: Trip, version: Int, feedbackId: String, question: String, item: String, applyToPlan: Boolean = false,
    ): Result<Trip> = runSafeCall("Couldn’t add this request.") {
        val payload = buildJsonObject {
            put("action", "Accept")
            put("expectedRevision", trip.revision)
            put("feedbackId", feedbackId)
            put("applyToPlan", applyToPlan)
            put("question", question)
            put("item", item)
        }
        val response = tripRequest("${trip.id}/versions/$version/feedback", payload.toString())
        json.decodeFromString<TripEnvelope>(response).trip
    }

    suspend fun submitFamilyFeedback(id: String, number: Int, feedback: Feedback): Result<Feedback> =
        runSafeCall("Couldn’t send feedback.") {
            val payload = buildJsonObject {
                put("item", feedback.item)
                put("text", feedback.text)
                put("action", feedback.action)
            }
            val response = tripRequest("$id/versions/$number/feedback", payload.toString())
            json.decodeFromString<FeedbackEnvelope>(response).feedback
        }

    suspend fun fetchFamilyInbox(): Result<List<InboxProposal>> =
        runSafeCall("Unable to fetch, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/family/trips")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
                json.decodeFromString<ProposalsEnvelope>(body).proposals
            }
        }

    suspend fun createTrip(trip: Trip): Result<Trip> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/trips")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(trip).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                json.decodeFromString<TripEnvelope>(body).trip
            }
        }

    internal suspend fun recordCheck(trip: Trip, taskId: String, answer: com.jaaukya.app.domain.Answer) =
        runSafeCall("Couldn’t save your answer.") {
            val body = org.json.JSONObject().put("expectedRevision", trip.revision)
                .put("text", answer.text).put("source", answer.source)
                .put("result", answer.result).put("expiry", answer.expiry)
            json.decodeFromString<TripEnvelope>(
                tripRequest("${trip.id}/tasks/${android.net.Uri.encode(taskId)}/answers", body.toString())
            ).trip
        }

    suspend fun saveTripOptimistic(trip: Trip): Result<Trip> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val isNew = trip.revision <= 0
            val url = if (isNew) "$apiBaseUrl/v1/trips" else "$apiBaseUrl/v1/trips/${trip.id}"
            val rawBody = if (isNew) {
                json.encodeToString(trip)
            } else {
                json.encodeToString(UpdateTripPayload(expectedRevision = trip.revision, trip = trip))
            }
            val builder = Request.Builder()
                .url(url)
                .addHeader("Authorization", "Bearer $token")
            val req = if (isNew) {
                builder.post(rawBody.toRequestBody(jsonMedia)).build()
            } else {
                builder.put(rawBody.toRequestBody(jsonMedia)).build()
            }
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    val fallback = if (res.code == 409) {
                        "This trip was updated elsewhere. Refresh to see the latest changes."
                    } else {
                        "Couldn't save your changes, try again later"
                    }
                    throwForStatus(res.code, body, fallback)
                }
                json.decodeFromString<TripEnvelope>(body).trip
            }
        }

    suspend fun deleteTrip(tripId: String): Result<Boolean> =
        runSafeCall("Couldn't delete this trip right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/trips/$tripId")
                .addHeader("Authorization", "Bearer $token")
                .delete()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't delete this trip right now, try again later")
                true
            }
        }

    suspend fun askConcern(
        trip: Trip,
        question: String,
        language: String = "en-IN",
        versionNumber: Int? = null,
        resetConversation: Boolean = false,
        allowTripEdits: Boolean = false,
    ): Result<ConcernAnalysis> = runSafeCall("Unable to check right now, try again later") {
        val token = requireConfiguredToken()
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/trips/${trip.id}/ask")
            .addHeader("Authorization", "Bearer $token")
            .post(
                json.encodeToString(AskRequestPayload(allowTripEdits, question, language, versionNumber, resetConversation))
                    .toRequestBody(jsonMedia),
            )
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to check right now, try again later")
            json.decodeFromString<AskResponseEnvelope>(body).analysis
        }
    }

    internal suspend fun familyUpdates(id: String) = runSafeCall("Couldn’t load check-ins.") {
        json.decodeFromString<FamilyUpdates>(tripRequest("$id/updates")).updates
            .filter { it.kind != "live_location" && it.mediaId == null }.take(20)
    }

    suspend fun postQuickUpdate(
        tripId: String,
        message: String,
        kind: String = "custom",
        nextUpdateAtIso: String? = null,
    ): Result<Boolean> = runSafeCall("Couldn't send update right now, try again later") {
        val token = requireConfiguredToken()
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/trips/$tripId/updates")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(QuickUpdatePayload(message, kind, nextUpdateAtIso)).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't send update right now, try again later")
            nextUpdateAtIso == null || !org.json.JSONObject(body).isNull("reminderId")
        }
    }

    // ---- Profile & Family/Friends Circle ----

    suspend fun fetchProfile(): Result<UserProfile> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken()
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/profile")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
            runCatching { json.decodeFromString<ProfileEnvelope>(body).profile }
                .getOrElse { json.decodeFromString<UserProfile>(body) }
        }
    }

    suspend fun saveProfile(profile: UserProfile): Result<UserProfile> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            // Never send admin role in self-edit payload
            val safeRole = if (profile.role.equals("parent", ignoreCase = true)) "parent" else "traveler"
            val payload = UpdateProfilePayload(
                displayName = profile.displayName.ifBlank { "Member" },
                email = profile.email,
                role = safeRole,
                homeCity = profile.homeCity,
                homeRegionCode = profile.homeRegionCode,
                preferredLanguage = profile.preferredLanguage,
                bio = profile.bio,
                theme = profile.theme,
                onboardingCompleted = profile.onboardingCompleted,
                avatarUrl = profile.avatarUrl,
                avatarMediaId = profile.avatarMediaId,
            )
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/profile")
                .addHeader("Authorization", "Bearer $token")
                .put(json.encodeToString(payload).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                runCatching { json.decodeFromString<ProfileEnvelope>(body).profile }
                    .getOrElse { json.decodeFromString<UserProfile>(body) }
            }
        }

    suspend fun fetchCircle(): Result<List<CircleContact>> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken()
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/circle")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
            json.decodeFromString<CircleEnvelope>(body).connections
        }
    }

    suspend fun addCircleContact(
        displayName: String,
        email: String?,
        phone: String? = null,
        relation: String,
        role: String,
    ): Result<CircleContact> = runSafeCall("Couldn't save your changes, try again later") {
        val token = requireConfiguredToken()
        val safeRole = if (role.equals("parent", ignoreCase = true)) "parent" else "traveler"
        val payload = CreateCirclePayload(
            displayName = displayName.trim(),
            email = email?.trim()?.takeIf { it.isNotBlank() },
            phone = phone?.trim()?.takeIf { it.isNotBlank() },
            relation = relation,
            role = safeRole,
        )
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/circle")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
            json.decodeFromString<SingleCircleEnvelope>(body).connection
        }
    }

    suspend fun updateCircleLabels(id: String, relation: String, close: Boolean) = runSafeCall("Couldn’t update contact.") {
        val payload = org.json.JSONObject().put("relation", relation).put("closeFriend", close)
        json.decodeFromString<SingleCircleEnvelope>(authenticatedRequest("circle/$id", payload.toString())).connection
    }

    suspend fun removeCircleContact(connectionId: String): Result<Boolean> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/circle/$connectionId")
                .addHeader("Authorization", "Bearer $token")
                .delete()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                true
            }
        }

    // ---- Spots, Community, Media, Search & Reports ----

    suspend fun fetchRegionSpots(
        regionCode: String,
        discover: Boolean = false,
    ): Result<List<Spot>> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken()
        val url = ("$apiBaseUrl/v1/regions/$regionCode/spots".toHttpUrlOrNull()
            ?: throw ConsumerApiException("Unable to fetch, try again later"))
            .newBuilder()
            .apply { if (discover) addQueryParameter("discover", "true") }
            .build()
        val req = Request.Builder()
            .url(url)
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
            json.decodeFromString<SpotsEnvelope>(body).spots
        }
    }

    suspend fun createSpot(request: CreateSpotRequest): Result<Spot> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions/${request.regionCode}/spots")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                json.decodeFromString<SingleSpotEnvelope>(body).spot
            }
        }

    suspend fun rateSpot(
        spotId: String,
        rating: Int,
        note: String? = null,
        spot: Spot? = null,
    ): Result<Spot> = runSafeCall("Couldn't save your changes, try again later") {
        val token = requireConfiguredToken()
        val payload = encodeRateSpotPayload(rating, note, spot)
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/spots/$spotId/rate")
            .addHeader("Authorization", "Bearer $token")
            .post(payload.toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
            json.decodeFromString<SingleSpotEnvelope>(body).spot
        }
    }

    suspend fun toggleSpotHighlight(spotId: String, spot: Spot? = null): Result<Spot> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val payload = json.encodeToString(HighlightSpotRequest(spot = spot))
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/spots/$spotId/highlight")
                .addHeader("Authorization", "Bearer $token")
                .post(payload.toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                json.decodeFromString<SingleSpotEnvelope>(body).spot
            }
        }

    suspend fun fetchGallery(regionCode: String?, authorSub: String?, albumId: String?, cursor: String?, query: String = ""): Result<GalleryPage> =
        runSafeCall("Couldn’t load photos. Please try again.") {
            val url = requireNotNull("$apiBaseUrl/v1/feed".toHttpUrlOrNull()).newBuilder().apply {
                regionCode?.let { addQueryParameter("regionCode", it) }
                authorSub?.let { addQueryParameter("authorSub", it) }
                if (query.isNotBlank()) addQueryParameter("q", query)
                albumId?.let { addQueryParameter("albumId", it) }
                cursor?.let { addQueryParameter("cursor", it) }
            }.build()
            val request = Request.Builder().url(url)
                .addHeader("Authorization", "Bearer ${requireConfiguredToken()}").build()
            http.newCall(request).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn’t load photos.")
                json.decodeFromString<GalleryPage>(body)
            }
        }

    suspend fun fetchRegionThreads(regionCode: String): Result<List<CommunityThread>> =
        runSafeCall("Unable to fetch, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions/$regionCode/threads")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
                json.decodeFromString<ThreadsEnvelope>(body).threads
            }
        }

    suspend fun createThread(request: CreateThreadRequest): Result<CommunityThread> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions/${request.regionCode}/threads")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                json.decodeFromString<SingleThreadEnvelope>(body).thread
            }
        }

    suspend fun updateThread(
        threadId: String,
        title: String? = null,
        bodyText: String? = null,
        visibility: String? = null,
        audienceSubs: List<String>? = null,
        taggedSubs: List<String>? = null,
    ): Result<CommunityThread> =
        runSafeCall("Couldn't update this post.") {
            val token = requireConfiguredToken()
            val payload = org.json.JSONObject().apply {
                title?.let { put("title", it) }
                bodyText?.let { put("body", it) }
                visibility?.let { put("visibility", it) }
                audienceSubs?.let { put("audienceSubs", org.json.JSONArray(it)) }
                taggedSubs?.let { put("taggedSubs", org.json.JSONArray(it)) }
            }
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId")
                .addHeader("Authorization", "Bearer $token")
                .patch(payload.toString().toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't update this post.")
                json.decodeFromString<SingleThreadEnvelope>(body).thread
            }
        }

    suspend fun deleteThread(threadId: String): Result<Unit> =
        runSafeCall("Couldn't delete this post.") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId")
                .addHeader("Authorization", "Bearer $token")
                .delete()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't delete this post.")
            }
        }

    suspend fun fetchThreadComments(threadId: String): Result<List<CommunityComment>> =
        runSafeCall("Unable to fetch, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId/comments")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
                json.decodeFromString<CommentsEnvelope>(body).comments
            }
        }

    suspend fun createComment(threadId: String, bodyText: String): Result<CommunityComment> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId/comments")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(CreateCommentRequest(bodyText)).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't save your changes, try again later")
                json.decodeFromString<SingleCommentEnvelope>(body).comment
            }
        }

    suspend fun submitReport(request: CreateReportRequest): Result<ContentReport> =
        runSafeCall("Couldn't submit report right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/reports")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't submit report right now, try again later")
                json.decodeFromString<SingleReportEnvelope>(body).report
            }
        }

    suspend fun presignMedia(
        scope: String,
        targetId: String,
        contentType: String = "image/jpeg",
        fileSizeBytes: Int,
        fileName: String? = null,
    ): Result<PresignMediaResponse> = runSafeCall("Unable to upload photo right now, try again later") {
        val token = requireConfiguredToken()
        val payload = PresignMediaRequest(scope, targetId, contentType, fileSizeBytes, fileName)
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/media/presign")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to upload photo right now, try again later")
            json.decodeFromString<PresignMediaResponse>(body)
        }
    }

    suspend fun uploadPhotoBytes(
        uploadUrl: String,
        contentType: String,
        bytes: ByteArray,
    ): Result<Unit> = runSafeCall("Unable to upload photo right now, try again later") {
        val req = Request.Builder()
            .url(uploadUrl)
            .put(bytes.toRequestBody(contentType.toMediaType()))
            .build()
        http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) {
                throw ConsumerApiException("Unable to upload photo right now, try again later", res.code)
            }
        }
    }

    /** Presigns and uploads media bytes in one step. */
    suspend fun uploadMedia(
        scope: String,
        targetId: String,
        contentType: String = "image/jpeg",
        bytes: ByteArray,
        fileName: String? = null,
    ): Result<PresignMediaResponse> {
        val presigned = presignMedia(scope, targetId, contentType, bytes.size, fileName)
            .getOrElse { return Result.failure(it) }
        uploadPhotoBytes(presigned.uploadUrl, contentType, bytes)
            .getOrElse { return Result.failure(it) }
        return Result.success(presigned)
    }

    suspend fun searchPlaces(
        query: String,
        regionCode: String? = null,
        category: String? = null,
    ): Result<PlaceSearchResponse> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken()
        val payload = SearchPlacesPayload(
            query = query.trim(),
            regionCode = regionCode?.takeIf { it.isNotBlank() },
            category = category?.takeIf { it.isNotBlank() && it != "all" },
        )
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/search/places")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
            json.decodeFromString<PlaceSearchResponse>(body)
        }
    }

    suspend fun fetchUpcomingEvents(
        regionCode: String,
        query: String? = null,
    ): Result<UpcomingEventsResponse> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken()
        val url = ("$apiBaseUrl/v1/events".toHttpUrlOrNull()
            ?: throw ConsumerApiException("Unable to fetch, try again later"))
            .newBuilder()
            .addQueryParameter("regionCode", regionCode)
            .apply { if (!query.isNullOrBlank()) addQueryParameter("query", query.trim()) }
            .build()
        val req = Request.Builder()
            .url(url)
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch, try again later")
            json.decodeFromString<UpcomingEventsResponse>(body)
        }
    }

    // ---- Admin Control Portal APIs (Strictly Admin-Role Guarded) ----

    suspend fun fetchAdminOverview(): Result<AdminOverviewResponse> =
        runSafeCall("Unable to load admin overview, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/admin/overview")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to load admin overview, try again later")
                json.decodeFromString<AdminOverviewResponse>(body)
            }
        }

    suspend fun fetchAdminUsers(role: String? = null, query: String? = null): Result<List<UserProfile>> =
        runSafeCall("Unable to load users, try again later") {
            val token = requireConfiguredToken()
            val url = ("$apiBaseUrl/v1/admin/users".toHttpUrlOrNull()
                ?: throw ConsumerApiException("Unable to load users, try again later"))
                .newBuilder()
                .apply {
                    if (!role.isNullOrBlank() && role != "all") addQueryParameter("role", role)
                    if (!query.isNullOrBlank()) addQueryParameter("q", query.trim())
                }
                .build()
            val req = Request.Builder()
                .url(url)
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to load users, try again later")
                json.decodeFromString<AdminUsersEnvelope>(body).users
            }
        }

    suspend fun updateAdminUser(userSub: String, request: AdminUpdateUserRequest): Result<UserProfile> =
        runSafeCall("Couldn't update user right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/admin/users/$userSub")
                .addHeader("Authorization", "Bearer $token")
                .put(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't update user right now, try again later")
                json.decodeFromString<AdminSingleUserEnvelope>(body).user
            }
        }

    suspend fun fetchAdminModeration(): Result<AdminModerationResponse> =
        runSafeCall("Unable to load moderation queue, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/admin/moderation")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to load moderation queue, try again later")
                json.decodeFromString<AdminModerationResponse>(body)
            }
        }

    suspend fun resolveAdminReport(reportId: String, request: AdminModerateContentRequest): Result<ContentReport> =
        runSafeCall("Couldn't resolve report right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/admin/moderation/reports/$reportId/resolve")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't resolve report right now, try again later")
                json.decodeFromString<SingleReportEnvelope>(body).report
            }
        }

    suspend fun moderateAdminContent(
        targetType: String,
        targetId: String,
        request: AdminModerateContentRequest,
    ): Result<Boolean> = runSafeCall("Couldn't update content right now, try again later") {
        val token = requireConfiguredToken()
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/admin/content/$targetType/$targetId/moderate")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(request).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't update content right now, try again later")
            true
        }
    }

    suspend fun createAdminCuratedSpot(request: AdminCurateSpotRequest): Result<Spot> =
        runSafeCall("Couldn't publish curated spot right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/admin/spots")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't publish curated spot right now, try again later")
                json.decodeFromString<SingleSpotEnvelope>(body).spot
            }
        }

    suspend fun fetchRegions(): Result<List<IndiaRegion>> =
        runSafeCall("Unable to fetch regions right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch regions right now, try again later")
                json.decodeFromString<RegionsEnvelope>(body).regions
            }
        }

    suspend fun toggleThreadHelpful(threadId: String): Result<Pair<Int, Boolean>> =
        runSafeCall("Couldn't update right now, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId/helpful")
                .addHeader("Authorization", "Bearer $token")
                .post("{}".toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't update right now, try again later")
                val parsed = json.decodeFromString<HelpfulThreadResponse>(body)
                parsed.thread.likeCount to parsed.helpful
            }
        }

    suspend fun enrichPlace(
        name: String,
        city: String = "",
        regionCode: String? = null,
        kind: String = "stay",
    ): Result<EnrichPlaceResponse> = runSafeCall("Unable to fetch public reviews right now, try again later") {
        val token = requireConfiguredToken()
        val payload = EnrichPlaceRequest(
            name = name.trim(),
            city = city.trim(),
            regionCode = regionCode?.takeIf { it.isNotBlank() },
            kind = kind,
        )
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/places/enrich")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to fetch public reviews right now, try again later")
            json.decodeFromString<EnrichPlaceResponse>(body)
        }
    }

    suspend fun updateAdminRegionPoster(
        regionCode: String,
        posterMediaId: String?,
        reason: String,
    ): Result<Boolean> = runSafeCall("Couldn't update state poster right now, try again later") {
        val token = requireConfiguredToken()
        val payload = AdminUpdateRegionPosterRequest(posterMediaId = posterMediaId, reason = reason)
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/admin/regions/$regionCode/poster")
            .addHeader("Authorization", "Bearer $token")
            .put(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) throwForStatus(res.code, body, "Couldn't update state poster right now, try again later")
            true
        }
    }

    suspend fun fetchAdminAudit(limit: Int = 100): Result<List<AdminAuditEntry>> =
        runSafeCall("Unable to load audit log, try again later") {
            val token = requireConfiguredToken()
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/admin/audit?limit=$limit")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throwForStatus(res.code, body, "Unable to load audit log, try again later")
                json.decodeFromString<AdminAuditEnvelope>(body).audits
            }
        }

    internal fun encodeRateSpotPayload(rating: Int, note: String?, spot: Spot?): String =
        json.encodeToString(RateSpotRequest(rating = rating, note = note, spot = spot))

    companion object {
        @OptIn(ExperimentalSerializationApi::class)
        fun createApiJson(): Json = Json {
            ignoreUnknownKeys = true
            encodeDefaults = true
            explicitNulls = false
        }

        private val safeJson = createApiJson()
        private val leakedInfraRegex = Regex(
            "(https?://|\\.amazonaws\\.com|UnknownHost|SocketTimeout|ConnectException|SerializationException|\\bAWS\\b|\\bAmazon\\b|\\bCognito\\b|\\bBedrock\\b|\\bDynamoDB\\b)",
            RegexOption.IGNORE_CASE,
        )

        fun buildSessionFromTokens(
            idToken: String,
            accessToken: String,
            refreshToken: String? = null,
            emailFallback: String = "",
            nameFallback: String = "",
        ): AwsSession {
            val claims = decodeJwtClaims(idToken)
            val groups = parseGroups(claims["cognito:groups"])
            val sub = (claims["sub"] as? JsonPrimitive)?.content.orEmpty()
            val email = (claims["email"] as? JsonPrimitive)?.content?.trim()?.lowercase()
                ?.takeIf { it.isNotBlank() } ?: emailFallback.trim().lowercase()
            val name = (claims["name"] as? JsonPrimitive)?.content?.trim()
                ?.takeIf { it.isNotBlank() }
                ?: (claims["cognito:username"] as? JsonPrimitive)?.content?.trim()
                    ?.takeIf { it.isNotBlank() }
                ?: nameFallback.trim().takeIf { it.isNotBlank() }
                ?: email.substringBefore('@').ifBlank { "Member" }
            val exp = (claims["exp"] as? JsonPrimitive)?.content?.toLongOrNull() ?: 0L
            return AwsSession(
                idToken = idToken,
                accessToken = accessToken,
                refreshToken = refreshToken,
                sub = sub.ifBlank { email },
                email = email,
                name = name,
                groups = groups,
                expiresAtEpochSec = exp,
            )
        }

        private fun decodeJwtClaims(jwt: String): Map<String, kotlinx.serialization.json.JsonElement> {
            return runCatching {
                val parts = jwt.split(".")
                if (parts.size < 2) return emptyMap()
                val decoded = Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
                safeJson.parseToJsonElement(String(decoded, Charsets.UTF_8)).jsonObject
            }.getOrDefault(emptyMap())
        }

        private fun parseGroups(element: kotlinx.serialization.json.JsonElement?): List<String> = when (element) {
            is JsonArray -> element.mapNotNull { (it as? JsonPrimitive)?.content?.trim() }.filter { it.isNotBlank() }
            is JsonPrimitive -> element.content
                .removePrefix("[")
                .removeSuffix("]")
                .split(Regex("[,\\s]+"))
                .map { it.trim() }
                .filter { it.isNotBlank() }
            else -> emptyList()
        }

        fun parseErrorCode(rawBody: String): String? {
            val root = runCatching { safeJson.parseToJsonElement(rawBody).jsonObject }.getOrNull() ?: return null
            val errObj = runCatching { root["error"]?.jsonObject }.getOrNull() ?: return null
            return errObj["code"]?.jsonPrimitive?.content?.trim()?.takeIf { it.isNotBlank() }
        }

        fun parseConsumerError(statusCode: Int, rawBody: String, fallback: String): String {
            val root = runCatching { safeJson.parseToJsonElement(rawBody).jsonObject }.getOrNull()
                ?: return fallback
            val errObj = runCatching { root["error"]?.jsonObject }.getOrNull()
            val consumerMsg = errObj?.get("consumerMessage")?.jsonPrimitive?.content?.trim()
            if ((statusCode == 409 || statusCode == 422) && !consumerMsg.isNullOrBlank()) {
                return consumerMsg
            }
            if (!consumerMsg.isNullOrBlank() && statusCode in 400..499) {
                return consumerMsg
            }
            return fallback
        }

        fun mapNetworkError(err: Throwable, fallback: String): String {
            if (err is ConsumerApiException) {
                val msg = err.message?.trim().orEmpty()
                if (msg.isNotBlank() && !leakedInfraRegex.containsMatchIn(msg)) {
                    return msg
                }
                return fallback
            }
            if (err is IOException || err is SerializationException) {
                return fallback
            }
            val raw = err.message?.trim().orEmpty()
            if (raw.isBlank() || leakedInfraRegex.containsMatchIn(raw)) {
                return fallback
            }
            return fallback
        }

        fun mapAuthError(rawBody: String, fallback: String): String {
            val root = runCatching { safeJson.parseToJsonElement(rawBody).jsonObject }.getOrNull()
                ?: return fallback
            val type = root["__type"]?.jsonPrimitive?.content.orEmpty()
            val msg = root["message"]?.jsonPrimitive?.content.orEmpty()
            return when {
                type.contains("NotAuthorizedException") && msg.contains("disabled", ignoreCase = true) ->
                    "Your account has been suspended. Please contact support."
                type.contains("NotAuthorizedException") || type.contains("UserNotFoundException") ->
                    "Unable to sign in. Please check your email and password."
                type.contains("UserNotConfirmedException") ->
                    "Please verify your email with the confirmation code first."
                type.contains("UsernameExistsException") ->
                    "An account with this email already exists. Try signing in."
                type.contains("CodeMismatchException") || type.contains("ExpiredCodeException") ->
                    "Verification code didn't match or expired. Request a new code and try again."
                type.contains("InvalidPasswordException") ->
                    "Password must be at least 8 characters with uppercase, lowercase, and numbers."
                type.contains("LimitExceededException") || type.contains("TooManyRequestsException") ->
                    "Too many attempts right now. Please wait a moment and try again."
                else -> fallback
            }
        }
    }
}
