package com.jaaukya.app

import android.content.Context
import java.math.BigDecimal
import java.text.NumberFormat
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

internal fun newId() = UUID.randomUUID().toString()
fun now(): String = LocalDateTime.now().format(DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm", Locale.ENGLISH))

/** All prices and shares are integer paise. */
fun money(paise: Long): String = NumberFormat.getCurrencyInstance(Locale("en", "IN")).run {
    minimumFractionDigits = if (paise % 100L == 0L) 0 else 2
    format(BigDecimal.valueOf(paise, 2))
}

val priceUnits = listOf("Per person", "Per room/night", "Per room", "Per night", "Group")
val items = listOf("Stay", "Return", "Outing", "Group", "Budget", "Plan", "Pickup", "Occupancy", "Personal")
val tripCategories = listOf("All", "Winter", "Beach", "Heritage", "Hills", "Spiritual", "Nature", "Island")

@Serializable
data class ConcernCitation(
    val taskId: String,
    val question: String,
    val answerText: String,
    val owner: String,
    val source: String,
    val date: String,
)

@Serializable
data class SuggestedChecklistTask(
    val question: String,
    val item: String,
)

@Serializable
data class SuggestedChangePreview(
    val field: String,
    val currentValue: String,
    val requestedValue: String,
    val impactNote: String,
)

@Serializable
data class BackupOptionHighlight(
    val label: String,
    val detail: String,
    val reviewNote: String? = null,
)

@Serializable
data class ConcernAnalysis(
    val language: String = "en-IN",
    val groundingStatus: String = "UNCONFIRMED",
    val answerSummary: String = "",
    val citations: List<ConcernCitation> = emptyList(),
    val suggestedChecklistTask: SuggestedChecklistTask? = null,
    val suggestedChangePreview: SuggestedChangePreview? = null,
    val backupOptionHighlight: BackupOptionHighlight? = null,
    val followUpPrompts: List<String> = emptyList(),
    val modelSource: String = "deterministic-fallback",
)

@Serializable
data class Member(val name: String, val going: Boolean = true, val consent: Boolean = false, val userSub: String? = null)

@Serializable
data class PlaceAttachment(
    val id: String = newId(),
    val name: String,
    val kind: String = "stay",
    val isBackup: Boolean = false,
    val address: String = "",
    val mapUrl: String = "",
    val latitude: Double? = null,
    val longitude: Double? = null,
    val reviewUrl: String = "",
    val notes: String = "",
    val reviewSummary: String? = null,
    val reviewSourceUrl: String? = null,
)

@Serializable
data class GeoCoords(val lat: Double, val lng: Double)

@Serializable
data class Stop(
    val day: Int,
    val time: String,
    val title: String,
    val mapUrl: String? = null,
    val reviewUrl: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val placeId: String? = null,
    val category: String? = null,
    val cost: Long? = null,
    val notes: String? = null,
    val checkedInAt: String? = null,
)

@Serializable
data class Price(
    val label: String,
    val amount: Long?,
    val unit: String = "Per person",
    val date: String = "",
    val link: String = "",
    val item: String = "Other",
    val party: Int = 0,
    val scope: List<String> = emptyList()
)

@Serializable
data class Plan(
    val name: String = "Option A",
    val stay: String = "",
    val backupStay: String = "",
    val rooms: Int = 1,
    val nights: Int = 1,
    val bus: String = "",
    val backupRoute: String = "",
    val departure: String = "",
    val outing: String = "",
    val backup: String = "",
    val places: List<PlaceAttachment> = emptyList(),
    val itinerary: List<Stop> = emptyList(),
    val prices: List<Price> = emptyList(),
    val end: String = "",
    val transfer: Int = 45,
    val buffer: Int = 30
) {
    private fun minutes(value: String): Int? {
        val match = Regex("""([01]?\d|2[0-3]):([0-5]\d)""").matchEntire(value.trim()) ?: return null
        return match.groupValues[1].toInt() * 60 + match.groupValues[2].toInt()
    }

    private val cutoff: Int? get() = minutes(departure)?.minus(transfer)?.minus(buffer)
    val shortBy: Int? get() {
        val finish = minutes(end) ?: return null
        return (finish - (cutoff ?: return null)).coerceAtLeast(0)
    }
    val latestEnd: String get() {
        val limit = cutoff ?: return ""
        val time = Math.floorMod(limit, 1440)
        return "%02d:%02d".format(Locale.ROOT, time / 60, time % 60) +
            if (limit < 0) " the previous day" else ""
    }
}

@Serializable
data class Answer(
    val text: String,
    val source: String,
    val date: String,
    val result: String,
    val expiry: String,
    val owner: String,
    val scope: List<String>
)

@Serializable
data class Task(
    val question: String,
    val item: String = "Stay",
    val owner: String = "",
    val due: String = "",
    val required: Boolean = true,
    val visible: Boolean = true,
    val answers: List<Answer> = emptyList(),
    val id: String = newId(),
    val frozenStatus: String? = null
) {
    val answer: Answer? get() = answers.lastOrNull()
}

@Serializable
data class Feedback(val item: String, val text: String, val date: String = now(), val action: String = "Ask", val authorName: String? = null, val id: String? = null)

@Serializable
data class Version(
    val number: Int,
    val recipient: String,
    val note: String,
    val promise: String,
    val date: String,
    val trip: Trip,
    val feedback: List<Feedback> = emptyList(),
    val revoked: Boolean = false,
    val costs: Boolean = true,
    val recipientSub: String? = null,
)

data class Cost(val total: Long, val shares: List<Long>, val missing: List<String>)
@Serializable
data class Diff(val changed: List<String>, val again: List<String>, val still: List<String> = emptyList())

@Serializable
data class FamilyReview(
    val version: Version,
    val previousVersionNumber: Int? = null,
    val diffSincePrevious: Diff? = null,
)

@Serializable
data class Trip(
    val title: String = "",
    val origin: String = "",
    val destination: String = "",
    val dates: String = "",
    val budget: Long = 0,
    val reason: String = "",
    val art: Int = 0,
    val category: String = "Winter",
    val regionCode: String? = null,
    val isPredefined: Boolean = false,
    val templateId: String? = null,
    val heroPhotoUrl: String? = null,
    val originCoords: GeoCoords? = null,
    val destinationCoords: GeoCoords? = null,
    val members: List<Member> = listOf(Member("You", consent = true)),
    val options: List<Plan> = listOf(Plan()),
    val selected: Int = 0,
    val tasks: List<Task> = emptyList(),
    val versions: List<Version> = emptyList(),
    val checkIns: List<String> = emptyList(),
    val id: String = newId(),
    val revision: Int = 0,
    val startDate: String? = null,
    val endDate: String? = null,
) {
    val plan: Plan get() = options[selected]
    val people: List<Member> get() = members.filter { it.going }
    val open: List<Task> get() = tasks.filter { status(it) != "Answered" }

    fun choose(index: Int): Trip = if (index in options.indices) copy(selected = index) else this

    /** The snapshot of input values is part of the record, so switching back restores matching work. */
    private fun facts(item: String, p: Plan = plan): List<String> {
        val location = listOf(destination, dates)
        val room = location + p.stay
        val ride = location + listOf(origin, p.bus, p.departure)
        val occupancy = room + listOf(p.rooms.toString(), p.nights.toString(), people.size.toString())
        return when (item) {
            "Stay" -> room
            "Return" -> ride
            "Pickup" -> room + ride + listOf(p.transfer.toString(), p.buffer.toString())
            "Personal" -> emptyList()
            "Occupancy" -> occupancy
            "Group" -> people.map { it.name }.sorted()
            "Outing" -> location + listOf(p.outing, p.end, p.backup)
            "Budget" -> occupancy + ride + listOf(budget.toString(), p.outing) +
                p.prices.map { price ->
                    // Match shared computeFacts exactly, including JSON property order and null amounts.
                    kotlinx.serialization.json.buildJsonObject {
                        put("label", kotlinx.serialization.json.JsonPrimitive(price.label))
                        put("amount", kotlinx.serialization.json.JsonPrimitive(price.amount))
                        put("unit", kotlinx.serialization.json.JsonPrimitive(price.unit))
                        put("date", kotlinx.serialization.json.JsonPrimitive(price.date))
                        put("item", kotlinx.serialization.json.JsonPrimitive(price.item))
                        put("party", kotlinx.serialization.json.JsonPrimitive(price.party))
                    }.toString()
                }
            "Other" -> location + origin
            else -> occupancy + ride + facts("Outing", p) + facts("Group", p) +
                listOf(p.transfer.toString(), p.buffer.toString()) + p.itinerary.map { "${it.day}|${it.time}|${it.title}" }
        }
    }

    private fun priceFacts(price: Price, p: Plan): List<String> =
        facts(price.item, p) + if (price.item == "Stay") listOf(p.rooms.toString(), p.nights.toString()) else emptyList()

    fun withPlan(p: Plan): Trip {
        val priced = p.prices.map { price ->
            val old = plan.prices.firstOrNull { it == price }
            val scope = if (old == null) priceFacts(price, p)
                else old.scope.ifEmpty { priceFacts(old, plan) }
            price.copy(scope = scope)
        }
        return copy(options = options.mapIndexed { i, old -> if (i == selected) p.copy(prices = priced) else old })
    }

    fun amount(price: Price): Long? {
        val n = people.size
        if (n == 0 || (price.party != 0 && price.party != n)) return null
        if (price.scope.isNotEmpty() && price.scope != priceFacts(price, plan)) return null
        val value = price.amount?.takeIf { it >= 0 } ?: return null
        val count = when (price.unit) {
            "Per person" -> n.toLong()
            "Per room/night" -> plan.rooms.toLong() * plan.nights
            "Per room" -> plan.rooms.toLong()
            "Per night" -> plan.nights.toLong()
            "Group" -> 1L
            else -> return null
        }
        if (count <= 0 || value > Long.MAX_VALUE / count) return null
        return value * count
    }

    val cost: Cost get() {
        val n = people.size
        val missing = mutableListOf<String>()
        if (n == 0) missing += "Travelers"
        val stopsTotal = plan.itinerary.sumOf { it.cost ?: 0L }
        if (plan.prices.isEmpty() && stopsTotal == 0L) missing += "Trip costs"
        var total = stopsTotal
        for (price in plan.prices) {
            val value = amount(price)
            if (value == null || value > Long.MAX_VALUE - total) missing += price.label
            else total += value
        }
        // Only split once. Stable board order determines who takes the remaining paise.
        return Cost(total, List(n) { total / n + if (it < total % n) 1L else 0L }, missing)
    }

    private fun scope(task: Task): List<String> {
        val linked = when (task.item) {
            "Occupancy" -> plan.prices.filter { it.item == "Stay" && it.party > 0 }
            "Return" -> plan.prices.filter { it.item == "Return" }
            else -> emptyList()
        }
        val amounts = linked.flatMap { listOf(it.label, it.amount.toString(), it.unit, it.date) }
        return listOf(task.question, task.item) + facts(task.item) + amounts
    }

    fun answer(task: Task, text: String, source: String, date: String = now(),
               result: String = "Answered", expiry: String = ""): Trip {
        val record = Answer(text, source, date, result, expiry, task.owner, scope(task))
        return copy(tasks = tasks.map {
            if (it.id == task.id) task.copy(answers = it.answers + record) else it
        })
    }

    fun status(task: Task): String {
        task.frozenStatus?.let { return it }
        val answer = task.answer ?: return "Open"
        if (scope(task) != answer.scope || expired(answer.expiry)) return "Check again"
        return answer.result
    }

    fun diff(old: Trip): Diff {
        val changed = mutableListOf<String>()
        fun change(label: String, before: Any, after: Any) {
            if (before != after) changed += "$label · ${before.toString().ifBlank { "Pending" }} → ${after.toString().ifBlank { "Pending" }}"
        }
        change("Dates", old.dates, dates)
        change("From", old.origin, origin)
        change("Destination", old.destination, destination)
        change("Travelers", old.people.joinToString { it.name }, people.joinToString { it.name })
        change("Stay", old.plan.stay, plan.stay)
        change("Rooms", old.plan.rooms, plan.rooms)
        change("Nights", old.plan.nights, plan.nights)
        change("Return", old.plan.bus, plan.bus)
        change("Departure", old.plan.departure, plan.departure)
        change("Outing", old.plan.outing, plan.outing)
        change("Finish", old.plan.end, plan.end)
        change("Transfer (min)", old.plan.transfer, plan.transfer)
        change("Buffer (min)", old.plan.buffer, plan.buffer)
        change("Backup", old.plan.backup, plan.backup)
        if (old.plan.itinerary != plan.itinerary) changed += "Daily itinerary updated"
        change("Target", money(old.budget), money(budget))
        val before = old.cost
        val after = cost
        val previous = before.shares.firstOrNull()
        val current = after.shares.firstOrNull()
        if (previous != null && current != null && previous != current) {
            val delta = current - previous
            changed += "Known share · ${money(current)} (${if (delta > 0) "+" else ""}${money(delta)})"
        }
        if (before.missing != after.missing) changed +=
            "Missing prices · ${after.missing.joinToString().ifEmpty { "None" }}"
        if (old.plan.prices != plan.prices && previous == current) changed += "Cost breakdown updated"
        val again = mutableListOf<String>()
        val still = mutableListOf<String>()
        for (task in tasks) {
            val prior = old.tasks.find { it.id == task.id }
            when {
                status(task) == "Check again" -> again += task.question
                prior == null -> changed += "Added · ${task.question}"
                task.answer != prior.answer || status(task) != old.status(prior) ->
                    changed += "${task.question} · ${task.answer?.text ?: status(task)}"
                task.owner != prior.owner || task.due != prior.due ->
                    changed += "${task.question} · ${task.owner} ${task.due}"
                status(task) == "Answered" -> still += task.question
            }
        }
        old.tasks.filter { oldTask -> tasks.none { it.id == oldTask.id } }.forEach {
            changed += "Removed · ${it.question}"
        }
        return Diff(changed, again, still)
    }

    /** Only one option and the latest visible summaries cross the family boundary. */
    fun publish(recipient: String = "Mum", note: String = reason, names: Boolean = true,
                costs: Boolean = true, promise: String = ""): Trip {
        val group = people.mapIndexed { i, person ->
            person.copy(name = if (names && person.consent) person.name else "Traveler ${i + 1}")
        }
        fun alias(name: String): String {
            if (name.isBlank()) return ""
            return group.getOrNull(people.indexOfFirst { it.name == name })?.name ?: "Group member"
        }
        val summaries = tasks.filter { it.visible && (costs || it.item != "Budget") }.map { task ->
            val state = status(task)
            val answer = task.answer?.takeUnless { state == "Check again" || !costs }?.let {
                it.copy(owner = alias(it.owner), scope = emptyList(), source = "")
            }
            task.copy(owner = alias(task.owner), frozenStatus = state, answers = listOfNotNull(answer))
        }
        val prices = if (costs) plan.prices.map {
            it.copy(link = "", scope = emptyList(), amount = if (amount(it) == null) null else it.amount)
        } else emptyList()
        val snapshot = copy(members = group, tasks = summaries, options = listOf(plan.copy(prices = prices)),
            budget = if (costs) budget else 0, selected = 0, versions = emptyList(), reason = note,
            checkIns = emptyList())
        val number = (versions.maxOfOrNull { it.number } ?: 0) + 1
        val version = Version(number, recipient, note, promise, now(), snapshot, costs = costs)
        return copy(versions = versions + version)
    }

    fun respond(number: Int, feedback: Feedback) = copy(versions = versions.map {
        if (it.number == number && !it.revoked) it.copy(feedback = it.feedback + feedback) else it
    })

    fun revoke(number: Int) = copy(versions = versions.map {
        if (it.number == number) it.copy(revoked = true) else it
    })
}

private fun expired(value: String): Boolean {
    if (value.isBlank()) return false
    val today = LocalDate.now()
    val date = runCatching { LocalDate.parse(value) }.getOrNull() ?: runCatching {
        val dated = if (value.trim().split(" ").size == 2) "$value ${today.year}" else value
        LocalDate.parse(dated, DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH))
    }.getOrNull()
    return date == null || date.isBefore(today)
}

