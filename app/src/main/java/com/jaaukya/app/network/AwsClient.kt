package com.jaaukya.app.network

import android.content.Context
import com.jaaukya.app.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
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

class ConsumerApiException(message: String) : IllegalStateException(message)

@Serializable
data class AwsSession(
    val idToken: String,
    val accessToken: String,
    val email: String,
    val name: String,
)

@Serializable
private data class TripsEnvelope(val trips: List<Trip> = emptyList())

@Serializable
private data class TripEnvelope(val trip: Trip)

@Serializable
private data class UpdateTripPayload(val expectedRevision: Int, val trip: Trip)

@Serializable
private data class AskRequestPayload(
    val question: String,
    val language: String,
    val versionNumber: Int? = null,
)

@Serializable
private data class AskResponseEnvelope(val analysis: ConcernAnalysis)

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
    val onboardingCompleted: Boolean,
)

@Serializable
private data class CircleEnvelope(val connections: List<CircleContact> = emptyList())

@Serializable
private data class SingleCircleEnvelope(val connection: CircleContact)

@Serializable
private data class CreateCirclePayload(
    val displayName: String,
    val email: String? = null,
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
private data class SearchPlacesPayload(
    val query: String,
    val regionCode: String? = null,
    val category: String? = null,
)

/**
 * Backend API and account authentication client for Jaau Kya?.
 * Seamlessly supports guest preview mode when cloud configuration is absent.
 */
class AwsGatewayClient(context: Context) {
    private val prefs = context.getSharedPreferences("jaaukya_aws_session", Context.MODE_PRIVATE)
    internal val json: Json = createApiJson()
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val idpMedia = "application/x-amz-json-1.1".toMediaType()

    val apiBaseUrl: String get() = BuildConfig.API_BASE_URL.trimEnd('/')
    val awsRegion: String get() = BuildConfig.AWS_REGION.ifBlank { "ap-south-1" }
    val cognitoClientId: String get() = BuildConfig.COGNITO_CLIENT_ID

    val isConfigured: Boolean
        get() = apiBaseUrl.isNotBlank() && cognitoClientId.isNotBlank()

    fun currentSession(): AwsSession? {
        val raw = prefs.getString("session", null) ?: return null
        return runCatching { json.decodeFromString<AwsSession>(raw) }.getOrNull()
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
        } catch (t: Throwable) {
            Result.failure(ConsumerApiException(mapNetworkError(t, fallback)))
        }
    }

    private fun requireConfiguredToken(unconfiguredMsg: String, unsignedMsg: String): String {
        if (!isConfigured) throw ConsumerApiException(unconfiguredMsg)
        return currentSession()?.idToken?.takeIf { it.isNotBlank() }
            ?: throw ConsumerApiException(unsignedMsg)
    }

    suspend fun signInCognito(email: String, password: String): Result<AwsSession> =
        runSafeCall("Unable to sign in. Please check your email and password.") {
            if (!isConfigured) {
                throw ConsumerApiException(
                    "Account sign-in is unavailable right now. You can continue exploring in guest mode."
                )
            }
            val payload = buildJsonObject {
                put("AuthFlow", "USER_PASSWORD_AUTH")
                put("ClientId", cognitoClientId)
                put("AuthParameters", buildJsonObject {
                    put("USERNAME", email.trim())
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
                        mapAuthError(body, "Unable to sign in. Please check your email and password.")
                    )
                }
                val obj = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull()
                    ?: throw ConsumerApiException("Unable to sign in. Please check your email and password.")
                val auth = obj["AuthenticationResult"]?.jsonObject
                    ?: throw ConsumerApiException("Unable to sign in. Please check your email and password.")
                val session = AwsSession(
                    idToken = auth["IdToken"]?.jsonPrimitive?.content.orEmpty(),
                    accessToken = auth["AccessToken"]?.jsonPrimitive?.content.orEmpty(),
                    email = email.trim(),
                    name = email.trim().substringBefore('@'),
                )
                prefs.edit().putString("session", json.encodeToString(session)).apply()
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
                "Account sign-up is unavailable right now. You can continue exploring in guest mode."
            )
        }
        val payload = buildJsonObject {
            put("ClientId", cognitoClientId)
            put("Username", email.trim())
            put("Password", password)
            put(
                "UserAttributes",
                buildJsonArray {
                    add(buildJsonObject {
                        put("Name", "email")
                        put("Value", email.trim())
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
                    mapAuthError(body, "Unable to create your account right now. Please try again.")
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
                    "Account verification is unavailable right now. You can continue exploring in guest mode."
                )
            }
            val payload = buildJsonObject {
                put("ClientId", cognitoClientId)
                put("Username", email.trim())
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
                        mapAuthError(body, "Verification code didn't match or expired. Please try again.")
                    )
                }
                true
            }
        }

    suspend fun resendConfirmationCodeCognito(email: String): Result<Boolean> =
        runSafeCall("Unable to resend verification code right now. Try again later.") {
            if (!isConfigured) {
                throw ConsumerApiException("Account verification is unavailable right now.")
            }
            val payload = buildJsonObject {
                put("ClientId", cognitoClientId)
                put("Username", email.trim())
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
                        mapAuthError(body, "Unable to resend verification code right now. Try again later.")
                    )
                }
                true
            }
        }

    suspend fun fetchTrips(): Result<List<Trip>> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in to refresh trips")
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/trips")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
            }
            json.decodeFromString<TripsEnvelope>(body).trips
        }
    }

    suspend fun saveTripOptimistic(trip: Trip): Result<Trip> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = currentSession()?.idToken
            if (!isConfigured || token.isNullOrBlank()) return@runSafeCall trip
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
                if (res.code == 409) {
                    throw ConsumerApiException(
                        parseConsumerError(
                            res.code,
                            body,
                            "This trip was updated elsewhere. Refresh to see the latest changes.",
                        )
                    )
                }
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                json.decodeFromString<TripEnvelope>(body).trip
            }
        }

    suspend fun askConcern(
        trip: Trip,
        question: String,
        language: String = "en-IN",
        versionNumber: Int? = null,
    ): ConcernAnalysis = withContext(Dispatchers.IO) {
        val token = currentSession()?.idToken
        if (!isConfigured || token.isNullOrBlank()) {
            return@withContext matchConcernLocally(trip, question, language)
        }
        runCatching {
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/trips/${trip.id}/ask")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(AskRequestPayload(question, language, versionNumber)).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Unable to check right now, try again later")
                    )
                }
                json.decodeFromString<AskResponseEnvelope>(body).analysis
            }
        }.getOrElse {
            matchConcernLocally(trip, question, language)
        }
    }

    suspend fun postQuickUpdate(
        tripId: String,
        message: String,
        kind: String = "custom",
        nextUpdateAtIso: String? = null,
    ): Result<Boolean> = runSafeCall("Couldn't save your changes, try again later") {
        val token = currentSession()?.idToken
        if (!isConfigured || token.isNullOrBlank()) return@runSafeCall false
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/trips/$tripId/updates")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(QuickUpdatePayload(message, kind, nextUpdateAtIso)).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            res.isSuccessful
        }
    }

    suspend fun fetchProfile(): Result<UserProfile> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in to view your profile")
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/profile")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
            }
            runCatching { json.decodeFromString<ProfileEnvelope>(body).profile }
                .getOrElse { json.decodeFromString<UserProfile>(body) }
        }
    }

    suspend fun saveProfile(profile: UserProfile): Result<UserProfile> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = currentSession()?.idToken
            if (!isConfigured || token.isNullOrBlank()) return@runSafeCall profile
            val payload = UpdateProfilePayload(
                displayName = profile.displayName.ifBlank { "Traveler" },
                email = profile.email,
                role = profile.role,
                homeCity = profile.homeCity,
                homeRegionCode = profile.homeRegionCode,
                preferredLanguage = profile.preferredLanguage,
                onboardingCompleted = profile.onboardingCompleted,
            )
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/profile")
                .addHeader("Authorization", "Bearer $token")
                .put(json.encodeToString(payload).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                runCatching { json.decodeFromString<ProfileEnvelope>(body).profile }
                    .getOrElse { json.decodeFromString<UserProfile>(body) }
            }
        }

    suspend fun fetchCircle(): Result<List<CircleContact>> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in to load your circle")
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/circle")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
            }
            json.decodeFromString<CircleEnvelope>(body).connections
        }
    }

    suspend fun addCircleContact(
        displayName: String,
        email: String?,
        relation: String,
        role: String,
    ): Result<CircleContact> = runSafeCall("Couldn't save your changes, try again later") {
        val token = requireConfiguredToken("Couldn't save your changes, try again later", "Sign in to manage your circle")
        val payload = CreateCirclePayload(
            displayName = displayName.trim(),
            email = email?.trim()?.takeIf { it.isNotBlank() },
            relation = relation,
            role = role,
        )
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/circle")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(
                    parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                )
            }
            json.decodeFromString<SingleCircleEnvelope>(body).connection
        }
    }

    suspend fun removeCircleContact(connectionId: String): Result<Boolean> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = currentSession()?.idToken
            if (!isConfigured || token.isNullOrBlank()) return@runSafeCall true
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/circle/$connectionId")
                .addHeader("Authorization", "Bearer $token")
                .delete()
                .build()
            http.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    val body = res.body?.string().orEmpty()
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                true
            }
        }

    suspend fun fetchRegionSpots(
        regionCode: String,
        discover: Boolean = false,
    ): Result<List<Spot>> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in to discover live places")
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
            if (!res.isSuccessful) {
                throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
            }
            json.decodeFromString<SpotsEnvelope>(body).spots
        }
    }

    suspend fun createSpot(request: CreateSpotRequest): Result<Spot> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken("Couldn't save your changes, try again later", "Sign in to share spots online")
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions/${request.regionCode}/spots")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                json.decodeFromString<SingleSpotEnvelope>(body).spot
            }
        }

    suspend fun rateSpot(
        spotId: String,
        rating: Int,
        note: String? = null,
        spot: Spot? = null,
    ): Result<Spot> = runSafeCall("Couldn't save your changes, try again later") {
        val token = requireConfiguredToken("Couldn't save your changes, try again later", "Sign in to rate online")
        val payload = encodeRateSpotPayload(rating, note, spot)
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/spots/$spotId/rate")
            .addHeader("Authorization", "Bearer $token")
            .post(payload.toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(
                    parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                )
            }
            json.decodeFromString<SingleSpotEnvelope>(body).spot
        }
    }

    suspend fun toggleSpotHighlight(spotId: String, spot: Spot? = null): Result<Spot> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken("Couldn't save your changes, try again later", "Sign in to highlight online")
            val payload = json.encodeToString(HighlightSpotRequest(spot = spot))
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/spots/$spotId/highlight")
                .addHeader("Authorization", "Bearer $token")
                .post(payload.toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                json.decodeFromString<SingleSpotEnvelope>(body).spot
            }
        }

    suspend fun fetchRegionThreads(regionCode: String): Result<List<CommunityThread>> =
        runSafeCall("Unable to fetch, try again later") {
            val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in to refresh discussions")
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions/$regionCode/threads")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
                }
                json.decodeFromString<ThreadsEnvelope>(body).threads
            }
        }

    suspend fun createThread(request: CreateThreadRequest): Result<CommunityThread> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken("Couldn't save your changes, try again later", "Sign in to post online")
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/regions/${request.regionCode}/threads")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(request).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                json.decodeFromString<SingleThreadEnvelope>(body).thread
            }
        }

    suspend fun fetchThreadComments(threadId: String): Result<List<CommunityComment>> =
        runSafeCall("Unable to fetch, try again later") {
            val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in to refresh replies")
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId/comments")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
                }
                json.decodeFromString<CommentsEnvelope>(body).comments
            }
        }

    suspend fun createComment(threadId: String, bodyText: String): Result<CommunityComment> =
        runSafeCall("Couldn't save your changes, try again later") {
            val token = requireConfiguredToken("Couldn't save your changes, try again later", "Sign in to reply online")
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/threads/$threadId/comments")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(CreateCommentRequest(bodyText)).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ConsumerApiException(
                        parseConsumerError(res.code, body, "Couldn't save your changes, try again later")
                    )
                }
                json.decodeFromString<SingleCommentEnvelope>(body).comment
            }
        }

    suspend fun presignMedia(
        scope: String,
        targetId: String,
        contentType: String = "image/jpeg",
        fileSizeBytes: Int,
        fileName: String? = null,
    ): Result<PresignMediaResponse> = runSafeCall("Unable to upload photo right now, try again later") {
        val token = requireConfiguredToken(
            "Unable to upload photo right now, try again later",
            "Sign in to upload photos",
        )
        val payload = PresignMediaRequest(scope, targetId, contentType, fileSizeBytes, fileName)
        val req = Request.Builder()
            .url("$apiBaseUrl/v1/media/presign")
            .addHeader("Authorization", "Bearer $token")
            .post(json.encodeToString(payload).toRequestBody(jsonMedia))
            .build()
        http.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ConsumerApiException(
                    parseConsumerError(res.code, body, "Unable to upload photo right now, try again later")
                )
            }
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
                throw ConsumerApiException("Unable to upload photo right now, try again later")
            }
        }
    }

    suspend fun searchPlaces(
        query: String,
        regionCode: String? = null,
        category: String? = null,
    ): Result<PlaceSearchResponse> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in for live place search")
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
            if (!res.isSuccessful) {
                throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
            }
            json.decodeFromString<PlaceSearchResponse>(body)
        }
    }

    suspend fun fetchUpcomingEvents(
        regionCode: String,
        query: String? = null,
    ): Result<UpcomingEventsResponse> = runSafeCall("Unable to fetch, try again later") {
        val token = requireConfiguredToken("Unable to fetch, try again later", "Sign in for live events")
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
            if (!res.isSuccessful) {
                throw ConsumerApiException(parseConsumerError(res.code, body, "Unable to fetch, try again later"))
            }
            json.decodeFromString<UpcomingEventsResponse>(body).let { it }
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

        /**
         * Safely extracts consumer-safe error copy from API error envelopes without ever throwing
         * SerializationException on HTML/empty/non-JSON responses. Preserves `error.consumerMessage`
         * on 409 and 422 responses and returns calm consumer copy otherwise.
         */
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
            return when {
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
