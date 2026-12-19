package com.jaaukya.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.inspector.WindowInspector
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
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
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    private fun snap(name: String) {
        compose.waitForIdle()
        ShadowLooper.idleMainLooper()
        val view = WindowInspector.getGlobalWindowViews()
            .lastOrNull { it.width > 0 && it.height > 0 }
            ?: compose.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val directory = File(requireNotNull(System.getProperty("screenshots.dir"))).apply { mkdirs() }
        File(directory, name).outputStream().use {
            check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
    }

    @Test
    fun capturesFullUserJourney() {
        // 0. Multi-step Onboarding Wizard (Step 1 Welcome -> Step 2 Role -> Step 3 About -> Step 4 Circle)
        compose.onNodeWithText("Welcome to Jaau Kya?").assertIsDisplayed()
        snap("onboarding.png")

        compose.onNodeWithText("Get started").performClick()
        compose.onNodeWithText("How are you joining?").assertIsDisplayed()
        snap("onboarding_role.png")

        compose.onNodeWithText("Continue").performClick()
        compose.onNodeWithText("A little about you").assertIsDisplayed()

        compose.onNodeWithText("Continue").performClick()
        compose.onNodeWithText("Your circle").assertIsDisplayed()
        snap("onboarding_circle.png")

        compose.onNodeWithText("Start exploring").performClick()

        // 1. Home Shelf (Featured trip + My Trips grid + search + dark filter pills)
        compose.onNodeWithText("Manali").assertIsDisplayed()
        snap("home.png")

        // 2. Trip Detail (Hero art, overlapping sheet, Route Sketch + Trip Snapshot)
        compose.onAllNodesWithText("Show details").onFirst().performClick()
        compose.onNodeWithText("Planned route").assertIsDisplayed()
        compose.onNodeWithText("Trip snapshot").assertIsDisplayed()
        snap("detail.png")

        // 3. Plan & What Changed? tab
        compose.onNodeWithText("Plan").performClick()
        compose.onAllNodesWithText("Stay A").onFirst().assertIsDisplayed()
        snap("plan.png")

        // 3b. Open "What changes?" diff dialog comparing Stay A -> Stay B
        compose.onAllNodesWithText("Stay B").onFirst().performClick()
        compose.onNodeWithText("What changes?").assertIsDisplayed()
        snap("plan_diff.png")
        compose.onNodeWithText("Keep current").performClick()

        // 4. Smart Checklist tab
        compose.onAllNodesWithText("Checks").onLast().performClick()
        compose.onNodeWithText("Trip checks").assertIsDisplayed()
        snap("checks.png")

        // 5. Family tab & Swipeable Family Deck
        compose.onNodeWithText("Family").performClick()
        compose.onNodeWithText("Show my family").assertIsDisplayed()
        snap("family.png")

        compose.onNodeWithText("Preview deck").performClick()
        compose.onNodeWithText("Why we want to go").assertIsDisplayed()
        snap("family_deck.png")
        compose.onNodeWithContentDescription("Close deck").performClick()

        // 6. Return Home -> Explore 36 Indian States & UTs
        compose.onNodeWithContentDescription("All trips").performClick()
        compose.onNodeWithText("Explore").performClick()
        compose.onNodeWithText("Explore India").assertIsDisplayed()
        snap("explore.png")

        // 7. Dedicated Region Detail Screen (Andhra Pradesh)
        compose.onNodeWithText("Andhra Pradesh").performClick()
        compose.onNodeWithText("Amaravati", substring = true).assertIsDisplayed()
        snap("region_detail.png")

        compose.onNodeWithText("Spots", substring = true).performClick()
        snap("region_spots.png")

        // 8. Community Hub Screen
        compose.onNodeWithContentDescription("Back to Explore").performClick()
        compose.onNodeWithText("Community").performClick()
        compose.onNodeWithText("All 36 regions").assertIsDisplayed()
        snap("community.png")

        // 9. Profile & Family/Friends Circle Screen
        compose.onNodeWithText("Profile").performClick()
        compose.onNodeWithText("Family & Friends").assertIsDisplayed()
        snap("profile.png")
    }
}
