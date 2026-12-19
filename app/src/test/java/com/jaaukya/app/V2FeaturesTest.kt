package com.jaaukya.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.CalendarContract
import android.provider.ContactsContract
import androidx.core.content.IntentCompat
import androidx.test.core.app.ApplicationProvider
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.network.ConsumerApiException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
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
}
