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
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Base64
import android.view.inspector.WindowInspector
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w412dp-h892dp-xxhdpi")
class ScreenshotTest {
    @get:Rule val compose = createEmptyComposeRule()

    @After
    fun tearDown() {
        MainActivity.testGatewayFactory = null
    }

    private fun snap(activity: MainActivity, name: String) {
        compose.waitForIdle()
        ShadowLooper.idleMainLooper()
        val view = WindowInspector.getGlobalWindowViews()
            .lastOrNull { it.width > 0 && it.height > 0 }
            ?: activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val directory = File(requireNotNull(System.getProperty("screenshots.dir"))).apply { mkdirs() }
        File(directory, name).outputStream().use {
            check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
    }

    private fun makeJwt(payloadJson: String): String {
        val h = Base64.encodeToString("""{"alg":"RS256"}""".toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val p = Base64.encodeToString(payloadJson.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        return "$h.$p.sig"
    }

    @Test
    fun capturesFailClosedServiceUnavailableGate() {
        MainActivity.testGatewayFactory = { ctx ->
            AwsGatewayClient(context = ctx, apiBaseUrlOverride = "", cognitoClientIdOverride = "")
        }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            compose.onNodeWithText("Service Unavailable").assertIsDisplayed()
            scenario.onActivity { snap(it, "service_unavailable.png") }
        }
    }

    @Test
    fun capturesMandatoryAuthGate() {
        MainActivity.testGatewayFactory = { ctx ->
            AwsGatewayClient(
                context = ctx,
                apiBaseUrlOverride = "https://api.jaaukya.test",
                cognitoClientIdOverride = "client-test",
            ).apply { signOut() }
        }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            compose.onNodeWithText("Jaau Kya?").assertIsDisplayed()
            compose.onAllNodesWithText("Sign in").onFirst().assertIsDisplayed()
            scenario.onActivity { snap(it, "auth_gate.png") }
        }
    }

    @Test
    fun capturesAuthenticatedJourneyAndAdminPortal() {
        val apiJson = AwsGatewayClient.createApiJson()
        val seededProfile = UserProfile(
            userSub = "admin-1",
            displayName = "Rohan Verma",
            email = "ops@jaaukya.in",
            role = "admin",
            accountStatus = "active",
            homeCity = "Bengaluru",
            homeRegionCode = "IN-KA",
            preferredLanguage = "en-IN",
            onboardingCompleted = true,
            updatedAt = "2026-12-19T12:00:00Z",
        )
        val circleList = listOf(
            CircleContact(
                connectionId = "c-1",
                displayName = "Maa",
                phone = "+91 9811122233",
                relation = "parent",
                role = "parent",
            ),
            CircleContact(
                connectionId = "c-2",
                displayName = "Kabir",
                phone = "+91 9822233344",
                relation = "friend",
                role = "traveler",
            ),
        )

        MainActivity.testGatewayFactory = { ctx ->
            val seededManali = SeedRepository.createTripFromRegionTemplate(ctx, "IN-HP")
                .copy(id = "trip-manali-1", revision = 1)
            val apSpots = SeedRepository.load(ctx).spots.filter { it.regionCode == "IN-AP" }
            val apThreads = SeedRepository.load(ctx).communityThreads.filter { it.regionCode == "IN-AP" }
            val apEvents = SeedRepository.eventsForRegion(ctx, "IN-AP")

            val mockHttp = OkHttpClient.Builder()
                .addInterceptor { chain ->
                    val req = chain.request()
                    val path = req.url.encodedPath
                    val bodyJson = when {
                        path == "/v1/profile" -> """{"profile":${apiJson.encodeToString(seededProfile)},"exists":true}"""
                        path == "/v1/circle" -> """{"connections":${apiJson.encodeToString(circleList)}}"""
                        path == "/v1/trips" -> """{"trips":[${apiJson.encodeToString(seededManali)}]}"""
                        path == "/v1/regions/IN-AP/spots" -> """{"spots":${apiJson.encodeToString(apSpots)}}"""
                        path == "/v1/regions/IN-AP/threads" -> """{"threads":${apiJson.encodeToString(apThreads)}}"""
                        path.startsWith("/v1/regions/") && path.endsWith("/threads") -> """{"threads":${apiJson.encodeToString(apThreads)}}"""
                        path == "/v1/events" -> apiJson.encodeToString(
                            UpcomingEventsResponse(
                                regionCode = "IN-AP",
                                regionName = "Andhra Pradesh",
                                events = apEvents,
                            )
                        )
                        path == "/v1/admin/overview" -> apiJson.encodeToString(
                            AdminOverviewResponse(
                                metrics = AdminMetrics(
                                    totalUsers = 14,
                                    activeUsers = 13,
                                    suspendedUsers = 1,
                                    adminUsers = 1,
                                    totalTrips = 6,
                                    totalSpots = 77,
                                    hiddenSpots = 1,
                                    totalThreads = 72,
                                    hiddenThreads = 0,
                                    openReports = 1,
                                ),
                                recentAudit = listOf(
                                    AdminAuditEntry(
                                        auditId = "aud-1",
                                        actorSub = "admin-1",
                                        actorEmail = "ops@jaaukya.in",
                                        actorName = "Rohan Verma",
                                        action = "REPORT_HIDE",
                                        targetType = "thread",
                                        targetId = "thread-promo-1",
                                        reason = "Removed commercial tour operator ad",
                                        createdAt = "2026-12-19T11:30:00Z",
                                    )
                                ),
                            )
                        )
                        path == "/v1/admin/moderation" -> apiJson.encodeToString(
                            AdminModerationResponse(
                                reports = listOf(
                                    ContentReport(
                                        reportId = "rep-1",
                                        targetType = "thread",
                                        targetId = "thread-promo-2",
                                        regionCode = "IN-HP",
                                        reason = "Commercial promotion",
                                        details = "External cab agency solicitation",
                                        reporterSub = "u-2",
                                        reporterName = "Meera",
                                        status = "open",
                                        createdAt = "2026-12-19T11:45:00Z",
                                    )
                                ),
                                spots = apSpots.take(1),
                                threads = apThreads.take(1),
                            )
                        )
                        path == "/v1/admin/users" -> """{"users":[${apiJson.encodeToString(seededProfile)}]}"""
                        path == "/v1/admin/audit" -> """{"audits":[]}"""
                        else -> "{}"
                    }
                    Response.Builder()
                        .request(req)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .body(bodyJson.toResponseBody("application/json".toMediaType()))
                        .build()
                }
                .build()

            val futureExp = (System.currentTimeMillis() / 1000L) + 3600L
            val adminJwt = makeJwt("""{"sub":"admin-1","email":"ops@jaaukya.in","name":"Rohan Verma","cognito:groups":["admin"],"exp":$futureExp}""")
            AwsGatewayClient(
                context = ctx,
                apiBaseUrlOverride = "https://api.jaaukya.test",
                cognitoClientIdOverride = "client-test",
                httpClient = mockHttp,
            ).apply {
                saveSession(AwsGatewayClient.buildSessionFromTokens(adminJwt, "acc-token"))
            }
        }

        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            // 1. Authenticated Home Shelf with realistic Manali Winter Break trip
            compose.waitUntil(5000) {
                compose.onAllNodesWithText("Manali Winter Break").fetchSemanticsNodes().isNotEmpty()
            }
            scenario.onActivity { snap(it, "home.png") }

            // 2. Trip Detail (Hero art, Map card, Route & Snapshot, Maps/Calendar/Share pills)
            compose.onAllNodesWithText("Show details").onFirst().performClick()
            compose.onNodeWithText("Planned route").performScrollTo().assertIsDisplayed()
            scenario.onActivity { snap(it, "detail.png") }

            // 3. Return Home -> Explore 36 Indian States & UTs
            compose.onNodeWithContentDescription("All trips").performScrollTo().performClick()
            compose.onNodeWithText("Explore").performClick()
            compose.onNodeWithText("Explore India").assertIsDisplayed()
            scenario.onActivity { snap(it, "explore.png") }

            // 4. Region Detail & Spots (honest "New" badge, Maps, Share, Report, Save)
            compose.onNodeWithText("Andhra Pradesh").performClick()
            compose.onNodeWithText("Amaravati", substring = true).assertIsDisplayed()
            scenario.onActivity { snap(it, "region_detail.png") }
            compose.onNodeWithText("Spots", substring = true).performClick()
            scenario.onActivity { snap(it, "region_spots.png") }

            // 5. Admin Control Portal (Role-Gated Native Android Control Portal)
            compose.onNodeWithContentDescription("Back to Explore").performClick()
            compose.onNodeWithText("Admin").performClick()
            compose.waitUntil(5000) {
                compose.onAllNodesWithText("REPORT_HIDE").fetchSemanticsNodes().isNotEmpty()
            }
            scenario.onActivity { snap(it, "admin_portal.png") }
            compose.onNodeWithText("Moderation (1)").performClick()
            compose.waitUntil(5000) {
                compose.onAllNodesWithText("Commercial promotion").fetchSemanticsNodes().isNotEmpty()
            }
            scenario.onActivity { snap(it, "admin_moderation.png") }

            // 6. Profile Screen (Signed in, Admin Portal CTA, Friends & Circle shortcut)
            compose.onNodeWithText("Profile").performClick()
            compose.onNodeWithText("Friends & Circle").performScrollTo().assertIsDisplayed()
            scenario.onActivity { snap(it, "profile.png") }
        }
    }
}
