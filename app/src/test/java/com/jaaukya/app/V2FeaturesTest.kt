package com.jaaukya.app

import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.util.Base64
import androidx.core.content.IntentCompat
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.net.SocketTimeoutException
import java.net.UnknownHostException

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V2FeaturesTest {
    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun familyPublishingRequiresLinkedContactAndUsesServerHistory() = runBlocking {
        val trip = Trip(id = "t1", revision = 8, reason = "private")
        val contact = CircleContact(displayName = "Mum", contactSub = "p1", email = "mum@example.org")
        val version = """{"number":3,"recipient":"Mum","recipientSub":"p1","note":"","promise":"","date":"today","trip":{"id":"t1"},"feedback":[{"item":"Stay","text":"Address?","authorName":"Parent"}]}"""
        val calls = mutableListOf<String>()
        var publishBody = ""
        val mockHttp = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            val key = "${req.method} ${req.url.encodedPath}"
            calls += key
            val (code, body) = when (key) {
                "POST /v1/trips/t1/versions" -> {
                    publishBody = okio.Buffer().also { req.body!!.writeTo(it) }.readUtf8()
                    if (calls.size == 1) 201 to """{"version":$version}""" else 409 to "{}"
                }
                "GET /v1/trips/t1/versions" -> 200 to """{"versions":[$version]}"""
                "GET /v1/trips/t1/versions/3" -> 200 to """{"version":$version,"previousVersionNumber":1,"diffSincePrevious":{"changed":["New stay"],"again":["Check fare"]}}"""
                "POST /v1/trips/t1/versions/3/feedback" -> 201 to """{"feedback":{"item":"Plan","text":"Thanks"}}"""
                "DELETE /v1/trips/t1/versions/3" -> 200 to """{"revoked":true}"""
                else -> 404 to "{}"
            }
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(code).message("test")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val client = AwsGatewayClient(context, "https://api.jaaukya.test", "test", httpClient = mockHttp)
        client.saveSession(com.jaaukya.app.data.network.AwsSession("jwt", "access", email = "test@example.org", name = "Test"))
        try {
            assertTrue(client.publishFamilyVersion(trip, contact.copy(contactSub = null), "", "", false, false).isFailure)
            assertTrue(client.publishFamilyVersion(trip.copy(revision = 0), contact, "", "", false, false).isFailure)
            assertTrue(calls.isEmpty())
            val published = client.publishFamilyVersion(trip, contact, "", "", false, false).getOrThrow()
            assertEquals(3, published.number)
            assertEquals("p1", published.recipientSub)
            assertFalse(publishBody.contains("private"))
            assertTrue(publishBody.contains(""""expectedRevision":8"""))
            assertTrue(publishBody.contains(""""recipientSub":"p1""""))
            assertTrue(publishBody.contains(""""names":false"""))
            assertTrue(publishBody.contains(""""costs":false"""))
            val versions = client.fetchFamilyVersions("t1").getOrThrow()
            assertEquals("Parent", versions.single().feedback.single().authorName)
            val review = client.fetchFamilyVersion("t1", 3).getOrThrow()
            assertEquals(3, review.version.number)
            assertEquals(1, review.previousVersionNumber)
            assertEquals(listOf("New stay"), review.diffSincePrevious?.changed)
            assertEquals(listOf("Check fare"), review.diffSincePrevious?.again)
            assertFalse(client.json.encodeToString(trip).contains("regionCode"))
            assertEquals("Thanks", client.submitFamilyFeedback("t1", 3, Feedback("Plan", "Thanks")).getOrThrow().text)
            assertTrue(client.revokeFamilyVersion("t1", 3).isSuccess)
            val conflict = client.publishFamilyVersion(trip, contact, "", "", false, false).exceptionOrNull()
            assertEquals(409, (conflict as ConsumerApiException).statusCode)
        } finally {
            client.signOut()
        }
    }

    @Test
    fun seedBundleLoadsAll36RegionsAndCanonicalContent() {
        val bundle = SeedRepository.load(context)
        assertEquals(36, bundle.regions.size)
        assertEquals(28, SeedRepository.states(context).size)
        assertEquals(8, SeedRepository.unionTerritories(context).size)
        assertTrue(bundle.tripTemplates.size >= 12)
        assertTrue(bundle.spots.size >= 72)
        assertTrue(bundle.communityThreads.size >= 72)
        assertTrue(bundle.events.size >= 36)

        // Every region has at least 2 curated spots and 2 curated starter threads
        for (region in bundle.regions) {
            val regionSpots = bundle.spots.filter { it.regionCode == region.code }
            val regionThreads = bundle.communityThreads.filter { it.regionCode == region.code }
            assertTrue("Expected >= 2 spots for ${region.code}", regionSpots.size >= 2)
            assertTrue("Expected >= 2 starter threads for ${region.code}", regionThreads.size >= 2)
            assertTrue(regionThreads.all { it.isCuratedStarter && it.authorType == "curated_starter" })
        }

        // Verify zero unreliable weather or safety guarantees in bundled seeds
        val forbidden = Regex(
            "\\b(weather forecast|rain forecast|snow forecast|100% safe|guaranteed safe|safety score)\\b",
            RegexOption.IGNORE_CASE,
        )
        bundle.spots.forEach { spot ->
            assertFalse("Forbidden copy in spot ${spot.id}", forbidden.containsMatchIn(spot.summary))
        }
        bundle.communityThreads.forEach { thread ->
            assertFalse("Forbidden copy in thread ${thread.id}", forbidden.containsMatchIn("${thread.title} ${thread.body}"))
        }
        bundle.events.forEach { event ->
            assertFalse("Forbidden copy in event ${event.id}", forbidden.containsMatchIn(event.summary))
        }
    }

    @Test
    fun consumerErrorMappingGuardsNonJsonAndPreserves409And422() {
        val fallback = "Unable to fetch, try again later"
        assertEquals(
            fallback,
            AwsGatewayClient.parseConsumerError(502, "<html>Bad Gateway</html>", fallback),
        )
        assertEquals(
            fallback,
            AwsGatewayClient.parseConsumerError(500, "", fallback),
        )
        val conflictBody = """{"error":{"code":"VERSION_CONFLICT","message":"rev mismatch","consumerMessage":"This trip was updated elsewhere. Refresh to see the latest changes."}}"""
        assertEquals(
            "This trip was updated elsewhere. Refresh to see the latest changes.",
            AwsGatewayClient.parseConsumerError(409, conflictBody, fallback),
        )
        val moderationBody = """{"error":{"code":"CONTENT_MODERATED","message":"blocked","consumerMessage":"Please keep discussions respectful."}}"""
        assertEquals(
            "Please keep discussions respectful.",
            AwsGatewayClient.parseConsumerError(422, moderationBody, fallback),
        )

        val authFallback = "Unable to sign in. Please check your email and password."
        assertEquals(
            authFallback,
            AwsGatewayClient.mapAuthError("""{"__type":"NotAuthorizedException","message":"Incorrect username or password."}""", authFallback),
        )
        val existsMsg = AwsGatewayClient.mapAuthError("""{"__type":"UsernameExistsException"}""", authFallback)
        assertFalse(existsMsg.contains("Cognito", ignoreCase = true))
        assertFalse(existsMsg.contains("AWS", ignoreCase = true))

        // mapNetworkError sanitizes IOException, hostnames, AWS terms, and SerializationException
        assertEquals(
            fallback,
            AwsGatewayClient.mapNetworkError(UnknownHostException("cognito-idp.ap-south-1.amazonaws.com"), fallback),
        )
        assertEquals(
            fallback,
            AwsGatewayClient.mapNetworkError(SocketTimeoutException("timeout connecting to https://api.example.com"), fallback),
        )
        assertEquals(
            fallback,
            AwsGatewayClient.mapNetworkError(SerializationException("Unexpected JSON token"), fallback),
        )
        assertEquals(
            fallback,
            AwsGatewayClient.mapNetworkError(ConsumerApiException("AWS Bedrock unavailable"), fallback),
        )
        assertEquals(
            "Please keep discussions respectful.",
            AwsGatewayClient.mapNetworkError(ConsumerApiException("Please keep discussions respectful."), fallback),
        )
    }

    @Test
    fun apiJsonOmitsNullOptionalFieldsAndRateSpotIncludesSpotPayload() {
        val apiJson = AwsGatewayClient.createApiJson()
        val tripJson = apiJson.encodeToString(Trip(title = "Weekend", destination = "Pune"))
        assertFalse(tripJson.contains("\"regionCode\":null"))
        assertFalse(tripJson.contains("\"templateId\":null"))
        assertFalse(tripJson.contains("\"heroPhotoUrl\":null"))

        val client = AwsGatewayClient(context)
        val withoutSpot = client.encodeRateSpotPayload(rating = 5, note = null, spot = null)
        assertFalse(withoutSpot.contains("\"note\":null"))
        assertFalse(withoutSpot.contains("\"spot\":null"))

        val discoveredSpot = Spot(
            id = "loc-123",
            regionCode = "IN-HP",
            name = "Mall Road Cafe",
            category = "cafe",
            city = "Shimla",
            summary = "Warm coffee near the ridge.",
            source = "amazon-location",
        )
        val withSpot = client.encodeRateSpotPayload(rating = 4, note = "Great view", spot = discoveredSpot)
        assertTrue(withSpot.contains("\"spot\""))
        assertTrue(withSpot.contains("\"loc-123\""))
        assertFalse(withSpot.contains("\"externalPlaceId\":null"))
    }

    @Test
    fun profileAndCirclePersistAcrossStoreInstances() {
        val storeA = LocalProfileStore(context)
        val profile = UserProfile(
            userSub = "user-123",
            displayName = "Meera",
            role = "parent",
            homeCity = "Pune",
            homeRegionCode = "IN-MH",
            preferredLanguage = "hi-IN",
            onboardingCompleted = true,
            updatedAt = "today",
        )
        storeA.saveProfile(profile)
        val circle = listOf(
            CircleContact(connectionId = "c1", displayName = "Aarav", relation = "sibling", role = "traveler"),
            CircleContact(connectionId = "c2", displayName = "Dad", relation = "parent", role = "parent"),
        )
        storeA.saveCircle(circle)

        val storeB = LocalProfileStore(context)
        val loadedProfile = storeB.loadProfile()
        assertEquals("Meera", loadedProfile.displayName)
        assertEquals("parent", loadedProfile.role)
        assertEquals("Pune", loadedProfile.homeCity)
        assertEquals("IN-MH", loadedProfile.homeRegionCode)
        assertTrue(loadedProfile.onboardingCompleted)

        val loadedCircle = storeB.loadCircle()
        assertEquals(2, loadedCircle.size)
        assertEquals("Aarav", loadedCircle.first().displayName)
    }

    @Test
    fun predefinedTripCloningAndSpotRatingHighlightWork() {
        val goaTrip = SeedRepository.createTripFromRegionTemplate(context, "IN-GA")
        assertTrue(goaTrip.isPredefined)
        assertEquals("IN-GA", goaTrip.regionCode)
        assertTrue(goaTrip.options.isNotEmpty())
        assertTrue(goaTrip.tasks.isNotEmpty())

        val sikkimTrip = SeedRepository.createTripFromRegionTemplate(context, "IN-SK")
        assertTrue(sikkimTrip.isPredefined)
        assertEquals("IN-SK", sikkimTrip.regionCode)
        assertTrue(sikkimTrip.title.contains("Sikkim"))

        val store = LocalProfileStore(context)
        val baseSpot = SeedRepository.load(context).spots.first { it.regionCode == "IN-AP" }
        val ratings = store.saveUserRating(baseSpot.id, 5)
        val highlights = store.toggleUserHighlight(baseSpot.id)

        val updatedSpots = SeedRepository.spotsForRegion(context, "IN-AP", emptyList(), ratings, highlights)
        val updated = updatedSpots.first { it.id == baseSpot.id }
        assertEquals(baseSpot.ratingCount + 1, updated.ratingCount)
        assertEquals(baseSpot.highlightCount + 1, updated.highlightCount)
        assertTrue(updated.highlightedByUser == true)
    }

    @Test
    fun photoPersistenceHelperStoresAndRejectsInvalidPayloads() {
        val emptyResult = PhotoPersistenceHelper.saveStreamToLocalPhoto(context, ByteArray(0))
        assertTrue(emptyResult.isFailure)

        val sampleBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1, 2, 3, 4)
        val saved = PhotoPersistenceHelper.saveStreamToLocalPhoto(context, sampleBytes).getOrThrow()
        assertTrue(saved.exists())
        assertTrue(saved.parentFile?.name == "photos")
        assertArrayEquals(sampleBytes, saved.readBytes())
        saved.delete()
    }

    @Test
    fun localSearchAndModerationWorkCleanly() {
        val search = SeedRepository.searchLocally(context, "coffee", regionCode = "IN-AP")
        assertTrue(search.spots.any { it.name.contains("Araku", ignoreCase = true) })
        assertTrue(search.communityMentions.isNotEmpty())

        assertFalse(SeedRepository.moderateTextLocally("Call me at +91 9876543210").approved)
        assertFalse(SeedRepository.moderateTextLocally("WhatsApp +91 98765 43210").approved)
        assertFalse(SeedRepository.moderateTextLocally("100% safe road and weather forecast says 22°C").approved)
        assertFalse(SeedRepository.moderateTextLocally("Rainy forecast for Sunday, safe road guaranteed").approved)
        assertFalse(SeedRepository.moderateTextLocally("Sunny forecast all week").approved)
        assertFalse(SeedRepository.moderateTextLocally("This fucking service is terrible").approved)
        assertFalse(SeedRepository.moderateTextLocally("चूतिया मत बनाओ").approved)
        assertTrue(SeedRepository.moderateTextLocally("Visit the morning market near Mall Road before noon.").approved)
    }

    @Test
    fun localSpotHighlightStatePreservesSingleSourceOfTruth() {
        val store = LocalProfileStore(context)
        val customSpot = Spot(
            id = "spot-local-highlight-check",
            regionCode = "IN-GA",
            name = "Fontainhas Bakery",
            category = "cafe",
            city = "Panaji",
            summary = "Quiet heritage bakery lane.",
            highlightCount = 0,
            highlightedByUser = false,
        )
        store.saveLocalSpots(listOf(customSpot))
        val initial = SeedRepository.spotsForRegion(
            context,
            "IN-GA",
            store.loadLocalSpots(),
            emptyMap(),
            store.loadUserHighlights(),
        ).first { it.id == customSpot.id }
        assertFalse(initial.highlightedByUser == true)
        assertEquals(0, initial.highlightCount)

        val toggledOn = store.toggleUserHighlight(customSpot.id)
        val afterOn = SeedRepository.spotsForRegion(
            context,
            "IN-GA",
            store.loadLocalSpots(),
            emptyMap(),
            toggledOn,
        ).first { it.id == customSpot.id }
        assertTrue(afterOn.highlightedByUser == true)
        assertEquals(1, afterOn.highlightCount)

        val toggledOff = store.toggleUserHighlight(customSpot.id)
        val afterOff = SeedRepository.spotsForRegion(
            context,
            "IN-GA",
            store.loadLocalSpots(),
            emptyMap(),
            toggledOff,
        ).first { it.id == customSpot.id }
        assertFalse(afterOff.highlightedByUser == true)
        assertEquals(0, afterOff.highlightCount)
    }

    @Test
    fun androidIntegrationsBuildPrivacyFirstIntents() {
        val pickIntent = AndroidIntegrations.buildPickContactIntent()
        assertEquals(Intent.ACTION_PICK, pickIntent.action)
        assertEquals(ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE, pickIntent.type)

        val dialIntent = AndroidIntegrations.buildDialIntent("+91 9876543210")
        assertEquals(Intent.ACTION_DIAL, dialIntent.action)
        assertTrue(dialIntent.dataString.orEmpty().startsWith("tel:"))

        val smsIntent = AndroidIntegrations.buildSmsIntent("+91 9876543210", "Reached hotel!")
        assertEquals(Intent.ACTION_SENDTO, smsIntent.action)
        assertTrue(smsIntent.dataString.orEmpty().startsWith("smsto:"))
        assertEquals("Reached hotel!", smsIntent.getStringExtra("sms_body"))

        val mapsWithCoords = AndroidIntegrations.buildMapsIntent("Solang Valley", Coordinates(32.316, 77.157))
        assertEquals(Intent.ACTION_VIEW, mapsWithCoords.action)
        assertTrue(mapsWithCoords.dataString.orEmpty().startsWith("geo:32.316,77.157"))

        val mapsFallback = AndroidIntegrations.buildMapsIntent("Manali")
        assertEquals(Intent.ACTION_VIEW, mapsFallback.action)
        assertEquals("geo:0,0?q=Manali", mapsFallback.dataString)

        val calendarIntent = AndroidIntegrations.buildCalendarEventIntent(
            title = "Manali Trip",
            location = "Manali",
            description = "26-28 Dec",
        )
        assertEquals(Intent.ACTION_INSERT, calendarIntent.action)
        assertEquals(CalendarContract.Events.CONTENT_URI, calendarIntent.data)
        assertEquals("Manali Trip", calendarIntent.getStringExtra(CalendarContract.Events.TITLE))
        assertEquals("Manali", calendarIntent.getStringExtra(CalendarContract.Events.EVENT_LOCATION))
        assertEquals("26-28 Dec", calendarIntent.getStringExtra(CalendarContract.Events.DESCRIPTION))

        val textShare = AndroidIntegrations.buildShareIntent(context, "Check out Solang Valley")
        assertEquals(Intent.ACTION_SEND, textShare.action)
        assertEquals("text/plain", textShare.type)
        assertEquals("Check out Solang Valley", textShare.getStringExtra(Intent.EXTRA_TEXT))

        val photosDir = File(context.filesDir, "photos").apply { mkdirs() }
        val photoFile = File(photosDir, "test_spot.jpg").apply { writeBytes(byteArrayOf(1, 2, 3)) }
        try {
            val photoShare = AndroidIntegrations.buildShareIntent(context, "Photo caption", photoFile.absolutePath)
            assertEquals(Intent.ACTION_SEND, photoShare.action)
            assertEquals("image/*", photoShare.type)
            assertEquals("Photo caption", photoShare.getStringExtra(Intent.EXTRA_TEXT))
            assertNotNull(IntentCompat.getParcelableExtra(photoShare, Intent.EXTRA_STREAM, Uri::class.java))
            assertTrue((photoShare.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0)
        } finally {
            photoFile.delete()
        }
    }

    @Test
    fun circleContactPhonePersistsLocally() {
        val store = LocalProfileStore(context)
        val contact = CircleContact(
            connectionId = "c-mum-phone",
            displayName = "Maa",
            relation = "parent",
            phone = "+91 9811122233",
        )
        store.saveCircle(listOf(contact))
        val loaded = store.loadCircle()
        assertEquals(1, loaded.size)
        assertEquals("Maa", loaded.first().displayName)
        assertEquals("+91 9811122233", loaded.first().phone)
    }

    @Test
    fun seedsHaveHonestZeroRatingsLikesAndNoFabricatedAnswers() {
        val bundle = SeedRepository.load(context)
        assertTrue(bundle.spots.all { it.ratingCount == 0 && it.ratingSum == 0 && it.highlightCount == 0 })
        assertTrue(bundle.communityThreads.all { it.likeCount == 0 && it.commentCount == 0 })
        assertTrue(bundle.tripTemplates.all { tpl ->
            tpl.trip.members.map { it.name } == listOf("You") &&
                tpl.trip.tasks.all { it.answers.isEmpty() }
        })
    }

    @Test
    fun gatewayFailsClosedWithoutBackendOrSessionAndParsesJwtAdminClaims() = runBlocking {
        // Unconfigured client fails closed with 503 BACKEND_UNAVAILABLE
        val unconfigured = AwsGatewayClient(
            context = context,
            apiBaseUrlOverride = "",
            cognitoClientIdOverride = "",
        )
        assertFalse(unconfigured.isConfigured)
        val unconfTrips = unconfigured.fetchTrips()
        assertTrue(unconfTrips.isFailure)
        val unconfErr = unconfTrips.exceptionOrNull() as? ConsumerApiException
        assertEquals(503, unconfErr?.statusCode)
        assertEquals("BACKEND_UNAVAILABLE", unconfErr?.errorCode)

        // Build a valid JWT with admin group and a future expiry
        fun makeJwt(payloadJson: String): String {
            val h = Base64.encodeToString("""{"alg":"RS256"}""".toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            val p = Base64.encodeToString(payloadJson.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            return "$h.$p.sig"
        }

        val futureExp = (System.currentTimeMillis() / 1000L) + 3600L
        val adminJwt = makeJwt("""{"sub":"admin-1","email":"ops@jaaukya.in","name":"Ops Lead","cognito:groups":["admin"],"exp":$futureExp}""")
        val adminSession = AwsGatewayClient.buildSessionFromTokens(adminJwt, "acc")
        assertTrue(adminSession.isAdmin)
        assertFalse(adminSession.isExpired())
        assertEquals("admin-1", adminSession.sub)

        val pastExp = (System.currentTimeMillis() / 1000L) - 60L
        val expiredJwt = makeJwt("""{"sub":"u-1","email":"old@example.com","exp":$pastExp}""")
        val expiredSession = AwsGatewayClient.buildSessionFromTokens(expiredJwt, "acc")
        assertTrue(expiredSession.isExpired())

        // Mock OkHttp client testing admin overview, reports, and 401 auto-sign-out
        val mockHttp = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val req = chain.request()
                val path = req.url.encodedPath
                val (code, jsonBody) = when {
                    path == "/v1/admin/overview" -> 200 to """{"metrics":{"totalUsers":8,"activeUsers":7,"suspendedUsers":1,"adminUsers":1,"totalTrips":4,"totalSpots":77,"hiddenSpots":0,"totalThreads":72,"hiddenThreads":0,"openReports":2},"recentAudit":[]}"""
                    path == "/v1/reports" -> 201 to """{"report":{"reportId":"rep-9","targetType":"spot","targetId":"spot-1","reason":"Closed venue","details":"","reporterSub":"admin-1","reporterName":"Ops Lead","status":"open","createdAt":"2026-12-19T10:00:00Z"}}"""
                    path == "/v1/trips" -> 401 to """{"error":{"code":"UNAUTHORIZED","message":"expired","consumerMessage":"Please sign in to continue."}}"""
                    else -> 404 to "{}"
                }
                Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(code)
                    .message("OK")
                    .body(jsonBody.toResponseBody("application/json".toMediaType()))
                    .build()
            }
            .build()

        val configured = AwsGatewayClient(
            context = context,
            apiBaseUrlOverride = "https://api.jaaukya.test",
            cognitoClientIdOverride = "client-test",
            httpClient = mockHttp,
        )
        configured.signOut()
        // Without session -> 401 UNAUTHORIZED
        val noSessionRes = configured.fetchAdminOverview()
        assertTrue(noSessionRes.isFailure)
        assertEquals(401, (noSessionRes.exceptionOrNull() as? ConsumerApiException)?.statusCode)

        // With valid admin session -> admin overview and reporting succeed
        configured.saveSession(adminSession)
        val ov = configured.fetchAdminOverview().getOrThrow()
        assertEquals(8, ov.metrics.totalUsers)
        assertEquals(2, ov.metrics.openReports)

        val rep = configured.submitReport(CreateReportRequest("spot", "spot-1", "IN-HP", "Closed venue")).getOrThrow()
        assertEquals("rep-9", rep.reportId)

        // HTTP 401 evicts stored session immediately
        val unauthTrips = configured.fetchTrips()
        assertTrue(unauthTrips.isFailure)
        assertNull(configured.currentSession())
    }
}