fun winterTasks(): List<Task> = listOf(
    Task("Does this room have heating?", "Stay"),
    Task("How much is heater rental, including taxes?", "Stay"),
    Task("Will these rooms fit everyone at the quoted rate?", "Occupancy"),
    Task("How far is the stay from the pickup point?", "Pickup"),
    Task("What are the seasonal opening hours?", "Outing"),
    Task("Where can we rent warm clothing?", "Outing", required = false),
    Task("Is there enough time to reach the bus?", "Pickup"),
    Task("What are the cancellation terms?", "Stay"),
    Task("Is our indoor alternative open and affordable?", "Outing"),
    Task("Who will check local road notices before departure?", "Return")
)

private fun manali(): Trip {
    val first = Plan(
        name = "Stay A", stay = "Stay A", rooms = 2, nights = 2,
        bus = "Manali to Delhi", departure = "17:00",
        outing = "Solang Valley", backup = "Lunch and games at the stay",
        itinerary = listOf(
            Stop(1, "09:00", "Arrive in Manali"),
            Stop(1, "12:00", "Check in and have lunch"),
            Stop(2, "10:00", "Solang Valley outing"),
            Stop(3, "11:00", "Mall Road and lunch"),
            Stop(3, "17:00", "Bus home to Delhi")
        ),
        prices = listOf(
            Price("Rooms", 240000L, "Per room/night", "18 Dec", item = "Stay", party = 4),
            Price("Return bus", 150000L, date = "18 Dec", item = "Return"),
            Price("Outbound bus", 150000L, date = "18 Dec"),
            Price("Food and local travel", 220000L),
            Price("Heater rental", null, "Group", item = "Stay")
        ),
        end = "16:00"
    )
    val cheaper = first.copy(name = "Stay B", stay = "Stay B", prices = first.prices.map {
        if (it.label == "Rooms") it.copy(amount = 200000L) else it
    })
    val earlier = first.copy(name = "Earlier bus", departure = "15:30", prices = first.prices.map {
        if (it.item == "Return") it.copy(amount = null, date = "") else it
    }, itinerary = first.itinerary.map { if (it.day == 3 && it.time == "17:00") it.copy(time = "15:30") else it })
    val winter = winterTasks()
    val tasks = listOf(
        winter[0].copy(owner = "Riya"),
        winter[1].copy(owner = "Riya", due = "20 Dec"),
        Task("Is the return pickup at the listed stop?", "Return", "Aman", "21 Dec"),
        winter[2].copy(owner = "Riya"),
        winter[3].copy(owner = "Dev"),
        Task("What is the return fare?", "Return", "Aman"),
        Task("When will I message home?", "Personal", "Aanya")
    )
    var trip = Trip(
        title = "Manali", origin = "Delhi", destination = "Manali", dates = "26–28 Dec",
        budget = 800000L, reason = "This is our last winter break together before placements.",
        members = listOf("Aanya", "Riya", "Aman", "Dev").map { Member(it, consent = true) },
        options = listOf(first, cheaper, earlier), tasks = tasks
    )
    for (i in trip.options.indices) trip = trip.choose(i).withPlan(trip.options[i])
    return trip.choose(0)
        .answer(tasks[0], "Reception says heating is available for an extra fee.", "Phone", "18 Dec")
        .answer(tasks[3], "Two rooms for four people at ₹9,600 for both nights.", "Phone", "18 Dec")
        .answer(tasks[4], "About 45 minutes to the listed stop.", "Local estimate", "18 Dec")
        .answer(tasks[5], "₹1,500 each for the 17:00 bus.", "Operator quote", "18 Dec")
        .answer(tasks[6], "After check-in and before boarding the bus home.", "Personal plan", "18 Dec")
}

