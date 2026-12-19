package com.jaaukya.app.network

import android.content.Context
import com.jaaukya.app.BuildConfig
import com.jaaukya.app.ConcernAnalysis
import com.jaaukya.app.Trip
import com.jaaukya.app.matchConcernLocally
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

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

/**
 * AWS Cognito + API Gateway HTTP API client for Jaau Kya?.
 * Automatically falls back to local Demo Mode when API_BASE_URL is not configured in local.properties.
 */
class AwsGatewayClient(context: Context) {
    private val prefs = context.getSharedPreferences("jaaukya_aws_session", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val cognitoMedia = "application/x-amz-json-1.1".toMediaType()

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

    suspend fun signInCognito(email: String, password: String): Result<AwsSession> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(isConfigured) { "Set JAAUKYA_API_BASE_URL and JAAUKYA_COGNITO_CLIENT_ID in local.properties." }
                val payload = buildJsonObject {
                    put("AuthFlow", "USER_PASSWORD_AUTH")
                    put("ClientId", cognitoClientId)
                    put("AuthParameters", buildJsonObject {
                        put("USERNAME", email.trim())
                        put("PASSWORD", password)
                    })
                }
                val req = Request.Builder()
                    .url("https://cognito-idp.$awsRegion.amazonaws.com/")
                    .addHeader("X-Amz-Target", "AWSCognitoIdentityProviderService.InitiateAuth")
                    .post(payload.toString().toRequestBody(cognitoMedia))
                    .build()
                http.newCall(req).execute().use { res ->
                    val body = res.body?.string().orEmpty()
                    val obj = json.parseToJsonElement(body).jsonObject
                    if (!res.isSuccessful) {
                        error(obj["message"]?.jsonPrimitive?.content ?: "Cognito sign-in failed (${res.code})")
                    }
                    val auth = obj["AuthenticationResult"]?.jsonObject ?: error("Missing Cognito tokens")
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
        }

    suspend fun fetchTrips(): Result<List<Trip>> = withContext(Dispatchers.IO) {
        runCatching {
            val token = currentSession()?.idToken ?: error("Not signed in")
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/trips")
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
            http.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) error("Sync failed (${res.code})")
                json.decodeFromString<TripsEnvelope>(body).trips
            }
        }
    }

    suspend fun saveTripOptimistic(trip: Trip): Result<Trip> = withContext(Dispatchers.IO) {
        runCatching {
            val token = currentSession()?.idToken ?: return@runCatching trip
            if (!isConfigured) return@runCatching trip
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
                if (res.code == 409) error("Another friend updated this trip. Pull to sync first.")
                if (!res.isSuccessful) error("Save failed (${res.code})")
                json.decodeFromString<TripEnvelope>(body).trip
            }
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
                if (!res.isSuccessful) error("Bedrock ask failed (${res.code})")
                val body = res.body?.string().orEmpty()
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
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        runCatching {
            val token = currentSession()?.idToken ?: return@runCatching false
            if (!isConfigured) return@runCatching false
            val req = Request.Builder()
                .url("$apiBaseUrl/v1/trips/$tripId/updates")
                .addHeader("Authorization", "Bearer $token")
                .post(json.encodeToString(QuickUpdatePayload(message, kind, nextUpdateAtIso)).toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { res ->
                res.isSuccessful
            }
        }
    }
}
