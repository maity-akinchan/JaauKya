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
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class ModelTest {
    private val original = sampleTrips().first()
    private val heat = original.tasks.first()
    private val fare = original.tasks.single { it.question.contains("fare") }

    @Test fun swappingStaysPreservesTheFareAndHistory() {
        val cheaper = original.choose(1)
        assertEquals(760000L, original.cost.shares.first())
        assertEquals(720000L, cheaper.cost.shares.first())
        assertEquals("Check again", cheaper.status(heat))
        assertEquals("Answered", cheaper.status(fare))
        assertTrue(heat.question in cheaper.diff(original).again)
        assertTrue(fare.question in cheaper.diff(original).still)
        val changed = cheaper.answer(heat, "No heaters", "Reception", result = "Doesn't fit")
        val current = changed.tasks.first()
        assertEquals(2, current.answers.size)
        assertEquals("Doesn't fit", changed.status(current))
        assertTrue(current in changed.open)
        assertEquals("Answered", original.copy(title = "New title").status(heat))
    }

    @Test fun partySizeInvalidatesOnlyOccupancyDependentCosts() {
        val three = original.copy(members = original.members.dropLast(1))
        assertEquals(listOf(520000L, 520000L, 520000L), three.cost.shares)
        assertTrue("Rooms" in three.cost.missing)
        assertEquals("Answered", three.status(heat))
        assertEquals("Answered", three.status(fare))
        assertEquals("Check again", three.status(three.tasks.single { it.item == "Occupancy" }))
    }

    @Test fun noFareCarryOverOnEitherDraftOrDirectEdit() {
        val edited = original.withPlan(original.plan.copy(departure = "15:30"))
        for (trip in listOf(original.choose(2), edited)) {
            assertTrue("Return bus" in trip.cost.missing)
            assertEquals(610000L, trip.cost.shares.first())
            assertEquals("Check again", trip.status(fare))
            assertEquals("Answered", trip.status(heat))
        }
        assertTrue(original.copy(dates = "New dates").cost.missing.contains("Rooms"))
    }

    @Test fun groupPricesAndRemaindersBalanceToThePaise() {
        val prices = priceUnits.map { Price(it, 1L, it) }
        val priced = original.withPlan(original.plan.copy(prices = prices, rooms = 2, nights = 3))
        assertEquals(4L + 6 + 2 + 3 + 1, priced.cost.total)
        val split = priced.withPlan(priced.plan.copy(prices = listOf(Price("Cab", 101L, "Group"))))
        assertEquals(listOf(26L, 25L, 25L, 25L), split.cost.shares)
        assertEquals(split.cost.total, split.cost.shares.sum())
        assertTrue(split.copy(members = emptyList()).cost.shares.isEmpty())
        assertTrue(Trip().cost.missing.isNotEmpty())
    }

    @Test fun timingConflictUsesEnteredTravelAndAllowance() {
        val plan = original.plan
        assertEquals(15, plan.shortBy)
        assertEquals("15:45", plan.latestEnd)
        assertEquals(0, plan.copy(end = plan.latestEnd).shortBy)
        assertNull(plan.copy(end = "25:00").shortBy)
    }

    @Test fun oldFeedbackDoesNotMoveAndRevocationPreventsFurtherResponses() {
        val ask = Feedback("Stay", "Does the room have heating?")
        val first = original.publish().respond(1, ask)
        val next = first.choose(1).publish()
        assertEquals("Stay A", next.versions.first().trip.plan.stay)
        assertEquals(listOf(ask), next.versions.first().feedback)
        assertTrue(next.versions.last().feedback.isEmpty())
        val snapshot = next.versions.last().trip
        assertNull(snapshot.tasks.first().answer)
        assertEquals("Check again", snapshot.status(snapshot.tasks.first()))
        val revoked = next.revoke(1)
        assertEquals(revoked, revoked.respond(1, ask))
        assertEquals(next, Json.decodeFromString<Trip>(Json.encodeToString(next)))
    }

    @Test fun familyProjectionExcludesPrivateData() {
        val trip = original.copy(tasks = original.tasks + Task("private task", visible = false),
            checkIns = listOf("private message"))
            .withPlan(original.plan.copy(prices = original.plan.prices.map { it.copy(link = "private quote") }))
            .publish().respond(1, Feedback("Stay", "private question"))
            .publish("Dad", names = false)
        val snapshot = trip.versions.last().trip
        assertFalse(Json.encodeToString(snapshot).contains("private"))
        assertEquals(1, snapshot.options.size)
        assertEquals(original.cost, snapshot.cost)
        assertFalse(Json.encodeToString(snapshot).contains("Riya"))
        val hidden = trip.publish(costs = false).versions.last().trip
        assertTrue(hidden.plan.prices.isEmpty())
        assertTrue(hidden.tasks.all { it.answer == null })
        assertEquals(0L, hidden.budget)
    }

    @Test fun expiredOrUnconfirmedAnswersStayOpen() {
        val expired = original.answer(heat, "Reported", "Phone", expiry = "2000-01-01")
        assertEquals("Check again", expired.status(expired.tasks.first()))
        val unsure = original.answer(heat, "", "Phone", result = "Couldn't confirm")
        assertTrue(unsure.tasks.first() in unsure.open)
    }

    @Test fun localConcernMatcherGroundsRecordedAndUnconfirmedQueries() {
        val recorded = matchConcernLocally(original, "Hotel mein heater hai kya?", "hinglish")
        assertEquals("RECORDED", recorded.groundingStatus)
        assertEquals(1, recorded.citations.size)
        assertEquals("Riya", recorded.citations.first().owner)

        val unconfirmed = matchConcernLocally(original, "Is there a pharmacy nearby?", "en-IN")
        assertEquals("UNCONFIRMED", unconfirmed.groundingStatus)
        assertNotNull(unconfirmed.suggestedChecklistTask)

        val bengaliTime = matchConcernLocally(original, "সন্ধ্যা পাঁচটার মধ্যে ফিরে এসো", "bn-IN")
        assertEquals("TIMING_CONFLICT", bengaliTime.groundingStatus)
        assertNotNull(bengaliTime.suggestedChangePreview)
        assertEquals("সন্ধ্যা পাঁচটার মধ্যে ফিরে এসো", bengaliTime.suggestedChangePreview?.requestedValue)

        val stayOverview = matchConcernLocally(original, "Tell me about the stay at Stay A and any backup stay.", "en-IN")
        assertEquals("RECORDED", stayOverview.groundingStatus)
        assertTrue(stayOverview.answerSummary.contains("Stay A"))

        val groupOverview = matchConcernLocally(original, "Who is going on this trip?", "en-IN")
        assertEquals("RECORDED", groupOverview.groundingStatus)
        assertTrue(groupOverview.answerSummary.contains("Aanya"))

        val backupOverview = matchConcernLocally(original, "What is the backup plan if the schedule or weather changes?", "en-IN")
        assertEquals("RECORDED", backupOverview.groundingStatus)
        assertFalse(backupOverview.answerSummary.lowercase().contains("safe"))
        val hidden = original.copy(tasks = listOf(heat.copy(answers = emptyList(), frozenStatus = "Answered")))
        assertEquals("UNCONFIRMED", matchConcernLocally(hidden, "Is heating available?").groundingStatus)
        val change = matchConcernLocally(original, "Please return by 4:30 pm")
        assertEquals("Please return by 4:30 pm", change.suggestedChangePreview?.requestedValue)
    }
}