fun sampleTrips(): List<Trip> = listOf(
    manali(),
    Trip("Goa", "Pune", "Goa", "12–15 Jan", 1200000L, "A long weekend by the sea.", 1, category = "Beach",
        members = listOf(Member("Aanya", consent = true), Member("Riya"), Member("Dev")),
        options = listOf(Plan(nights = 3, outing = "Beach walk", backup = "Museum visit")),
        tasks = listOf(Task("Which train works for everyone?", "Return", "Dev"))),
    Trip("Jaipur", "Delhi", "Jaipur", "8–9 Feb", 550000L, "Explore the old city.", 2, category = "Heritage",
        options = listOf(Plan(outing = "Amer Fort"))),
    Trip("Darjeeling", "Kolkata", "Darjeeling", "5–8 Mar", 900000L, "Tea gardens and mountain views.", 3, category = "Hills",
        options = listOf(Plan(nights = 3, outing = "Tea garden walk")))
)

/** Deterministic multilingual fallback matching shared/src/engine.ts; never invents facts. */
fun matchConcernLocally(trip: Trip, question: String, language: String = "en-IN"): ConcernAnalysis {
    val q = question.lowercase(Locale.ROOT)
    val plan = trip.plan
    val mentionsEarlierTime =
        Regex("return|come back|be back|reach home|finish|leave|वापस|लौट|wapas|ফিরে|ফেরো|ফিরতে").containsMatchIn(q) &&
        Regex("earlier|before|by |[0-9]|dark|andhera|shaam|paanch|chaar|पहले|बजे|মধ্যে|সন্ধ্যা|আগে").containsMatchIn(q)
    if (mentionsEarlierTime && plan.departure.isNotBlank()) {
        val shortBy = plan.shortBy ?: 0
        val impact = if (shortBy > 0) {
            "Current plan is short by $shortBy min (finish by ${plan.latestEnd}). Return fare quote must be rechecked."
        } else {
            "Changing the return timing reopens the return fare quote and pickup timing check."
        }
        val summary = when (language) {
            "bn-IN" -> "বর্তমান রিটার্ন বাস ${plan.departure}-এ। সময় বদলালে ভাড়ার কোটেশন আবার যাচাই করতে হবে।"
            "hi-IN", "hinglish" -> "Abhi return bus ${plan.departure} ki hai. Time badalne par naya bus quote aur finish time recheck hoga."
            else -> "Planned return leaves at ${plan.departure}. Moving it earlier requires a fresh bus quote and adjusting the last outing."
        }
        return ConcernAnalysis(
            language = language,
            groundingStatus = if (shortBy > 0) "TIMING_CONFLICT" else "UNCONFIRMED",
            answerSummary = summary,
            suggestedChecklistTask = SuggestedChecklistTask("Recheck return bus quote for earlier arrival", "Return"),
            suggestedChangePreview = SuggestedChangePreview(
                field = "Return / Finish",
                currentValue = if (plan.end.isNotBlank()) "Finish ${plan.end} · Bus ${plan.departure}" else "Bus ${plan.departure}",
                requestedValue = question.trim(),
                impactNote = impact,
            ),
            modelSource = "deterministic-fallback",
        )
    }

    data class TopicRule(val item: String, val queryTerms: List<String>, val taskTerms: List<String>, val fallback: String)
    val groups = listOf(
        TopicRule("Stay", listOf("heater", "heating", "thand", "ठंड", "ঠান্ডা", "হিটার"), listOf("heat", "heater"), "Does the stay include room heating?"),
        TopicRule("Stay", listOf("cancel", "cancellation", "refund"), listOf("cancel"), "What are the cancellation terms?"),
        TopicRule("Return", listOf("fare", "ticket", "kiraya", "ভাড়া", "bus"), listOf("fare", "return", "bus"), "What is the confirmed return bus fare?"),
        TopicRule("Pickup", listOf("pickup", "stop", "distance", "door", "दूर", "কত দূর"), listOf("pickup", "stop", "far"), "How far is the stay from the pickup point?"),
        TopicRule("Occupancy", listOf("fit", "occupancy", "share", "কজন"), listOf("fit", "rooms", "quoted"), "Will the quoted rooms fit everyone?"),
        TopicRule("Outing", listOf("solang", "snow", "barf", "बर्फ", "backup", "indoor"), listOf("outing", "backup", "indoor", "warm"), "What is the indoor backup activity?"),
    )
    val matched = groups.firstOrNull { g -> g.queryTerms.any { q.contains(it) } }
    val stopWords = setOf("there", "about", "where", "which", "their", "would", "could", "should", "hotel", "rooms")
    val candidates = if (matched != null) {
        trip.tasks.filter { t ->
            t.item == matched.item && matched.taskTerms.any { t.question.lowercase(Locale.ROOT).contains(it) }
        }
    } else {
        trip.tasks.filter { t ->
            t.question.lowercase(Locale.ROOT)
                .replace(Regex("[^a-z0-9\\s]"), "")
                .split(" ")
                .filter { it.length > 4 && it !in stopWords }
                .any { w -> q.contains(w) }
        }
    }

    val answered = candidates.filter { trip.status(it) == "Answered" && !it.answer?.text.isNullOrBlank() }
    if (answered.isNotEmpty()) {
        val citations = answered.mapNotNull { t ->
            val a = t.answer ?: return@mapNotNull null
            ConcernCitation(t.id, t.question, a.text, a.owner.ifBlank { t.owner.ifBlank { "Group" } }, a.source.ifBlank { "Check" }, a.date)
        }
        val first = citations.first()
        val summary = when (language) {
            "bn-IN" -> "${first.owner} (${first.date}) জানিয়েছেন: ${first.answerText}"
            "hi-IN", "hinglish" -> "${first.owner} ne ${first.date} ko check kiya: ${first.answerText}"
            else -> "${first.owner} checked on ${first.date}: ${first.answerText}"
        }
        return ConcernAnalysis(
            language = language,
            groundingStatus = "RECORDED",
            answerSummary = summary,
            citations = citations,
            modelSource = "deterministic-fallback",
        )
    }

    val recheck = candidates.firstOrNull { trip.status(it) == "Check again" }
    if (recheck != null) {
        val summary = when (language) {
            "bn-IN" -> "প্ল্যান বদলে যাওয়ায় \"${recheck.question}\" আবার যাচাই করতে হবে।"
            "hi-IN", "hinglish" -> "Plan badalne ke baad \"${recheck.question}\" dobara confirm karna baaki hai."
            else -> "Plan details changed, so \"${recheck.question}\" needs to be checked again."
        }
        return ConcernAnalysis(
            language = language,
            groundingStatus = "NEEDS_RECHECK",
            answerSummary = summary,
            suggestedChecklistTask = SuggestedChecklistTask(recheck.question, recheck.item),
            modelSource = "deterministic-fallback",
        )
    }

    // Grounded plan-level synthesis mirroring shared/src/engine.ts
    if (Regex("^(?:tell me about the stay\\b|check details about\\b|where are (?:you|they|we) staying|which (?:hotel|stay|homestay)|what is the stay|has (?:the group|a) (?:shortlisted )?a? ?stay|kahan ruk|kaunse hotel|কোথায় থাক|কোন হোটেলে)").containsMatchIn(q.trim())) {
        val stayName = plan.stay.trim()
        if (stayName.isNotEmpty()) {
            val meta = listOfNotNull(
                if (plan.nights > 0) "${plan.nights} ${if (plan.nights == 1) "night" else "nights"}" else null,
                if (plan.rooms > 0) "${plan.rooms} ${if (plan.rooms == 1) "room" else "rooms"}" else null,
                plan.backupStay.trim().takeIf { it.isNotEmpty() }?.let { "Backup stay: $it" },
            ).joinToString(" · ")
            val staySummary = when (language) {
                "bn-IN" -> "থাকার জায়গা: $stayName${if (meta.isNotEmpty()) " ($meta)" else ""}।"
                "hi-IN", "hinglish" -> "Planned stay: $stayName${if (meta.isNotEmpty()) " ($meta)" else ""}."
                else -> "Planned stay is $stayName${if (meta.isNotEmpty()) " ($meta)" else ""}."
            }
            return ConcernAnalysis(language = language, groundingStatus = "RECORDED", answerSummary = staySummary, modelSource = "deterministic-fallback")
        }
    }

    if (Regex("\\b(budget|per-person|per person|costs?|expenses?|quotes?|missing quotes?|over target|kharcha|kharch)\\b|खर्च|बजट|খরচ|বাজেট").containsMatchIn(q)) {
        val cost = trip.cost
        val share = cost.shares.firstOrNull()
        if (share != null || plan.prices.isNotEmpty()) {
            val shareLabel = share?.let(::money) ?: "unquoted"
            val missingNote = if (cost.missing.isNotEmpty()) " Pending quotes: ${cost.missing.joinToString(", ")}." else " All listed items have quotes."
            return ConcernAnalysis(
                language = language,
                groundingStatus = if (cost.missing.isEmpty() && share != null) "RECORDED" else "UNCONFIRMED",
                answerSummary = "Current per-person estimate is $shareLabel.$missingNote",
                suggestedChecklistTask = if (cost.missing.isNotEmpty()) SuggestedChecklistTask("Confirm pending quotes: ${cost.missing.take(2).joinToString(", ")}", "Budget") else null,
                modelSource = "deterministic-fallback",
            )
        }
    }

    if (Regex("\\b(who is going|who's going|who’s going|who all|who is traveling|travelers|group members|companions|friends going|kaun kaun)\\b|कौन कौन|कितने लोग|কারা যাচ্ছে").containsMatchIn(q)) {
        val going = trip.members.filter { it.going }.ifEmpty { trip.members }
        if (going.isNotEmpty()) {
            val names = going.joinToString(", ") { it.name }
            return ConcernAnalysis(
                language = language,
                groundingStatus = "RECORDED",
                answerSummary = "${going.size} ${if (going.size == 1) "traveler is" else "travelers are"} listed on this plan: $names.",
                modelSource = "deterministic-fallback",
            )
        }
    }

    if (Regex("\\b(backup plan|plan b|backup stay|backup route|if plans? change|if things change|weather changes|schedule changes|road closes?)\\b|प्लान बी|रास्ता बंद|বিকল্প").containsMatchIn(q)) {
        val parts = listOfNotNull(
            plan.backup.trim().takeIf { it.isNotEmpty() }?.let { "Indoor/activity backup: $it" },
            plan.backupStay.trim().takeIf { it.isNotEmpty() }?.let { "Backup stay: $it" },
            plan.backupRoute.trim().takeIf { it.isNotEmpty() }?.let { "Alternate route: $it" },
        )
        if (parts.isNotEmpty()) {
            return ConcernAnalysis(
                language = language,
                groundingStatus = "RECORDED",
                answerSummary = "Recorded Plan B options: ${parts.joinToString(" · ")}. Please check local advisories before travel.",
                modelSource = "deterministic-fallback",
            )
        }
    }

    if (Regex("\\b(itinerary|day-by-day|day by day|daily plan|travel dates|which dates|when is the trip)\\b|कब जा रहे|शेड्यूल|কবে যাচ্ছ|সূচি").containsMatchIn(q)) {
        val stops = plan.itinerary.take(4).joinToString(" · ") { "Day ${it.day}: ${it.title}" }
        val route = listOf(trip.origin, trip.destination).filter { it.isNotBlank() }.joinToString(" → ")
        if (route.isNotEmpty() || trip.dates.isNotBlank() || stops.isNotEmpty()) {
            return ConcernAnalysis(
                language = language,
                groundingStatus = "RECORDED",
                answerSummary = listOfNotNull(
                    route.ifEmpty { trip.title },
                    trip.dates.takeIf { it.isNotBlank() }?.let { "($it)" },
                    stops.takeIf { it.isNotEmpty() }?.let { "— $it" },
                ).joinToString(" "),
                modelSource = "deterministic-fallback",
            )
        }
    }

    val summary = when (language) {
        "bn-IN" -> "দল এখনো এটি নিশ্চিত করেনি। চেকলিস্টে যোগ করে জিজ্ঞেস করুন।"
        "hi-IN", "hinglish" -> "Group ne abhi yeh confirm nahi kiya hai. Checklist mein add karein?"
        else -> "The group hasn’t confirmed this yet. Add it as a checklist question?"
    }
    return ConcernAnalysis(
        language = language,
        groundingStatus = "UNCONFIRMED",
        answerSummary = summary,
        suggestedChecklistTask = SuggestedChecklistTask(
            question = if (question.trim().length >= 8) question.trim() else matched?.fallback ?: question.trim(),
            item = matched?.item ?: "Plan",
        ),
        modelSource = "deterministic-fallback",
    )
}

class TripStore(context: Context) {
    private val prefs = context.getSharedPreferences("local_boards", Context.MODE_PRIVATE)
    private val json = Json { encodeDefaults = true; ignoreUnknownKeys = true }
    fun load(): List<Trip> {
        val data = prefs.getString("trips", null) ?: return sampleTrips().also(::save)
        return json.decodeFromString<List<Trip>>(data)
    }
    fun save(trips: List<Trip>) {
        prefs.edit().putString("trips", json.encodeToString(trips)).apply()
    }
}
