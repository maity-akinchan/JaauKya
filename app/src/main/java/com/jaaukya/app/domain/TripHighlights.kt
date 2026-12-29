package com.jaaukya.app.domain

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*

internal enum class HighlightTone { GOOD, ATTENTION, NEUTRAL }

internal data class TripHighlightCard(
    val id: String,
    val tone: HighlightTone,
    val label: String,
    val value: String,
    val detail: String,
    val badge: String?,
    val prompt: String,
)

internal data class TripAttentionItem(
    val id: String,
    val label: String,
    val prompt: String,
)

internal data class TripReviewBrief(
    val readinessScore: Int,
    val readinessLabel: String,
    val headline: String,
    val answeredCount: Int,
    val totalChecks: Int,
    val travelerCount: Int,
    val highlights: List<TripHighlightCard>,
    val attentionItems: List<TripAttentionItem>,
    val quickPrompts: List<String>,
)

/**
 * Deterministic, privacy-respecting trip review brief & highlight cards for Android.
 * Mirrors shared/src/trip-highlights.ts so Web and Android present consistent summaries.
 */
internal fun buildTripReviewBrief(
    trip: Trip,
    includeCosts: Boolean = true,
    diffSincePrevious: Diff? = null,
): TripReviewBrief {
    val plan = trip.plan
    val going = trip.people
    val travelerCount = going.size.takeIf { it > 0 } ?: trip.members.size
    val cost = if (includeCosts) trip.cost else null

    val stayName = plan.stay.trim().ifEmpty {
        plan.itinerary.firstOrNull { it.category == "stay" }?.title?.trim().orEmpty()
    }
    val hasStay = stayName.isNotEmpty()
    val hasReturn = plan.bus.isNotBlank() || plan.departure.isNotBlank()
    val hasBackup = plan.backupStay.isNotBlank() || plan.backupRoute.isNotBlank() || plan.backup.isNotBlank()

    val visibleTasks = trip.tasks.filter { it.visible }
    var answeredCount = 0
    var recheckCount = 0
    val openQuestions = mutableListOf<String>()
    visibleTasks.forEach { task ->
        val st = trip.status(task)
        if (st == "Answered") {
            answeredCount++
        } else {
            if (st == "Check again") recheckCount++
            if (task.question.isNotBlank()) openQuestions.add(task.question.trim())
        }
    }
    val totalChecks = visibleTasks.size
    val openCount = totalChecks - answeredCount

    var score = 0
    val maxPoints = if (includeCosts) 100 else 85
    if (hasStay) score += 20
    if (hasReturn) score += 20
    if (hasBackup) score += 15
    val shortBy = plan.shortBy
    if (shortBy == 0) score += 10
    else if (shortBy == null && hasReturn) score += 5
    score += if (totalChecks > 0) ((answeredCount.toDouble() / totalChecks) * 20).toInt() else 10
    if (includeCosts && cost != null) {
        val share = cost.shares.firstOrNull()
        if (share != null && cost.missing.isEmpty()) score += 15
        else if (share != null) score += 8
    }
    val readinessScore = ((score.toDouble() / maxPoints) * 100).toInt().coerceIn(0, 100)
    val readinessLabel = when {
        readinessScore >= 80 -> "Ready to review"
        readinessScore >= 50 -> "Mostly set"
        else -> "Needs details"
    }

    val highlights = mutableListOf<TripHighlightCard>()
    val attention = mutableListOf<TripAttentionItem>()

    val stayMeta = listOfNotNull(
        plan.nights.takeIf { it > 0 }?.let { "$it ${if (it == 1) "night" else "nights"}" },
        plan.rooms.takeIf { it > 0 }?.let { "$it ${if (it == 1) "room" else "rooms"}" },
        plan.backupStay.trim().takeIf { it.isNotEmpty() }?.let { "Backup: $it" },
    ).joinToString(" · ")

    highlights.add(
        TripHighlightCard(
            id = "stay",
            tone = if (hasStay) HighlightTone.GOOD else HighlightTone.ATTENTION,
            label = "Stay & rooms",
            value = if (hasStay) stayName else "Stay undecided",
            detail = stayMeta.ifEmpty { "No room count recorded yet" },
            badge = if (hasStay) (if (plan.backupStay.isNotBlank()) "Plan B set" else "Recorded") else "Pending",
            prompt = if (hasStay) "Tell me about the stay at $stayName and any backup stay." else "Has the group shortlisted a stay yet?",
        )
    )
    if (!hasStay) {
        attention.add(TripAttentionItem("missing-stay", "Stay is not finalized yet", "Has the group shortlisted a stay yet?"))
    }

    val returnSummary = listOf(plan.bus.trim(), plan.departure.trim()).filter { it.isNotEmpty() }.joinToString(" · ")
    val tightBuffer = shortBy != null && shortBy > 0
    val returnDetail = when {
        tightBuffer -> "Runs $shortBy min tight · finish by ${plan.latestEnd}"
        shortBy == 0 && plan.latestEnd.isNotEmpty() -> "Buffer fits · latest outing end ${plan.latestEnd}"
        plan.backupRoute.isNotBlank() -> "Backup route: ${plan.backupRoute.trim()}"
        else -> "${plan.itinerary.size} planned ${if (plan.itinerary.size == 1) "stop" else "stops"}"
    }
    highlights.add(
        TripHighlightCard(
            id = "return",
            tone = if (!hasReturn || tightBuffer) HighlightTone.ATTENTION else HighlightTone.GOOD,
            label = "Return & timing",
            value = returnSummary.ifEmpty { "Return undecided" },
            detail = returnDetail,
            badge = when {
                tightBuffer -> "Tight buffer"
                hasReturn -> "Scheduled"
                else -> "Pending"
            },
            prompt = if (tightBuffer) "Is there enough buffer time before the return departure?" else "What is the return transport and departure timing?",
        )
    )
    if (!hasReturn) {
        attention.add(TripAttentionItem("missing-return", "Return transport or departure time not set", "What is the return transport and departure timing?"))
    } else if (tightBuffer) {
        attention.add(TripAttentionItem("timing-shortfall", "Outing runs $shortBy min past return buffer (finish by ${plan.latestEnd})", "Can we adjust the return time or finish the outing earlier?"))
    }

    val backupEntries = listOfNotNull(
        plan.backup.trim().takeIf { it.isNotEmpty() }?.let { it to "Indoor: $it" },
        plan.backupStay.trim().takeIf { it.isNotEmpty() }?.let { it to "Stay: $it" },
        plan.backupRoute.trim().takeIf { it.isNotEmpty() }?.let { it to "Route: $it" },
    )
    highlights.add(
        TripHighlightCard(
            id = "backup",
            tone = if (hasBackup) HighlightTone.GOOD else HighlightTone.NEUTRAL,
            label = "Prepared Plan B",
            value = backupEntries.firstOrNull()?.first ?: "No backup recorded",
            detail = when {
                backupEntries.size > 1 -> backupEntries.drop(1).joinToString(" · ") { it.second }
                hasBackup -> "Ready if plans shift"
                else -> "Ask what the group will do if plans change"
            },
            badge = if (hasBackup) "${backupEntries.size} ready" else "Optional",
            prompt = "What is the backup plan if the schedule or weather changes?",
        )
    )

    if (includeCosts && cost != null) {
        val share = cost.shares.minOrNull()
        val missingCount = cost.missing.size
        val overBudget = share != null && trip.budget > 0L && share > trip.budget
        val budgetDetail = when {
            missingCount > 0 -> "$missingCount ${if (missingCount == 1) "quote" else "quotes"} pending (${cost.missing.take(2).joinToString(", ")})"
            trip.budget > 0L && share != null -> if (overBudget) "Above ${money(trip.budget)} target" else "Within ${money(trip.budget)} target"
            else -> "${plan.prices.size} quoted ${if (plan.prices.size == 1) "item" else "items"}"
        }
        highlights.add(
            TripHighlightCard(
                id = "budget",
                tone = if (overBudget || missingCount > 0 || share == null) HighlightTone.ATTENTION else HighlightTone.GOOD,
                label = "Budget per person",
                value = share?.let { money(it) } ?: "Quotes pending",
                detail = budgetDetail,
                badge = when {
                    overBudget -> "Over target"
                    missingCount > 0 -> "$missingCount pending"
                    share != null -> "Quoted"
                    else -> "Pending"
                },
                prompt = "Break down the per-person budget and any missing quotes.",
            )
        )
        if (missingCount > 0) {
            attention.add(TripAttentionItem("missing-quotes", "$missingCount expense ${if (missingCount == 1) "quote is" else "quotes are"} pending", "Which trip costs are still waiting for a quote?"))
        } else if (overBudget) {
            attention.add(TripAttentionItem("over-budget", "Estimate (${money(share!!)}) is above ${money(trip.budget)} target", "Why is the trip estimate above the target budget?"))
        }
    } else {
        highlights.add(
            TripHighlightCard(
                id = "group",
                tone = if (travelerCount > 0) HighlightTone.NEUTRAL else HighlightTone.ATTENTION,
                label = "Travel group",
                value = "$travelerCount ${if (travelerCount == 1) "traveler" else "travelers"}",
                detail = if (going.isNotEmpty()) going.take(3).joinToString(", ") { it.name } + if (going.size > 3) " +${going.size - 3}" else "" else "Names hidden in this share",
                badge = "Costs hidden",
                prompt = "Who is going on this trip?",
            )
        )
    }

    if (totalChecks > 0) {
        highlights.add(
            TripHighlightCard(
                id = "checks",
                tone = if (openCount == 0) HighlightTone.GOOD else HighlightTone.ATTENTION,
                label = "Group checks",
                value = "$answeredCount / $totalChecks answered",
                detail = when {
                    recheckCount > 0 -> "$recheckCount marked “Check again”"
                    openCount > 0 -> "Open: ${openQuestions.firstOrNull() ?: "$openCount unanswered"}"
                    else -> "All shared checks have recorded answers"
                },
                badge = if (openCount == 0) "Complete" else "$openCount open",
                prompt = openQuestions.firstOrNull() ?: "Summarize the answered checks for this trip.",
            )
        )
        if (recheckCount > 0) {
            attention.add(TripAttentionItem("recheck-tasks", "$recheckCount ${if (recheckCount == 1) "check needs" else "checks need"} reconfirmation", "Which checklist items need to be checked again?"))
        } else if (openCount > 0 && openQuestions.isNotEmpty()) {
            attention.add(TripAttentionItem("open-checks", "$openCount open ${if (openCount == 1) "check" else "checks"}: ${openQuestions.first()}", openQuestions.first()))
        }
    }

    diffSincePrevious?.again?.firstOrNull()?.let { q ->
        attention.add(0, TripAttentionItem("diff-again", "Reconfirm after update: $q", q))
    }

    val nightsPart = if (plan.nights > 0) "${plan.nights}-night " else ""
    val destPart = trip.destination.trim().ifEmpty { trip.title.trim() }.ifEmpty { "trip" }
    val headline = listOfNotNull(
        "${nightsPart}${destPart} plan for $travelerCount ${if (travelerCount == 1) "traveler" else "travelers"}",
        if (hasStay && hasBackup) "stay & Plan B set" else if (hasStay) "stay recorded" else "stay pending",
        if (totalChecks > 0) (if (openCount == 0) "all checks answered" else "$openCount ${if (openCount == 1) "check" else "checks"} open") else null,
    ).joinToString(" · ")

    val quickPrompts = buildList {
        attention.forEach { if (it.prompt.isNotBlank() && it.prompt !in this) add(it.prompt) }
        val stayPrompt = if (hasStay) "Check details about $stayName" else "Has a stay been shortlisted?"
        if (stayPrompt !in this) add(stayPrompt)
        val backupPrompt = "What is the backup plan if things change?"
        if (backupPrompt !in this) add(backupPrompt)
        val extra = if (includeCosts) "Break down the per-person budget." else "What is the return timing?"
        if (extra !in this) add(extra)
    }.take(4)

    return TripReviewBrief(
        readinessScore = readinessScore,
        readinessLabel = readinessLabel,
        headline = headline,
        answeredCount = answeredCount,
        totalChecks = totalChecks,
        travelerCount = travelerCount,
        highlights = highlights,
        attentionItems = attention.take(4),
        quickPrompts = quickPrompts,
    )
}
